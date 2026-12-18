// La base al arrancar el worker (ADR 0011: ningún proceso que atiende trabajo migra con la credencial de la
// aplicación, porque volvería a ser dueña de las tablas que la auditoría protege; ARO art. 6).
//  - En producción no migra: migrar es un paso del despliegue (`pnpm --filter @crm/db db:migrar` con
//    DATABASE_URL_MIGRACION) antes de levantar API y worker. El worker solo comprueba, con su propia credencial,
//    que no falte ninguna migración; si falta, no arranca y lo dice.
//  - En desarrollo sigue arrancando sin pasos extra: migra con DATABASE_URL_MIGRACION si está y, si no, con
//    DATABASE_URL y un aviso (`urlDeMigracion` de @crm/db).
import { type crearPool, type MigracionAplicada, migracionesPendientes, migrarMonorepo } from "@crm/db";
import type { Configuracion } from "./configuracion.ts";
import type { Log } from "./log.ts";

export class EsquemaDesactualizado extends Error {
  constructor(public readonly pendientes: MigracionAplicada[]) {
    const lista = pendientes.map((m) => `${m.esquema}/${m.nombre}`).join(", ");
    const cuantas = pendientes.length === 1 ? "falta 1 migración" : `faltan ${pendientes.length} migraciones`;
    super(
      `El esquema de la base no está al día: ${cuantas} (${lista}). En producción el worker no migra (ADR 0011): ` +
        "corré `pnpm --filter @crm/db db:migrar` con DATABASE_URL_MIGRACION antes de levantarlo.",
    );
    this.name = "EsquemaDesactualizado";
  }
}

/**
 * El esquema de pg-boss falta o no está en la versión que espera la librería (ADR 0018, opción ii): lo instala y lo
 * actualiza el migrador con una migración de @crm/eventos, nunca el worker de producción (arranca con
 * `migrate: false`, que solo comprueba).
 */
export class PgBossDesactualizado extends Error {
  constructor(motivo: string, options?: ErrorOptions) {
    super(
      `El esquema de pg-boss no está listo: ${motivo}. En producción el worker no lo instala ni lo migra (ADR 0018): ` +
        "corré `pnpm --filter @crm/db db:migrar` con DATABASE_URL_MIGRACION antes de levantarlo.",
      options,
    );
    this.name = "PgBossDesactualizado";
  }
}

// Los dos errores de `check()` de pg-boss 12.38.1 (`dist/contractor.js`) cuando arranca con `migrate: false`.
const ERRORES_DEL_CHEQUEO_DE_PG_BOSS: Record<string, string> = {
  "pg-boss is not installed": "no está instalado",
  "pg-boss database requires migrations": "no está en la versión que espera la librería",
};

/** Traduce el error de `boss.start()` con `migrate: false` a `PgBossDesactualizado`; cualquier otro sigue igual. */
export function comoPgBossDesactualizado(error: unknown): unknown {
  const motivo = error instanceof Error ? ERRORES_DEL_CHEQUEO_DE_PG_BOSS[error.message] : undefined;
  return motivo ? new PgBossDesactualizado(motivo, { cause: error }) : error;
}

export type PreparacionDelEsquema = {
  configuracion: Configuracion;
  /** El pool del worker, con su credencial (DATABASE_URL_WORKER en producción, ADR 0018). */
  pool: ReturnType<typeof crearPool>;
  /** Raíz del monorepo: de ahí salen las migraciones de cada paquete. */
  raiz: string;
  log: Log;
};

/** Deja la base lista para arrancar o falla con `EsquemaDesactualizado`. Devuelve las migraciones que aplicó. */
export async function prepararEsquema({
  configuracion,
  pool,
  raiz,
  log,
}: PreparacionDelEsquema): Promise<MigracionAplicada[]> {
  if (configuracion.produccion) {
    if (configuracion.databaseUrlMigracion) {
      log.warn(
        "El worker no usa DATABASE_URL_MIGRACION en producción (ADR 0011): migrar es un paso del despliegue; sacala de su entorno",
      );
    }
    const pendientes = await migracionesPendientes(pool, raiz);
    if (pendientes.length) throw new EsquemaDesactualizado(pendientes);
    return [];
  }

  const aplicadas = await migrarMonorepo(raiz, {
    entorno: {
      DATABASE_URL: configuracion.databaseUrl,
      DATABASE_URL_MIGRACION: configuracion.databaseUrlMigracion,
      NODE_ENV: "development",
    },
    avisar: (aviso) => log.warn(aviso),
  });
  if (aplicadas.length) log.info({ migraciones: aplicadas.length }, "migraciones aplicadas");
  return aplicadas;
}
