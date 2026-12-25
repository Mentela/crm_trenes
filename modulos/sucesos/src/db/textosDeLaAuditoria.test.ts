// La tabla de los textos que la auditoría referencia (0033, T1-473; REQ-SUC-016; contrato 24.3.3; Ley 25.326), contra
// PostgreSQL real (ADR 0006) y como crm_app: se agrega y se lee, y nada más.
import { type Insertable, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;
const tabla = sql.table("sucesos.textos_de_la_auditoria");

type Fila = Insertable<TablasDeSucesos["sucesos.textos_de_la_auditoria"]>;

const guardar = async (cambios: Partial<Fila> = {}) => {
  const id = nuevoId("tau");
  await base.dbApp
    .insertInto("sucesos.textos_de_la_auditoria")
    .values({
      id,
      tipo: "valor_anterior",
      recurso: "sucesos.personal-del-pre/ppr_1",
      campo: "nombre",
      texto: "Ana Pérez",
      empresa_id: "emp",
      linea: "belgrano",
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

describe("textos_de_la_auditoria (0033)", () => {
  it("REQ-SUC-016: no se cambia, no se borra ni se vacía, tampoco como dueña; la conservación solo se extiende", async () => {
    const id = await guardar();
    for (const db of [base.dbApp, base.db]) {
      for (const cambio of [
        sql`update ${tabla} set texto = 'otro'`,
        sql`update ${tabla} set campo = 'legajo'`,
        sql`update ${tabla} set registrado_en = now() + interval '1 day'`,
        sql`delete from ${tabla}`,
        sql`truncate ${tabla} cascade`,
      ]) {
        await expect(cambio.execute(db)).rejects.toMatchObject({ code: "42501" });
      }
    }
    await sql`update ${tabla} set conservar_hasta = '2099-12-31'`.execute(base.dbApp);
    await expect(sql`update ${tabla} set conservar_hasta = '2090-12-31'`.execute(base.dbApp)).rejects.toMatchObject({
      code: "42501",
    });
    const { rows } = await sql`select id, texto from ${tabla}`.execute(base.dbApp);
    expect(rows).toEqual([{ id, texto: "Ana Pérez" }]);
  });

  it("REQ-SUC-016: es de un suceso que existe o de una empresa y una línea, y dice qué dato era", async () => {
    const delSuceso = { empresa_id: null, linea: null };
    await expect(guardar({ ...delSuceso, suceso_id: nuevoId("suc") })).rejects.toMatchObject({ code: "23503" });
    await expect(guardar({ suceso_id: nuevoId("suc") })).rejects.toMatchObject({ code: "23514" });
    await expect(guardar(delSuceso)).rejects.toMatchObject({ code: "23514" });
    await expect(guardar({ linea: null })).rejects.toMatchObject({ code: "23514" });
    await expect(guardar({ campo: " " })).rejects.toMatchObject({ code: "23514" });
    await expect(guardar({ recurso: "" })).rejects.toMatchObject({ code: "23514" });
    await expect(guardar({ tipo: "otro" as "acceso" })).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-SUC-016: el texto está marcado `reservado` para toda exportación (Ley 25.326), y es la única columna que lo está", async () => {
    const { rows } = await sql<{ columna: string }>`
      select a.attname as columna from pg_attribute a
      where a.attrelid = 'sucesos.textos_de_la_auditoria'::regclass
        and col_description(a.attrelid, a.attnum) ~* '^\\s*reservado\\M'`.execute(base.db);
    expect(rows).toEqual([{ columna: "texto" }]);
  });
});
