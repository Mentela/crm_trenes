// Lo que el módulo de bienes aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los
// registra una sola vez (`apps/worker/src/registro.ts`). Las tareas que necesitan la configuración de la concesión
// salen de `crearTareasDeBienes`, que la app llama con las fechas de su configuración (como `crearPluginDeBienes`); la
// conciliación de las fotos pendientes, de `crearTareaDeConciliarFotos`, con el almacén de archivos (T1-206; el registro
// en `apps/worker` es de T1-207); la de los PDF del acta del inventario inicial, de `crearTareaDeConciliarPdfsDelActa`
// (T1-217; el registro en `apps/worker` es de T1-218).
import type { Almacen } from "@crm/archivos";
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import type { Reloj } from "@crm/nucleo";
import { conciliarFotosPendientes, conRetencionMinima } from "./aplicacion/conciliacionDeFotos.ts";
import { type AlmacenDeLaConciliacionDePdfs, conciliarPdfsDelActa } from "./aplicacion/conciliacionDePdfsDelActa.ts";
import { avisarInformeConjunto } from "./aplicacion/informeConjunto.ts";
import type { TablasDeBienes } from "./db/esquema.ts";
import { fechaValida } from "./dominio/bienes.ts";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeBienes = {
  /** `bienes.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `bienes.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: {
    trabajoId: string;
    db: Kysely<object>;
    senal: AbortSignal;
    /** El log del worker (pino), si lo pasa. `error`, para las alertas de la conciliación de PDF (T1-299). */
    log?: { warn(objeto: object, mensaje?: string): void; error?(objeto: object, mensaje?: string): void };
  }): Promise<void>;
};

export const suscriptores: readonly Suscriptor[] = [];

/** Tareas que no dependen de la configuración. La del reloj del informe conjunto sale de `crearTareasDeBienes`. */
export const tareas: readonly TareaDeBienes[] = [];

export type ConfiguracionDeTareas = {
  /** AAAA-MM-DD de la firma del contrato de concesión, de la configuración de la app. */
  firmaDelContrato: string;
  reloj?: Reloj;
};

/** Nombre de la tarea del reloj del informe conjunto de la transición (REQ-BIE-003). */
export const RELOJ_DEL_INFORME_CONJUNTO = "bienes.reloj-del-informe-conjunto";

/**
 * Tareas programadas del módulo con la configuración de la concesión. El reloj del informe conjunto (REQ-BIE-003;
 * contrato 5.2.1 inc. 1 y PBCG 3.2.2.2: 120 días desde la firma, aviso 30 días antes) corre cada hora en el minuto 23
 * (para no caer con el resto en la hora en punto) y deja cada aviso una sola vez por empresa, línea y estado.
 */
export function crearTareasDeBienes(configuracion: ConfiguracionDeTareas): TareaDeBienes[] {
  if (!fechaValida(configuracion.firmaDelContrato)) {
    throw new Error(`Fecha de firma del contrato inválida: ${configuracion.firmaDelContrato} (AAAA-MM-DD)`);
  }
  return [
    ...tareas,
    {
      nombre: RELOJ_DEL_INFORME_CONJUNTO,
      cron: "23 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      async manejar({ db }) {
        await avisarInformeConjunto({
          db: db as Kysely<TablasDeBienes>,
          firmaDelContrato: configuracion.firmaDelContrato,
          ...(configuracion.reloj ? { reloj: configuracion.reloj } : {}),
        });
      },
    },
  ];
}

/** Nombre de la tarea que concilia las fotos pendientes de las observaciones con el almacén (REQ-BIE-005, T1-206). */
export const CONCILIAR_FOTOS = "bienes.conciliar-fotos";

/** La configuración de una tarea del módulo no sirve: se lanza al armarla, no en cada corrida. */
export class ConfiguracionInvalida extends Error {
  override name = "ConfiguracionInvalida";
}

export type ConfiguracionDeLaConciliacion = {
  /**
   * El almacén (`crearAlmacen` de @crm/archivos): tiene que traer `consultar`, y para las fotos también
   * `retencionMinimaDesde` (T1-285).
   */
  almacen: Almacen;
  reloj?: Reloj;
};

export type ConfiguracionDeLaConciliacionDePdfs = ConfiguracionDeLaConciliacion & {
  /**
   * Bytes: el tope de la API (T1-400). Si es menor que el tamaño registrado en la intención, vale el registrado
   * (T1-533). Por omisión, `TAMANO_MAXIMO_PREDETERMINADO` (50 MiB).
   */
  tamanoMaximoDeArchivo?: number;
};

