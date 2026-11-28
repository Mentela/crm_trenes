// El esquema `stc` contra una base efímera real (ADR 0006): los registros no se borran, la empresa de un sistema
// conectado no cambia, un aviso emitido no se modifica, el instrumento va según el tipo de sistema y la aplicación
// (crm_app) solo tiene el DML que necesita.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesStc } from "./migraciones.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const SISTEMA = "sco_00000000-0000-4000-8000-000000000001";
const AVISO = "avl_00000000-0000-4000-8000-000000000001";

const insertarSistema = (id: string, valores: string) =>
  base.pool.query(`
    insert into stc.sistemas_conectados
      (id, empresa_id, linea, tipo, nombre, instrumento_tipo, instrumento_referencia, instrumento_vigente_desde,
       instrumento_vence_el, rige_desde, conservar_hasta, registrado_por)
    values ('${id}', ${valores}, '2027-03-01', '2087-02-28', 'usuario:u')`);

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([fuenteDeMigracionesStc]);
  await insertarSistema(
    SISTEMA,
    `'concesionaria', 'belgrano', 'stc_bcyl', 'STC de BCyL', 'licencia', 'LIC-1', '2027-01-01', '2028-01-01'`,
  );
  await base.pool.query(`
    insert into stc.avisos_de_licencia
      (id, empresa_id, linea, sistema_id, instrumento_referencia, vence_el, umbral_dias, conservar_hasta)
    values ('${AVISO}', 'concesionaria', 'belgrano', '${SISTEMA}', 'LIC-1', '2028-01-01', 90, '2087-02-28')`);
});

afterAll(() => base?.cerrar());

const TABLAS = ["sistemas_conectados", "avisos_de_licencia"];

describe("esquema stc", () => {
  it("la API y el worker descubren las migraciones del módulo", async () => {
    expect(await descubrirFuentes(raiz)).toContainEqual(fuenteDeMigracionesStc);
  });

  it.each(TABLAS)("REQ-STC-002: la base rechaza el DELETE y el TRUNCATE en stc.%s", async (tabla) => {
    await expect(base.pool.query(`delete from stc.${tabla}`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query(`truncate stc.${tabla} cascade`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
  });

  it("REQ-STC-002: la aplicación tampoco puede borrar: ni siquiera tiene el permiso", async () => {
    await expect(
      base.poolApp.query(`delete from stc.sistemas_conectados where id = '${SISTEMA}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query(`update stc.avisos_de_licencia set umbral_dias = 30`)).rejects.toMatchObject({
      code: "42501",
    });
    const { rows } = await base.poolApp.query("select count(*)::int as n from stc.sistemas_conectados");
    expect(rows[0]?.n).toBe(1);
  });

  it("cada registro lleva su fecha de conservación obligatoria (contrato 24.3.3)", async () => {
    for (const tabla of TABLAS) {
      const { rows } = await base.pool.query(
        `select is_nullable from information_schema.columns
          where table_schema = 'stc' and table_name = $1 and column_name = 'conservar_hasta'`,
        [tabla],
      );
      expect(rows).toEqual([{ is_nullable: "NO" }]);
    }
  });

  it("cada tabla tiene índice por empresa y línea (contrato 7.2.10.2)", async () => {
    const { rows } = await base.pool.query(
      `select tablename, indexdef from pg_indexes where schemaname = 'stc' and indexdef like '%(empresa_id, linea)%'`,
    );
    expect(rows.map((r) => r.tablename).sort()).toEqual(["avisos_de_licencia", "sistemas_conectados"]);
  });

  it("la empresa de un sistema conectado no cambia nunca", async () => {
    await expect(
      base.pool.query(`update stc.sistemas_conectados set empresa_id = 'otra' where id = '${SISTEMA}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("la empresa de un registro") });
    await base.pool.query(`update stc.sistemas_conectados set nombre = 'STC de BCyL (BS 38)' where id = '${SISTEMA}'`);
  });

  it("REQ-STC-002: un aviso emitido no se modifica: es la constancia", async () => {
    await expect(
      base.pool.query(`update stc.avisos_de_licencia set umbral_dias = 30 where id = '${AVISO}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
  });

  it("REQ-STC-002: un sistema real sin instrumento o un simulador con licencia no entran ni por fuera del código", async () => {
    await expect(
      insertarSistema(
        "sco_00000000-0000-4000-8000-000000000002",
        `'concesionaria', 'urquiza', 'alternativo', 'Otro', null, null, null, null`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      insertarSistema(
        "sco_00000000-0000-4000-8000-000000000003",
        `'concesionaria', 'urquiza', 'simulador', 'Simulador', 'licencia', 'L', '2027-01-01', '2028-01-01'`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      insertarSistema(
        "sco_00000000-0000-4000-8000-000000000004",
        `'concesionaria', 'urquiza', 'stc_bcyl', 'STC', 'licencia', 'L', '2028-01-01', '2028-01-01'`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-STC-002: una línea tiene un solo sistema conectado por empresa", async () => {
    await expect(
      insertarSistema(
        "sco_00000000-0000-4000-8000-000000000005",
        `'concesionaria', 'belgrano', 'simulador', 'Simulador', null, null, null, null`,
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });
});
