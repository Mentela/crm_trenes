import pg from "pg";
import { describe, expect, it } from "vitest";
import { crearBaseDePrueba } from "./pruebas.ts";

async function existeBase(nombre: string) {
  const cliente = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await cliente.connect();
  try {
    const { rowCount } = await cliente.query("select 1 from pg_database where datname = $1", [nombre]);
    return rowCount === 1;
  } finally {
    await cliente.end();
  }
}

describe("base de prueba efímera", () => {
  it("crea una base propia con PostGIS y la borra al cerrar", async () => {
    const base = await crearBaseDePrueba();
    try {
      expect(await existeBase(base.nombre)).toBe(true);
      expect(new URL(base.url).pathname).toBe(`/${base.nombre}`);
      const { rows } = await base.pool.query<{ version: string }>("select postgis_version() as version");
      expect(rows[0]?.version).toMatch(/^3\./);
    } finally {
      await base.cerrar();
    }

    expect(await existeBase(base.nombre)).toBe(false);
  });

  it("cada llamada usa una base distinta, así los archivos de test corren en paralelo sin pisarse", async () => {
    const [a, b] = await Promise.all([crearBaseDePrueba(), crearBaseDePrueba()]);
    try {
      expect(a.nombre).toMatch(/^crm_prueba_[0-9a-f]{16}$/);
      expect(new Set([a.nombre, b.nombre]).size).toBe(2);
    } finally {
      await Promise.all([a.cerrar(), b.cerrar()]);
    }
  });

  it("al cerrar espera a que se vayan las conexiones que todavía están abiertas", async () => {
    const base = await crearBaseDePrueba();
    const rezagada = new pg.Client({ connectionString: base.url });
    await rezagada.connect();

    const cierre = base.cerrar();
    setTimeout(() => void rezagada.end(), 150);
    await cierre;

    expect(await existeBase(base.nombre)).toBe(false);
  });

  // PostgreSQL espera 5 s a que se vayan las otras sesiones antes de rechazar el DROP DATABASE.
  it("si una conexión no se cierra nunca, cerrar falla en lugar de colgarse", { timeout: 15_000 }, async () => {
    const base = await crearBaseDePrueba();
    const colgada = new pg.Client({ connectionString: base.url });
    await colgada.connect();
    try {
      await expect(base.cerrar()).rejects.toMatchObject({ code: "55006" });
    } finally {
      await colgada.end();
      const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await admin.connect();
      await admin.query(`drop database if exists "${base.nombre}"`);
      await admin.end();
    }
  });

  it("sin DATABASE_URL falla con un mensaje claro", async () => {
    await expect(crearBaseDePrueba({ urlBase: "" })).rejects.toThrow(/DATABASE_URL/);
  });
});
