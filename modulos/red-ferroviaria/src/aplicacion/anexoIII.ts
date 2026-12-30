// Importación de las tablas de clase de vía del anexo III del técnico (REQ-RED-008 y REQ-RED-009), con el informe de
// carga de los listados (REQ-RED-004, T1-05). En una sola transacción, con un candado por línea y uno por cada ramal
// que toca: lee la planilla con la columna de la clase exigida que corresponde a la línea, decide con el dominio qué se
// carga, qué se observa y qué se rechaza, agrega los rechazos que salen de la base (ramal que no está en la red o es de
// otra línea, superposición con un segmento ya cargado, fila ya cargada con otros datos), guarda la importación con su
// informe, registra un cambio con la fila del anexo como fundamento (REQ-RED-033), guarda cada fila y sus segmentos
// por capa, audita y publica `red-ferroviaria.anexo-iii-importado`.
//
// Contrato 5.2.7: nada se corrige en silencio. Idempotencia: una fila del anexo es una sola por línea, página y fila;
// volver a importar el mismo archivo no carga nada nuevo y da el mismo informe.
import { createHash } from "node:crypto";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import { type DatosAnexoIIIImportado, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  analizarAnexoIII,
  cerrarInformeDelAnexoIII,
  comoSeguirPorSegmento,
  type FilaDelAnexoIII,
  type InformeDelAnexoIII,
} from "../dominio/anexoIII.ts";
import { segmentosDadosDeBaja } from "../dominio/bajaDeElementos.ts";
import { type Capa, kmFueraDelRamal, type SegmentoDeCapa, seSuperponenSegmentos } from "../dominio/capas.ts";
import { actoPorLoQueRegia, type LoQueRegia, tuvoOtroValorDelRtv } from "../dominio/correccionDeCapas.ts";
import { formatearKm, type RechazoPosterior } from "../dominio/listadoDeRamales.ts";
import { enLaVia, type KmDeUnosDias, llevarKm, porQueNoSeLlevan } from "../dominio/numeraciones.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import { fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import {
  bloquearCapasDelRamal,
  insertarCambio,
  insertarEnCadaNumeracion,
  leerSegmentos,
  loQueRegiaEn,
  numeracionesPorRamal,
} from "./capas.ts";
import { filasConSegmentosDadosDeBaja } from "./dadosDeBaja.ts";
import { type DatosDeImportacion, validarImportacion } from "./listados.ts";
import { tramosPorRamal } from "./redALaFecha.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales" | "red.lineas">;

export type ResultadoDelAnexoIII = {
  importacionId: string;
  /** SHA-256 del contenido. */
  huella: string;
  informe: InformeDelAnexoIII;
  /** Segmentos de todas las capas cargados por esta importación (0 si el archivo ya estaba cargado). */
  segmentosNuevos: number;
};

/** Lo que identifica a una fila del anexo III cargada: con esto se reconoce la misma fila en otra importación. */
const datosDeLaFila = (f: FilaDelAnexoIII) => ({
  codigoDeRamal: f.codigoDeRamal,
  ramal: f.ramal,
  sector: f.sector,
  via: f.via,
  kmDesde: f.kmDesde,
  kmHasta: f.kmHasta,
  longitudImpresa: f.longitudImpresa,
  valores: f.valores,
});

