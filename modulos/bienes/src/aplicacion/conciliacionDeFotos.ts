// Conciliación de las fotos `pendiente` de las observaciones con el almacén (T1-206; REQ-BIE-005; contrato 6.1.5 y
// 6.3.5; ADR 0002). Una foto queda `pendiente` si la subida se cortó entre la intención (paso 1 de la carga de T1-135)
// y su versión (paso 3): nadie la cierra, no sale en la observación pero ocupa su huella y su lugar en el tope. La
// tarea programada `bienes.conciliar-fotos` (`src/worker.ts`) corre este caso de uso.
//
// Por cada pendiente cuyo último intento (`intentada_en`, T1-204) es más viejo que la antigüedad mínima, mira su clave
// en el almacén:
//   - el archivo está, su huella RECALCULADA (`leer`, no solo el metadato de `consultar`) es la de la intención, la
//     versión está retenida en COMPLIANCE hasta la mínima del almacén y su tipo es el de la intención (T1-285), y la
//     observación pasa los controles de `exigirObservable`: `guardada` con la versión, auditada y publicada;
//   - el archivo está pero la observación ya no se puede asentar (informe cerrado, bien en un informe cerrado, bien no
//     transferido o de otra empresa): `fallida`, con la versión encontrada en la auditoría (contrato 6.3.5). El archivo
//     queda en el almacén por la retención COMPLIANCE (ADR 0002);
//   - el archivo está con otra huella (metadato distinto o contenido que no coincide), sin huella (`archivo-sin-huella`,
//     no lo subió `subir`), sin retención COMPLIANCE suficiente (`sin-retencion-compliance`: escrito directo en S3, se
//     podría borrar) o con otro tipo (`otro-tipo`: se serviría con un tipo que la carga no validó), o no está (incluida
//     una marca de borrado): `fallida`. El archivo queda en el almacén como esté;
//   - cualquier otro error del almacén: sigue `pendiente` para la próxima corrida.
//
// Cada foto va en su propia transacción, que la elige y la bloquea en la misma consulta (`for update skip locked`): no
// pisa un reintento en curso de T1-204 ni otra corrida, y una pendiente cuyo reintento acaba de empezar no tiene la
// antigüedad. La fila queda bloqueada mientras se consulta el almacén; la escritura, la auditoría y el evento van en esa
// misma transacción (outbox, ADR 0003).
//
// Una foto que encuentra tomado el candado del informe de su línea (otra corrida está asentando una foto de la misma
// línea) no queda vista: se reintenta en la misma corrida, tras una espera corta, hasta `RONDAS_CON_EL_CANDADO_OCUPADO`
// veces. Si se diera por vista, la otra corrida podía saltearla por `skip locked` mientras esta todavía la tenía
// bloqueada, y ninguna de las dos la conciliaba hasta la hora siguiente (revisión de la PR #346).
import type { Almacen, AlmacenS3, ArchivoConsultado } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import { EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { retencionSuficiente } from "../dominio/retencionDeLaFoto.ts";
import type { BienDeReferencia, Db, Trx } from "./comun.ts";
import {
  candadoDelInformeSinEsperar,
  exigirObservableConCandado,
  observacionesPorId,
  publicada,
  recursoDeObservacion,
  sinRegistro,
} from "./observaciones.ts";

/** Quién escribe la conciliación en la auditoría y en los eventos. */
export const ACTOR_DE_LA_CONCILIACION_DE_FOTOS = "sistema:bienes.conciliar-fotos";

/**
 * Antigüedad mínima del último intento de una pendiente para conciliarla: 1 h. Una carga (T1-135) sube a lo sumo el
 * `bodyLimit` de la ruta (el tamaño máximo de archivo, 50 MiB por omisión, por foto y hasta 10 fotos por pedido) con
 * los tiempos del cliente S3 de `@crm/archivos` (30 s por pedido, 3 intentos): bastante menos de una hora. Una pendiente
 * más nueva puede tener la subida en curso; marcarla `fallida` haría que el paso 3 de esa carga no la encuentre.
 */
export const ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS = 60 * 60 * 1000;

/** Cuántas fotos concilia una corrida como mucho: el resto queda para la próxima (la tarea corre cada hora). */
export const LOTE_DE_LA_CONCILIACION = 500;

/**
 * Cuántas veces reintenta una corrida las fotos que encontraron ocupado el candado de su línea, y la espera antes de
 * cada ronda (crece con la ronda). El candado lo tiene una transacción de una sola foto, así que se suelta enseguida;
 * si sigue tomado después de las rondas, la foto queda pendiente para la próxima corrida.
 */
export const RONDAS_CON_EL_CANDADO_OCUPADO = 3;
const ESPERA_POR_RONDA_MS = 100;

/** El almacén con `consultar`, que en el puerto de `@crm/archivos` es opcional. */
export type AlmacenConConsulta = Almacen & Pick<AlmacenS3, "consultar">;

/**
 * El almacén de la conciliación de fotos: con `consultar` y la retención mínima con que `subir` escribe (T1-285), que
 * es la que se exige a la versión encontrada.
 */
export type AlmacenDeLaConciliacionDeFotos = AlmacenConConsulta & Pick<AlmacenS3, "retencionMinimaDesde">;

/** El log de la corrida (el `log` del contexto del worker, pino). */
export type LogDeLaConciliacion = { warn(objeto: object, mensaje?: string): void };

export type DependenciasDeLaConciliacion = {
  db: Db;
  almacen: AlmacenDeLaConciliacionDeFotos;
  reloj?: Reloj;
  log?: LogDeLaConciliacion;
  /** Cuántas fotos como mucho (por omisión, `LOTE_DE_LA_CONCILIACION`). */
  lote?: number;
  /** Si se aborta (el trabajo venció o el worker se apaga), no toma más fotos. */
  senal?: AbortSignal;
};

/** Los ids de las fotos que la corrida dejó en cada estado. */
export type ResultadoDeLaConciliacion = { guardadas: string[]; fallidas: string[]; pendientes: string[] };

type Pendiente = {
  id: string;
  observacionId: string;
  empresaId: string;
  huella: string;
  clave: string;
  /** El tipo que validó la carga (`fotos_de_observacion.tipo`, migración 0008). */
  tipo: string;
};

/** Lo que se encontró de la retención de la versión, con la mínima exigida (fechas ISO, para la auditoría). */
type RetencionDelHallazgo = {
  modo: "COMPLIANCE" | "GOVERNANCE" | null;
  bloqueadoHasta: string | null;
  modificadoEn: string;
  minimaExigida: string;
};

/** Lo que dice el almacén de la clave de una pendiente. */
type Hallazgo =
  | { tipo: "esta"; version: string }
  | { tipo: "otra-huella"; version: string; metadato: string; recalculada: string | null }
  | { tipo: "sin-retencion-compliance"; version: string; retencion: RetencionDelHallazgo }
  | { tipo: "otro-tipo"; version: string; encontrado: string }
  | { tipo: "sin-huella" }
  | { tipo: "ausente" }
  | { tipo: "error"; error: unknown };

const conCodigo = (error: unknown, codigo: string) => error instanceof ErrorDeDominio && error.codigo === codigo;

/**
 * Mira la clave en el almacén. Con una huella en el metadato igual a la de la intención, lee la versión para que
 * `leer` recalcule el SHA-256 del contenido: el metadato solo no alcanza (una escritura directa en S3 puede ponerlo).
 * Antes de dar la versión por buena exige la retención y el tipo (T1-285): una escritura directa con el contenido
 * correcto pero sin COMPLIANCE se podría borrar (ADR 0002; técnico 17.2.2), y con otro `ContentType` se serviría con un
 * tipo que la carga nunca validó.
 */
async function buscarEnElAlmacen(almacen: AlmacenDeLaConciliacionDeFotos, foto: Pendiente): Promise<Hallazgo> {
  let consultado: ArchivoConsultado | null;
  try {
    consultado = await almacen.consultar(foto.clave);
  } catch (error) {
    // Ese objeto no lo subió `subir` y no se va a arreglar solo: no es un error del almacén.
    if (conCodigo(error, "archivo-sin-huella")) return { tipo: "sin-huella" };
    return { tipo: "error", error };
  }
  if (consultado === null) return { tipo: "ausente" };
  const { version } = consultado;
  if (consultado.huella !== foto.huella) {
    return { tipo: "otra-huella", version, metadato: consultado.huella, recalculada: null };
  }
  try {
    const leido = await almacen.leer({ clave: foto.clave, version });
    if (leido.huella !== foto.huella) {
      return { tipo: "otra-huella", version, metadato: consultado.huella, recalculada: leido.huella };
    }
  } catch (error) {
    // El contenido no coincide con el metadato: `leer` no devuelve la huella recalculada.
    if (conCodigo(error, "huella-no-coincide")) {
      return { tipo: "otra-huella", version, metadato: consultado.huella, recalculada: null };
    }
    return { tipo: "error", error };
  }
  // La mínima se cuenta desde el `LastModified` de S3 (`modificadoEn`), no desde `registrada_en`: es el reloj con que S3
  // hace cumplir el bloqueo y quien escribe directo no lo elige (T1-285).
  // Ojo: la retención es la del almacén de ESTE proceso (`ARCHIVOS_RETENCION_DIAS` del worker), no la que usó la API al
  // subir. Si el worker tiene más días que la API, o se suben los días con fotos pendientes en vuelo, una foto subida
  // legítimamente por `subir` queda `fallida` (estado final) con `sin-retencion-compliance`; el archivo sigue retenido
  // en el bucket, no se pierde, pero la foto no se asienta. Por eso `ARCHIVOS_RETENCION_DIAS` tiene que ser igual en la
  // API y en el worker, y no se sube mientras haya fotos `pendiente` (bajarlo no tiene este efecto). Revisión de la
  // PR #346.
  const minimaExigida = almacen.retencionMinimaDesde(consultado.modificadoEn);
  if (!retencionSuficiente(consultado, minimaExigida)) {
    return {
      tipo: "sin-retencion-compliance",
      version,
      retencion: {
        modo: consultado.modoBloqueo,
        bloqueadoHasta: consultado.bloqueadoHasta?.toISOString() ?? null,
        modificadoEn: consultado.modificadoEn.toISOString(),
        minimaExigida: minimaExigida.toISOString(),
      },
    };
  }
  if (consultado.tipo !== foto.tipo) return { tipo: "otro-tipo", version, encontrado: consultado.tipo };
  return { tipo: "esta", version };
}

/** El bien de la observación con su versión vigente, `FOR SHARE` (no cambia de ubicación ni de clase mientras tanto). */
async function bienDeLaObservacion(trx: Trx, observacionId: string, empresa: string): Promise<BienDeReferencia> {
  const fila = await trx
    .selectFrom("bienes.observaciones as o")
    .innerJoin("bienes.bienes as b", "b.id", "o.bien_id")
    .innerJoin("bienes.versiones_bien as v", (j) =>
      j.onRef("v.bien_id", "=", "b.id").on(sql<boolean>`v.vigente_hasta is null`),
    )
    .select(["b.id", "b.empresa_id", "b.linea", "b.ramal", "v.clase", "v.tipo"])
    .where("o.id", "=", observacionId)
    .where("o.empresa_id", "=", empresa)
    .forShare("b")
    .executeTakeFirstOrThrow();
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    linea: fila.linea,
    ramal: fila.ramal,
    clase: fila.clase,
    tipo: fila.tipo,
  };
}

