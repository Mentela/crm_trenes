// Las tablas de las inspecciones, los desvíos y las acciones correctivas contra una base efímera real (ADR 0006): nada se
// borra, la empresa no cambia, lo constatado no se corrige, no hay «implementada» sin evidencia ni «cerrada» sin una
// verificación eficaz (ni por fuera del código), la evidencia y las verificaciones no se modifican y el aspecto es del
// catálogo versionado.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const INSPECCION = "ins_00000000-0000-4000-8000-000000000001";
const DESVIO = "dsv_00000000-0000-4000-8000-000000000001";
const ACCION = "acc_00000000-0000-4000-8000-000000000001";
const OTRA_ACCION = "acc_00000000-0000-4000-8000-000000000002";

const inspeccion = (id: string, cambios: { aspecto?: string; resultado?: string; observaciones?: string } = {}) => `
  insert into ambiente.inspecciones_ambientales
    (id, empresa_id, linea, ramal, km, sitio, realizada_el, responsable, ambito, catalogo_version, aspecto, resultado,
     observaciones, conservar_hasta, registrado_por)
  values ('${id}', 'concesionaria', 'belgrano', 'c3', 2.5, 'traza', '2027-04-10', 'Inspección ambiental', 'obra', 1,
    '${cambios.aspecto ?? "residuos"}', '${cambios.resultado ?? "no_conforme"}',
    ${cambios.observaciones === undefined ? "'Residuos fuera del contenedor'" : cambios.observaciones},
    '2087-02-28', 'usuario:u')`;

const accion = (id: string, estado = "abierta") => `
  insert into ambiente.acciones_correctivas
    (id, empresa_id, linea, ramal, desvio_id, analisis_de_causa, descripcion, responsable, fecha_implementacion,
     estado, conservar_hasta, registrado_por)
  values ('${id}', 'concesionaria', 'belgrano', 'c3', '${DESVIO}', 'Falta de contenedores', 'Sumar contenedores',
    'Jefatura de obra', '2027-05-10', '${estado}', '2087-02-28', 'usuario:u')`;

const TABLAS = [
  "inspecciones_ambientales",
  "evidencias_inspeccion",
  "desvios_ambientales",
  "acciones_correctivas",
  "evidencias_accion_correctiva",
  "verificaciones_eficacia",
  "avisos_accion_correctiva",
];

const evidencia = (id: string, ronda: number, accionId = ACCION) => `
  insert into ambiente.evidencias_accion_correctiva
    (id, empresa_id, accion_id, ronda, orden, clave, version_archivo, huella, tipo, tamano, conservar_hasta)
  values ('${id}', 'concesionaria', '${accionId}', ${ronda}, 0, 'ambiente/x.pdf', 'v1', repeat('a', 64),
    'application/pdf', 10, '2087-02-28')`;

const verificacion = (id: string, ronda: number, resultado: string, accionId = ACCION) => `
  insert into ambiente.verificaciones_eficacia
    (id, empresa_id, accion_id, ronda, verificada_el, verificada_por, resultado, conservar_hasta)
  values ('${id}', 'concesionaria', '${accionId}', ${ronda}, '2027-05-20', 'usuario:u', '${resultado}', '2087-02-28')`;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  await base.pool.query(inspeccion(INSPECCION));
  await base.pool.query(`
    insert into ambiente.desvios_ambientales
      (id, empresa_id, linea, ramal, inspeccion_id, descripcion, detectado_el, conservar_hasta)
    values ('${DESVIO}', 'concesionaria', 'belgrano', 'c3', '${INSPECCION}', 'Residuos fuera del contenedor',
      '2027-04-10', '2087-02-28')`);
  await base.pool.query(accion(ACCION));
  // Una segunda acción con evidencia, verificación, aviso y una evidencia de la inspección: las tablas no están vacías.
  await base.pool.query(accion(OTRA_ACCION));
  await base.pool.query(evidencia("eac_00000000-0000-4000-8000-000000000009", 1, OTRA_ACCION));
  await base.pool.query(verificacion("vef_00000000-0000-4000-8000-000000000009", 1, "no_eficaz", OTRA_ACCION));
  await base.pool.query(`
    insert into ambiente.avisos_accion_correctiva
      (id, empresa_id, linea, ramal, accion_id, fecha_implementacion, conservar_hasta)
    values ('aac_00000000-0000-4000-8000-000000000001', 'concesionaria', 'belgrano', 'c3', '${OTRA_ACCION}',
      '2027-05-10', '2087-02-28')`);
  await base.pool.query(`
    insert into ambiente.evidencias_inspeccion
      (id, empresa_id, inspeccion_id, orden, clave, version_archivo, huella, tipo, tamano, conservar_hasta)
    values ('evi_00000000-0000-4000-8000-000000000001', 'concesionaria', '${INSPECCION}', 0, 'ambiente/i.jpg', 'v1',
      repeat('a', 64), 'image/jpeg', 10, '2087-02-28')`);
});

afterAll(() => base?.cerrar());

