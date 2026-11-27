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

export type PreparacionDelEsquema = {
  configuracion: Configuracion;
  /** El pool del worker, con la credencial de la aplicación (DATABASE_URL). */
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