/**
 * Los controles de `exigirObservable` para el sistema (sin usuario ni alcance): la empresa de la observación es la del
 * bien (revisión de la PR #220) y, con el candado de la línea, el bien sigue transferido, no entró a un informe cerrado
 * y el informe inicial de su línea sigue abierto (contrato 6.3.5). Devuelve el motivo por el que no se asienta, `null`
 * si se asienta, o `ocupado` si otra transacción tiene el candado de la línea.
 */
async function motivoParaNoAsentar(trx: Trx, foto: Pendiente): Promise<string | null | "ocupado"> {
  const bien = await bienDeLaObservacion(trx, foto.observacionId, foto.empresaId);
  if (bien.empresaId !== foto.empresaId) return "bien-de-otra-empresa";
  const cerrado = await candadoDelInformeSinEsperar(trx, bien.empresaId, bien.linea);
  if (cerrado === null) return "ocupado";
  try {
    await exigirObservableConCandado(trx, bien, cerrado);
    return null;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error.codigo;
    throw error;
  }
}

const intencion = (foto: Pendiente) => ({ id: foto.id, clave: foto.clave, huella: foto.huella });

/** Paso 3 de la carga, hecho por el sistema: como `completarCarga` de `observaciones.ts`. */
async function guardar(trx: Trx, foto: Pendiente, version: string): Promise<void> {
  const [anterior] = await observacionesPorId(trx, [foto.observacionId]);
  await trx
    .updateTable("bienes.fotos_de_observacion")
    .set({ estado: "guardada", archivo_version: version })
    .where("id", "=", foto.id)
    .where("estado", "=", "pendiente")
    .execute();
  const [observacion] = await observacionesPorId(trx, [foto.observacionId]);
  if (!anterior || !observacion) throw new Error(`La observación ${foto.observacionId} no existe`);
  await auditar<TablasDeBienes>(trx, {
    actor: ACTOR_DE_LA_CONCILIACION_DE_FOTOS,
    accion: "guardar-fotos",
    recurso: recursoDeObservacion(foto.observacionId),
    antes: anterior,
    despues: { ...observacion, versiones: [{ id: foto.id, version }] },
  });
  await publicar(trx, {
    ...EVENTOS_DE_BIENES.observacionAmpliada,
    datos: {
      ...publicada(observacion, ACTOR_DE_LA_CONCILIACION_DE_FOTOS),
      fotos: observacion.fotos.filter((f) => f.id === foto.id).map(sinRegistro),
    },
  });
}

