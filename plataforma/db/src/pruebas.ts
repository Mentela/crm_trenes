// Base efímera por archivo de test (ADR 0002 y 0006: integración contra PostgreSQL + PostGIS real, nunca mocks).
// Se crea dentro del PostgreSQL de `docker compose` (o del servicio de CI) a partir de DATABASE_URL, con un
// nombre único, así los archivos de test corren en paralelo sin pisarse. Se clona de una plantilla que ya trae
// PostGIS (plantilla.ts, T0-16), preparada una vez por servidor y recordada por proceso. Uso típico:
//
//   let base: BaseDePrueba;
//   beforeAll(async () => { base = await crearBaseDePrueba(); await migrar(base.pool, fuentes); });
//   afterAll(() => base?.cerrar());
import { randomBytes } from "node:crypto";
import type { Kysely } from "kysely";
import pg from "pg";
import { crearBaseDesdePlantilla, PLANTILLA_DE_PRUEBAS, prepararPlantilla } from "./plantilla.ts";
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

/** Plantillas ya preparadas en este proceso, por servidor y nombre: solo la primera base paga la preparación. */
const plantillasListas = new Map<string, Promise<boolean>>();

function plantillaLista(urlBase: string, plantilla: string) {
  const clave = `${urlBase}#${plantilla}`;
  let lista = plantillasListas.get(clave);
  if (!lista) {
    lista = prepararPlantilla(urlBase, plantilla);
    // Si falló, la próxima llamada lo vuelve a intentar en lugar de heredar el error.
    lista.catch(() => plantillasListas.delete(clave));
    plantillasListas.set(clave, lista);
  }
  return lista;
}

export async function crearBaseDePrueba<Esquema = Record<string, never>>(
  opciones: {
    urlBase?: string;
    /** Base plantilla con PostGIS; por defecto, crm_plantilla_pruebas. */
    plantilla?: string;
  } = {},
): Promise<BaseDePrueba<Esquema>> {
  const urlBase = opciones.urlBase ?? process.env.DATABASE_URL;
  if (!urlBase) throw new Error("Falta DATABASE_URL: levantá la base con `pnpm infra`");
  const plantilla = opciones.plantilla ?? PLANTILLA_DE_PRUEBAS;

  // Solo minúsculas, dígitos y guiones bajos: se puede interpolar como identificador sin riesgo.
  const nombre = `crm_prueba_${randomBytes(8).toString("hex")}`;
  const url = new URL(urlBase);
  await plantillaLista(urlBase, plantilla);
  await crearBaseDesdePlantilla(urlBase, nombre, plantilla);
  url.pathname = `/${nombre}`;

  const pool = new pg.Pool({ connectionString: url.toString(), max: 5 });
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
