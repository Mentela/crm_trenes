// La migración de los pasos a nivel (0010) contra una base efímera real (ADR 0006), migrada con todo el monorepo: la
// base es la última línea de defensa de REQ-RED-013 (una sola versión de los atributos de un PaN rige cada día, valores
// del pliego) y nada de lo que se carga se borra ni se pisa (contrato 24.3.3).
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;
let pasoId: string;

function version(desde: string, hasta: string | null, proteccion: string | null = "barrera-manual") {
  return base.pool.query(
    `insert into red_ferroviaria.atributos_de_pasos_a_nivel (paso_a_nivel_id, proteccion, zona_urbana, cambio_id,
       vigente_desde, vigente_hasta)
     values ($1, $2, true, 1, $3, $4) returning id`,
    [pasoId, proteccion, desde, hasta],
  );
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, denominacion, provincia, tipo, caracter, archivo,
       pagina, fila, texto, datos, importacion_id)
     values ('urquiza', 'uc', 245.3, 'Ruta 14', 'AR-E', 'vehicular', 'publico', 'pan.csv', 40, 1, '40;1', '{}', 1)
     returning id`,
  );
  pasoId = rows[0].id;
  await version("2026-01-01", "2026-03-01");
});

afterAll(() => base?.cerrar());

describe("pasos_a_nivel y atributos_de_pasos_a_nivel", () => {
  it("REQ-RED-013: la base rechaza dos versiones de los atributos de un PaN que rigen a la vez", async () => {
    await expect(version("2026-02-01", null)).rejects.toMatchObject({ code: "23P01" });
    await version("2026-03-01", null, "barrera-automatica");
  });

  it("REQ-RED-013: la base rechaza una protección, un tipo o una provincia que no son del pliego", async () => {
    await expect(version("2030-01-01", null, "semiautomatica")).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, tipo, provincia, archivo, pagina, fila, texto,
           datos, importacion_id)
         values ('urquiza', 'uc', 1, 'ferroviario', null, 'pan.csv', 40, 2, '', '{}', 1)`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, provincia, archivo, pagina, fila, texto, datos,
           importacion_id)
         values ('urquiza', 'uc', 1, 'Entre Ríos', 'pan.csv', 40, 3, '', '{}', 1)`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-RED-004: una fila del anexo es una sola por línea, página y fila", async () => {
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, archivo, pagina, fila, texto, datos,
           importacion_id)
         values ('urquiza', 'uc', 300, 'otro.csv', 40, 1, '', '{}', 2)`,
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-RED-013: un PaN y sus versiones no se borran ni se pisan; a una versión solo se le pone la baja, una vez", async () => {
    await expect(base.pool.query("delete from red_ferroviaria.pasos_a_nivel")).rejects.toThrow(/no admite DELETE/);
    await expect(base.pool.query("truncate red_ferroviaria.pasos_a_nivel")).rejects.toThrow(/no admite TRUNCATE/);
    await expect(base.pool.query("update red_ferroviaria.pasos_a_nivel set km = 1")).rejects.toThrow(/no se pisa/);
    await expect(base.pool.query("delete from red_ferroviaria.atributos_de_pasos_a_nivel")).rejects.toThrow(
      /no admite DELETE/,
    );
    await expect(base.pool.query("truncate red_ferroviaria.atributos_de_pasos_a_nivel")).rejects.toThrow(
      /no admite TRUNCATE/,
    );
    await expect(
      base.pool.query("update red_ferroviaria.atributos_de_pasos_a_nivel set proteccion = 'fonoluminosa'"),
    ).rejects.toThrow(/no se pisa/);
    await expect(
      base.pool.query(
        "update red_ferroviaria.atributos_de_pasos_a_nivel set vigente_hasta = '2027-01-01' where vigente_hasta is not null",
      ),
    ).rejects.toThrow(/ya tiene su baja/);
    await base.pool.query(
      "update red_ferroviaria.atributos_de_pasos_a_nivel set vigente_hasta = '2027-01-01' where vigente_hasta is null",
    );
  });
});
