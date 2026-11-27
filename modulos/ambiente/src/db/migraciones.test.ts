// El esquema `ambiente` contra una base efímera real (ADR 0006): los antecedentes no se borran, la empresa de un
// registro no cambia, las fotos no se modifican y la aplicación (crm_app) solo tiene el DML que necesita.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesAmbiente } from "./migraciones.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const PUNTO = "pto_00000000-0000-4000-8000-000000000001";
const PASIVO = "pas_00000000-0000-4000-8000-000000000001";
const FOTO = "fot_00000000-0000-4000-8000-000000000001";

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  await base.pool.query(`
    insert into ambiente.puntos_linea_base
      (id, empresa_id, linea, ramal, km, descripcion, relevado_el, conservar_hasta, registrado_por)
    values ('${PUNTO}', 'concesionaria', 'belgrano', 'c3', 12.5, 'Basural', '2027-01-10', '2087-02-28', 'usuario:u');
    insert into ambiente.pasivos_linea_base
      (id, empresa_id, linea, ramal, km_inicio, km_fin, tipo, extension_estimada_m, relevado_el, conservar_hasta,
       registrado_por)
    values ('${PASIVO}', 'concesionaria', 'belgrano', 'c3', 1, 2, 'basural', 1000, '2027-01-10', '2087-02-28',
      'usuario:u');
    insert into ambiente.fotos_linea_base
      (id, empresa_id, punto_id, clave, version_archivo, huella, tipo, tamano, tomada_en, lat, lon, origen_fecha,
       origen_posicion, conservar_hasta)
    values ('${FOTO}', 'concesionaria', '${PUNTO}', 'ambiente/x/foto.jpg', 'v1', repeat('a', 64), 'image/jpeg', 10,
      '2027-01-10T10:00:00-03:00', -26.8, -65.2, 'archivo', 'archivo', '2087-02-28');
  `);
});

afterAll(() => base?.cerrar());

const TABLAS = ["puntos_linea_base", "pasivos_linea_base", "fotos_linea_base"];

describe("esquema ambiente", () => {
  it("la API y el worker descubren las migraciones del módulo, después de las de red", async () => {
    const fuentes = await descubrirFuentes(raiz);
    expect(fuentes).toContainEqual(fuenteDeMigracionesAmbiente);
    const esquemas = fuentes.map((f) => f.esquema);
    expect(esquemas.indexOf("red")).toBeLessThan(esquemas.indexOf("ambiente"));
  });

  it.each(TABLAS)("REQ-AMB-021: la base rechaza el DELETE y el TRUNCATE en ambiente.%s", async (tabla) => {
    await expect(base.pool.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query(`truncate ambiente.${tabla} cascade`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
  });

  it("REQ-AMB-021: la aplicación tampoco puede borrar: ni siquiera tiene el permiso", async () => {
    await expect(
      base.poolApp.query(`delete from ambiente.puntos_linea_base where id = '${PUNTO}'`),
    ).rejects.toMatchObject({ code: "42501" });
    const { rows } = await base.poolApp.query("select count(*)::int as n from ambiente.puntos_linea_base");
    expect(rows[0]?.n).toBe(1);
  });

  it("REQ-AMB-021: cada registro lleva su fecha de conservación obligatoria", async () => {
    for (const tabla of TABLAS) {
      const { rows } = await base.pool.query(
        `select is_nullable from information_schema.columns
          where table_schema = 'ambiente' and table_name = $1 and column_name = 'conservar_hasta'`,
        [tabla],
      );
      expect(rows).toEqual([{ is_nullable: "NO" }]);
    }
  });

  it("la empresa de un punto o un pasivo no cambia nunca", async () => {
    for (const [tabla, id] of [
      ["puntos_linea_base", PUNTO],
      ["pasivos_linea_base", PASIVO],
    ]) {
      await expect(
        base.pool.query(`update ambiente.${tabla} set empresa_id = 'otra' where id = '${id}'`),
      ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("la empresa de un registro") });
    }
    await base.pool.query(`update ambiente.puntos_linea_base set descripcion = 'Basural grande' where id = '${PUNTO}'`);
  });

  it("REQ-AMB-001: una foto guardada no se modifica: es evidencia", async () => {
    await expect(
      base.pool.query(`update ambiente.fotos_linea_base set huella = repeat('b', 64) where id = '${FOTO}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(
      base.poolApp.query(`update ambiente.fotos_linea_base set tamano = 11 where id = '${FOTO}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-002: un pasivo «otro» sin descripción no entra ni por fuera del código", async () => {
    await expect(
      base.pool.query(`
        insert into ambiente.pasivos_linea_base
          (id, empresa_id, linea, ramal, km_inicio, km_fin, tipo, extension_estimada_m, relevado_el, conservar_hasta,
           registrado_por)
        values ('pas_00000000-0000-4000-8000-000000000002', 'concesionaria', 'belgrano', 'c3', 1, 2, 'otro', 5,
          '2027-01-10', '2087-02-28', 'usuario:u')`),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("una foto es de un punto o de un pasivo, nunca de los dos ni de ninguno", async () => {
    await expect(
      base.pool.query(`
        insert into ambiente.fotos_linea_base
          (id, empresa_id, punto_id, pasivo_id, clave, version_archivo, huella, tipo, tamano, tomada_en, lat, lon,
           origen_fecha, origen_posicion, conservar_hasta)
        values ('fot_00000000-0000-4000-8000-000000000002', 'concesionaria', '${PUNTO}', '${PASIVO}', 'ambiente/y.jpg',
          'v1', repeat('a', 64), 'image/jpeg', 10, now(), -26.8, -65.2, 'archivo', 'archivo', '2087-02-28')`),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
