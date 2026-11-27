// Configuración de la API, solo desde el entorno y validada con zod al arrancar (ADR 0008: configuración por
// entorno). Falla con todas las variables inválidas juntas y sin mostrar sus valores (DATABASE_URL lleva la clave
// de la base). Las variables están documentadas en `.env.example`.
import { z } from "zod";

export type Configuracion = {
  produccion: boolean;
  databaseUrl: string;
  /**
   * Credencial del migrador (DATABASE_URL_MIGRACION, ADR 0011). Solo la usa el arranque en desarrollo para migrar;
   * en producción la API no migra aunque esté.
   */
  databaseUrlMigracion?: string | undefined;
  /** Puerto HTTP (PUERTO_API); 0 elige uno libre. */
  puerto: number;
  /** Interfaz en la que escucha (HOST_API). */
  host: string;
  /** Realm de Keycloak cuyos tokens acepta la API (ADR 0004). */
  oidc: { emisor: string; audiencia: string };
  /** Tope de espera del apagado prolijo para los requests en curso (API_APAGADO_MS). */
  apagadoMaxMs: number;
  /** Nivel de pino (LOG_LEVEL). */
  nivelDeLog: string;
};

/** La base de `pnpm infra` (docker-compose.yml): la que usa `pnpm dev` sin DATABASE_URL. */
export const BASE_DE_DESARROLLO = "postgres://crm:crm@localhost:5432/crm";
/** El realm de desarrollo (`pnpm infra --profile identidad`), igual que `.env.example`. */
const OIDC_DE_DESARROLLO = { emisor: "http://localhost:8080/realms/crm", audiencia: "crm-api" };

/** Sin valor por defecto en producción: un default de desarrollo ahí apuntaría a otra base u otro realm. */
const OBLIGATORIAS_EN_PRODUCCION = ["DATABASE_URL", "OIDC_EMISOR", "OIDC_AUDIENCIA"] as const;

const NIVELES = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

export class ErrorDeConfiguracion extends Error {
  constructor(public readonly problemas: string[]) {
    super(`Configuración inválida de la API:\n${problemas.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "ErrorDeConfiguracion";
  }
}

const ausenteSiVacia = (valor: unknown) => (valor === "" ? undefined : valor);
const opcional = <T extends z.ZodType>(esquema: T) => z.preprocess(ausenteSiVacia, esquema.optional());

const entero = (minimo: number, maximo: number) => {
  const mensaje = `tiene que ser un entero entre ${minimo} y ${maximo}`;
  return z
    .string()
    .regex(/^\d+$/, mensaje)
    .transform(Number)
    .refine((n) => n >= minimo && n <= maximo, mensaje);
};

// Los mensajes son propios: los de zod pueden citar el valor recibido, y acá no se muestra.
const urlPostgres = z.string().regex(/^postgres(ql)?:\/\/\S+$/, "tiene que ser una URL postgres:// o postgresql://");

const esquema = z.object({
  NODE_ENV: opcional(z.string()),
  DATABASE_URL: opcional(urlPostgres),
  DATABASE_URL_MIGRACION: opcional(urlPostgres),
  PUERTO_API: opcional(entero(0, 65_535)),
  HOST_API: opcional(z.string().regex(/^\S+$/, "no puede tener espacios")),
  OIDC_EMISOR: opcional(z.string().regex(/^https?:\/\/\S+$/, "tiene que ser una URL http:// o https://")),
  OIDC_AUDIENCIA: opcional(z.string().regex(/^\S+$/, "no puede tener espacios")),
  API_APAGADO_MS: opcional(entero(1000, 600_000)),
  LOG_LEVEL: opcional(z.enum(NIVELES, { error: `tiene que ser uno de ${NIVELES.join(", ")}` })),
});

export function leerConfiguracion(entorno: Record<string, string | undefined>): Configuracion {
  const resultado = esquema.safeParse(entorno);
  const problemas = resultado.success
    ? []
    : resultado.error.issues.map((i) => ({ variable: String(i.path[0]), mensaje: i.message }));
  if (entorno.NODE_ENV === "production") {
    for (const variable of OBLIGATORIAS_EN_PRODUCCION) {
      if (!entorno[variable]) problemas.push({ variable, mensaje: "obligatoria en producción" });
    }
  }
  if (!resultado.success || problemas.length) {
    throw new ErrorDeConfiguracion(problemas.map((p) => `${p.variable}: ${p.mensaje}`));
  }
  const e = resultado.data;
  return {
    produccion: e.NODE_ENV === "production",
    databaseUrl: e.DATABASE_URL ?? BASE_DE_DESARROLLO,
    databaseUrlMigracion: e.DATABASE_URL_MIGRACION,
    puerto: e.PUERTO_API ?? 4100,
    host: e.HOST_API ?? "0.0.0.0",
    oidc: {
      emisor: e.OIDC_EMISOR ?? OIDC_DE_DESARROLLO.emisor,
      audiencia: e.OIDC_AUDIENCIA ?? OIDC_DE_DESARROLLO.audiencia,
    },
    apagadoMaxMs: e.API_APAGADO_MS ?? 10_000,
    nivelDeLog: e.LOG_LEVEL ?? "info",
  };
}
