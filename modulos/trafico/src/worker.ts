// Lo que el módulo de tráfico aporta al worker: sus handlers de eventos y sus tareas programadas. `apps/worker` los
// registra una sola vez (`apps/worker/src/registro.ts`, T1-85) y las tareas siguientes del módulo solo suman acá.
import type { Kysely } from "@crm/db";
import type { Suscriptor } from "@crm/eventos";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { type Calendario, esFechaCivil } from "@crm/plazos";
import {
  avisarComunicacionesPendientes,
  type ConcesionVigilada,
  type LogDeAvisos,
  type OpcionesDeAvisos,
} from "./aplicacion/avisos.ts";
import type { TablasDeTrafico } from "./db/esquema.ts";
import { esLineaDeLaConcesion } from "./dominio/catalogos.ts";

/**
 * Forma de una tarea programada del worker (`TareaProgramada` de `apps/worker/src/tareas.ts`), escrita acá porque un
 * módulo no importa una app. Es compatible con ella: el worker le pasa un contexto con al menos estos campos.
 */
export type TareaDeTrafico = {
  /** `trafico.<proposito>`: único en todo el sistema y nombre de su cola en pg-boss. */
  nombre: `trafico.${string}`;
  /** Expresión cron de 5 campos (o 6, con segundos al principio). */
  cron: string;
  zonaHoraria?: string;
  manejar(contexto: {
    trabajoId: string;
    db: Kysely<object>;
    senal: AbortSignal;
    /** El log del worker (pino), si lo pasa. */
    log?: LogDeAvisos;
  }): Promise<void>;
};

export const suscriptores: readonly Suscriptor[] = [];

/** La configuración de una tarea del módulo no sirve: se lanza al armarla, no en cada corrida. */
export class ConfiguracionInvalida extends Error {
  override name = "ConfiguracionInvalida";
}

/** Los datos de la concesión que usa el reloj, y los que cambian los tests. */
export type ConfiguracionDeTareas = ConcesionVigilada & { reloj?: Reloj; calendario?: Calendario };

function problemasDe({ firmaDelContrato, tomaDePosesion, empresa, lineas }: ConcesionVigilada): string[] {
  const problemas: string[] = [];
  if (!esFechaCivil(firmaDelContrato)) problemas.push(`firmaDelContrato: ${firmaDelContrato} no es AAAA-MM-DD`);
  if (!esFechaCivil(tomaDePosesion)) problemas.push(`tomaDePosesion: ${tomaDePosesion} no es AAAA-MM-DD`);
  // PBCG 3.2.11: la transición va de la firma a la TdP.
  if (problemas.length === 0 && tomaDePosesion <= firmaDelContrato) {
    problemas.push("tomaDePosesion: tiene que ser posterior a la firma del contrato");
  }
  if (empresa.trim() === "") problemas.push("empresa: falta");
  if (lineas.length === 0) problemas.push("lineas: falta al menos una");
  const desconocidas = lineas.filter((linea) => !esLineaDeLaConcesion(linea));
  if (desconocidas.length > 0) problemas.push(`lineas: ${desconocidas.join(", ")} no es de la concesión`);
  return problemas;
}

/**
 * REQ-TRA-002: avisa 30 y 7 días antes del día 120 y de la TdP si una línea no comunicó a la AC su sistema de tráfico y,
 * vencido cada hito, una vez por día hábil. Corre todos los días; cada aviso se emite una sola vez.
 */
const tareaDeAvisos = ({ reloj = relojDelSistema, ...opciones }: Omit<OpcionesDeAvisos, "log"> & { reloj?: Reloj }) =>
  ({
    nombre: "trafico.avisos-de-comunicacion",
    cron: "23 6 * * *",
    zonaHoraria: "America/Argentina/Buenos_Aires",
    async manejar({ db, log }) {
      await avisarComunicacionesPendientes(db as unknown as Kysely<TablasDeTrafico>, reloj.ahora(), {
        ...opciones,
        ...(log ? { log } : {}),
      });
    },
  }) satisfies TareaDeTrafico;

/**
 * Las tareas del módulo con los datos de la concesión: cada una de sus líneas avisa aunque no tenga la decisión cargada,
 * y las fechas son las de la concesión. Con datos que no sirven, falla al armarlas. Reemplaza a `tareas` (T1-389).
 */
export function crearTareasDeTrafico({ reloj, calendario, ...datos }: ConfiguracionDeTareas): TareaDeTrafico[] {
  const { firmaDelContrato, tomaDePosesion, empresa, lineas } = datos;
  const problemas = problemasDe(datos);
  if (problemas.length > 0) {
    throw new ConfiguracionInvalida(`Datos de la concesión para las tareas de tráfico: ${problemas.join("; ")}`);
  }
  return [
    tareaDeAvisos({
      concesion: { firmaDelContrato, tomaDePosesion, empresa, lineas: [...new Set(lineas)] },
      ...(reloj ? { reloj } : {}),
      ...(calendario ? { calendario } : {}),
    }),
  ];
}

/**
 * Las tareas sin los datos de la concesión, hasta que `apps/worker` use `crearTareasDeTrafico` (T1-389): vigilan solo las
 * líneas con la transición cargada, con las fechas de ese registro. Una línea sin registro no avisa con esta lista.
 */
export const tareas: readonly TareaDeTrafico[] = [tareaDeAvisos({})];
