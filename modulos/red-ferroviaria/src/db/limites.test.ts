// La migración 0004 contra una base efímera real (ADR 0006): la base es la última línea de defensa de los límites de
// la concesión (ningún tramo los cruza, también entre dos altas en paralelo) y de la jurisdicción (una sola provincia
// por km), y sus registros no se borran ni se pisan.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;

const insertarTramo = (ramal: string, kmDesde: number, kmHasta: number, desde = "2026-01-01") =>
  base.pool.query(
    `insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
       origen_fila, vigente_desde) values ('urquiza', $1, $2, $3, 'anexo-i', 'urquiza', 22, 1, $4) returning id`,
    [ramal, kmDesde, kmHasta, desde],
  );

const insertarLimite = (ramal: string, km: number, opciones: { tipo?: string; fuente?: string; desde?: string } = {}) =>
  base.pool.query(
    `insert into red_ferroviaria.limites (linea, ramal, km, tipo, fuente, vigente_desde)
     values ('urquiza', $1, $2, $3, $4, $5) returning id`,
    [
      ramal,
      km,
      opciones.tipo ?? "fin-de-concesion",
      opciones.fuente ?? "PBCP Urquiza anexo 1, p. 22",
      opciones.desde ?? "2026-01-01",
    ],
  );

const insertarJurisdiccion = (ramal: string, kmDesde: number, kmHasta: number, provincia = "AR-N") =>
  base.pool.query(
    `insert into red_ferroviaria.jurisdicciones (linea, ramal, km_desde, km_hasta, provincia, fuente, vigente_desde)
     values ('urquiza', $1, $2, $3, $4, 'PBCP Urquiza anexo 1', '2026-01-01') returning id`,
    [ramal, kmDesde, kmHasta, provincia],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
});

afterAll(() => base?.cerrar());

describe("límites de la concesión en la base", () => {
  it("REQ-RED-007: rechaza un límite sin fuente o con un tipo desconocido", async () => {
    await expect(insertarLimite("u1", 10, { fuente: " " })).rejects.toMatchObject({ code: "23514" });
    await expect(insertarLimite("u1", 10, { tipo: "otro" })).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-RED-007: rechaza un límite dentro de un tramo vigente y un tramo que cruza un límite; terminar en él vale", async () => {
    await insertarTramo("u2", 500, 582.4);
    await expect(insertarLimite("u2", 550)).rejects.toMatchObject({
      code: "23514",
      constraint: "tramo_cruza_limite",
    });
    await insertarLimite("u2", 582.4);
    await expect(insertarTramo("u2", 598.199, 582)).rejects.toMatchObject({
      code: "23514",
      constraint: "tramo_cruza_limite",
    });
    await insertarTramo("u2", 582.4, 598.199);
  });

  it("REQ-RED-007: dos altas en paralelo (un tramo y un límite que se cruzan) no pasan las dos", async () => {
    const tramo = base.pool.connect();
    const limite = base.pool.connect();
    const [a, b] = await Promise.all([tramo, limite]);
    try {
      await a.query("begin");
      await b.query("begin");
      await a.query(
        `insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea,
           origen_pagina, origen_fila, vigente_desde) values ('urquiza', 'u3', 0, 100, 'anexo-i', 'urquiza', 1, 1,
           '2026-01-01')`,
      );
      const segundo = b.query(
        `insert into red_ferroviaria.limites (linea, ramal, km, tipo, fuente, vigente_desde)
         values ('urquiza', 'u3', 50, 'frontera', 'circular 5, C62', '2026-01-01')`,
      );
      // El rechazo puede llegar mientras se espera el commit, antes de que `expect(...).rejects` lo tome: sin un
      // manejador ya enganchado, Vitest lo cuenta como error no manejado. La aserción de abajo no cambia.
      segundo.catch(() => undefined);
      await new Promise((r) => setTimeout(r, 100));
      await a.query("commit");
      await expect(segundo).rejects.toMatchObject({ constraint: "tramo_cruza_limite" });
      await b.query("rollback");
    } finally {
      a.release();
      b.release();
    }
  });

  it("un límite no se borra ni se pisa: solo se le pone la baja, una vez", async () => {
    const { rows } = await insertarLimite("u4", 10);
    const id = rows[0].id as string;
    await expect(base.pool.query("delete from red_ferroviaria.limites")).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query("truncate red_ferroviaria.limites")).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.pool.query("update red_ferroviaria.limites set km = 11 where id = $1", [id]),
    ).rejects.toMatchObject({ code: "23001" });
    await base.pool.query("update red_ferroviaria.limites set vigente_hasta = '2027-01-01' where id = $1", [id]);
  });
});

describe("jurisdicción en la base", () => {
  it("REQ-RED-020: rechaza dos provincias para el mismo km a la vez, también con progresivas descendentes", async () => {
    await insertarJurisdiccion("u5", 0, 100, "AR-E");
    await expect(insertarJurisdiccion("u5", 150, 99, "AR-W")).rejects.toMatchObject({ code: "23P01" });
    await insertarJurisdiccion("u5", 150, 100, "AR-W");
  });

  it("REQ-RED-020: rechaza una provincia que no es un código ISO 3166-2:AR", async () => {
    await expect(insertarJurisdiccion("u6", 0, 1, "Misiones")).rejects.toMatchObject({ code: "23514" });
  });

  it("la aplicación (crm_app) lee, agrega y pone la baja de límites y jurisdicciones, pero no puede borrar", async () => {
    for (const tabla of ["limites", "jurisdicciones"]) {
      const { rows } = await base.poolApp.query(
        `select has_table_privilege($1, 'select') as leer, has_table_privilege($1, 'insert') as agregar,
                has_table_privilege($1, 'update') as baja, has_table_privilege($1, 'delete') as borrar`,
        [`red_ferroviaria.${tabla}`],
      );
      expect(rows[0]).toEqual({ leer: true, agregar: true, baja: true, borrar: false });
    }
    await expect(base.poolApp.query("delete from red_ferroviaria.jurisdicciones")).rejects.toMatchObject({
      code: "42501",
    });
  });
});
