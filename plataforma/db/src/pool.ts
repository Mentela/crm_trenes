// Conexión a la base única (técnico 9.2.1 inc. 5): un pool de pg por proceso y Kysely encima para SQL tipado.
// El pool no tiene estado de negocio: la API y el worker crean el suyo con la misma DATABASE_URL (ADR 0008).
import { Kysely, PostgresDialect, type Transaction } from "kysely";
import pg from "pg";

export type OpcionesDePool = Omit<pg.PoolConfig, "connectionString"> & {
  /** Cadena de conexión; por defecto, `DATABASE_URL`. */
  url?: string;
};

/** Crea el pool de conexiones. Falla si no hay cadena de conexión, en lugar de caer en los defaults de libpq. */
export function crearPool(opciones: OpcionesDePool = {}): pg.Pool {
  const { url = process.env.DATABASE_URL, ...resto } = opciones;
  if (!url) throw new Error("Falta DATABASE_URL: no hay a qué base conectarse");
  return new pg.Pool({ max: 10, ...resto, connectionString: url });
}

/** Instancia Kysely sobre un pool. `destroy()` cierra también el pool. */
export function crearDb<Esquema>(pool: pg.Pool): Kysely<Esquema> {
  return new Kysely<Esquema>({ dialect: new PostgresDialect({ pool }) });
}

/**
 * Corre `trabajo` en una transacción: si lanza, se revierte todo lo que escribió.
 * Si `db` ya es una transacción, la reusa; así un caso de uso de `aplicacion/` se compone con otro
 * (y con la auditoría y el outbox) sin abrir transacciones anidadas que se confirmen por separado.
 */
export function enTransaccion<Esquema, Resultado>(
  db: Kysely<Esquema> | Transaction<Esquema>,
  trabajo: (trx: Transaction<Esquema>) => Promise<Resultado>,
): Promise<Resultado> {
  if (db.isTransaction) return trabajo(db as Transaction<Esquema>);
  return db.transaction().execute(trabajo);
}
