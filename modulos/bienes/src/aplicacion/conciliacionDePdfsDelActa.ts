// Conciliación de las intenciones `pendiente` de los PDF del acta del inventario inicial y de sus comunicaciones con el
// almacén (T1-217, T1-299; REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0002 y 0017). Una intención queda `pendiente` si la
// carga se cortó después de registrarla: la subida falló o la transacción del acta o la comunicación no se confirmó (por
// ejemplo, dos cargas del acta a la vez: la segunda da 409 con su PDF ya en el almacén). La tarea programada
// `bienes.conciliar-pdfs-del-acta` (`src/worker.ts`) corre este caso de uso, con el patrón de la de las fotos (T1-206).
//
// Por cada pendiente registrada antes de la antigüedad mínima, y cada `fallida` más nueva que el tope para reexaminarla
// (una subida puede terminar en el servidor después de que la carga se dio por caída, T1-299), mira su clave en el
// almacén (`consultar`, T1-205; y `versionesDe`, T1-298, si no hay objeto vigente o no tiene el metadato de `subir`).
// La huella que decide es SIEMPRE el SHA-256 recalculado del contenido de la versión exacta, nunca el metadato `sha256`
// de HEAD, que escribe quien sube (revisión de la PR #309); el metadato va aparte en la auditoría:
//   - una marca de borrado encima de una versión retenida (COMPLIANCE no deja borrarla, sí taparla): indicio de
//     manipulación del almacén. `borrada-con-retencion`, final, con el `VersionId` retenido y su huella recalculada en
//     la auditoría, y una alerta (log `error` con la clave y la versión, sin el contenido);
//   - el archivo está y su huella recalculada no es la de la intención: `huella-distinta`, final, con las dos huellas, y
//     una alerta. `asentada` y `huerfana` exigen que coincidan;
//   - el archivo está con la huella de la intención y ninguna fila del acta o de una comunicación lo nombra: `huerfana`,
//     con la versión y las huellas encontradas en la auditoría. El archivo queda en el almacén (ADR 0002);
//   - el archivo está con la huella de la intención y una fila lo nombra (la transacción se confirmó y la marca no):
//     `asentada`;
//   - el archivo no está (ninguna versión, o solo marcas de borrado): una pendiente pasa a `fallida`; una fallida sigue
//     como estaba, sin auditoría, sin log y sin contarse en el resultado;
//   - un error del almacén: queda como estaba para la próxima corrida, con un log sin contenido.
// Un objeto sin el metadato de la huella (`archivo-sin-huella`: no lo subió `subir`) se resuelve por su contenido.
//
// El contenido se lee por la URL firmada de la versión exacta (`urlFirmada`) y se hashea en streaming: `leer` de
// `@crm/archivos` rechaza un objeto cuyo contenido no coincide con su metadato (o sin metadato) sin devolver la huella
// recalculada, que es justo lo que hace falta acá (Notas de T1-299).
//
// Cada intención va en su propia transacción, que la elige y la bloquea en la misma consulta (`for update skip
// locked`): no pisa una carga en curso (que la bloquea al asentarla) ni otra corrida. La marca y la auditoría van en esa
// misma transacción. Un PDF huérfano no es parte del acta: la verificación del inventario no lo mira.
import { createHash } from "node:crypto";
import type { AlmacenS3, ArchivoConsultado } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { EstadoDeIntencionDePdf, TablasDeBienes, TipoDePdfDelActa } from "../db/esquema.ts";
import type { Db, Trx } from "./comun.ts";
import type { AlmacenConConsulta, LogDeLaConciliacion } from "./conciliacionDeFotos.ts";
import { recursoDeIntencionDePdf } from "./intencionesDePdfDelActa.ts";

/** Quién escribe la conciliación en la auditoría. */
export const ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA = "sistema:bienes.conciliar-pdfs-del-acta";

const HORA_MS = 60 * 60 * 1000;

/**
 * Antigüedad mínima de una intención para conciliarla: 1 h. Una carga del acta o de una comunicación sube un solo PDF,
 * acotado por el `bodyLimit` de su ruta (el tamaño máximo de archivo, 50 MiB por omisión, en base64), con los tiempos
 * del cliente S3 de `@crm/archivos` (30 s por pedido, 3 intentos), y después espera el candado del acta: bastante
 * menos de una hora. Una intención más nueva puede tener la carga en curso; marcarla haría fallar esa carga (409).
 */
