// Configuración del worker, solo desde el entorno (ADR 0008: configuración por entorno, sin estado en memoria).
// Falla al arrancar con todas las variables inválidas juntas y sin mostrar sus valores (DATABASE_URL_WORKER,
// DATABASE_URL y DATABASE_URL_MIGRACION llevan la clave de la base).

export type Configuracion = {
  produccion: boolean;
  /**
   * La credencial con la que el worker arma su pool y pg-boss: la de crm_worker (DATABASE_URL_WORKER, ADR 0018),
   * obligatoria en producción. Fuera de producción, si falta, DATABASE_URL o la base de desarrollo.
   */
  databaseUrl: string;
  /**
   * Credencial del migrador (DATABASE_URL_MIGRACION, ADR 0011). Solo la usa el worker de desarrollo para migrar
   * al arrancar; en producción migrar es un paso del despliegue y el worker la ignora.
   */
  databaseUrlMigracion?: string | undefined;
  /** Cada cuánto barre el outbox el despachador (WORKER_DESPACHO_MS). */
  despachoCadaMs: number;
  /** Sondeo de las colas de pg-boss, en segundos (WORKER_SONDEO_S). */
  sondeoSegundos: number;
  /** Cada cuánto evalúa pg-boss los cron de las tareas programadas, entre 1 y 45 s (WORKER_CRON_S). */
  cronSegundos: number;
  /** Tope de espera del apagado prolijo para el trabajo en curso (WORKER_APAGADO_MS). */
  apagadoMaxMs: number;
  /** Nivel de pino (LOG_LEVEL). */
  nivelDeLog: string;
};

/** La base de `pnpm infra` (docker-compose.yml): la que usa `pnpm --filter @crm/worker dev` sin DATABASE_URL. */
export const BASE_DE_DESARROLLO = "postgres://crm:crm@localhost:5432/crm";

const URL_POSTGRES = /^postgres(ql)?:\/\/[^\s]+$/;

const NIVELES = ["fatal", "error", "warn", "info", "debug", "trace", "silent"];

export class ErrorDeConfiguracion extends Error {
  constructor(public readonly problemas: string[]) {
    super(`Configuración inválida del worker:\n${problemas.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "ErrorDeConfiguracion";
  }
}

type Entorno = Record<string, string | undefined>;

export function leerConfiguracion(entorno: Entorno): Configuracion {
  const problemas: string[] = [];
  const produccion = entorno.NODE_ENV === "production";

  const numero = (variable: string, porDefecto: number, minimo: number, maximo = Number.POSITIVE_INFINITY) => {
    const texto = entorno[variable];
    if (texto === undefined || texto === "") return porDefecto;
    const valor = Number(texto);
    if (!Number.isFinite(valor) || valor < minimo || valor > maximo) {
      problemas.push(
        `${variable}: tiene que ser un número entre ${minimo} y ${maximo === Number.POSITIVE_INFINITY ? "∞" : maximo}`,
      );
      return porDefecto;
    }
    return valor;
  };

  // ADR 0018 (opción B): el worker atiende con su propio rol, crm_worker (DATABASE_URL_WORKER), y no con el de la
  // API (crm_app, DATABASE_URL). En producción es obligatoria y el worker no cae en DATABASE_URL: sin ella no
  // arranca, en lugar de seguir en silencio con la credencial de la API. Fuera de producción, si falta, sigue con
  // DATABASE_URL como antes (T0-41) y, si tampoco está, con la base de `pnpm infra`.
  let databaseUrl: string;
  const databaseUrlWorker = entorno.DATABASE_URL_WORKER || undefined;
  if (databaseUrlWorker) {
    databaseUrl = databaseUrlWorker;
    if (!URL_POSTGRES.test(databaseUrlWorker)) {
      problemas.push("DATABASE_URL_WORKER: tiene que ser una URL postgres:// o postgresql://");
    }
  } else if (produccion) {
    problemas.push("DATABASE_URL_WORKER: obligatoria en producción");
    databaseUrl = BASE_DE_DESARROLLO;
  } else if (entorno.DATABASE_URL) {
    databaseUrl = entorno.DATABASE_URL;
    if (!URL_POSTGRES.test(databaseUrl)) {
      problemas.push("DATABASE_URL: tiene que ser una URL postgres:// o postgresql://");
    }
  } else {
    databaseUrl = BASE_DE_DESARROLLO;
  }

  const databaseUrlMigracion = entorno.DATABASE_URL_MIGRACION || undefined;
  if (databaseUrlMigracion && !URL_POSTGRES.test(databaseUrlMigracion)) {
    problemas.push("DATABASE_URL_MIGRACION: tiene que ser una URL postgres:// o postgresql://");
  }

  const despachoCadaMs = numero("WORKER_DESPACHO_MS", 1000, 50);
  const sondeoSegundos = numero("WORKER_SONDEO_S", 2, 0.5);
  const cronSegundos = numero("WORKER_CRON_S", 30, 1, 45);
  const apagadoMaxMs = numero("WORKER_APAGADO_MS", 30_000, 1000);

  const nivelDeLog = entorno.LOG_LEVEL || "info";
  if (!NIVELES.includes(nivelDeLog)) problemas.push(`LOG_LEVEL: tiene que ser uno de ${NIVELES.join(", ")}`);

  if (problemas.length) throw new ErrorDeConfiguracion(problemas);
  return {
    produccion,
    databaseUrl,
    databaseUrlMigracion,
    despachoCadaMs,
    sondeoSegundos,
    cronSegundos,
    apagadoMaxMs,
    nivelDeLog,
  };
}
