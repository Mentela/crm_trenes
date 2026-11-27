// La tabla de los pasivos detectados contra una base efímera real (ADR 0006): nada se borra, la empresa no cambia, la
// base exige que una clasificación lleve fundamento, que solo el «incluido» lleve pasivo vinculado y que solo el
// «preexistente no conocido» lleve el vencimiento del aviso, y la aplicación (crm_app) no puede borrar.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const DETECTADO = "pdt_00000000-0000-4000-8000-000000000001";
const columnas =
  "id, empresa_id, linea, ramal, km_inicio, km_fin, tipo, descripcion, detectado_en, conservar_hasta, registrado_por";
const valores = (id: string) =>
  `'${id}', 'concesionaria', 'belgrano', 'c3', 2, 2.3, 'basural', 'Residuos', '2027-03-15T10:00:00-03:00',
   '2087-02-28', 'usuario:u'`;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  await base.pool.query(`insert into ambiente.pasivos_detectados (${columnas}) values (${valores(DETECTADO)})`);
});

afterAll(() => base?.cerrar());

const clasificar = (set: string) =>
  base.pool.query(
    `update ambiente.pasivos_detectados
        set clasificado_por = 'usuario:u', clasificado_en = now(), ${set} where id = '${DETECTADO}'`,
  );

describe("ambiente.pasivos_detectados", () => {
  it("REQ-AMB-021: la base rechaza el DELETE y el TRUNCATE, y la aplicación ni siquiera tiene el permiso", async () => {
    await expect(base.pool.query("delete from ambiente.pasivos_detectados")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query("truncate ambiente.pasivos_detectados")).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query("delete from ambiente.pasivos_detectados")).rejects.toMatchObject({
      code: "42501",
    });
    const { rows } = await base.poolApp.query("select count(*)::int as n from ambiente.pasivos_detectados");
    expect(rows[0]?.n).toBe(1);
  });

  it("REQ-AMB-006: la empresa de un pasivo detectado no cambia nunca", async () => {
    await expect(
      base.pool.query(`update ambiente.pasivos_detectados set empresa_id = 'otra' where id = '${DETECTADO}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("la empresa de un registro") });
  });

  it("REQ-AMB-006: una clasificación sin fundamento no entra ni por fuera del código", async () => {
    await expect(clasificar("clasificacion = 'generado_por_obras_o_servicios'")).rejects.toMatchObject({
      code: "23514",
    });
    await expect(clasificar("clasificacion = 'dudoso', fundamento = 'x'")).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-AMB-006: solo un «incluido en la línea de base» lleva pasivo vinculado, y siempre lo lleva", async () => {
    await expect(
      clasificar("clasificacion = 'incluido_en_linea_de_base', fundamento = 'El mismo'"),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-AMB-007: el «preexistente no conocido» lleva el vencimiento del aviso; las otras clases, no", async () => {
    await expect(
      clasificar("clasificacion = 'preexistente_no_conocido', fundamento = 'No relevado'"),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      clasificar(
        "clasificacion = 'generado_por_obras_o_servicios', fundamento = 'Obra', aviso_vence_en = '2027-04-15T23:59:59-03:00'",
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await clasificar(
      "clasificacion = 'preexistente_no_conocido', fundamento = 'No relevado', aviso_vence_en = '2027-04-15T23:59:59-03:00'",
    );
  });

  it("REQ-AMB-006: lleva empresa, línea y ramal con índice (contrato 7.2.10.2)", async () => {
    const { rows } = await base.pool.query(
      `select indexdef from pg_indexes where schemaname = 'ambiente' and tablename = 'pasivos_detectados'`,
    );
    expect(rows.map((r) => r.indexdef)).toContainEqual(expect.stringContaining("(empresa_id, linea, ramal)"));
  });
});