describe("tablas de las inspecciones y los desvíos", () => {
  it.each(TABLAS)("REQ-AMB-021: la base rechaza el DELETE y el TRUNCATE en ambiente.%s", async (tabla) => {
    await expect(base.pool.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query(`truncate ambiente.${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-009: cada tabla lleva empresa, línea y ramal con índice (contrato 7.2.10.2) y su fecha de conservación", async () => {
    for (const tabla of [
      "inspecciones_ambientales",
      "desvios_ambientales",
      "acciones_correctivas",
      "avisos_accion_correctiva",
    ]) {
      const { rows } = await base.pool.query(
        "select indexdef from pg_indexes where schemaname = 'ambiente' and tablename = $1",
        [tabla],
      );
      expect(rows.map((r) => r.indexdef)).toContainEqual(expect.stringContaining("(empresa_id, linea, ramal)"));
    }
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
    }
  });

  it("REQ-AMB-009: el aspecto es del catálogo versionado, que no se modifica", async () => {
    await expect(
      base.pool.query(inspeccion("ins_00000000-0000-4000-8000-000000000009", { aspecto: "olores" })),
    ).rejects.toMatchObject({ code: "23503" });
    const { rows } = await base.pool.query(
      "select codigo from ambiente.aspectos_inspeccion where catalogo_version = 1 order by codigo",
    );
    expect(rows.map((r) => r.codigo)).toEqual([
      "agua",
      "comunidad",
      "derrames",
      "emisiones",
      "fauna_y_flora",
      "higiene_y_seguridad",
      "residuos",
      "ruido",
      "suelo",
    ]);
    await expect(base.pool.query("update ambiente.aspectos_inspeccion set nombre = 'Otro'")).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("REQ-AMB-009: un «no conforme» sin hallazgo no entra, y lo constatado no se corrige", async () => {
    await expect(
      base.pool.query(inspeccion("ins_00000000-0000-4000-8000-000000000008", { observaciones: "null" })),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(`update ambiente.inspecciones_ambientales set resultado = 'conforme' where id = '${INSPECCION}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("lo constatado") });
    await expect(
      base.pool.query(`update ambiente.inspecciones_ambientales set empresa_id = 'otra' where id = '${INSPECCION}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("la empresa de un registro") });
    await base.pool.query(
      `update ambiente.inspecciones_ambientales set responsable = 'Otra área' where id = '${INSPECCION}'`,
    );
  });

  it("REQ-AMB-013: un desvío por inspección, que solo cambia de ubicación", async () => {
    await expect(
      base.pool.query(`
        insert into ambiente.desvios_ambientales
          (id, empresa_id, linea, ramal, inspeccion_id, descripcion, detectado_el, conservar_hasta)
        values ('dsv_00000000-0000-4000-8000-000000000002', 'concesionaria', 'belgrano', 'c3', '${INSPECCION}', 'X',
          '2027-04-10', '2087-02-28')`),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      base.pool.query(`update ambiente.desvios_ambientales set descripcion = 'Otra' where id = '${DESVIO}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await base.pool.query(`update ambiente.desvios_ambientales set ramal = 'c14' where id = '${DESVIO}'`);
  });

  it("REQ-AMB-013: no pasa a «implementada» sin evidencia ni a «cerrada» sin una verificación eficaz, ni por fuera del código", async () => {
    await expect(base.pool.query(accion("acc_00000000-0000-4000-8000-000000000009", "cerrada"))).rejects.toMatchObject({
      code: "23514",
    });
    const implementar = `
      update ambiente.acciones_correctivas
         set estado = 'implementada', implementada_el = '2027-05-01', implementada_por = 'usuario:u',
             implementada_en = now()
       where id = '${ACCION}'`;
    await expect(base.pool.query(implementar)).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("sin evidencia"),
    });
    await base.pool.query(evidencia("eac_00000000-0000-4000-8000-000000000001", 1));
    await base.pool.query(implementar);

    const cerrar = `update ambiente.acciones_correctivas set estado = 'cerrada', cerrada_en = now() where id = '${ACCION}'`;
    await expect(base.pool.query(cerrar)).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("verificación de eficacia"),
    });
    await base.pool.query(verificacion("vef_00000000-0000-4000-8000-000000000001", 1, "no_eficaz"));
    await expect(base.pool.query(cerrar)).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(verificacion("vef_00000000-0000-4000-8000-000000000002", 1, "eficaz")),
    ).rejects.toMatchObject({ code: "23505" });

    // Reabierta: la ronda 2 se implementa con su propia evidencia y se cierra con una verificación eficaz.
    await base.pool.query(`
      update ambiente.acciones_correctivas
         set estado = 'abierta', ronda = 2, implementada_el = null, implementada_por = null, implementada_en = null
       where id = '${ACCION}'`);
    await expect(base.pool.query(implementar)).rejects.toMatchObject({ code: "23514" });
    await base.pool.query(evidencia("eac_00000000-0000-4000-8000-000000000002", 2));
    await base.pool.query(implementar);
    await base.pool.query(verificacion("vef_00000000-0000-4000-8000-000000000003", 2, "eficaz"));
    await base.pool.query(cerrar);

    await expect(
      base.pool.query(`update ambiente.acciones_correctivas set responsable = 'Otro' where id = '${ACCION}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("cerrada") });
    await base.pool.query(`update ambiente.acciones_correctivas set ramal = 'c14' where id = '${ACCION}'`);
  });

  it("REQ-AMB-013: la evidencia y las verificaciones no se modifican", async () => {
    for (const tabla of ["evidencias_accion_correctiva", "verificaciones_eficacia"]) {
      await expect(base.pool.query(`update ambiente.${tabla} set ronda = 3`)).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("no admite UPDATE"),
      });
    }
  });
});