export const ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS = HORA_MS;

/**
 * Hasta qué antigüedad (desde que se registró) se vuelve a mirar una intención `fallida`: 30 días (T1-299). Una subida
 * tardía legítima (un `PutObject` que el servidor terminó después de que el cliente se dio por vencido) aparece en
 * minutos u horas; 30 días cubren además un corte largo del almacén o de su replicación, y un objeto escrito en la
 * clave en ese lapso por fuera de `subir` (que también se quiere ver: queda `huerfana` o `huella-distinta`). Cuesta una
 * o dos consultas al almacén por fallida por hora, y las fallidas son raras. Pasado el tope, `fallida` es final.
 */
export const TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS = 30 * 24 * HORA_MS;

/**
 * Plazo para leer el contenido de una versión y recalcular su huella: 2 min. Un PDF del acta pesa a lo sumo el tamaño
 * máximo de archivo (50 MiB por omisión), que en la red del worker se lee en segundos; también es lo que dura la URL
 * firmada con que se lee. Pasado el plazo, es un error del almacén: la intención queda como estaba.
 */
export const PLAZO_DE_LA_LECTURA_DE_UN_PDF_MS = 2 * 60 * 1000;

/** Cuántas intenciones mira una corrida como mucho: el resto queda para la próxima (la tarea corre cada hora). */
export const LOTE_DE_LA_CONCILIACION_DE_PDFS = 500;

/** El almacén de la conciliación de PDF: con `consultar` y `versionesDe` (T1-298), para ver una marca de borrado. */
export type AlmacenDeLaConciliacionDePdfs = AlmacenConConsulta & Pick<AlmacenS3, "versionesDe">;

/** El log de la corrida (pino): `error` para las alertas (si falta, van con `warn`). */
export type LogDeLaConciliacionDePdfs = LogDeLaConciliacion & { error?(objeto: object, mensaje?: string): void };

export type DependenciasDeLaConciliacionDePdfs = {
  db: Db;
  almacen: AlmacenDeLaConciliacionDePdfs;
  reloj?: Reloj;
  log?: LogDeLaConciliacionDePdfs;
  /** Cuántas intenciones como mucho (por omisión, `LOTE_DE_LA_CONCILIACION_DE_PDFS`). */
  lote?: number;
  /** Si se aborta (el trabajo venció o el worker se apaga), no toma más intenciones y corta la lectura en curso. */
  senal?: AbortSignal;
};

/**
 * Los ids de las intenciones que la corrida dejó en cada estado. Una fallida reexaminada que sigue ausente no figura.
 * `borradasConRetencion` y `huellasDistintas` (T1-299) solo están si la corrida dejó alguna: una corrida sin alertas
 * tiene la forma de T1-217.
 */
export type ResultadoDeLaConciliacionDePdfs = {
  asentadas: string[];
  huerfanas: string[];
  fallidas: string[];
  pendientes: string[];
  borradasConRetencion?: string[];
  huellasDistintas?: string[];
};

/**
 * Los estados de una intención con los de T1-299 (`0014-conciliacion-de-pdfs-borrados-huella-distinta-y-fallidas.sql`).
 * `EstadoDeIntencionDePdf` de `db/esquema.ts` todavía no los nombra (Notas de T1-299): la marca va con SQL.
 */
export type EstadoDeLaConciliacionDePdf = EstadoDeIntencionDePdf | "borrada-con-retencion" | "huella-distinta";

type Marca = Exclude<EstadoDeLaConciliacionDePdf, "pendiente">;

type Examinada = {
  id: string;
  tipo: TipoDePdfDelActa;
  clave: string;
  huella: string;
  estado: "pendiente" | "fallida";
};

/** Lo que dice el almacén de la clave. `huella` es siempre la recalculada del contenido de `version`. */
type Hallazgo =
  | { tipo: "esta"; version: string; huella: string; huellaDelMetadato: string | null }
  | { tipo: "borrada"; version: string; huella: string; marcaDeBorrado: string }
  | { tipo: "ausente" }
  | { tipo: "error"; error: unknown };

