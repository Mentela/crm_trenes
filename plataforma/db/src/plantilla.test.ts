import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { nombreDePrueba } from "./limpieza.ts";
import { crearBaseDesdePlantilla, PLANTILLA_DE_PRUEBAS, prepararPlantilla } from "./plantilla.ts";
import { crearBaseDePrueba } from "./pruebas.ts";

const urlBase = process.env.DATABASE_URL as string;

async function consultar<Fila extends pg.QueryResultRow>(sentencia: string, valores: unknown[] = []) {
  const cliente = new pg.Client({ connectionString: urlBase });
  await cliente.connect();
  try {
    return (await cliente.query<Fila>(sentencia, valores)).rows;
  } finally {
    await cliente.end();
  }
}

function urlDe(nombre: string) {
  const url = new URL(urlBase);
  url.pathname = `/${nombre}`;
  return url.toString();
}

// Plantillas propias de este archivo: así los tests que la ocupan o la recrean no frenan a los demás procesos,
// que usan la compartida (crm_plantilla_pruebas). Llevan la hora en el nombre (T1-336): si la corrida se corta antes
// del afterAll, la limpieza de una corrida siguiente las borra.
const propias: string[] = [];
function plantillaPropia() {
  const nombre = nombreDePrueba("crm_plantilla_test_", 6);
  propias.push(nombre);
  return nombre;
}

afterAll(async () => {
  for (const nombre of propias) {
    const [fila] = await consultar("select 1 from pg_database where datname = $1", [nombre]);
    if (!fila) continue;
    await consultar(`alter database "${nombre}" is_template false`);
    await consultar(`drop database "${nombre}"`);
  }
});

describe("bases de prueba desde una plantilla con PostGIS", () => {
  it("REQ-PLA-002: la plantilla se crea una sola vez aunque varias sesiones la pidan a la vez, y ya trae PostGIS", async () => {
    const plantilla = plantillaPropia();

    const creadas = await Promise.all(Array.from({ length: 6 }, () => prepararPlantilla(urlBase, plantilla)));

    expect(creadas.filter(Boolean)).toHaveLength(1);
    const filas = await consultar<{ datistemplate: boolean }>(
      "select datistemplate from pg_database where datname = $1",
      [plantilla],
    );
    expect(filas).toEqual([{ datistemplate: true }]);
    // Si ya está, prepararla de nuevo no hace nada.
    expect(await prepararPlantilla(urlBase, plantilla)).toBe(false);

    const base = await crearBaseDePrueba({ plantilla });
    try {
      const { rows } = await base.pool.query<{ version: string }>("select postgis_version() as version");
      expect(rows[0]?.version).toMatch(/^3\./);
    } finally {
      await base.cerrar();
    }
  });

  it("REQ-PLA-002: entre agentes conectados a bases distintas (el lock consultivo no los turna), queda una sola plantilla", async () => {
    const plantilla = plantillaPropia();
    const otroAgente = await crearBaseDePrueba();
    try {
      const creadas = await Promise.all([
        prepararPlantilla(urlBase, plantilla),
        prepararPlantilla(otroAgente.url, plantilla),
      ]);

      expect(creadas.filter(Boolean)).toHaveLength(1);
      // La provisoria del que perdió el rename se borra.
      const filas = await consultar<{ datname: string }>("select datname from pg_database where datname like $1", [
        `${plantilla}%`,
      ]);
      expect(filas.map((f) => f.datname)).toEqual([plantilla]);
    } finally {
      await otroAgente.cerrar();
    }
  });

  it("rechaza nombres de base que no se pueden interpolar como identificador", async () => {
    await expect(prepararPlantilla(urlBase, 'x"; drop database crm; --')).rejects.toThrow(/inválido/);
    await expect(crearBaseDesdePlantilla(urlBase, "crm_prueba_x", 'x" ; --')).rejects.toThrow(/inválido/);
  });

  it("REQ-PLA-002: si la plantilla está ocupada por otra sesión, reintenta en lugar de fallar", {
    timeout: 30_000,
  }, async () => {
    const plantilla = plantillaPropia();
    await prepararPlantilla(urlBase, plantilla);
    // PostgreSQL espera hasta 5 s a que se vaya la otra sesión y después rechaza el CREATE DATABASE con 55006.
    const ocupante = new pg.Client({ connectionString: urlDe(plantilla) });
    await ocupante.connect();
    const liberar = setTimeout(() => void ocupante.end(), 6_000);

    const nombre = nombreDePrueba("crm_prueba_", 8);
    try {
      await crearBaseDesdePlantilla(urlBase, nombre, plantilla);
      expect(await consultar("select 1 from pg_database where datname = $1", [nombre])).toHaveLength(1);
    } finally {
      clearTimeout(liberar);
      await ocupante.end().catch(() => {});
      await consultar(`drop database if exists "${nombre}"`);
    }
  });

  it("REQ-PLA-002: 8 bases creadas en paralelo terminan sin errores, cada una con postgis_version()", async () => {
    const bases = await Promise.all(Array.from({ length: 8 }, () => crearBaseDePrueba()));
    try {
      expect(new Set(bases.map((b) => b.nombre)).size).toBe(8);
      for (const base of bases) {
        const { rows } = await base.pool.query<{ version: string }>("select postgis_version() as version");
        expect(rows[0]?.version).toMatch(/^3\./);
      }
    } finally {
      await Promise.all(bases.map((b) => b.cerrar()));
    }
  });

  it("REQ-PLA-002: crear y borrar una base desde la plantilla tarda menos de 1 s", async () => {
    await prepararPlantilla(urlBase, PLANTILLA_DE_PRUEBAS);
    // La mejor de tres: el criterio es «sin carga en la máquina», y la suite corre otros archivos en paralelo.
    const tiempos: number[] = [];
    for (let i = 0; i < 3; i++) {
      const inicio = performance.now();
      const base = await crearBaseDePrueba();
      await base.cerrar();
      tiempos.push(performance.now() - inicio);
    }

    expect(Math.min(...tiempos)).toBeLessThan(1_000);
  });
});
