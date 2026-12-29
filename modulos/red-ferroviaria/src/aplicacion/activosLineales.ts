// Importación de los listados de activos lineales del anexo 1 de cada línea como capa de superestructura (REQ-RED-011),
// con el informe de carga de los listados (REQ-RED-004, T1-05). En una sola transacción, con un candado por línea y uno
// por cada ramal que toca: lee la planilla con las columnas que imprime la línea, decide con el dominio qué se carga, qué
// se observa y qué se rechaza, agrega los rechazos que salen de la base (ramal que no está en la red o es de otra línea,
// superposición con un segmento de superestructura ya cargado, fila ya cargada con otros datos), guarda la importación
// con su informe, registra un cambio con el listado como fundamento (REQ-RED-033), guarda cada fila y su segmento,
// audita y publica `red-ferroviaria.activos-lineales-importados`. Lee también el listado de los km operativos con la
// superestructura sin dato, para relevarlos en la transición.
//
// Contrato 5.2.7: nada se corrige en silencio. Idempotencia: una fila del listado es una sola por línea, página y fila;
// volver a importar el mismo archivo no carga nada nuevo y da el mismo informe.
import { createHash } from "node:crypto";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import { type Conexion, type DatosActivosLinealesImportados, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  analizarActivosLineales,
  cerrarInformeDeActivosLineales,
  extension,
  type FilaDeActivoLineal,
  type InformeDeActivosLineales,
  type SuperestructuraSinDatoPorLinea,
  superestructuraSinDatoPorLinea,
} from "../dominio/activosLineales.ts";
import { segmentosDadosDeBaja } from "../dominio/bajaDeElementos.ts";
import { kmFueraDelRamal, seSuperponenSegmentos } from "../dominio/capas.ts";
import { formatearKm, type RechazoPosterior } from "../dominio/listadoDeRamales.ts";
import { type KmDeUnosDias, llevarKm, porQueNoSeLlevan } from "../dominio/numeraciones.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import { type FechaCivil, fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import { canonico } from "./anexoIII.ts";
import {
  bloquearCapasDelRamal,
  insertarCambio,
  insertarEnCadaNumeracion,
  leerSegmentos,
  numeracionesPorRamal,
  segmentosDeCapaALaFecha,
} from "./capas.ts";
import { filasConSegmentosDadosDeBaja } from "./dadosDeBaja.ts";
import { type DatosDeImportacion, validarImportacion } from "./listados.ts";
import { tramosPorRamal } from "./redALaFecha.ts";
import { tramosOperativosALaFecha } from "./redOperativa.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales" | "red.lineas">;

export type ResultadoDeActivosLineales = {
  importacionId: string;
  /** SHA-256 del contenido. */
  huella: string;
  informe: InformeDeActivosLineales;
  /** Segmentos de superestructura cargados por esta importación (0 si el archivo ya estaba cargado). */
  segmentosNuevos: number;
};

/** Lo que identifica a una fila cargada: con esto se reconoce la misma fila en otra importación. */
const datosDeLaFila = (f: FilaDeActivoLineal) => ({
  codigoDeRamal: f.codigoDeRamal,
  ramal: f.ramal,
  via: f.via,
  kmDesde: f.kmDesde,
  kmHasta: f.kmHasta,
  longitudImpresa: f.longitudImpresa,
  valor: f.valor,
});

/**
 * Importa el listado de activos lineales de una línea como capa de superestructura y devuelve el informe de la carga.
 * Rechaza una entrada inválida o una línea sin listado (`importacion-invalida`, 422), un archivo sin el encabezado de
 * la línea (`planilla-invalida`, 422) y una línea que no está en la red (404). Las filas con problemas no frenan la
 * importación: quedan en el informe.
 */