/** La marca `fallida` (sin versión, la huella queda libre) y su auditoría, con lo que se encontró. */
async function marcarFallida(trx: Trx, foto: Pendiente, detalle: Record<string, unknown>): Promise<void> {
  await trx
    .updateTable("bienes.fotos_de_observacion")
    .set({ estado: "fallida" })
    .where("id", "=", foto.id)
    .where("estado", "=", "pendiente")
    .execute();
  await auditar<TablasDeBienes>(trx, {
    actor: ACTOR_DE_LA_CONCILIACION_DE_FOTOS,
    accion: "marcar-foto-fallida",
    recurso: recursoDeObservacion(foto.observacionId),
    despues: { foto: intencion(foto), ...detalle },
  });
}

/** Elige y bloquea en la misma consulta la próxima pendiente vieja que no esté bloqueada ni vista en esta corrida. */
async function proximaPendiente(trx: Trx, limite: Date, vistas: ReadonlySet<string>): Promise<Pendiente | null> {
  let consulta = trx
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "observacion_id", "empresa_id", "huella", "archivo_clave", "tipo"])
    .where("estado", "=", "pendiente")
    // Desde el último intento (T1-204), no desde el registro: un reintento recién empezado no es viejo.
    .where("intentada_en", "<", limite);
  if (vistas.size > 0) consulta = consulta.where("id", "not in", [...vistas]);
  const fila = await consulta
    .orderBy("intentada_en")
    .orderBy("id")
    .limit(1)
    .forUpdate()
    .skipLocked()
    .executeTakeFirst();
  if (!fila) return null;
  return {
    id: fila.id,
    observacionId: fila.observacion_id,
    empresaId: fila.empresa_id,
    huella: fila.huella,
    // Una pendiente siempre tiene clave (`pendiente_sin_version`, migración 0008).
    clave: String(fila.archivo_clave),
    // Y tipo: clave, tipo y tamaño van juntos (`archivo_completo`, migración 0008).
    tipo: String(fila.tipo),
  };
}

