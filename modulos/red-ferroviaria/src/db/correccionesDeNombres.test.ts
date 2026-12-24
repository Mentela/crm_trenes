// La tabla `red_ferroviaria.correcciones_de_nombres` (migración 0019, T1-379) contra una base efímera real.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const TABLA = "red_ferroviaria.correcciones_de_nombres";
const alta = (anterior: string, nombre: string, motivo = "Error de tipeo") =>
  [
    `insert into ${TABLA} (de, elemento_id, anterior, nombre, motivo, actor) values ('estacion', '1', $1, $2, $3, 'u:1')`,
    [anterior, nombre, motivo],
  ] as const;

let base: BaseDePrueba;
beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.poolApp.query(...mutable(alta("Federral", "Federal")));
});
afterAll(() => base?.cerrar());

const mutable = ([texto, valores]: ReturnType<typeof alta>): [string, string[]] => [texto, [...valores]];

describe("correcciones_de_nombres", () => {
  it("REQ-RED-004: no se borra, no se vacía y no se cambia, tampoco como dueño de la base", async () => {
    for (const orden of [`delete from ${TABLA}`, `truncate ${TABLA}`, `update ${TABLA} set anterior = 'X'`]) {
      await expect(base.poolApp.query(orden), orden).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(orden), orden).rejects.toThrow();
    }
    const { rows } = await base.pool.query(`select anterior, nombre from ${TABLA}`);
    expect(rows).toEqual([{ anterior: "Federral", nombre: "Federal" }]);
  });

  it("REQ-RED-004: pide un nombre distinto y un motivo", async () => {
    await expect(base.poolApp.query(...mutable(alta("Federal", "Federal")))).rejects.toMatchObject({ code: "23514" });
    await expect(base.poolApp.query(...mutable(alta("A", "B", " ")))).rejects.toMatchObject({ code: "23514" });
  });
});
