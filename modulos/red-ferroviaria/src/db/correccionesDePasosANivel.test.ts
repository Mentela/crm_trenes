// La tabla `red_ferroviaria.correcciones_de_pasos_a_nivel` (migración 0021, T1-419) contra una base efímera real.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const TABLA = "red_ferroviaria.correcciones_de_pasos_a_nivel";

let base: BaseDePrueba;
const agregar = (campo: string, anterior: string, valor: string, caso = "mal-cargado") =>
  base.poolApp.query(
    `insert into ${TABLA} (paso_a_nivel_id, campo, caso, anterior, valor, vigente_desde, cambio_id)
     values (1, $1, $2, $3, $4, '2026-01-01', 1)`,
    [campo, caso, anterior, valor],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await agregar("km", "240.500", "240.700");
});
afterAll(() => base?.cerrar());

describe("correcciones_de_pasos_a_nivel", () => {
  it("REQ-RED-033: no se borra, no se vacía y no se cambia, tampoco como dueño de la base", async () => {
    for (const orden of [`delete from ${TABLA}`, `truncate ${TABLA}`, `update ${TABLA} set valor = '1.000'`]) {
      await expect(base.poolApp.query(orden), orden).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(orden), orden).rejects.toThrow();
    }
    const { rows } = await base.pool.query(`select campo, anterior, valor from ${TABLA}`);
    expect(rows).toEqual([{ campo: "km", anterior: "240.500", valor: "240.700" }]);
  });

  it("REQ-RED-013: solo admite un valor distinto y de los que admite el paso a nivel", async () => {
    for (const [campo, anterior, valor, caso] of [
      ["km", "240.500", "240.500"],
      ["km", "240.500", "240,7"],
      ["km", "240.500", "240.7"],
      ["denominacion", "Ruta 14", " "],
      ["provincia", "AR-E", "Entre Ríos"],
      ["tipo", "vehicular", "aereo"],
      ["caracter", "publico", "privado"],
      ["ramal", "uc", "u2"],
      ["km", "240.500", "241.000", "otro"],
    ] as [string, string, string, string?][]) {
      await expect(agregar(campo, anterior, valor, caso), `${campo} ${valor}`).rejects.toMatchObject({ code: "23514" });
    }
  });
});