/**
 * Con `consultar`, `versionesDe` (T1-298), para ver una marca de borrado encima de la versión retenida (T1-299), y
 * `retencionMinimaDesde`, para el tope de falla sistémica (T1-400).
 */
const conVersiones = (almacen: Almacen): almacen is AlmacenDeLaConciliacionDePdfs =>
  conRetencionMinima(almacen) && typeof (almacen as Partial<AlmacenDeLaConciliacionDePdfs>).versionesDe === "function";

/**
 * La tarea que concilia las fotos `pendiente` de las observaciones con el almacén (REQ-BIE-005; contrato 6.3.5; T1-206):
 * cada hora en el minuto 23 (fuera de la hora en punto, como el reloj del informe conjunto), en la hora de Buenos
 * Aires. Exige que el almacén traiga `consultar` (opcional en el puerto de @crm/archivos) y `retencionMinimaDesde`
 * (T1-285): sin ellos, falla al armarse.
 */
export function crearTareaDeConciliarFotos(configuracion: ConfiguracionDeLaConciliacion): TareaDeBienes {
  const { almacen, reloj } = configuracion;
  if (!conRetencionMinima(almacen)) {
    throw new ConfiguracionInvalida(
      `La tarea ${CONCILIAR_FOTOS} necesita un almacén con consultar y retencionMinimaDesde (crearAlmacen de @crm/archivos los trae)`,
    );
  }
  return {
    nombre: CONCILIAR_FOTOS,
    cron: "23 * * * *",
    zonaHoraria: "America/Argentina/Buenos_Aires",
    async manejar({ db, senal, log }) {
      await conciliarFotosPendientes({
        db: db as Kysely<TablasDeBienes>,
        almacen,
        senal,
        ...(reloj ? { reloj } : {}),
        ...(log ? { log } : {}),
      });
    },
  };
}

/** Nombre de la tarea que concilia los PDF pendientes del acta del inventario inicial (REQ-BIE-006, T1-217). */
export const CONCILIAR_PDFS_DEL_ACTA = "bienes.conciliar-pdfs-del-acta";

/**
 * La tarea que concilia las intenciones `pendiente` de los PDF del acta del inventario inicial y de sus comunicaciones
 * con el almacén (REQ-BIE-006; ADR 0002; T1-217): marca los huérfanos sin borrarlos. Cada hora en el minuto 37 (fuera
 * de la hora en punto y del minuto 23 de las otras dos), en la hora de Buenos Aires. Exige que el almacén traiga
 * `consultar`, `versionesDe` (T1-299) y `retencionMinimaDesde` (T1-400): sin ellos, o con un tope de tamaño que no es
 * una cantidad de bytes, falla al armarse. Un PDF más grande que `tamanoMaximoDeArchivo` y que el tamaño registrado en su
 * intención queda `huella-distinta`; uno del tamaño registrado se decide por su huella, aunque el tope sea menor (T1-533).
 */
export function crearTareaDeConciliarPdfsDelActa(configuracion: ConfiguracionDeLaConciliacionDePdfs): TareaDeBienes {
  const { almacen, reloj, tamanoMaximoDeArchivo } = configuracion;
  if (!conVersiones(almacen)) {
    throw new ConfiguracionInvalida(
      `La tarea ${CONCILIAR_PDFS_DEL_ACTA} necesita un almacén con consultar, versionesDe y retencionMinimaDesde (crearAlmacen de @crm/archivos los trae)`,
    );
  }
  if (
    tamanoMaximoDeArchivo !== undefined &&
    !(Number.isSafeInteger(tamanoMaximoDeArchivo) && tamanoMaximoDeArchivo > 0)
  ) {
    throw new ConfiguracionInvalida(
      `La tarea ${CONCILIAR_PDFS_DEL_ACTA} necesita un tamanoMaximoDeArchivo en bytes: ${tamanoMaximoDeArchivo}`,
    );
  }
  return {
    nombre: CONCILIAR_PDFS_DEL_ACTA,
    cron: "37 * * * *",
    zonaHoraria: "America/Argentina/Buenos_Aires",
    async manejar({ db, senal, log }) {
      await conciliarPdfsDelActa({
        db: db as Kysely<TablasDeBienes>,
        almacen,
        senal,
        ...(reloj ? { reloj } : {}),
        ...(tamanoMaximoDeArchivo === undefined ? {} : { tamanoMaximoDeArchivo }),
        ...(log ? { log } : {}),
      });
    },
  };
}