export async function importarActivosLineales<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeImportacion,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
  opciones: { dentroDelRamal?: boolean } = {},
): Promise<ResultadoDeActivosLineales> {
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

    const analizado = analizarActivosLineales({ linea, archivo, contenido });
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
    const dadasDeBaja = await filasConSegmentosDadosDeBaja(trx, "activos_lineales", linea);
    const conParteDeBaja = new Map<number, string>();

    const posteriores: RechazoPosterior[] = [];
    const rechazar = (f: FilaDeActivoLineal, motivo: RechazoPosterior["motivo"], detalle: string) =>
      posteriores.push({ lineaDelArchivo: f.lineaDelArchivo, motivo, detalle });
    /** Cada fila que se carga, con sus km en cada numeración: una parte por pedazo de vía seguido. */
    const nuevas = new Map<number, KmDeUnosDias[][]>();
    const numeraciones = numeracionesPorRamal(trx);
    const tramosDelRamal = tramosPorRamal(trx, vigenteDesde);
    const segmentosCargados = new Map<string, Awaited<ReturnType<typeof leerSegmentos>>>();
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
      // La fila da un solo segmento, pero correr un tramo lo puede partir (T1-507): entonces puede faltar solo una parte.
      const deBaja = dadasDeBaja.get(`${f.origen.pagina}/${f.origen.fila}`);
      if (deBaja?.todos) {
        rechazar(f, "dado-de-baja", segmentosDadosDeBaja(deBaja.segmentos, true));
        continue;
      }
      if (cargada) {
        if (deBaja) conParteDeBaja.set(f.lineaDelArchivo, segmentosDadosDeBaja(deBaja.segmentos, false));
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
      // REQ-RED-008: dos segmentos de superestructura no se superponen, tampoco con los ya cargados.
      if (!segmentosCargados.has(f.ramal)) {
        segmentosCargados.set(
          f.ramal,
          await leerSegmentos(trx, sql<boolean>`s.ramal = ${f.ramal} and s.capa = 'superestructura'`),
        );
      }
      const nuevo = { ...extension(f), vigenteDesde };
      const superpuesto = (segmentosCargados.get(f.ramal) ?? []).find((s) =>
        partes.flat().some((km) => seSuperponenSegmentos(s, { ...nuevo, ...km })),
      );
      if (superpuesto) {
        rechazar(
          f,
          "superposicion",
          `Se superpone con el segmento ${superpuesto.segmentoId} de superestructura del ramal ${f.ramal} ya ` +
            `cargado (km ${formatearKm(superpuesto.kmDesde)} a ${formatearKm(superpuesto.kmHasta)})`,
        );
        continue;
      }
      nuevas.set(f.lineaDelArchivo, partes);
    }

    const { filas, informe } = cerrarInformeDeActivosLineales(analizado, posteriores, conParteDeBaja);
    const importacion = await sql<{ id: string }>`
      insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
      values (${linea}, 'activos-lineales', ${archivo}, ${huella}, ${vigenteDesde}, ${JSON.stringify(informe)}::jsonb,
              ${contexto.actor})
      returning id::text as id`.execute(trx);
    const importacionId = importacion.rows[0]?.id as string;

    let segmentosNuevos = 0;
    let cambioId: string | null = null;
    for (const f of filas) {
      const partes = nuevas.get(f.lineaDelArchivo);
      if (!partes) continue;
      // REQ-RED-033: los segmentos de la importación se respaldan en el listado (un cambio por importación).
      cambioId ??= await insertarCambio(trx, `importacion/${importacionId}`, "activos-lineales", {
        vigenteDesde,
        acto: null,
        actoFecha: null,
        fundamento: `PBCP de ${linea}, anexo 1, listado de activos lineales (importación ${importacionId})`,
        autor: contexto.actor,
        retroactivo: vigenteDesde < hoy,
      });
      const filaId = await guardarFila(trx, linea, importacionId, f);
      const { ramal, via, valor } = f;
      for (const dias of partes) {
        await insertarEnCadaNumeracion(
          trx,
          { capa: "superestructura", ramal, via, valor, linea, cambioId, filaDeActivosLinealesId: filaId },
          dias,
        );
        segmentosNuevos += 1;
      }
    }

    const datos: DatosActivosLinealesImportados = {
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
      ...EVENTOS_DE_RED_FERROVIARIA.activosLinealesImportados,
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
      from red_ferroviaria.filas_de_activos_lineales
     where linea = ${linea}`.execute(trx);
  return new Map(
    rows.map((f) => [`${f.pagina}/${f.fila}`, { datos: canonico(f.datos), importacion_id: f.importacion_id }]),
  );
}

async function guardarFila(trx: Transaction<Tablas>, linea: string, importacionId: string, f: FilaDeActivoLineal) {
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.filas_de_activos_lineales (linea, archivo, pagina, fila, texto, datos, observaciones,
           importacion_id)
    values (${linea}, ${f.origen.archivo}, ${f.origen.pagina}, ${f.origen.fila}, ${f.texto},
            ${JSON.stringify(datosDeLaFila(f))}::jsonb, ${f.observaciones}::text[], ${importacionId}::bigint)
    returning id::text as id`.execute(trx);
  return (rows[0] as { id: string }).id;
}

/**
 * REQ-RED-011: por línea, los km de la red operativa que rige en `fecha` con la superestructura sin dato (un campo de
 * la línea de base sin dato o sin segmento), con sus km, para relevarlos en la transición. Rechaza una fecha inválida
 * (`ubicacion-invalida`, 400).
 */
export async function superestructuraSinDato(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<SuperestructuraSinDatoPorLinea[]> {
  const segmentos = await segmentosDeCapaALaFecha(conexion, {
    fecha: consulta.fecha,
    linea: consulta.linea,
    capa: "superestructura",
  });
  const tramos = await tramosOperativosALaFecha(conexion, consulta);
  return superestructuraSinDatoPorLinea(tramos, segmentos, consulta.fecha);
}