/** El SHA-256 del contenido de una versión exacta, leído en streaming por su URL firmada (sin guardarlo en memoria). */
async function huellaDelContenido(
  almacen: AlmacenDeLaConciliacionDePdfs,
  clave: string,
  version: string,
  senal: AbortSignal | undefined,
): Promise<string> {
  const plazo = AbortSignal.timeout(PLAZO_DE_LA_LECTURA_DE_UN_PDF_MS);
  const url = await almacen.urlFirmada({
    clave,
    version,
    expiraEnSegundos: PLAZO_DE_LA_LECTURA_DE_UN_PDF_MS / 1000,
  });
  const respuesta = await fetch(url, { signal: senal ? AbortSignal.any([senal, plazo]) : plazo });
  if (!respuesta.ok || !respuesta.body) {
    await respuesta.body?.cancel();
    throw new Error(`El almacén respondió ${respuesta.status} al leer la versión ${version} de ${clave}`);
  }
  const hash = createHash("sha256");
  for await (const trozo of respuesta.body) hash.update(trozo);
  return hash.digest("hex");
}

/** `consultar`, con un objeto sin el metadato de `subir` como `sin-huella` (está, pero no se sabe su versión). */
async function consultar(
  almacen: AlmacenDeLaConciliacionDePdfs,
  clave: string,
): Promise<ArchivoConsultado | null | "sin-huella"> {
  try {
    return await almacen.consultar(clave);
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.codigo === "archivo-sin-huella") return "sin-huella";
    throw error;
  }
}

async function buscarEnElAlmacen(
  almacen: AlmacenDeLaConciliacionDePdfs,
  clave: string,
  senal: AbortSignal | undefined,
): Promise<Hallazgo> {
  try {
    const consultado = await consultar(almacen, clave);
    if (consultado !== null && consultado !== "sin-huella") {
      const { version } = consultado;
      const huella = await huellaDelContenido(almacen, clave, version, senal);
      return { tipo: "esta", version, huella, huellaDelMetadato: consultado.huella };
    }
    // Sin objeto vigente (o sin su versión): las versiones y marcas de la clave dicen qué hay.
    const versiones = await almacen.versionesDe(clave, senal ? { signal: senal } : {});
    const encima = versiones.find((v) => v.ultima);
    if (consultado === "sin-huella") {
      if (!encima || encima.marcaDeBorrado) throw new Error(`La clave ${clave} cambió mientras se conciliaba`);
      const huella = await huellaDelContenido(almacen, clave, encima.version, senal);
      return { tipo: "esta", version: encima.version, huella, huellaDelMetadato: null };
    }
    if (versiones.length === 0) return { tipo: "ausente" };
    // Con versiones, alguna está encima; si no es una marca, el objeto apareció entre las dos consultas.
    if (!encima?.marcaDeBorrado) throw new Error(`La clave ${clave} cambió mientras se conciliaba`);
    // La versión retenida más reciente debajo de la marca (`subir` escribe una sola vez por clave: normalmente, la única).
    const retenida = versiones
      .filter((v) => !v.marcaDeBorrado)
      .sort((a, b) => b.modificado.getTime() - a.modificado.getTime())[0];
    if (!retenida) return { tipo: "ausente" };
    const huella = await huellaDelContenido(almacen, clave, retenida.version, senal);
    return { tipo: "borrada", version: retenida.version, huella, marcaDeBorrado: encima.version };
  } catch (error) {
    return { tipo: "error", error };
  }
}

/** El acta o la comunicación que nombra la clave (según el tipo de la intención), o `null`. */
async function documentoQueLaNombra(trx: Trx, intencion: Examinada): Promise<string | null> {
  const fila =
    intencion.tipo === "acta"
      ? await trx
          .selectFrom("bienes.actas_de_inventario_inicial")
          .select("id")
          .where("archivo_clave", "=", intencion.clave)
          .executeTakeFirst()
      : await trx
          .selectFrom("bienes.comunicaciones_de_la_huella")
          .select("id")
          .where("constancia_clave", "=", intencion.clave)
          .executeTakeFirst();
  return fila?.id ?? null;
}

