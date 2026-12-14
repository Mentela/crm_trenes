// Conciliación de las intenciones `pendiente` de los PDF del acta del inventario inicial y de sus comunicaciones con el
// almacén (T1-217; REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0002 y 0017). Una intención queda `pendiente` si la carga
// se cortó después de registrarla: la subida falló o la transacción del acta o la comunicación no se confirmó (por
// ejemplo, dos cargas del acta a la vez: la segunda da 409 con su PDF ya en el almacén). La tarea programada
// `bienes.conciliar-pdfs-del-acta` (`src/worker.ts`) corre este caso de uso, con el patrón de la de las fotos (T1-206).
//
// Por cada pendiente registrada antes de la antigüedad mínima, consulta su clave en el almacén (`consultar`, T1-205):
//   - el archivo está y ninguna fila del acta o de una comunicación lo nombra: `huerfana`, con la versión y la huella
//     encontradas en la auditoría. El archivo queda en el almacén (retención COMPLIANCE, ADR 0002);
//   - el archivo está y una fila lo nombra (la transacción se confirmó y la marca no): `asentada`;
//   - el archivo no está (incluida una marca de borrado): `fallida`;
//   - un error del almacén: sigue `pendiente` para la próxima corrida, con un log sin contenido.
// Un objeto sin el metadato de la huella (`archivo-sin-huella`: no lo subió `subir`) está en el almacén: se trata como
// presente, sin huella ni versión.
//
// Cada intención va en su propia transacción, que la elige y la bloquea en la misma consulta (`for update skip
// locked`): no pisa una carga en curso (que la bloquea al asentarla) ni otra corrida. La marca y la auditoría van en esa
// misma transacción. Un PDF huérfano no es parte del acta: la verificación del inventario no lo mira.
import { auditar } from "@crm/auditoria";
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { EstadoDeIntencionDePdf, TablasDeBienes, TipoDePdfDelActa } from "../db/esquema.ts";
import type { Db, Trx } from "./comun.ts";
import type { AlmacenConConsulta, LogDeLaConciliacion } from "./conciliacionDeFotos.ts";
import { recursoDeIntencionDePdf } from "./intencionesDePdfDelActa.ts";

/** Quién escribe la conciliación en la auditoría. */
export const ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA = "sistema:bienes.conciliar-pdfs-del-acta";

/**
 * Antigüedad mínima de una intención para conciliarla: 1 h. Una carga del acta o de una comunicación sube un solo PDF,
 * acotado por el `bodyLimit` de su ruta (el tamaño máximo de archivo, 50 MiB por omisión, en base64), con los tiempos
 * del cliente S3 de `@crm/archivos` (30 s por pedido, 3 intentos), y después espera el candado del acta: bastante
 * menos de una hora. Una intención más nueva puede tener la carga en curso; marcarla haría fallar esa carga (409).
 */
export const ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS = 60 * 60 * 1000;

/** Cuántas intenciones concilia una corrida como mucho: el resto queda para la próxima (la tarea corre cada hora). */
export const LOTE_DE_LA_CONCILIACION_DE_PDFS = 500;

export type DependenciasDeLaConciliacionDePdfs = {
  db: Db;
  almacen: AlmacenConConsulta;
  reloj?: Reloj;
  log?: LogDeLaConciliacion;
  /** Cuántas intenciones como mucho (por omisión, `LOTE_DE_LA_CONCILIACION_DE_PDFS`). */
  lote?: number;
  /** Si se aborta (el trabajo venció o el worker se apaga), no toma más intenciones. */
  senal?: AbortSignal;
};

/** Los ids de las intenciones que la corrida dejó en cada estado. */
export type ResultadoDeLaConciliacionDePdfs = {
  asentadas: string[];
  huerfanas: string[];
  fallidas: string[];
  pendientes: string[];
};

type Pendiente = { id: string; tipo: TipoDePdfDelActa; clave: string; huella: string };

/** Lo que dice el almacén de la clave de una pendiente. */
type Hallazgo =
  | { tipo: "esta"; version: string | null; huella: string | null }
  | { tipo: "ausente" }
  | { tipo: "error"; error: unknown };

async function buscarEnElAlmacen(almacen: AlmacenConConsulta, clave: string): Promise<Hallazgo> {
  try {
    const consultado = await almacen.consultar(clave);
    if (consultado === null) return { tipo: "ausente" };
    return { tipo: "esta", version: consultado.version, huella: consultado.huella };
  } catch (error) {
    // Hay un objeto en la clave, sin la huella de `subir`: está en el almacén.
    if (error instanceof ErrorDeDominio && error.codigo === "archivo-sin-huella") {
      return { tipo: "esta", version: null, huella: null };
    }
    return { tipo: "error", error };
  }
}

