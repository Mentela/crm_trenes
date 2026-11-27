// Tablas de los documentos ambientales con vencimiento contra una base efímera real (ADR 0006): nada se borra, la
// empresa no cambia, el archivo de respaldo tampoco, una versión del SGAS no se corrige y la aplicación (crm_app) solo
// tiene el DML que necesita.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const SGAS = "sga_00000000-0000-4000-8000-000000000001";
const LICENCIA = "lic_00000000-0000-4000-8000-000000000001";
const LEGAJO = "leg_00000000-0000-4000-8000-000000000001";
const DOCUMENTO = "dlg_00000000-0000-4000-8000-000000000001";
const ASIGNACION = "asg_00000000-0000-4000-8000-000000000001";
const AVISO = "avd_00000000-0000-4000-8000-000000000001";
const AVISO_SGAS = "ars_00000000-0000-4000-8000-000000000001";

const archivo = `'ambiente/documentos/x.pdf', 'v1', repeat('a', 64), 'application/pdf', 10`;
const columnasDeArchivo = "documento_clave, documento_version, documento_huella, documento_tipo, documento_tamano";

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  await base.pool.query(`
    insert into ambiente.versiones_sgas
      (id, empresa_id, numero, vigente_desde, responsable, normas_de_referencia, ${columnasDeArchivo}, registrada_por,
       conservar_hasta)
    values ('${SGAS}', 'concesionaria', 1, '2027-01-15', 'Ana', array['Ley 25.675'], ${archivo}, 'usuario:u',
      '2087-02-28');
    insert into ambiente.licencias
      (id, empresa_id, linea, ramal, alcance, objeto, objeto_clave, autoridad, numero, emitida_el, vence_el, aviso_dias_antes,
       ${columnasDeArchivo}, registrada_por, conservar_hasta)
    values ('${LICENCIA}', 'concesionaria', 'belgrano', 'c3', 'obra', 'Renovación', 'renovación', 'SAyDS', 'DIA-1', '2027-01-01',
      '2028-01-01', 30, ${archivo}, 'usuario:u', '2087-02-28');
    insert into ambiente.legajos_ambientales
      (id, empresa_id, linea, ramal, razon_social, cuit, tipo, registrado_por, conservar_hasta)
    values ('${LEGAJO}', 'concesionaria', 'belgrano', null, 'Vía Norte SA', '30712345671', 'contratista', 'usuario:u',
      '2087-02-28');
    insert into ambiente.documentos_legajo
      (id, empresa_id, legajo_id, tipo, descripcion, vence_el, aviso_dias_antes, ${columnasDeArchivo}, registrado_por,
       conservar_hasta)
    values ('${DOCUMENTO}', 'concesionaria', '${LEGAJO}', 'seguro', 'Póliza 1', '2027-12-31', 30, ${archivo},
      'usuario:u', '2087-02-28');
    insert into ambiente.asignaciones_legajo
      (id, empresa_id, legajo_id, destino, objeto, linea, ramal, habilitado, faltantes, vencidos, asignado_por,
       conservar_hasta)
    values ('${ASIGNACION}', 'concesionaria', '${LEGAJO}', 'obra', 'Puente km 3', 'belgrano', 'c3', false,
      array['permiso'], array[]::text[], 'usuario:u', '2087-02-28');
    insert into ambiente.avisos_vencimiento
      (id, empresa_id, linea, ramal, clase, documento_id, estado, vence_el, conservar_hasta)
    values ('${AVISO}', 'concesionaria', 'belgrano', 'c3', 'licencia', '${LICENCIA}', 'por_vencer', '2028-01-01',
      '2087-02-28');
    insert into ambiente.avisos_reloj_sgas (id, empresa_id, estado, vence, conservar_hasta)
    values ('${AVISO_SGAS}', 'concesionaria', 'por_vencer', '2027-03-01T03:00:00Z', '2087-02-28');
  `);
});

afterAll(() => base?.cerrar());

