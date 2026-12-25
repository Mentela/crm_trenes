// La tabla `red_ferroviaria.correcciones_de_condiciones_legales` (migración 0024, T1-446) contra una base efímera real.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const TABLA = "red_ferroviaria.correcciones_de_condiciones_legales";
type Condicion = [condicion: string | null, antecedente: string | null];

let base: BaseDePrueba;
const agregar = (anterior: Condicion, nueva: Condicion, caso = "mal-cargado") =>
  base.poolApp.query(
    `insert into ${TABLA} (paso_a_nivel_id, caso, condicion_anterior, antecedente_anterior, condicion, antecedente,
       vigente_desde, cambio_id)
     values (1, $1, $2, $3, $4, $5, '2026-01-01', 1)`,
    [caso, ...anterior, ...nueva],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await agregar(["no-autorizado", null], [null, null]);
});
afterAll(() => base?.cerrar());

describe("correcciones_de_condiciones_legales", () => {
  it("REQ-RED-033: no se borra, no se vacía y no se cambia, tampoco como dueño de la base", async () => {
    for (const orden of [`delete from ${TABLA}`, `truncate ${TABLA}`, `update ${TABLA} set condicion = 'autorizado'`]) {
      await expect(base.poolApp.query(orden), orden).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(orden), orden).rejects.toThrow();
    }
    const { rows } = await base.pool.query(`select condicion_anterior, condicion from ${TABLA}`);
    expect(rows).toEqual([{ condicion_anterior: "no-autorizado", condicion: null }]);
  });

  it("REQ-RED-014: solo admite otra condición, con antecedente si está autorizado, y «sin dato» solo si estaba mal cargado", async () => {
    const noAutorizado: Condicion = ["no-autorizado", null];
    for (const [nueva, caso] of [
      [noAutorizado],
      [["autorizado", null]],
      [["autorizado", " "]],
      [["irregular", null]],
      [[null, "Res. 7/1981"]],
      [[null, null], "cambio"],
      [["autorizado", "Res. 7/1981"], "otro"],
    ] as [Condicion, string?][]) {
      await expect(agregar(noAutorizado, nueva, caso), `${nueva} ${caso}`).rejects.toMatchObject({ code: "23514" });
    }
    await agregar(["autorizado", "Res. 7/1981"], ["autorizado", "Res. 8/1981"]);
  });
});