const ACCIONES: Record<Marca, string> = {
  asentada: "asentar-pdf",
  huerfana: "marcar-pdf-huerfano",
  fallida: "marcar-pdf-fallido",
  "borrada-con-retencion": "marcar-pdf-borrado-con-retencion",
  "huella-distinta": "marcar-pdf-con-huella-distinta",
};

/**
 * La marca y su auditoría, con lo que se encontró. Con SQL porque el tipo de la columna en `db/esquema.ts` todavía no
 * nombra los estados de T1-299; la base acota el cambio (trigger `intencion_de_pdf_se_concilia`, 0014).
 */
async function marcar(trx: Trx, intencion: Examinada, estado: Marca, detalle: Record<string, unknown>): Promise<void> {
  await sql`update bienes.intenciones_de_pdf_del_acta set estado = ${estado}
             where id = ${intencion.id} and estado = ${intencion.estado}`.execute(trx);
  await auditar<TablasDeBienes>(trx, {
    actor: ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA,
    accion: ACCIONES[estado],
    recurso: recursoDeIntencionDePdf(intencion.id),
    despues: {
      intencion: { id: intencion.id, tipo: intencion.tipo, clave: intencion.clave, huella: intencion.huella },
      estadoAnterior: intencion.estado,
      estado,
      ...detalle,
    },
  });
}

/** Una alerta de manipulación del almacén: nivel `error` (o `warn` si el log no lo tiene), nunca con el contenido. */
function alertar(log: LogDeLaConciliacionDePdfs | undefined, objeto: object, mensaje: string): void {
  if (log?.error) log.error(objeto, mensaje);
  else log?.warn(objeto, mensaje);
}

/**
 * Elige y bloquea en la misma consulta la próxima intención a mirar que no esté bloqueada ni vista en esta corrida: las
 * pendientes viejas primero, después las fallidas más nuevas que el tope.
 */
async function proximaIntencion(
  trx: Trx,
  limite: Date,
  topeDeLasFallidas: Date,
  vistas: ReadonlySet<string>,
): Promise<Examinada | null> {
  let consulta = trx
    .selectFrom("bienes.intenciones_de_pdf_del_acta")
    .select(["id", "tipo", "archivo_clave", "huella", "estado"])
    .where((eb) =>
      eb.or([
        eb.and([eb("estado", "=", "pendiente"), eb("registrada_en", "<", limite)]),
        eb.and([eb("estado", "=", "fallida"), eb("registrada_en", ">=", topeDeLasFallidas)]),
      ]),
    );
  if (vistas.size > 0) consulta = consulta.where("id", "not in", [...vistas]);
  const fila = await consulta
    .orderBy(sql`estado = 'fallida'`)
    .orderBy("registrada_en")
    .orderBy("id")
    .limit(1)
    .forUpdate()
    .skipLocked()
    .executeTakeFirst();
  if (!fila || (fila.estado !== "pendiente" && fila.estado !== "fallida")) return null;
  return { id: fila.id, tipo: fila.tipo, clave: fila.archivo_clave, huella: fila.huella, estado: fila.estado };
}

