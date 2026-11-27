// Las tablas de la remediación de los pasivos a cargo del concesionario contra una base efímera real (ADR 0006): nada se
// borra, la empresa no cambia, no hay «remediada» sin los datos del cierre, lo remediado y su evidencia no se modifican
// (solo sigue la ubicación del pasivo), un plan por pasivo y un aviso por fecha comprometida.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const DETECTADO = "pdt_00000000-0000-4000-8000-000000000001";
const OTRO_DETECTADO = "pdt_00000000-0000-4000-8000-000000000002";
const REMEDIACION = "rem_00000000-0000-4000-8000-000000000001";
const EVIDENCIA = "evr_00000000-0000-4000-8000-000000000001";

const detectado = (id: string) => `
  insert into ambiente.pasivos_detectados
    (id, empresa_id, linea, ramal, km_inicio, km_fin, tipo, descripcion, detectado_en, clasificacion, fundamento,
     clasificado_por, clasificado_en, conservar_hasta, registrado_por)
  values ('${id}', 'concesionaria', 'belgrano', 'c3', 2, 2.3, 'basural', 'Residuos', '2027-03-15T10:00:00-03:00',
    'generado_por_obras_o_servicios', 'Obra', 'usuario:u', now(), '2087-02-28', 'usuario:u')`;

const aviso = (id: string) => `
  insert into ambiente.avisos_remediacion
    (id, empresa_id, linea, ramal, remediacion_id, fecha_comprometida, conservar_hasta)
  values ('${id}', 'concesionaria', 'belgrano', 'c3', '${REMEDIACION}', '2027-06-30', '2087-02-28')`;

const remediacion = (id: string, pasivo: string) => `
  insert into ambiente.remediaciones_pasivos
    (id, empresa_id, linea, ramal, pasivo_detectado_id, responsable, acciones, fecha_comprometida, conservar_hasta,
     registrado_por)
  values ('${id}', 'concesionaria', 'belgrano', 'c3', '${pasivo}', 'Área ambiental', 'Retiro', '2027-06-30',
    '2087-02-28', 'usuario:u')`;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  await base.pool.query(detectado(DETECTADO));
  await base.pool.query(detectado(OTRO_DETECTADO));
  await base.pool.query(remediacion(REMEDIACION, DETECTADO));
  await base.pool.query(`
    insert into ambiente.evidencias_remediacion
      (id, empresa_id, remediacion_id, orden, clase, clave, version_archivo, huella, tipo, tamano, tomada_en, lat, lon,
       origen_fecha, origen_posicion, conservar_hasta)
    values ('${EVIDENCIA}', 'concesionaria', '${REMEDIACION}', 0, 'foto', 'ambiente/x.jpg', 'v1', repeat('a', 64),
      'image/jpeg', 10, '2027-05-08T10:00:00-03:00', -26.75, -65.2, 'archivo', 'archivo', '2087-02-28')`);
  await base.pool.query(aviso("arm_00000000-0000-4000-8000-000000000001"));
});

afterAll(() => base?.cerrar());

const TABLAS = ["remediaciones_pasivos", "evidencias_remediacion", "avisos_remediacion"];

describe("tablas de la remediación", () => {
  it.each(TABLAS)("REQ-AMB-021: la base rechaza el DELETE y el TRUNCATE en ambiente.%s", async (tabla) => {
    await expect(base.pool.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query(`truncate ambiente.${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-008: lleva empresa, línea y ramal con índice (contrato 7.2.10.2) y su fecha de conservación", async () => {
    for (const tabla of ["remediaciones_pasivos", "avisos_remediacion"]) {
      const { rows } = await base.pool.query(
        "select indexdef from pg_indexes where schemaname = 'ambiente' and tablename = $1",
        [tabla],
      );
      expect(rows.map((r) => r.indexdef)).toContainEqual(expect.stringContaining("(empresa_id, linea, ramal)"));
    }
    for (const tabla of TABLAS) {
      const { rows } = await base.pool.query(
        `select is_nullable from information_schema.columns
          where table_schema = 'ambiente' and table_name = $1 and column_name = 'conservar_hasta'`,
        [tabla],
      );
      expect(rows).toEqual([{ is_nullable: "NO" }]);
    }
  });

  it("REQ-AMB-008: la empresa de un plan no cambia nunca", async () => {
    await expect(
      base.pool.query(`update ambiente.remediaciones_pasivos set empresa_id = 'otra' where id = '${REMEDIACION}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("la empresa de un registro") });
  });

  it("REQ-AMB-008: un plan por pasivo detectado", async () => {
    await expect(
      base.pool.query(remediacion("rem_00000000-0000-4000-8000-000000000009", DETECTADO)),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-AMB-008: «remediada» sin los datos del cierre no entra ni por fuera del código", async () => {
    await expect(
      base.pool.query(`update ambiente.remediaciones_pasivos set estado = 'remediada' where id = '${REMEDIACION}'`),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-AMB-008: la evidencia del cierre no se modifica, y una foto lleva su captura", async () => {
    await expect(
      base.pool.query(`update ambiente.evidencias_remediacion set huella = repeat('b', 64) where id = '${EVIDENCIA}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(
      base.pool.query(`
        insert into ambiente.evidencias_remediacion
          (id, empresa_id, remediacion_id, orden, clase, clave, version_archivo, huella, tipo, tamano, conservar_hasta)
        values ('evr_00000000-0000-4000-8000-000000000002', 'concesionaria', '${REMEDIACION}', 1, 'foto', 'a/y.jpg',
          'v1', repeat('a', 64), 'image/jpeg', 10, '2087-02-28')`),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-AMB-008: lo remediado no se modifica; solo sigue la ubicación de su pasivo", async () => {
    await base.pool.query(remediacion("rem_00000000-0000-4000-8000-000000000002", OTRO_DETECTADO));
    const id = "rem_00000000-0000-4000-8000-000000000002";
    await base.pool.query(`
      update ambiente.remediaciones_pasivos
         set estado = 'remediada', remediado_el = '2027-05-08', cerrado_por = 'usuario:u', cerrado_en = now()
       where id = '${id}'`);
    await expect(
      base.pool.query(`update ambiente.remediaciones_pasivos set responsable = 'Otra' where id = '${id}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("remediado") });
    await expect(
      base.pool.query(`update ambiente.remediaciones_pasivos set estado = 'en_curso' where id = '${id}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await base.pool.query(
      `update ambiente.remediaciones_pasivos set ramal = 'c14', version = version + 1 where id = '${id}'`,
    );
  });

  it("REQ-AMB-008: un aviso por plan y fecha comprometida, inalterable", async () => {
    await expect(base.pool.query(aviso("arm_00000000-0000-4000-8000-000000000002"))).rejects.toMatchObject({
      code: "23505",
    });
    await expect(base.pool.query("update ambiente.avisos_remediacion set ramal = 'c14'")).rejects.toMatchObject({
      code: "42501",
    });
  });
});
