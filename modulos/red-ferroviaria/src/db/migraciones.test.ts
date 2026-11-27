// La migración del esquema `red_ferroviaria` contra una base efímera real (ADR 0006), migrada con todo el monorepo
// como crm_migrador (ADR 0011): los registros no se borran ni se pisan, todo tramo tiene origen y los tramos de un
// ramal no se superponen.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesRedFerroviaria } from "./migraciones.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;

const ANEXO_I = "'anexo-i', 'belgrano', 22, 7, null, null";

function insertarTramo(
  kmDesde: number,
  kmHasta: number,
  opciones: { ramal?: string; desde?: string; hasta?: string } = {},
) {
  const { ramal = "c", desde = "2026-01-01", hasta = null } = opciones;
  return base.pool.query(
    `insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
       origen_fila, origen_acto, origen_fecha, vigente_desde, vigente_hasta)
     values ('belgrano', $1, $2, $3, ${ANEXO_I}, $4, $5) returning id`,
    [ramal, kmDesde, kmHasta, desde, hasta],
  );
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await insertarTramo(0, 100);
});

afterAll(() => base?.cerrar());

describe("esquema red_ferroviaria", () => {
  it("la API y el worker descubren las migraciones del módulo, después de las de plataforma/red", async () => {
    const fuentes = await descubrirFuentes(RAIZ);
    const esquemas = fuentes.map((f) => f.esquema);
    expect(fuentes).toContainEqual(fuenteDeMigracionesRedFerroviaria);
    expect(esquemas.indexOf("red")).toBeLessThan(esquemas.indexOf("red_ferroviaria"));
  });

  it("REQ-RED-001: la base rechaza un tramo sin origen o con un origen a medias", async () => {
    for (const origen of [
      "'anexo-i', null, null, null, null, null",
      "'anexo-i', 'urquiza', 22, 7, null, null",
      "'acto-de-afectacion', null, null, null, ' ', '2026-01-01'",
      "'acto-de-afectacion', null, null, null, 'Resolución 1/2026', '2026-02-01'",
    ]) {
      await expect(
        base.pool.query(`insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea,
             origen_pagina, origen_fila, origen_acto, origen_fecha, vigente_desde)
           values ('belgrano', 'otro', 0, 10, ${origen}, '2026-01-01')`),
      ).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("REQ-RED-001: la base rechaza dos tramos vigentes del mismo ramal que comparten km, aunque uno sea descendente", async () => {
    await expect(insertarTramo(50, 150)).rejects.toMatchObject({ code: "23P01" });
    await expect(insertarTramo(120, 99.999)).rejects.toMatchObject({ code: "23P01" });
    await expect(insertarTramo(10, 20, { desde: "2020-01-01", hasta: "2026-01-02" })).rejects.toMatchObject({
      code: "23P01",
    });
  });

  it("acepta un tramo contiguo, uno de otro ramal y uno que dejó de regir antes", async () => {
    await insertarTramo(150, 100);
    await insertarTramo(0, 100, { ramal: "f" });
    await insertarTramo(0, 100, { desde: "2020-01-01", hasta: "2026-01-01" });
    const { rows } = await base.pool.query("select count(*)::int as cantidad from red_ferroviaria.tramos");
    expect(rows[0].cantidad).toBe(4);
  });

  it("la base rechaza el DELETE y el TRUNCATE de los tramos", async () => {
    await expect(base.pool.query("delete from red_ferroviaria.tramos")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query("truncate red_ferroviaria.tramos")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
  });

  it("un tramo no se pisa: solo se le pone la baja, una vez", async () => {
    const { rows } = await insertarTramo(500, 600);
    const id = rows[0].id as string;
    await expect(
      base.pool.query("update red_ferroviaria.tramos set km_hasta = 700 where id = $1", [id]),
    ).rejects.toMatchObject({ code: "23001", message: expect.stringContaining("no se pisa") });
    await base.pool.query("update red_ferroviaria.tramos set vigente_hasta = '2027-01-01' where id = $1", [id]);
    await expect(
      base.pool.query("update red_ferroviaria.tramos set vigente_hasta = '2028-01-01' where id = $1", [id]),
    ).rejects.toMatchObject({ code: "23001", message: expect.stringContaining("ya tiene su baja") });
  });

  it("la aplicación (crm_app) lee, agrega y pone la baja, pero no puede borrar", async () => {
    const { rows } = await base.poolApp.query(`
      select has_table_privilege('red_ferroviaria.tramos', 'select') as leer,
             has_table_privilege('red_ferroviaria.tramos', 'insert') as agregar,
             has_table_privilege('red_ferroviaria.tramos', 'update') as baja,
             has_table_privilege('red_ferroviaria.tramos', 'delete') as borrar,
             has_table_privilege('red_ferroviaria.tramos', 'truncate') as vaciar`);
    expect(rows[0]).toEqual({ leer: true, agregar: true, baja: true, borrar: false, vaciar: false });
    const insertado = await base.poolApp.query(
      `insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
         origen_fila, vigente_desde) values ('belgrano', 'app', 0, 1, 'anexo-i', 'belgrano', 1, 1, '2026-01-01')
       returning id`,
    );
    expect(insertado.rows).toHaveLength(1);
  });
});
