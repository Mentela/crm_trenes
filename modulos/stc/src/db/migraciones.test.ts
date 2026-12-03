// El esquema `stc` contra una base efímera real (ADR 0006): los registros no se borran, la empresa de un sistema
// conectado no cambia, ni el id, quién y cuándo lo registró o hasta cuándo se conserva; un aviso emitido no se
// modifica, el instrumento va según el tipo de sistema, las renovaciones son de un sistema real y siguen a su línea, y
// la aplicación (crm_app) solo tiene el DML que necesita.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesStc } from "./migraciones.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const SISTEMA = "sco_00000000-0000-4000-8000-000000000001";
const AVISO = "avl_00000000-0000-4000-8000-000000000001";
const RENOVACION = "ren_00000000-0000-4000-8000-000000000001";
const SIMULADOR = "sco_00000000-0000-4000-8000-000000000009";

const insertarRenovacion = (id: string, sistema: string, linea = "belgrano") =>
  base.pool.query(`
    insert into stc.renovaciones
      (id, empresa_id, linea, sistema_id, tipo, referencia, vigente_desde, vence_el, conservar_hasta, registrado_por)
    values ('${id}', 'concesionaria', '${linea}', '${sistema}', 'licencia', 'LIC-2', '2028-01-02', '2030-01-01',
            '2087-02-28', 'usuario:u')`);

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
  await insertarRenovacion(RENOVACION, SISTEMA);
  await base.pool.query(`
    insert into stc.sistemas_conectados
      (id, empresa_id, linea, tipo, nombre, rige_desde, conservar_hasta, registrado_por)
    values ('${SIMULADOR}', 'concesionaria', 'san-martin', 'simulador', 'Simulador', '2027-03-01', '2087-02-28', 'u')`);
});

afterAll(() => base?.cerrar());

const TABLAS = ["sistemas_conectados", "avisos_de_licencia", "renovaciones"];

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
    expect(rows[0]?.n).toBe(2);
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
    expect(rows.map((r) => r.tablename).sort()).toEqual(["avisos_de_licencia", "renovaciones", "sistemas_conectados"]);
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

  it("REQ-STC-002: una línea tiene un solo sistema conectado por empresa y fecha desde la que rige", async () => {
    await expect(
      insertarSistema(
        "sco_00000000-0000-4000-8000-000000000005",
        `'concesionaria', 'belgrano', 'simulador', 'Simulador', null, null, null, null`,
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-STC-002: un cambio de sistema con otra fecha desde la que rige convive con el actual", async () => {
    await base.pool.query(`
      insert into stc.sistemas_conectados
        (id, empresa_id, linea, tipo, nombre, rige_desde, conservar_hasta, registrado_por)
      values ('sco_00000000-0000-4000-8000-000000000007', 'concesionaria', 'belgrano', 'simulador', 'Simulador',
              '2030-01-01', '2087-02-28', 'u')`);
    const { rows } = await base.pool.query(
      "select count(*)::int as n from stc.sistemas_conectados where empresa_id = 'concesionaria' and linea = 'belgrano'",
    );
    expect(rows[0]?.n).toBe(2);
  });

  it.each([
    ["sistemas_conectados", SISTEMA, "id = 'sco_00000000-0000-4000-8000-0000000000ff'"],
    ["sistemas_conectados", SISTEMA, "registrado_por = 'usuario:otro'"],
    ["sistemas_conectados", SISTEMA, "registrado_en = now() - interval '1 day'"],
    ["sistemas_conectados", SISTEMA, "conservar_hasta = '2030-01-01'"],
    ["renovaciones", RENOVACION, "id = 'ren_00000000-0000-4000-8000-0000000000ff'"],
    ["renovaciones", RENOVACION, "registrado_por = 'usuario:otro'"],
    ["renovaciones", RENOVACION, "registrado_en = now() - interval '1 day'"],
    ["renovaciones", RENOVACION, "conservar_hasta = '2030-01-01'"],
  ])(
    "la base no deja cambiar en stc.%s (%s) lo que identifica y conserva el registro: %s",
    async (tabla, id, cambio) => {
      await expect(base.pool.query(`update stc.${tabla} set ${cambio} where id = '${id}'`)).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("no cambian"),
      });
    },
  );

  it("la aplicación sí puede corregir los datos de una renovación, y la empresa ni el sistema cambian", async () => {
    await base.poolApp.query(`update stc.renovaciones set referencia = 'LIC-2-BIS' where id = '${RENOVACION}'`);
    await expect(
      base.pool.query(`update stc.renovaciones set empresa_id = 'otra' where id = '${RENOVACION}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.pool.query(`update stc.renovaciones set sistema_id = '${SIMULADOR}' where id = '${RENOVACION}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-STC-002: una renovación es de un sistema real de la misma empresa y línea, con su vigencia", async () => {
    await expect(
      insertarRenovacion("ren_00000000-0000-4000-8000-000000000002", SIMULADOR, "san-martin"),
    ).rejects.toMatchObject({
      code: "23514",
    });
    await expect(
      insertarRenovacion("ren_00000000-0000-4000-8000-000000000003", SISTEMA, "urquiza"),
    ).rejects.toMatchObject({
      code: "23503",
    });
    await expect(
      base.pool.query(`
        insert into stc.renovaciones
          (id, empresa_id, linea, sistema_id, tipo, referencia, vigente_desde, vence_el, conservar_hasta, registrado_por)
        values ('ren_00000000-0000-4000-8000-000000000004', 'concesionaria', 'belgrano', '${SISTEMA}', 'licencia',
                'LIC-3', '2030-01-01', '2030-01-01', '2087-02-28', 'u')`),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-STC-002: un sistema con renovaciones no pasa a ser el simulador, y si cambia de línea sus renovaciones lo siguen", async () => {
    await expect(
      base.pool.query(`
        update stc.sistemas_conectados
           set tipo = 'simulador', instrumento_tipo = null, instrumento_referencia = null,
               instrumento_vigente_desde = null, instrumento_vence_el = null
         where id = '${SISTEMA}'`),
    ).rejects.toMatchObject({ code: "23514" });
    await base.poolApp.query(`update stc.sistemas_conectados set linea = 'urquiza' where id = '${SISTEMA}'`);
    const { rows } = await base.pool.query(`select linea from stc.renovaciones where id = '${RENOVACION}'`);
    expect(rows).toEqual([{ linea: "urquiza" }]);
  });
});
