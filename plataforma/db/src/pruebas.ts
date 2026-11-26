// Base efímera por archivo de test (ADR 0002 y 0006: integración contra PostgreSQL + PostGIS real, nunca mocks).
// Se crea dentro del PostgreSQL de `docker compose` (o del servicio de CI) a partir de DATABASE_URL, con un
// nombre único, así los archivos de test corren en paralelo sin pisarse. Uso típico:
//
//   let base: BaseDePrueba;
//   beforeAll(async () => { base = await crearBaseDePrueba(); await migrar(base.pool, fuentes); });
//   afterAll(() => base?.cerrar());
import { randomBytes } from "node:crypto";
import type { Kysely } from "kysely";
import pg from "pg";
import { crearDb } from "./pool.ts";

export type BaseDePrueba<Esquema = Record<string, never>> = {
  /** Nombre de la base creada. */
  nombre: string;
  /** Cadena de conexión a la base efímera (para procesos hijos o para crear otro pool). */
  url: string;
  pool: pg.Pool;
  db: Kysely<Esquema>;
  /** Cierra las conexiones y borra la base. */
  cerrar(): Promise<void>;
};

async function comoAdministrador(url: string, sentencia: string) {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    await cliente.query(sentencia);
  } finally {
    await cliente.end();
  }
}

export async function crearBaseDePrueba<Esquema = Record<string, never>>(
  opciones: { urlBase?: string } = {},
): Promise<BaseDePrueba<Esquema>> {
  const urlBase = opciones.urlBase ?? process.env.DATABASE_URL;
  if (!urlBase) throw new Error("Falta DATABASE_URL: levantá la base con `pnpm infra`");

  // Solo minúsculas, dígitos y guiones bajos: se puede interpolar como identificador sin riesgo.
  const nombre = `crm_prueba_${randomBytes(8).toString("hex")}`;
  const url = new URL(urlBase);
  await comoAdministrador(urlBase, `create database "${nombre}"`);
  url.pathname = `/${nombre}`;

  const pool = new pg.Pool({ connectionString: url.toString(), max: 5 });
  await pool.query("create extension if not exists postgis");
  const db = crearDb<Esquema>(pool);
  return {
    nombre,
    url: url.toString(),
    pool,
    db,
    async cerrar() {
      // `db.destroy()` solo cierra el pool si Kysely llegó a usarlo; se cierra el pool directo.
      await pool.end();
      // Sin `with (force)`: mataría conexiones que el pool todavía está cerrando y el cliente lanzaría un
      // error no capturado. PostgreSQL espera hasta 5 s a que se vayan; si alguna sigue, falla con 55006.
      await comoAdministrador(urlBase, `drop database if exists "${nombre}"`);
    },
  };
}
