// Importación de los listados de ramales del anexo I (REQ-RED-002 y REQ-RED-004). En una sola transacción, con un
// candado por línea: lee la planilla, decide con el dominio qué se carga, qué se observa y qué se rechaza, agrega los
// rechazos que salen de la base (ramal de otra línea, superposición con un tramo ya cargado, fila ya cargada con otros
// datos), guarda la importación con su informe, da de alta los ramales que faltan, registra cada tramo concesionado
// con `registrarTramo` (que audita y publica `red-ferroviaria.tramo-registrado`) con su primera situación, la que
// imprime el listado (REQ-RED-005, `red-ferroviaria.situacion-cambiada`), guarda cada fila cargada, audita la
// importación y publica `red-ferroviaria.listado-importado`.
//
// Contrato 5.2.7: nada se corrige en silencio. Idempotencia: una fila del listado es una sola por su línea, página y
// fila (el origen del anexo I); volver a importar el mismo archivo no carga nada nuevo y da el mismo informe.
import { createHash } from "node:crypto";
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import { darDeAltaRamal, type TablasDeRed } from "@crm/red";
import { type Conexion, type DatosListadoImportado, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  analizarListadoDeRamales,
  cerrarInforme,
  formatearKm,
  type InformeDeListadoDeRamales,
  type LimiteParaLaCarga,
  type RechazoPosterior,
  superpuestoConLaFila,
  type TramoDelListado,
} from "../dominio/listadoDeRamales.ts";
import { esFechaCivil, type FechaCivil, fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import { registrarSituacionDelListado } from "./situacion.ts";
import { type ContextoDeEscritura, registrarTramo, tramosDelRamal } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales" | "red.lineas">;

/** Lo que pide la importación: la línea, el nombre del archivo, su contenido y desde cuándo rigen los tramos. */
export type DatosDeImportacion = {
  linea: string;
  archivo: string;
  /** La planilla del listado (ver `leerPlanilla`): página y fila del PDF, y las columnas del listado. */
  contenido: string;
  /** Desde cuándo rigen los tramos concesionados que se cargan; los límites se miran a esta fecha. */
  vigenteDesde: FechaCivil;
};

export type ResultadoDeImportacion = {
  importacionId: string;
  /** SHA-256 del contenido. */
  huella: string;
  informe: InformeDeListadoDeRamales;
  /** Filas cargadas por esta importación (0 si el archivo ya estaba cargado). No es parte del informe. */
  tramosNuevos: number;
};

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;
/** Un listado de ramales tiene decenas de filas: un archivo de más de 5 MB no es un listado. */
const LARGO_MAXIMO = 5_000_000;

export const importacionInvalida = (errores: { campo: string; mensaje: string }[]) =>
  new ErrorDeDominio({
    codigo: "importacion-invalida",
    titulo: "La importación no se puede hacer",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/** Valida la entrada de una importación de un listado del pliego (la reutiliza la del anexo III). */
export function validarImportacion(entrada: DatosDeImportacion): DatosDeImportacion {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: { campo: string; mensaje: string }[] = [];
  if (typeof e.linea !== "string" || !RE_CODIGO.test(e.linea)) {
    errores.push({ campo: "linea", mensaje: "La línea va en minúsculas, dígitos y guiones" });
  }
  const archivo = typeof e.archivo === "string" ? e.archivo.trim() : "";
  if (archivo === "" || archivo.length > 200) {
    errores.push({ campo: "archivo", mensaje: "Indicá de qué archivo sale el listado (hasta 200 caracteres)" });
  }
  if (typeof e.contenido !== "string" || e.contenido.length > LARGO_MAXIMO) {
    errores.push({ campo: "contenido", mensaje: "El contenido es el texto de la planilla, de hasta 5 MB" });
  }
  if (!esFechaCivil(e.vigenteDesde)) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha desde la que rigen los tramos va como AAAA-MM-DD" });
  }
  if (errores.length > 0) throw importacionInvalida(errores);
  return { ...entrada, archivo };
}

type FilaYaCargada = {
  pagina: number;
  fila: number;
  ramal: string;
  codigo_de_ramal: string;
  entre: string | null;
  km_desde: string;
  km_hasta: string;
  longitud_impresa: string;
  vias: number | null;
  km_via_impreso: string | null;
  situacion: string;
  importacion_id: string;
  /** El tramo con el que se superponía al dar de baja el límite que la dejaba afuera (T1-433). */
  superpuesta_con: string | null;
};

/** La fila ya cargada trae los mismos datos del listado que la del archivo (el alcance puede haber cambiado). */
const mismosDatos = (cargada: FilaYaCargada, t: TramoDelListado) =>
  cargada.ramal === t.ramal &&
  cargada.codigo_de_ramal === t.codigoDeRamal &&
  cargada.entre === t.entre &&
  Number(cargada.km_desde) === t.kmDesde &&
  Number(cargada.km_hasta) === t.kmHasta &&
  Number(cargada.longitud_impresa) === t.longitudImpresa &&
  cargada.vias === t.vias &&
  (cargada.km_via_impreso === null ? null : Number(cargada.km_via_impreso)) === t.kmViaImpreso &&
  cargada.situacion === t.situacion;

/**
 * Importa un listado de ramales del anexo I de una línea y devuelve el informe de la carga. Rechaza una entrada
 * inválida (`importacion-invalida`, 422), un archivo sin el encabezado del listado (`planilla-invalida`, 422) y una
 * línea que no está en la red (404). Las filas con problemas no frenan la importación: quedan en el informe.
 */
export async function importarListadoDeRamales<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeImportacion,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<ResultadoDeImportacion> {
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

    const analizado = analizarListadoDeRamales({ archivo, contenido }, await limitesVigentes(trx, vigenteDesde));
    const lineaDeRamal = await lineasDeLosRamales(
      trx,
      analizado.tramos.map((t) => t.ramal),
    );
    const yaCargadas = await filasYaCargadas(trx, linea);

    const posteriores: RechazoPosterior[] = [];
    const rechazar = (t: TramoDelListado, motivo: RechazoPosterior["motivo"], detalle: string) =>
      posteriores.push({ lineaDelArchivo: t.lineaDelArchivo, motivo, detalle });
    const nuevas = new Set<number>();
    // Los tramos ya cargados de cada ramal, leídos una vez por ramal.
    const tramosCargados = new Map<string, Awaited<ReturnType<typeof tramosDelRamal>>>();
    for (const t of analizado.tramos) {
      const lineaDelRamal = lineaDeRamal.get(t.ramal);
      if (lineaDelRamal !== undefined && lineaDelRamal !== linea) {
        rechazar(t, "ramal-de-otra-linea", `El ramal ${t.ramal} es de la línea ${lineaDelRamal}, no de ${linea}`);
        continue;
      }
      const cargada = yaCargadas.get(`${t.origen.pagina}/${t.origen.fila}`);
      if (cargada) {
        if (!mismosDatos(cargada, t)) {
          rechazar(
            t,
            "fila-ya-cargada-con-otros-datos",
            `La fila ${t.origen.fila} de la página ${t.origen.pagina} ya está cargada (importación ` +
              `${cargada.importacion_id}) con km ${formatearKm(Number(cargada.km_desde))} a ` +
              `${formatearKm(Number(cargada.km_hasta))} del ramal ${cargada.codigo_de_ramal}`,
          );
        } else if (cargada.superpuesta_con !== null && t.alcance === "concesion") {
          // T1-433: se cargó fuera de la concesión y, al dar de baja ese límite, no entró: no tiene tramo.
          rechazar(
            t,
            "superposicion",
            `Se superpone con el tramo ${cargada.superpuesta_con} del ramal ${t.ramal}: por eso no entró a la concesión`,
          );
        }
        continue;
      }
      if (t.alcance === "concesion" && lineaDelRamal !== undefined) {
        // REQ-RED-002: los tramos de un ramal no se superponen, tampoco con los ya cargados (otro listado o un acto).
        if (!tramosCargados.has(t.ramal)) tramosCargados.set(t.ramal, await tramosDelRamal(trx, t.ramal));
        const superpuesto = superpuestoConLaFila(tramosCargados.get(t.ramal) ?? [], { ...t, vigenteDesde });
        if (superpuesto) {
          rechazar(
            t,
            "superposicion",
            `Se superpone con el tramo ${superpuesto.tramoId} del ramal ${t.ramal} ya cargado (km ` +
              `${formatearKm(superpuesto.kmDesde)} a ${formatearKm(superpuesto.kmHasta)})`,
          );
          continue;
        }
      }
      nuevas.add(t.lineaDelArchivo);
    }

    const { tramos, informe } = cerrarInforme(analizado, posteriores);
    const importacion = await sql<{ id: string }>`
      insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
      values (${linea}, 'ramales', ${archivo}, ${huella}, ${vigenteDesde}, ${JSON.stringify(informe)}::jsonb,
              ${contexto.actor})
      returning id::text as id`.execute(trx);
    const importacionId = importacion.rows[0]?.id as string;

    const ramalesNuevos: string[] = [];
    let tramosNuevos = 0;
    for (const t of tramos) {
      if (!nuevas.has(t.lineaDelArchivo)) continue;
      if (!lineaDeRamal.has(t.ramal)) {
        await darDeAltaRamal(trx, { id: t.ramal, linea, nombre: `Ramal ${t.codigoDeRamal}` });
        lineaDeRamal.set(t.ramal, linea);
        ramalesNuevos.push(t.ramal);
      }
      let tramoId: string | null = null;
      if (t.alcance === "concesion") {
        tramoId = await registrarTramoDelListado(trx, { ...t, linea, vigenteDesde, hoy }, contexto);
      }
      await guardarFila(trx, linea, importacionId, t, tramoId);
      tramosNuevos += 1;
    }

    const datos: DatosListadoImportado = {
      importacionId,
      linea,
      listado: "ramales",
      archivo,
      huella,
      vigenteDesde,
      filas: informe.filas,
      tramosNuevos,
    };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.importacion/${importacionId}`,
      despues: { ...datos, ramalesNuevos },
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.listadoImportado, datos });
    return { importacionId, huella, informe, tramosNuevos };
  });
}

/**
 * Da de alta el tramo concesionado de una fila del listado, con la fila como origen y la situación que imprime
 * (REQ-RED-001 y REQ-RED-005). La usan la importación y la baja de un límite mal cargado (`bajaDeLimite.ts`).
 */
export async function registrarTramoDelListado(
  trx: Transaction<Tablas>,
  fila: Pick<TramoDelListado, "ramal" | "kmDesde" | "kmHasta" | "situacion" | "origen"> & {
    linea: string;
    vigenteDesde: FechaCivil;
    hoy: FechaCivil;
  },
  contexto: ContextoDeEscritura,
): Promise<string> {
  const { linea, ramal, kmDesde, kmHasta, situacion, vigenteDesde, hoy } = fila;
  const { archivo, pagina, fila: numero } = fila.origen;
  const origen = { tipo: "anexo-i" as const, linea, pagina, fila: numero };
  const { tramoId } = await registrarTramo(trx, { ramal, kmDesde, kmHasta, origen, vigenteDesde }, contexto);
  // REQ-RED-005: el tramo nace con la situación que imprime el listado, con la fila como fundamento.
  const fundamento = `Listado de ramales, PBCP ${linea} anexo 1, p. ${pagina}, fila ${numero} (${archivo})`;
  await registrarSituacionDelListado(trx, { tramoId, situacion, vigenteDesde, fundamento, hoy }, contexto);
  return tramoId;
}

/**
 * Los límites de la concesión que rigen desde la fecha de la carga en adelante (REQ-RED-007): un tramo cargado rige
 * sin baja, así que no puede cruzar ni uno que empiece a regir después (lo mismo que controla `registrarTramo`).
 */
export async function limitesVigentes(trx: Conexion, fecha: FechaCivil): Promise<LimiteParaLaCarga[]> {
  const { rows } = await sql<{ ramal: string; km: string }>`
    select ramal, km::text as km from red_ferroviaria.limites
     where baja_cambio_id is null and (vigente_hasta is null or vigente_hasta > ${fecha}::date)
     order by ramal, km`.execute(trx);
  return rows.map((f) => ({ ramal: f.ramal, km: Number(f.km) }));
}

async function lineasDeLosRamales(trx: Transaction<Tablas>, ramales: string[]): Promise<Map<string, string>> {
  if (ramales.length === 0) return new Map();
  const filas = await trx
    .selectFrom("red.ramales")
    .select(["id", "linea"])
    .where("id", "in", [...new Set(ramales)])
    .execute();
  return new Map(filas.map((f) => [f.id, f.linea]));
}

async function filasYaCargadas(trx: Transaction<Tablas>, linea: string): Promise<Map<string, FilaYaCargada>> {
  const { rows } = await sql<FilaYaCargada>`
    select f.pagina, f.fila, f.ramal, f.codigo_de_ramal, entre, km_desde::text as km_desde, km_hasta::text as km_hasta,
           longitud_impresa::text as longitud_impresa, vias, km_via_impreso::text as km_via_impreso, situacion,
           importacion_id::text as importacion_id, n.superpuesta_con::text as superpuesta_con
      from red_ferroviaria.tramos_del_listado f
      left join red_ferroviaria.incorporaciones_del_listado n on n.fila_id = f.id
     where f.linea = ${linea}`.execute(trx);
  return new Map(rows.map((f) => [`${f.pagina}/${f.fila}`, f]));
}

async function guardarFila(
  trx: Transaction<Tablas>,
  linea: string,
  importacionId: string,
  t: TramoDelListado,
  tramoId: string | null,
) {
  await sql`
    insert into red_ferroviaria.tramos_del_listado (linea, ramal, codigo_de_ramal, entre, km_desde, km_hasta, longitud,
      longitud_impresa, vias, km_via_impreso, situacion, alcance, tramo_id, archivo, pagina, fila, texto, observaciones,
      importacion_id)
    values (${linea}, ${t.ramal}, ${t.codigoDeRamal}, ${t.entre}, ${t.kmDesde.toFixed(3)}, ${t.kmHasta.toFixed(3)},
      ${t.longitud.toFixed(3)}, ${t.longitudImpresa.toFixed(3)}, ${t.vias},
      ${t.kmViaImpreso === null ? null : t.kmViaImpreso.toFixed(3)}, ${t.situacion}, ${t.alcance}, ${tramoId},
      ${t.origen.archivo}, ${t.origen.pagina}, ${t.origen.fila}, ${t.texto}, ${t.observaciones}::text[],
      ${importacionId})`.execute(trx);
}