/** JSON con las claves ordenadas: dos objetos con los mismos datos dan el mismo texto (jsonb reordena las claves). */
export function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  if (typeof valor === "object" && valor !== null) {
    const entradas = Object.entries(valor).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entradas.map(([k, v]) => `${JSON.stringify(k)}:${canonico(v)}`).join(",")}}`;
  }
  return JSON.stringify(valor);
}

const OTRO_VALOR_DEL_RTV =
  "Ya tuvieron otra velocidad u otra carga por eje, y cambiarla, también a la baja, lo decide el RTV (técnico 25.3.7.9)";

/** Los segmentos de una fila, uno por capa, desde la vigencia de la importación. */
const segmentosDeLaFila = (f: FilaDelAnexoIII, vigenteDesde: string) =>
  (Object.entries(f.valores) as [Capa, SegmentoDeCapa["valor"]][]).map(
    ([capa, valor]) =>
      ({
        capa,
        ramal: f.ramal,
        via: f.via,
        kmDesde: f.kmDesde,
        kmHasta: f.kmHasta,
        valor,
        vigenteDesde,
        vigenteHasta: null,
      }) as SegmentoDeCapa,
  );

/**
 * Importa las tablas de clase de vía del anexo III de una línea y devuelve el informe de la carga. Rechaza una entrada
 * inválida o una línea sin tabla en el anexo (`importacion-invalida`, 422), un archivo sin el encabezado de la línea
 * (`planilla-invalida`, 422) y una línea que no está en la red (404). Las filas con problemas no frenan la importación:
 * quedan en el informe. Con `dentroDelRamal` (así importa la carga inicial por HTTP, T1-444), también se rechaza la
 * fila con una progresiva fuera de los tramos del ramal que rigen desde ese día.
 */
export async function importarAnexoIII<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeImportacion,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
  opciones: { dentroDelRamal?: boolean } = {},
): Promise<ResultadoDelAnexoIII> {
  const { linea, archivo, contenido, vigenteDesde } = validarImportacion(entrada);
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const huella = createHash("sha256").update(contenido, "utf8").digest("hex");

  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    // Dos importaciones de la misma línea en paralelo se ordenan: la segunda ve lo que confirmó la primera.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.importacion/${linea}`}, 0))`.execute(
      trx,
    );
    const existe = await trx.selectFrom("red.lineas").select("codigo").where("codigo", "=", linea).executeTakeFirst();
    if (!existe) throw noEncontrado("Línea", linea);

    const analizado = analizarAnexoIII({ linea, archivo, contenido });
    const ramales = [...new Set(analizado.filas.map((f) => f.ramal))].sort();
    const lineaDeRamal = new Map<string, string>();
    if (ramales.length > 0) {
      for (const r of await trx
        .selectFrom("red.ramales")
        .select(["id", "linea"])
        .where("id", "in", ramales)
        .execute()) {
        lineaDeRamal.set(r.id, r.linea);
      }
    }
    // Los ramales de la línea se bloquean en orden (sin abrazo mortal con un alta de segmento en paralelo).
    for (const ramal of ramales) if (lineaDeRamal.get(ramal) === linea) await bloquearCapasDelRamal(trx, ramal);
    const yaCargadas = await filasYaCargadas(trx, linea);
    const dadasDeBaja = await filasConSegmentosDadosDeBaja(trx, "anexo_iii", linea);
    const conParteDeBaja = new Map<number, { detalle: string; capasSinNinguno: Capa[] }>();

    const posteriores: RechazoPosterior[] = [];
    const rechazar = (f: FilaDelAnexoIII, motivo: RechazoPosterior["motivo"], detalle: string) =>
      posteriores.push({ lineaDelArchivo: f.lineaDelArchivo, motivo, detalle });
    /** Cada fila que se carga, con sus km en cada numeración: una parte por pedazo de vía seguido. */
    const nuevas = new Map<number, KmDeUnosDias[][]>();
    const numeraciones = numeracionesPorRamal(trx);
    const tramosDelRamal = tramosPorRamal(trx, vigenteDesde);
    const segmentosCargados = new Map<string, Awaited<ReturnType<typeof leerSegmentos>>>();
    const historias = new Map<string, LoQueRegia[]>();
    for (const f of analizado.filas) {
      const lineaDelRamal = lineaDeRamal.get(f.ramal);
      if (lineaDelRamal === undefined) {
        rechazar(f, "ramal-desconocido", `El ramal ${f.ramal} no está en la red: se carga con el listado de ramales`);
        continue;
      }
      if (lineaDelRamal !== linea) {
        rechazar(f, "ramal-de-otra-linea", `El ramal ${f.ramal} es de la línea ${lineaDelRamal}, no de ${linea}`);
        continue;
      }
      const cargada = yaCargadas.get(`${f.origen.pagina}/${f.origen.fila}`);
      const deBaja = dadasDeBaja.get(`${f.origen.pagina}/${f.origen.fila}`);
      if (deBaja?.todos) {
        rechazar(f, "dado-de-baja", segmentosDadosDeBaja(deBaja.segmentos, true));
        continue;
      }
      if (cargada) {
        if (deBaja) {
          const detalle = segmentosDadosDeBaja(deBaja.segmentos, false);
          conParteDeBaja.set(f.lineaDelArchivo, { detalle, capasSinNinguno: deBaja.capasSinNinguno });
        }
        if (cargada.datos !== canonico(datosDeLaFila(f))) {
          rechazar(
            f,
            "fila-ya-cargada-con-otros-datos",
            `La fila ${f.origen.fila} de la página ${f.origen.pagina} ya está cargada (importación ` +
              `${cargada.importacion_id}) con otros datos`,
          );
        }
        continue;
      }
      if (opciones.dentroDelRamal) {
        const fuera = kmFueraDelRamal(await tramosDelRamal(f.ramal), f);
        if (fuera !== undefined) {
          const km = formatearKm(fuera);
          rechazar(f, "fuera-de-la-concesion", `El km ${km} no está en ningún tramo del ramal ${f.ramal} ese día`);
          continue;
        }
      }
      // T1-517: la fila trae los km del día en que empieza a regir. Si después el tramo se corrió, va con él.
      const n = await numeraciones(f.ramal);
      const llevados = llevarKm(n, f, vigenteDesde, { vigenteDesde, vigenteHasta: null });
      const noSeLlevan = porQueNoSeLlevan(llevados);
      if (noSeLlevan !== null) {
        rechazar(f, "superposicion", noSeLlevan);
        continue;
      }
      const partes = llevados.partes.map((p) => p.dias);
      // REQ-RED-008: dos segmentos de la misma capa no se superponen, tampoco con los ya cargados.
      if (!segmentosCargados.has(f.ramal)) {
        segmentosCargados.set(f.ramal, await leerSegmentos(trx, sql<boolean>`s.ramal = ${f.ramal}`));
      }
      const existentes = segmentosCargados.get(f.ramal) ?? [];
      const superpuesto = existentes.find((s) =>
        segmentosDeLaFila(f, vigenteDesde).some((nuevo) =>
          partes.flat().some((km) => seSuperponenSegmentos(s, { ...nuevo, ...km })),
        ),
      );
      if (superpuesto) {
        rechazar(
          f,
          "superposicion",
          `Se superpone con el segmento ${superpuesto.segmentoId} de ${superpuesto.capa} del ramal ${f.ramal} ya ` +
            `cargado (km ${formatearKm(superpuesto.kmDesde)} a ${formatearKm(superpuesto.kmHasta)})`,
        );
        continue;
      }
      // Contrato 9.6.7 y anexo IV 5.2: un listado no trae el acto que pide cambiar la exigida, o cargar una velocidad o una
      // carga por eje mayor que otra que se cargó alguna vez, en km que otro segmento dejó libres al corregirse.
      const historia = historias.get(f.ramal) ?? (await loQueRegiaEn(trx, [f.ramal]));
      historias.set(f.ramal, historia);
      const deEstaVia = enLaVia(n, f, vigenteDesde);
      // REQ-RED-010 (técnico 25.3.7.9): tampoco trae al RTV que decide cambiar la velocidad o la carga por eje, también a la
      // baja: dar de baja el segmento por mal cargado y reimportar otro valor sería cambiarla sin que nadie la decida.
      const porSegmento = segmentosDeLaFila(f, vigenteDesde).flatMap((nuevo) => {
        const enSuVia = { ...nuevo, enLaVia: deEstaVia };
        const acto = actoPorLoQueRegia(historia, enSuVia);
        const rtv = tuvoOtroValorDelRtv(historia, enSuVia);
        if (acto === null && !rtv) return [];
        return [{ capa: nuevo.capa, porQue: acto ?? OTRO_VALOR_DEL_RTV, acto: acto !== null, rtv }];
      });
      if (porSegmento.length > 0) {
        const porQue = [...new Set(porSegmento.map((p) => p.porQue))].join(". ");
        const sigue = comoSeguirPorSegmento(linea, f, porSegmento);
        rechazar(f, "superposicion", `Otro segmento ya había ocupado esos km. ${porQue}. ${sigue}`);
        continue;
      }
      nuevas.set(f.lineaDelArchivo, partes);
    }

    const { filas, informe } = cerrarInformeDelAnexoIII(analizado, posteriores, conParteDeBaja);
    const importacion = await sql<{ id: string }>`
      insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
      values (${linea}, 'anexo-iii', ${archivo}, ${huella}, ${vigenteDesde}, ${JSON.stringify(informe)}::jsonb,
              ${contexto.actor})
      returning id::text as id`.execute(trx);
    const importacionId = importacion.rows[0]?.id as string;

    let segmentosNuevos = 0;
    let cambioId: string | null = null;
    for (const f of filas) {
      const partes = nuevas.get(f.lineaDelArchivo);
      if (!partes) continue;
      // REQ-RED-033: los segmentos de la importación se respaldan en el anexo III (un cambio por importación).
      cambioId ??= await insertarCambio(trx, `importacion/${importacionId}`, "anexo-iii", {
        vigenteDesde,
        acto: null,
        actoFecha: null,
        fundamento: `Técnico anexo III, tablas de clase de vía de ${linea} (importación ${importacionId})`,
        autor: contexto.actor,
        retroactivo: vigenteDesde < hoy,
      });
      const filaId = await guardarFila(trx, linea, importacionId, f);
      for (const segmento of segmentosDeLaFila(f, vigenteDesde)) {
        for (const dias of partes) {
          await insertarEnCadaNumeracion(trx, { ...segmento, linea, cambioId, filaDelAnexoIIIId: filaId }, dias);
          segmentosNuevos += 1;
        }
      }
    }

    const datos: DatosAnexoIIIImportado = {
      importacionId,
      linea,
      archivo,
      huella,
      vigenteDesde,
      filas: informe.filas,
      segmentosNuevos,
    };
    await auditarSinTextos(trx, {
      de: "importacion",
      linea,
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.importacion/${importacionId}`,
      despues: datos,
    });
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.anexoIIIImportado,
      datos: { ...datos, archivo: MARCA_DE_RESERVADO },
    });
    return { importacionId, huella, informe, segmentosNuevos };
  });
}

async function filasYaCargadas(
  trx: Transaction<Tablas>,
  linea: string,
): Promise<Map<string, { datos: string; importacion_id: string }>> {
  const { rows } = await sql<{ pagina: number; fila: number; datos: unknown; importacion_id: string }>`
    select pagina, fila, datos, importacion_id::text as importacion_id
      from red_ferroviaria.filas_del_anexo_iii
     where linea = ${linea}`.execute(trx);
  return new Map(
    rows.map((f) => [`${f.pagina}/${f.fila}`, { datos: canonico(f.datos), importacion_id: f.importacion_id }]),
  );
}

async function guardarFila(trx: Transaction<Tablas>, linea: string, importacionId: string, f: FilaDelAnexoIII) {
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.filas_del_anexo_iii (linea, archivo, pagina, fila, texto, datos, observaciones,
           importacion_id)
    values (${linea}, ${f.origen.archivo}, ${f.origen.pagina}, ${f.origen.fila}, ${f.texto},
            ${JSON.stringify(datosDeLaFila(f))}::jsonb, ${f.observaciones}::text[], ${importacionId}::bigint)
    returning id::text as id`.execute(trx);
  return (rows[0] as { id: string }).id;
}
