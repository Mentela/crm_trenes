// La migración 0030 (T1-422; REQ-RED-006) contra una base efímera real que ya tenía asignaciones, con `crm_app`.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FINES = "red_ferroviaria.fines_adelantados_de_responsables";

let base: BaseDePrueba;
let antes: unknown[];
const cargado = async () =>
  (
    await base.pool.query(
      "select to_jsonb(r) - 'anulada_cambio_id' as fila from red_ferroviaria.responsables r order by r.id",
    )
  ).rows;
const cambio = async (recurso: string, tipo: string, desde: string, fundamento: string | null = "Motivo") => {
  const acto = fundamento === null ? "Nota 1" : null;
  const { rows } = await base.poolApp.query(
    `insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, fundamento, autor, retroactivo)
     values ($1, $2, $3, $4, $5, $6, 'usuario:x', $7) returning id`,
    [recurso, tipo, desde, acto, acto && desde, fundamento, fundamento !== null],
  );
  return rows[0].id as string;
};
const asignar = async (desde: number, hasta: number, fin: string | null, anulada?: string) =>
  (
    await base.poolApp.query(
      `insert into red_ferroviaria.responsables (linea, ramal, km_desde, km_hasta, funcion, empresa, tipo, cambio_id,
         vigente_desde, vigente_hasta${anulada ? ", anulada_cambio_id" : ""})
       values ('urquiza', 'uc', $1, $2, 'mantenimiento', 'sofse', 'operador-de-pasajeros', 1, '2026-01-01', $3
         ${anulada ? ", $4" : ""}) returning id::text as id`,
      [desde, hasta, fin, ...(anulada ? [anulada] : [])],
    )
  ).rows[0].id as string;
const mover = (id: string, fin: string | null) =>
  base.poolApp.query("update red_ferroviaria.responsables set vigente_hasta = $2 where id = $1", [id, fin]);
const adelantar = (id: string, anterior: string, fin: string, cambioId: string) =>
  base.poolApp.query(`insert into ${FINES} (responsable_id, fin_anterior, fin, cambio_id) values ($1, $2, $3, $4)`, [
    ...[id, anterior, fin, cambioId],
  ]);
const anular = (id: string, cambioId: string | null) =>
  base.poolApp.query("update red_ferroviaria.responsables set anulada_cambio_id = $2 where id = $1", [id, cambioId]);

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = await descubrirFuentes(RAIZ);
  await base.migrar(fuentes.map((f) => (f.esquema === "red_ferroviaria" ? { ...f, hasta: "0029" } : f)));
  await cambio("ramal/uc", "responsable", "2026-01-01");
  await asignar(0, 10, null);
  await asignar(10, 20, "2026-12-31");
  antes = await cargado();
  await base.migrar(RAIZ);
});
afterAll(() => base?.cerrar());

describe("0030: el fin y la anulación de una asignación", () => {
  it("REQ-RED-006: no toca las asignaciones que ya estaban, y ninguna queda anulada", async () => {
    expect(antes).toHaveLength(2);
    expect(await cargado()).toEqual(antes);
    const { rows } = await base.pool.query(
      "select count(*)::int as n from red_ferroviaria.responsables where anulada_cambio_id is not null",
    );
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("REQ-RED-006: el fin puesto solo se adelanta, y con el que tenía y su motivo guardados", async () => {
    const id = await asignar(20, 30, "2026-12-31");
    for (const fin of ["2026-06-01", "2027-06-01", null])
      await expect(mover(id, fin)).rejects.toMatchObject({ code: "23001" });
    const bueno = await cambio("ramal/uc", "baja-de-responsable", "2026-06-01");
    const malos: [string, string, string][] = [
      ["2026-12-30", "2026-06-01", bueno],
      ["2026-12-31", "2026-06-02", bueno],
      ["2026-12-31", "2026-06-01", await cambio("ramal/uc", "baja-de-responsable", "2026-06-01", null)],
      ["2026-12-31", "2026-06-01", await cambio("ramal/otro", "baja-de-responsable", "2026-06-01")],
      ["2026-12-31", "2026-06-01", await cambio("ramal/uc", "responsable", "2026-06-01")],
      ["2026-12-31", "2027-06-01", await cambio("ramal/uc", "baja-de-responsable", "2027-06-01")],
      ["2026-12-31", "2026-01-01", await cambio("ramal/uc", "baja-de-responsable", "2026-01-01")],
    ];
    for (const datos of malos)
      await expect(adelantar(id, ...datos), datos.join()).rejects.toMatchObject({ code: "23514" });
    await adelantar(id, "2026-12-31", "2026-06-01", bueno);
    await expect(mover(id, "2026-05-01")).rejects.toMatchObject({ code: "23001" });
    await mover(id, "2026-06-01");
    await expect(mover(id, "2026-12-31")).rejects.toMatchObject({ code: "23001" });
  });

  it("REQ-RED-006: se anula una sola vez, con su motivo, y no se saca la marca ni se le cambia el fin; los km quedan libres", async () => {
    const id = await asignar(30, 40, null);
    const de = (recurso: string, tipo = "anulacion-de-responsable", fundamento: string | null = "Mal cargada") =>
      cambio(recurso, tipo, "2026-06-15", fundamento);
    const otros = [
      await de("responsable/1"),
      await de(`responsable/${id}`, "responsable"),
      await de(`responsable/${id}`, undefined, null),
    ];
    for (const otro of otros) await expect(anular(id, otro)).rejects.toMatchObject({ code: "23514" });
    const suyo = await de(`responsable/${id}`);
    await expect(asignar(30, 40, null)).rejects.toMatchObject({ code: "23P01" });
    await expect(asignar(50, 60, null, suyo)).rejects.toMatchObject({ code: "23514" });
    await anular(id, suyo);
    for (const otro of [null, suyo]) await expect(anular(id, otro)).rejects.toMatchObject({ code: "23001" });
    await expect(mover(id, "2026-06-01")).rejects.toMatchObject({ code: "23001" });
    await asignar(30, 40, null);
  });

  it("REQ-RED-006: el fin que tenía no se borra ni se pisa, ni con la dueña de la base", async () => {
    const { rows } = await base.pool.query(`select count(*)::int as n from ${FINES}`);
    expect(rows).toEqual([{ n: 1 }]);
    for (const sentencia of [`delete from ${FINES}`, `truncate ${FINES}`, `update ${FINES} set fin = fin`]) {
      await expect(base.poolApp.query(sentencia), sentencia).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(sentencia), sentencia).rejects.toMatchObject({
        code: expect.stringMatching(/^(42501|23001)$/),
      });
    }
  });
});