/** Concilia una pendiente con la fila ya bloqueada. Devuelve cómo quedó. */
async function conciliarUna(
  trx: Trx,
  deps: DependenciasDeLaConciliacion,
  foto: Pendiente,
): Promise<"guardada" | "fallida" | "pendiente" | "ocupada"> {
  const hallazgo = await buscarEnElAlmacen(deps.almacen, foto);
  switch (hallazgo.tipo) {
    case "error": {
      // Red, credenciales, bucket: queda para la próxima corrida. En el log, nunca el contenido.
      const { error } = hallazgo;
      deps.log?.warn(
        {
          fotoId: foto.id,
          clave: foto.clave,
          error: error instanceof Error ? { nombre: error.name, mensaje: error.message } : String(error),
        },
        "No se pudo conciliar la foto con el almacén: sigue pendiente",
      );
      return "pendiente";
    }
    case "ausente":
      // Incluye la marca de borrado: `consultar` da null aunque la versión bloqueada siga en el bucket.
      await marcarFallida(trx, foto, { motivo: "archivo-ausente" });
      return "fallida";
    case "sin-huella":
      await marcarFallida(trx, foto, { motivo: "archivo-sin-huella" });
      return "fallida";
    case "otra-huella":
      await marcarFallida(trx, foto, {
        motivo: "otra-huella",
        version: hallazgo.version,
        huellas: { intencion: foto.huella, metadato: hallazgo.metadato, recalculada: hallazgo.recalculada },
      });
      return "fallida";
    case "sin-retencion-compliance":
      await marcarFallida(trx, foto, {
        motivo: "sin-retencion-compliance",
        version: hallazgo.version,
        retencion: hallazgo.retencion,
      });
      return "fallida";
    case "otro-tipo":
      await marcarFallida(trx, foto, {
        motivo: "otro-tipo",
        version: hallazgo.version,
        tipos: { intencion: foto.tipo, encontrado: hallazgo.encontrado },
      });
      return "fallida";
    case "esta": {
      const motivo = await motivoParaNoAsentar(trx, foto);
      if (motivo === "ocupado") return "ocupada";
      if (motivo !== null) {
        // Contrato 6.3.5: cerrado el informe no se asienta nada nuevo.
        await marcarFallida(trx, foto, { motivo, version: hallazgo.version });
        return "fallida";
      }
      await guardar(trx, foto, hallazgo.version);
      return "guardada";
    }
  }
}