const TABLAS = [
  "versiones_sgas",
  "licencias",
  "legajos_ambientales",
  "documentos_legajo",
  "asignaciones_legajo",
  "avisos_vencimiento",
  "avisos_reloj_sgas",
];

describe("esquema de los documentos con vencimiento", () => {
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

  it("REQ-AMB-021: cada registro lleva empresa y fecha de conservación obligatorias, con índice por alcance", async () => {
    for (const tabla of TABLAS) {
      const { rows } = await base.pool.query(
        `select column_name, is_nullable from information_schema.columns
          where table_schema = 'ambiente' and table_name = $1 and column_name in ('empresa_id', 'conservar_hasta')
          order by column_name`,
        [tabla],
      );
      expect(rows).toEqual([
        { column_name: "conservar_hasta", is_nullable: "NO" },
        { column_name: "empresa_id", is_nullable: "NO" },
      ]);
      const indices = await base.pool.query(
        `select indexdef from pg_indexes where schemaname = 'ambiente' and tablename = $1`,
        [tabla],
      );
      expect(indices.rows.some((r: { indexdef: string }) => r.indexdef.includes("empresa_id"))).toBe(true);
    }
  });

  it("la empresa de una versión del SGAS, una licencia o un legajo no cambia nunca", async () => {
    for (const [tabla, id] of [
      ["versiones_sgas", SGAS],
      ["licencias", LICENCIA],
      ["legajos_ambientales", LEGAJO],
    ]) {
      await expect(
        base.pool.query(`update ambiente.${tabla} set empresa_id = 'otra' where id = '${id}'`),
      ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("la empresa de un registro") });
    }
  });

  it("REQ-AMB-004: una versión del SGAS no se corrige; solo se presenta, una vez", async () => {
    await expect(
      base.pool.query(`update ambiente.versiones_sgas set responsable = 'Otro' where id = '${SGAS}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("una versión del SGAS no cambia") });
    await expect(
      base.pool.query(`update ambiente.versiones_sgas set documento_huella = repeat('b', 64) where id = '${SGAS}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("el documento de respaldo") });
    await base.poolApp.query(`update ambiente.versiones_sgas set presentada_en = now() where id = '${SGAS}'`);
    await expect(
      base.pool.query(`update ambiente.versiones_sgas set presentada_en = null where id = '${SGAS}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-005: el documento de una licencia no cambia y el ramal va según el alcance", async () => {
    await expect(
      base.pool.query(`update ambiente.licencias set documento_version = 'v2' where id = '${LICENCIA}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await base.poolApp.query(`update ambiente.licencias set autoridad = 'SAyDS Nación' where id = '${LICENCIA}'`);
    await expect(
      base.pool.query(`update ambiente.licencias set alcance = 'linea' where id = '${LICENCIA}'`),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(`update ambiente.licencias set vence_el = '2026-01-01' where id = '${LICENCIA}'`),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-AMB-014: un legajo por CUIT en cada empresa; documentos y asignaciones no se modifican", async () => {
    await expect(
      base.pool.query(`
        insert into ambiente.legajos_ambientales
          (id, empresa_id, razon_social, cuit, tipo, registrado_por, conservar_hasta)
        values ('leg_00000000-0000-4000-8000-000000000002', 'concesionaria', 'Otra', '30712345671', 'proveedor',
          'usuario:u', '2087-02-28')`),
    ).rejects.toMatchObject({ code: "23505" });
    for (const [tabla, id] of [
      ["documentos_legajo", DOCUMENTO],
      ["asignaciones_legajo", ASIGNACION],
      ["avisos_vencimiento", AVISO],
      ["avisos_reloj_sgas", AVISO_SGAS],
    ]) {
      await expect(
        base.pool.query(`update ambiente.${tabla} set empresa_id = empresa_id where id = '${id}'`),
      ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
      await expect(
        base.poolApp.query(`update ambiente.${tabla} set empresa_id = empresa_id where id = '${id}'`),
      ).rejects.toMatchObject({ code: "42501" });
    }
  });
});
