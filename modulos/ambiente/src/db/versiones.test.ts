// Tablas de las versiones de la línea de base contra una base efímera real (ADR 0006): lo congelado no cambia, la AC
// se expide una vez por versión, nada se borra y la aplicación (crm_app) solo tiene el DML que necesita.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const VERSION = "vlb_00000000-0000-4000-8000-000000000001";
const ACTO = "aac_00000000-0000-4000-8000-000000000001";
const AVISO = "arl_00000000-0000-4000-8000-000000000001";

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  await base.pool.query(`
    insert into ambiente.versiones_linea_base
      (id, empresa_id, linea, numero, huella, contenido, cantidad_de_puntos, cantidad_de_pasivos, cantidad_de_fotos,
       congelada_por, conservar_hasta)
    values ('${VERSION}', 'concesionaria', 'belgrano', 1, repeat('a', 64), '{"puntos":[]}', 1, 0, 1, 'usuario:u',
      '2087-02-28');
    -- La AC solo resuelve lo que se le presentó (T1-95): primero la presentación con su constancia.
    insert into ambiente.presentaciones_ac
      (id, empresa_id, objeto, linea, version_linea_base_id, numero, huella, presentada_en, medio, referencia,
       registrada_por, conservar_hasta)
    values ('pre_00000000-0000-4000-8000-000000000001', 'concesionaria', 'linea_de_base', 'belgrano', '${VERSION}', 1,
      repeat('a', 64), '2027-01-20T10:00:00-03:00', 'mesa_de_entradas', 'Nota 0/27', 'usuario:u', '2087-02-28');
    update ambiente.versiones_linea_base set estado = 'presentada', presentada_en = '2027-01-20T10:00:00-03:00'
      where id = '${VERSION}';
    insert into ambiente.actos_ac_linea_base
      (id, empresa_id, linea, version_id, resultado, fecha, referencia, registrado_por, conservar_hasta)
    values ('${ACTO}', 'concesionaria', 'belgrano', '${VERSION}', 'observada', '2027-02-01', 'Nota 1/27', 'usuario:u',
      '2087-02-28');
    insert into ambiente.avisos_reloj_linea_base (id, empresa_id, linea, estado, vence, conservar_hasta)
    values ('${AVISO}', 'concesionaria', 'belgrano', 'por_vencer', '2027-03-01T03:00:00Z', '2087-02-28');
  `);
});

afterAll(() => base?.cerrar());

const TABLAS = ["versiones_linea_base", "actos_ac_linea_base", "avisos_reloj_linea_base"];

describe("esquema de las versiones de la línea de base", () => {
  it.each(TABLAS)("REQ-AMB-021: la base rechaza el DELETE y el TRUNCATE en ambiente.%s", async (tabla) => {
    await expect(base.pool.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query(`truncate ambiente.${tabla} cascade`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
    await expect(base.poolApp.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-021: cada registro lleva empresa, línea y su fecha de conservación obligatorias", async () => {
    for (const tabla of TABLAS) {
      const { rows } = await base.pool.query(
        `select column_name, is_nullable from information_schema.columns
          where table_schema = 'ambiente' and table_name = $1
            and column_name in ('empresa_id', 'linea', 'conservar_hasta') order by column_name`,
        [tabla],
      );
      expect(rows).toEqual([
        { column_name: "conservar_hasta", is_nullable: "NO" },
        { column_name: "empresa_id", is_nullable: "NO" },
        { column_name: "linea", is_nullable: "NO" },
      ]);
    }
  });

  it("REQ-AMB-003: el contenido y la huella de una versión congelada no cambian ni por fuera del código", async () => {
    for (const cambio of ["huella = repeat('b', 64)", `contenido = '{"puntos":[1]}'`, "numero = 2"]) {
      await expect(
        base.pool.query(`update ambiente.versiones_linea_base set ${cambio} where id = '${VERSION}'`),
      ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no cambia") });
    }
    await expect(
      base.pool.query(`update ambiente.versiones_linea_base set empresa_id = 'otra' where id = '${VERSION}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-003: una versión sobre la que la AC ya se expidió no cambia de estado", async () => {
    await base.pool.query(`update ambiente.versiones_linea_base set estado = 'observada' where id = '${VERSION}'`);
    await expect(
      base.pool.query(`update ambiente.versiones_linea_base set estado = 'aprobada' where id = '${VERSION}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("ya se expidió") });
  });

  it("REQ-AMB-003: el acto de la AC es uno por versión y no se modifica", async () => {
    await expect(
      base.pool.query(`
        insert into ambiente.actos_ac_linea_base
          (id, empresa_id, linea, version_id, resultado, fecha, referencia, registrado_por, conservar_hasta)
        values ('aac_00000000-0000-4000-8000-000000000002', 'concesionaria', 'belgrano', '${VERSION}', 'aprobada',
          '2027-02-02', 'Nota 2/27', 'usuario:u', '2087-02-28')`),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      base.pool.query(`update ambiente.actos_ac_linea_base set resultado = 'aprobada' where id = '${ACTO}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(
      base.poolApp.query(`update ambiente.actos_ac_linea_base set referencia = 'x' where id = '${ACTO}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-003: el reloj deja un solo aviso por estado", async () => {
    await expect(
      base.pool.query(`
        insert into ambiente.avisos_reloj_linea_base (id, empresa_id, linea, estado, vence, conservar_hasta)
        values ('arl_00000000-0000-4000-8000-000000000002', 'concesionaria', 'belgrano', 'por_vencer',
          '2027-03-01T03:00:00Z', '2087-02-28')`),
    ).rejects.toMatchObject({ code: "23505" });
  });
});
