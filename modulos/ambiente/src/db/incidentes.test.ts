// Las tablas de los incidentes ambientales contra una base efímera real (ADR 0006): nada se borra, la empresa no
// cambia, un incidente por suceso, lo que vino del suceso no cambia, los orígenes solo crecen, y no hay «cerrado» sin la
// evaluación, sin la evidencia de las medidas o el fundamento, ni (con derrame) sin el aviso a Seguridad del Trabajo, ni
// siquiera por fuera del código.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

const TABLAS = [
  "incidentes_ambientales",
  "medidas_contencion",
  "evidencias_medida_contencion",
  "avisos_seguridad_trabajo",
];

async function incidente(origenes = "{incendio}") {
  const id = `iam_${uuid()}`;
  await base.pool.query(`
    insert into ambiente.incidentes_ambientales
      (id, empresa_id, linea, ramal, km, suceso_id, suceso_numero, hora_suceso, origenes, suceso_actualizado_en,
       conservar_hasta)
    values ('${id}', 'concesionaria', 'belgrano', 'c3', 2.5, 'suc_${id}', 'BEL-2027-0001', '2027-04-10T10:00:00-03:00',
      '${origenes}', now(), '2087-02-28')`);
  return id;
}

const evaluar = (id: string) =>
  base.pool.query(`
    update ambiente.incidentes_ambientales
       set impacto_magnitud = 'media', impacto_componentes = '{suelo}', impacto_descripcion = 'Suelo afectado',
           evaluado_por = 'usuario:u', evaluado_en = now()
     where id = '${id}'`);

async function medida(incidenteId: string, conEvidencia = true) {
  const id = `mco_${uuid()}`;
  await base.pool.query(`
    insert into ambiente.medidas_contencion
      (id, empresa_id, incidente_id, descripcion, responsable, aplicada_el, registrada_por, conservar_hasta)
    values ('${id}', 'concesionaria', '${incidenteId}', 'Barrera absorbente', 'Cuadrilla', '2027-04-10', 'usuario:u',
      '2087-02-28')`);
  if (conEvidencia) {
    await base.pool.query(`
      insert into ambiente.evidencias_medida_contencion
        (id, empresa_id, medida_id, orden, clave, version_archivo, huella, tipo, tamano, conservar_hasta)
      values ('emc_${uuid()}', 'concesionaria', '${id}', 0, 'ambiente/m.jpg', 'v1', repeat('a', 64), 'image/jpeg', 10,
        '2087-02-28')`);
  }
  return id;
}

const aviso = (incidenteId: string) =>
  base.pool.query(`
    insert into ambiente.avisos_seguridad_trabajo
      (id, empresa_id, incidente_id, avisado_en, destinatario, medio, constancia, registrado_por, conservar_hasta)
    values ('ast_${uuid()}', 'concesionaria', '${incidenteId}', '2027-04-10T10:20:00-03:00', 'Guardia', 'telefono',
      'Acta 12/2027', 'usuario:u', '2087-02-28')`);

const cerrar = (id: string, fundamento: string | null = null) =>
  base.pool.query(
    `update ambiente.incidentes_ambientales
        set estado = 'cerrado', cerrado_por = 'usuario:u', cerrado_en = now(), fundamento_cierre = $2
      where id = $1`,
    [id, fundamento],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  // Un incidente con medida, evidencia y aviso: ninguna tabla queda vacía.
  const id = await incidente("{derrame}");
  await medida(id);
  await aviso(id);
});

afterAll(() => base?.cerrar());

describe("tablas de los incidentes ambientales", () => {
  it.each(TABLAS)("REQ-AMB-021: la base rechaza el DELETE y el TRUNCATE en ambiente.%s", async (tabla) => {
    await expect(base.pool.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query(`truncate ambiente.${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-010: el incidente lleva empresa, línea y ramal con índice y cada tabla su fecha de conservación", async () => {
    const { rows } = await base.pool.query(
      "select indexdef from pg_indexes where schemaname = 'ambiente' and tablename = 'incidentes_ambientales'",
    );
    expect(rows.map((r) => r.indexdef)).toContainEqual(expect.stringContaining("(empresa_id, linea, ramal)"));
    for (const tabla of TABLAS) {
      const { rows: columnas } = await base.pool.query(
        `select column_name, is_nullable from information_schema.columns
          where table_schema = 'ambiente' and table_name = $1 and column_name in ('empresa_id', 'conservar_hasta')
          order by column_name`,
        [tabla],
      );
      expect(columnas).toEqual([
        { column_name: "conservar_hasta", is_nullable: "NO" },
        { column_name: "empresa_id", is_nullable: "NO" },
      ]);
    }
  });

  it("REQ-AMB-010: un solo incidente por suceso, y lo que vino del suceso no cambia", async () => {
    const id = await incidente();
    await expect(
      base.pool.query(`
        insert into ambiente.incidentes_ambientales
          (id, empresa_id, linea, ramal, km, suceso_id, suceso_numero, hora_suceso, origenes, suceso_actualizado_en,
           conservar_hasta)
        select 'iam_${uuid()}', empresa_id, linea, ramal, km, suceso_id, suceso_numero, hora_suceso, origenes, now(),
          conservar_hasta from ambiente.incidentes_ambientales where id = '${id}'`),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      base.pool.query(`update ambiente.incidentes_ambientales set suceso_numero = 'BEL-2027-0099' where id = '${id}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.pool.query(`update ambiente.incidentes_ambientales set empresa_id = 'otra' where id = '${id}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.pool.query(`update ambiente.incidentes_ambientales set origenes = '{derrame}' where id = '${id}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await base.pool.query(
      `update ambiente.incidentes_ambientales set origenes = '{incendio,derrame}' where id = '${id}'`,
    );
  });

  it("REQ-AMB-010: no se cierra sin evaluación, ni sin medidas o fundamento, ni con una medida sin evidencia", async () => {
    const id = await incidente();
    await expect(cerrar(id, "No hacía falta")).rejects.toMatchObject({ code: "23514" });
    await evaluar(id);
    await expect(cerrar(id)).rejects.toMatchObject({ code: "23514" });
    const sinEvidencia = await incidente();
    await evaluar(sinEvidencia);
    await medida(sinEvidencia, false);
    await expect(cerrar(sinEvidencia, "Igual la cierro")).rejects.toMatchObject({ code: "23514" });
    await cerrar(id, "El fuego se extinguió sin afectar el suelo");
  });

  it("REQ-AMB-010: un derrame no se cierra sin el aviso a Seguridad del Trabajo; cerrado, no cambia", async () => {
    const id = await incidente("{derrame}");
    await evaluar(id);
    await medida(id);
    await expect(cerrar(id)).rejects.toMatchObject({ code: "23514" });
    await aviso(id);
    await cerrar(id);
    await expect(
      base.pool.query(`update ambiente.incidentes_ambientales set km = 3 where id = '${id}'`),
    ).rejects.toMatchObject({ code: "42501" });
    // Un aviso por incidente, y no se modifica.
    await expect(aviso(id)).rejects.toMatchObject({ code: "23505" });
    await expect(
      base.pool.query(`update ambiente.avisos_seguridad_trabajo set constancia = 'otra' where incidente_id = '${id}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-010: la evaluación del impacto va completa", async () => {
    const id = await incidente();
    await expect(
      base.pool.query(`update ambiente.incidentes_ambientales set impacto_magnitud = 'media' where id = '${id}'`),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