/**
 * Concilia las fotos `pendiente` cuyo último intento pasó la antigüedad mínima (REQ-BIE-005; contrato 6.3.5): una por
 * transacción, hasta el lote o hasta que no quede ninguna. Idempotente: una corrida que se corta deja cada foto como
 * estaba o ya conciliada.
 */
export async function conciliarFotosPendientes(deps: DependenciasDeLaConciliacion): Promise<ResultadoDeLaConciliacion> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const limite = new Date(ahora.getTime() - ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS);
  const lote = deps.lote ?? LOTE_DE_LA_CONCILIACION;
  const resultado: ResultadoDeLaConciliacion = { guardadas: [], fallidas: [], pendientes: [] };
  /** Las que ya tienen resultado en esta corrida. */
  const vistas = new Set<string>();
  /** Las que encontraron el candado de su línea ocupado en esta ronda: se reintentan en la próxima. */
  const ocupadas = new Set<string>();
  let ronda = 0;
  while (vistas.size + ocupadas.size < lote && !deps.senal?.aborted) {
    const excluidas = new Set([...vistas, ...ocupadas]);
    const conciliada = await deps.db.transaction().execute(async (trx) => {
      const foto = await proximaPendiente(trx, limite, excluidas);
      return foto ? { foto, estado: await conciliarUna(trx, deps, foto) } : null;
    });
    if (!conciliada) {
      if (ocupadas.size === 0 || ronda >= RONDAS_CON_EL_CANDADO_OCUPADO) break;
      ronda += 1;
      await new Promise((resolver) => setTimeout(resolver, ESPERA_POR_RONDA_MS * ronda));
      ocupadas.clear();
      continue;
    }
    const { foto, estado } = conciliada;
    if (estado === "ocupada") {
      ocupadas.add(foto.id);
      continue;
    }
    ocupadas.delete(foto.id);
    vistas.add(foto.id);
    if (estado === "guardada") resultado.guardadas.push(foto.id);
    else if (estado === "fallida") resultado.fallidas.push(foto.id);
    else resultado.pendientes.push(foto.id);
  }
  // Las que siguieron con el candado ocupado quedan para la próxima corrida.
  resultado.pendientes.push(...ocupadas);
  return resultado;
}