/** Concilia una intención con la fila ya bloqueada. Devuelve cómo quedó, o `null` si una fallida siguió igual. */
async function conciliarUna(
  trx: Trx,
  deps: DependenciasDeLaConciliacionDePdfs,
  intencion: Examinada,
): Promise<EstadoDeLaConciliacionDePdf | null> {
  const hallazgo = await buscarEnElAlmacen(deps.almacen, intencion.clave, deps.senal);
  const sinCambios = intencion.estado === "pendiente" ? "pendiente" : null;
  switch (hallazgo.tipo) {
    case "error": {
      // Red, credenciales, bucket, plazo: queda como estaba para la próxima corrida. En el log, nunca el contenido.
      const { error } = hallazgo;
      deps.log?.warn(
        {
          intencionId: intencion.id,
          clave: intencion.clave,
          estado: intencion.estado,
          error: error instanceof Error ? { nombre: error.name, mensaje: error.message } : String(error),
        },
        `No se pudo conciliar el PDF del acta con el almacén: sigue ${intencion.estado}`,
      );
      return sinCambios;
    }
    case "ausente":
      // Una fallida que sigue sin estar no deja rastro: ni auditoría ni log (revisión de la PR #309).
      if (intencion.estado === "fallida") return null;
      await marcar(trx, intencion, "fallida", { motivo: "archivo-ausente" });
      return "fallida";
    case "borrada": {
      const retenida = { version: hallazgo.version, huella: hallazgo.huella };
      await marcar(trx, intencion, "borrada-con-retencion", { retenida, marcaDeBorrado: hallazgo.marcaDeBorrado });
      alertar(
        deps.log,
        { intencionId: intencion.id, clave: intencion.clave, versionRetenida: hallazgo.version, ...retenida },
        "El PDF del acta tiene una marca de borrado encima de su versión retenida: posible manipulación del almacén",
      );
      return "borrada-con-retencion";
    }
    case "esta": {
      const encontrado = {
        version: hallazgo.version,
        huella: hallazgo.huella,
        huellaDelMetadato: hallazgo.huellaDelMetadato,
      };
      if (hallazgo.huella !== intencion.huella) {
        await marcar(trx, intencion, "huella-distinta", { encontrado });
        alertar(
          deps.log,
          {
            intencionId: intencion.id,
            clave: intencion.clave,
            version: hallazgo.version,
            huellaDeLaIntencion: intencion.huella,
            huellaRecalculada: hallazgo.huella,
          },
          "El PDF del acta en el almacén no tiene la huella de su intención: posible manipulación del almacén",
        );
        return "huella-distinta";
      }
      const documentoId = await documentoQueLaNombra(trx, intencion);
      if (documentoId) {
        await marcar(trx, intencion, "asentada", { documentoId, encontrado });
        return "asentada";
      }
      // ADR 0002: el archivo queda en el almacén; la marca y la auditoría lo dejan a la vista.
      await marcar(trx, intencion, "huerfana", {
        motivo: hallazgo.huellaDelMetadato === null ? "archivo-sin-huella" : "sin-fila-que-lo-nombre",
        encontrado,
      });
      return "huerfana";
    }
  }
}

/**
 * Concilia las intenciones `pendiente` de los PDF del acta registradas antes de la antigüedad mínima y vuelve a mirar
 * las `fallida` más nuevas que el tope (REQ-BIE-006; ADR 0002): una por transacción, hasta el lote o hasta que no quede
 * ninguna. Idempotente: una corrida que se corta deja cada intención como estaba o ya conciliada.
 */
export async function conciliarPdfsDelActa(
  deps: DependenciasDeLaConciliacionDePdfs,
): Promise<ResultadoDeLaConciliacionDePdfs> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const limite = new Date(ahora.getTime() - ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS);
  const topeDeLasFallidas = new Date(ahora.getTime() - TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS);
  const lote = deps.lote ?? LOTE_DE_LA_CONCILIACION_DE_PDFS;
  const resultado: ResultadoDeLaConciliacionDePdfs = { asentadas: [], huerfanas: [], fallidas: [], pendientes: [] };
  const anotar = (estado: EstadoDeLaConciliacionDePdf, id: string) => {
    switch (estado) {
      case "asentada":
        return resultado.asentadas.push(id);
      case "huerfana":
        return resultado.huerfanas.push(id);
      case "fallida":
        return resultado.fallidas.push(id);
      case "pendiente":
        return resultado.pendientes.push(id);
      case "borrada-con-retencion":
        resultado.borradasConRetencion ??= [];
        return resultado.borradasConRetencion.push(id);
      case "huella-distinta":
        resultado.huellasDistintas ??= [];
        return resultado.huellasDistintas.push(id);
    }
  };
  const vistas = new Set<string>();
  while (vistas.size < lote && !deps.senal?.aborted) {
    const conciliada = await deps.db.transaction().execute(async (trx) => {
      const intencion = await proximaIntencion(trx, limite, topeDeLasFallidas, vistas);
      return intencion ? { intencion, estado: await conciliarUna(trx, deps, intencion) } : null;
    });
    if (!conciliada) break;
    vistas.add(conciliada.intencion.id);
    if (conciliada.estado) anotar(conciliada.estado, conciliada.intencion.id);
  }
  return resultado;
}