/** El acta o la comunicación que nombra la clave (según el tipo de la intención), o `null`. */
async function documentoQueLaNombra(trx: Trx, intencion: Pendiente): Promise<string | null> {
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

const ACCIONES: Record<Exclude<EstadoDeIntencionDePdf, "pendiente">, string> = {
  asentada: "asentar-pdf",
  huerfana: "marcar-pdf-huerfano",
  fallida: "marcar-pdf-fallido",
};

/** La marca y su auditoría, con lo que se encontró. */
async function marcar(
  trx: Trx,
  intencion: Pendiente,
  estado: Exclude<EstadoDeIntencionDePdf, "pendiente">,
  detalle: Record<string, unknown>,
): Promise<void> {
  await trx
    .updateTable("bienes.intenciones_de_pdf_del_acta")
    .set({ estado })
    .where("id", "=", intencion.id)
    .where("estado", "=", "pendiente")
    .execute();
  await auditar<TablasDeBienes>(trx, {
    actor: ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA,
    accion: ACCIONES[estado],
    recurso: recursoDeIntencionDePdf(intencion.id),
    despues: {
      intencion: { id: intencion.id, tipo: intencion.tipo, clave: intencion.clave, huella: intencion.huella },
      estado,
      ...detalle,
    },
  });
}

/** Elige y bloquea en la misma consulta la próxima pendiente vieja que no esté bloqueada ni vista en esta corrida. */
async function proximaPendiente(trx: Trx, limite: Date, vistas: ReadonlySet<string>): Promise<Pendiente | null> {
  let consulta = trx
    .selectFrom("bienes.intenciones_de_pdf_del_acta")
    .select(["id", "tipo", "archivo_clave", "huella"])
    .where("estado", "=", "pendiente")
    .where("registrada_en", "<", limite);
  if (vistas.size > 0) consulta = consulta.where("id", "not in", [...vistas]);
  const fila = await consulta
    .orderBy("registrada_en")
    .orderBy("id")
    .limit(1)
    .forUpdate()
    .skipLocked()
    .executeTakeFirst();
  return fila ? { id: fila.id, tipo: fila.tipo, clave: fila.archivo_clave, huella: fila.huella } : null;
}

/** Concilia una pendiente con la fila ya bloqueada. Devuelve cómo quedó. */
async function conciliarUna(
  trx: Trx,
  deps: DependenciasDeLaConciliacionDePdfs,
  intencion: Pendiente,
): Promise<EstadoDeIntencionDePdf> {
  const hallazgo = await buscarEnElAlmacen(deps.almacen, intencion.clave);
  switch (hallazgo.tipo) {
    case "error": {
      // Red, credenciales, bucket: queda para la próxima corrida. En el log, nunca el contenido.
      const { error } = hallazgo;
      deps.log?.warn(
        {
          intencionId: intencion.id,
          clave: intencion.clave,
          error: error instanceof Error ? { nombre: error.name, mensaje: error.message } : String(error),
        },
        "No se pudo conciliar el PDF del acta con el almacén: sigue pendiente",
      );
      return "pendiente";
    }
    case "ausente":
      await marcar(trx, intencion, "fallida", { motivo: "archivo-ausente" });
      return "fallida";
    case "esta": {
      const encontrado = { version: hallazgo.version, huella: hallazgo.huella };
      const documentoId = await documentoQueLaNombra(trx, intencion);
      if (documentoId) {
        await marcar(trx, intencion, "asentada", { documentoId, encontrado });
        return "asentada";
      }
      // ADR 0002: el archivo queda en el almacén; la marca y la auditoría lo dejan a la vista.
      await marcar(trx, intencion, "huerfana", {
        motivo: hallazgo.huella === null ? "archivo-sin-huella" : "sin-fila-que-lo-nombre",
        encontrado,
      });
      return "huerfana";
    }
  }
}

/**
 * Concilia las intenciones `pendiente` de los PDF del acta registradas antes de la antigüedad mínima (REQ-BIE-006;
 * ADR 0002): una por transacción, hasta el lote o hasta que no quede ninguna. Idempotente: una corrida que se corta
 * deja cada intención como estaba o ya conciliada.
 */
export async function conciliarPdfsDelActa(
  deps: DependenciasDeLaConciliacionDePdfs,
): Promise<ResultadoDeLaConciliacionDePdfs> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const limite = new Date(ahora.getTime() - ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS);
  const lote = deps.lote ?? LOTE_DE_LA_CONCILIACION_DE_PDFS;
  const resultado: ResultadoDeLaConciliacionDePdfs = { asentadas: [], huerfanas: [], fallidas: [], pendientes: [] };
  const destino = {
    asentada: resultado.asentadas,
    huerfana: resultado.huerfanas,
    fallida: resultado.fallidas,
    pendiente: resultado.pendientes,
  } as const;
  const vistas = new Set<string>();
  while (vistas.size < lote && !deps.senal?.aborted) {
    const conciliada = await deps.db.transaction().execute(async (trx) => {
      const intencion = await proximaPendiente(trx, limite, vistas);
      return intencion ? { intencion, estado: await conciliarUna(trx, deps, intencion) } : null;
    });
    if (!conciliada) break;
    vistas.add(conciliada.intencion.id);
    destino[conciliada.estado].push(conciliada.intencion.id);
  }
  return resultado;
}
