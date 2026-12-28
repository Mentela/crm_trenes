// La tabla de las huellas que la auditoría compromete con sal (0036, T1-501; REQ-PLA-003; contrato 24.3.3; Ley 25.326,
// art. 4), contra PostgreSQL real (ADR 0006) y como crm_app: se agrega y se lee, y nada más.
import { type Insertable, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;
const NOMBRE = "sucesos.huellas_de_la_auditoria";
const tabla = sql.table(NOMBRE);
const HUELLAS = { "sucesos.csv": "a".repeat(64) };

const guardar = async (cambios: Partial<Insertable<TablasDeSucesos[typeof NOMBRE]>> = {}) => {
  const id = nuevoId("hau");
  await base.dbApp
    .insertInto(NOMBRE)
    .values({
      id,
      recurso: "sucesos.suceso/suc_1",
      sal: "0".repeat(64),
      huellas: JSON.stringify(HUELLAS),
      conservar_hasta: "2087-02-28",
      registrado_por: "usuario:so",
      ...cambios,
    })
    .execute();
  return id;
};

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
});

afterAll(() => base?.cerrar());

describe("huellas_de_la_auditoria (0036)", () => {
  it("REQ-PLA-003: crm_app agrega y lee, nada más; ni la dueña cambia, borra o vacía, y la conservación solo se extiende", async () => {
    const id = await guardar();
    const { rows: permisos } = await sql<{ permiso: string }>`
      select p as permiso from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
      where has_table_privilege('crm_app', ${NOMBRE}, p)`.execute(base.db);
    expect(permisos.map((p) => p.permiso)).toEqual(["SELECT", "INSERT"]);
    for (const db of [base.dbApp, base.db]) {
      for (const cambio of [
        sql`update ${tabla} set sal = ${"1".repeat(64)}`,
        sql`update ${tabla} set huellas = ${JSON.stringify({ "sucesos.csv": "b".repeat(64) })}`,
        sql`update ${tabla} set recurso = 'otro'`,
        sql`update ${tabla} set conservar_hasta = '2080-12-31'`,
        sql`delete from ${tabla}`,
        sql`truncate ${tabla}`,
      ]) {
        await expect(cambio.execute(db)).rejects.toMatchObject({ code: "42501" });
      }
    }
    await sql`update ${tabla} set conservar_hasta = '2099-12-31'`.execute(base.db);
    const { rows } = await sql`select id, sal, huellas, conservar_hasta::text from ${tabla}`.execute(base.dbApp);
    expect(rows).toEqual([{ id, sal: "0".repeat(64), huellas: HUELLAS, conservar_hasta: "2099-12-31" }]);
  });

  it("REQ-PLA-003: la sal es de 32 bytes y no se repite, y cada huella es un SHA-256", async () => {
    const repetida = "2".repeat(64);
    await guardar({ sal: repetida });
    await expect(guardar({ sal: repetida })).rejects.toMatchObject({ code: "23505" });
    const otra = { sal: "3".repeat(64) };
    for (const malo of [
      { sal: "0".repeat(62) },
      { sal: "G".repeat(64) },
      { ...otra, huellas: "{}" },
      { ...otra, huellas: "[]" },
      { ...otra, huellas: JSON.stringify({ a: "corta" }) },
      { ...otra, huellas: JSON.stringify({ a: 1 }) },
      { ...otra, huellas: JSON.stringify({ a: ["a".repeat(64)] }) },
      { ...otra, huellas: JSON.stringify({ a: [] }) },
      { ...otra, huellas: JSON.stringify({ ...HUELLAS, b: { c: "a".repeat(64) } }) },
      { ...otra, recurso: " " },
    ]) {
      await expect(guardar(malo)).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("REQ-PLA-003: la tabla entera está marcada `reservado` para toda exportación (Ley 25.326)", async () => {
    const { rows } = await sql<{ comentario: string }>`
      select obj_description(${NOMBRE}::regclass, 'pg_class') as comentario`.execute(base.db);
    expect(rows[0]?.comentario).toMatch(/^reservado\b/);
  });
});
