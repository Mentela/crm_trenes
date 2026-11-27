// El esquema `acceso` contra una base efímera real (ADR 0006): los registros no se borran, las empresas de un registro
// no cambian, el historial de la marca y los convenios firmados no se modifican, una solicitud resuelta no vuelve atrás
// y la aplicación (crm_app) solo tiene el DML que necesita.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesAcceso } from "./migraciones.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const OPERADOR = "ope_00000000-0000-4000-8000-000000000001";
const VINCULACION = "vin_00000000-0000-4000-8000-000000000001";
const SOLICITUD = "sol_00000000-0000-4000-8000-000000000001";
const RECIBIDA = "sol_00000000-0000-4000-8000-000000000002";
const CONVENIO = "cnv_00000000-0000-4000-8000-000000000001";
const MODELO = "ver_00000000-0000-4000-8000-000000000001";
const BORRADOR = "ver_00000000-0000-4000-8000-000000000002";
const ADENDA = "ade_00000000-0000-4000-8000-000000000001";

const insertarOperador = (
  id: string,
  cambios: { empresa?: string; vinculado?: boolean; causa?: string | null; concesionaria?: boolean } = {},
) =>
  base.pool.query(
    `insert into acceso.operadores
       (id, empresa_id, operador_empresa_id, linea, razon_social, rnof_numero, rnof_inscripto_el, rnof_constancia,
        vinculado, causa_vinculacion, vinculacion_vigente_desde, vinculacion_fundamento, es_la_concesionaria,
        conservar_hasta, registrado_por)
     values ($1, 'concesionaria', $2, 'belgrano', 'Cargas SA', 'R-1', '2026-05-10', 'Disp. 1', $3, $4, '2026-05-10',
       'DDJJ', $5, '2087-02-28', 'usuario:a')`,
    [
      id,
      cambios.empresa ?? "cargas-norte",
      cambios.vinculado ?? false,
      cambios.causa ?? null,
      cambios.concesionaria ?? false,
    ],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => f.esquema === "acceso");
  await base.migrar(fuentes);
  await insertarOperador(OPERADOR);
  await base.pool.query(`
    insert into acceso.vinculaciones
      (id, operador_id, empresa_id, operador_empresa_id, linea, vinculado, vigente_desde, fundamento, conservar_hasta,
       registrado_por)
    values ('${VINCULACION}', '${OPERADOR}', 'concesionaria', 'cargas-norte', 'belgrano', false, '2026-05-10', 'DDJJ',
      '2087-02-28', 'usuario:a');
    insert into acceso.solicitudes
      (id, empresa_id, operador_empresa_id, linea, descripcion, estado, resuelta_por, resuelta_en, convenio_vence_en,
       conservar_hasta, registrado_por)
    values ('${SOLICITUD}', 'cargas-norte', 'cargas-norte', 'belgrano', 'Trenes de granos', 'aprobada', 'usuario:a',
      now(), now() + interval '60 days', '2087-02-28', 'usuario:o');
    insert into acceso.solicitudes (id, empresa_id, operador_empresa_id, linea, descripcion, conservar_hasta, registrado_por)
    values ('${RECIBIDA}', 'cargas-norte', 'cargas-norte', 'belgrano', 'Otra', '2087-02-28', 'usuario:o');
    insert into acceso.versiones
      (id, empresa_id, documento, numero, titulo, referencia, estado, presentada_el, constancia_de_presentacion,
       presentada_por, silencio_vence_el, conservar_hasta, registrado_por)
    values ('${MODELO}', 'concesionaria', 'convenio_modelo', 1, 'Modelo', 'EX-1', 'presentada', '2026-06-10', 'Nota 1',
      'usuario:a', '2026-07-02', '2087-02-28', 'usuario:a');
    insert into acceso.versiones (id, empresa_id, documento, numero, titulo, referencia, conservar_hasta, registrado_por)
    values ('${BORRADOR}', 'concesionaria', 'procedimiento', 1, 'Procedimiento', 'EX-2', '2087-02-28', 'usuario:a');
    insert into acceso.convenios
      (id, empresa_id, operador_empresa_id, linea, solicitud_id, operador_id, firmado_por_operador_el,
       firmado_por_concesionario_el, firmado_el, vigente_desde, clausula_acceso, clausula_seguridad_y_mantenimiento,
       clausula_peaje, clausula_resolucion_de_conflictos, modelo_version, modelo_version_id, conservar_hasta,
       registrado_por)
    values ('${CONVENIO}', 'concesionaria', 'cargas-norte', 'belgrano', '${SOLICITUD}', '${OPERADOR}', '2026-07-01',
      '2026-07-03', '2026-07-03', '2027-03-01', 'a', 'b', 'c', 'd', 'v1', '${MODELO}', '2087-02-28', 'usuario:a');
    insert into acceso.adendas
      (id, empresa_id, operador_empresa_id, linea, convenio_id, modelo_version_id, firmada_el, referencia,
       conservar_hasta, registrado_por)
    values ('${ADENDA}', 'concesionaria', 'cargas-norte', 'belgrano', '${CONVENIO}', '${MODELO}', '2026-08-01',
      'Adenda 1', '2087-02-28', 'usuario:a');
  `);
});

afterAll(() => base?.cerrar());

const TABLAS = ["operadores", "vinculaciones", "solicitudes", "convenios", "adendas"];

describe("esquema acceso", () => {
  it("la API y el worker descubren las migraciones del módulo", async () => {
    expect(await descubrirFuentes(raiz)).toContainEqual(fuenteDeMigracionesAcceso);
  });

  it.each(TABLAS)("la base rechaza el DELETE y el TRUNCATE en acceso.%s (contrato 24.3.3)", async (tabla) => {
    await expect(base.pool.query(`delete from acceso.${tabla}`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query(`truncate acceso.${tabla} cascade`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
  });

  it("la aplicación tampoco puede borrar: ni siquiera tiene el permiso", async () => {
    for (const tabla of TABLAS) {
      await expect(base.poolApp.query(`delete from acceso.${tabla}`)).rejects.toMatchObject({ code: "42501" });
    }
    const { rows } = await base.poolApp.query("select count(*)::int as n from acceso.operadores");
    expect(rows[0]?.n).toBe(1);
  });

  it("cada registro lleva su fecha de conservación obligatoria, su empresa, la del operador y la línea, con índice", async () => {
    for (const tabla of TABLAS) {
      const { rows } = await base.pool.query(
        `select column_name, is_nullable from information_schema.columns
          where table_schema = 'acceso' and table_name = $1
            and column_name in ('conservar_hasta', 'empresa_id', 'operador_empresa_id', 'linea')
          order by column_name`,
        [tabla],
      );
      expect(rows).toEqual(
        ["conservar_hasta", "empresa_id", "linea", "operador_empresa_id"].map((c) => ({
          column_name: c,
          is_nullable: "NO",
        })),
      );
      const indices = await base.pool.query(
        "select indexdef from pg_indexes where schemaname = 'acceso' and tablename = $1",
        [tabla],
      );
      const definiciones = indices.rows.map((r) => r.indexdef as string).join("\n");
      expect(definiciones).toMatch(/\(operador_empresa_id, linea\)/);
      expect(definiciones).toMatch(/\(empresa_id\)/);
    }
  });

  it("REQ-ACC-001: la empresa del operador de un registro no cambia nunca", async () => {
    for (const [tabla, id] of [
      ["operadores", OPERADOR],
      ["solicitudes", RECIBIDA],
    ]) {
      await expect(
        base.pool.query(`update acceso.${tabla} set operador_empresa_id = 'otra' where id = '${id}'`),
      ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no cambian") });
      await expect(
        base.pool.query(`update acceso.${tabla} set empresa_id = 'otra' where id = '${id}'`),
      ).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("REQ-ACC-001: un operador vinculado lleva su causa y la concesionaria queda vinculada por ser el concesionario", async () => {
    await expect(
      insertarOperador("ope_00000000-0000-4000-8000-000000000002", { empresa: "x", vinculado: true }),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      insertarOperador("ope_00000000-0000-4000-8000-000000000003", { empresa: "concesionaria", concesionaria: true }),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-ACC-001: el historial de la marca de vinculación no se modifica", async () => {
    await expect(
      base.pool.query(`update acceso.vinculaciones set fundamento = 'otro' where id = '${VINCULACION}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(
      base.poolApp.query(`update acceso.vinculaciones set fundamento = 'otro' where id = '${VINCULACION}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-ACC-005: un convenio firmado no se modifica y una solicitud resuelta no vuelve atrás", async () => {
    await expect(
      base.pool.query(`update acceso.convenios set clausula_peaje = 'otra' where id = '${CONVENIO}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(
      base.pool.query(
        `update acceso.solicitudes set estado = 'recibida', resuelta_por = null, resuelta_en = null,
           convenio_vence_en = null where id = '${SOLICITUD}'`,
      ),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("ya está aprobada") });
  });

  it("REQ-ACC-005: el convenio no entra sin sus cláusulas ni la versión del modelo, ni por fuera del código", async () => {
    const insertarConvenio = (peaje: string, modelo: string | null) =>
      base.pool.query(
        `insert into acceso.convenios
          (id, empresa_id, operador_empresa_id, linea, solicitud_id, operador_id, firmado_por_operador_el,
           firmado_por_concesionario_el, firmado_el, vigente_desde, clausula_acceso,
           clausula_seguridad_y_mantenimiento, clausula_peaje, clausula_resolucion_de_conflictos, modelo_version,
           modelo_version_id, conservar_hasta, registrado_por)
        values ('cnv_00000000-0000-4000-8000-000000000002', 'concesionaria', 'cargas-norte', 'belgrano', $1,
          $2, '2026-07-01', '2026-07-03', '2026-07-03', '2027-03-01', 'a', 'b', $3, 'd', 'v1', $4, '2087-02-28',
          'usuario:a')`,
        [RECIBIDA, OPERADOR, peaje, modelo],
      );
    await expect(insertarConvenio(" ", MODELO)).rejects.toMatchObject({ code: "23514" });
    // REQ-ACC-003: sin versión del modelo, o con una que no existe, tampoco.
    await expect(insertarConvenio("c", null)).rejects.toMatchObject({
      code: "23514",
      constraint: "modelo_versionado",
    });
    await expect(insertarConvenio("c", "ver_00000000-0000-4000-8000-00000000ffff")).rejects.toMatchObject({
      code: "23503",
    });
  });

  it("REQ-ACC-002: una versión no cambia su contenido, su estado solo avanza y hay a lo sumo una aprobada por documento", async () => {
    await expect(
      base.pool.query(`update acceso.versiones set titulo = 'otro' where id = '${MODELO}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no cambia") });
    await expect(
      base.pool.query(`update acceso.versiones set constancia_de_presentacion = 'otra' where id = '${MODELO}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.pool.query(`update acceso.versiones set estado = 'borrador', presentada_el = null,
        constancia_de_presentacion = null, presentada_por = null, silencio_vence_el = null where id = '${MODELO}'`),
    ).rejects.toMatchObject({ code: "42501" });
    // Aprobar sin presentar no entra.
    await expect(
      base.pool.query(`update acceso.versiones set estado = 'aprobada', aprobada_el = '2026-06-10',
        acto_de_aprobacion = 'Res.', aprobada_por = 'usuario:a' where id = '${BORRADOR}'`),
    ).rejects.toMatchObject({ code: "42501" });
    // Dos aprobadas del mismo documento, tampoco.
    const aprobada = (id: string, numero: number) =>
      base.pool.query(
        `insert into acceso.versiones
          (id, empresa_id, documento, numero, titulo, referencia, estado, presentada_el, constancia_de_presentacion,
           presentada_por, aprobada_el, acto_de_aprobacion, aprobada_por, conservar_hasta, registrado_por)
         values ($1, 'concesionaria', 'procedimiento', $2, 'P', 'EX', 'aprobada', '2026-06-10', 'Nota', 'usuario:a',
           '2026-06-12', 'Res.', 'usuario:b', '2087-02-28', 'usuario:a')`,
        [id, numero],
      );
    await aprobada("ver_00000000-0000-4000-8000-000000000003", 2);
    await expect(aprobada("ver_00000000-0000-4000-8000-000000000004", 3)).rejects.toMatchObject({ code: "23505" });
    // El silencio de 15 DH es solo del modelo presentado.
    await expect(
      base.pool.query(`insert into acceso.versiones
          (id, empresa_id, documento, numero, titulo, referencia, silencio_vence_el, conservar_hasta, registrado_por)
         values ('ver_00000000-0000-4000-8000-000000000005', 'concesionaria', 'convenio_modelo', 9, 'M', 'EX',
           '2026-07-02', '2087-02-28', 'usuario:a')`),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-ACC-003: la adenda repite la empresa del operador y la línea de su convenio y no se modifica", async () => {
    await expect(
      base.pool.query(`update acceso.adendas set referencia = 'otra' where id = '${ADENDA}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(
      base.pool.query(`insert into acceso.adendas
          (id, empresa_id, operador_empresa_id, linea, convenio_id, modelo_version_id, firmada_el, referencia,
           conservar_hasta, registrado_por)
         values ('ade_00000000-0000-4000-8000-000000000002', 'concesionaria', 'cargas-sur', 'belgrano', '${CONVENIO}',
           '${MODELO}', '2026-08-01', 'Adenda', '2087-02-28', 'usuario:a')`),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("la versión lleva su empresa con índice, conservación y los permisos justos para la aplicación", async () => {
    const { rows } = await base.pool.query(
      "select indexdef from pg_indexes where schemaname = 'acceso' and tablename = 'versiones'",
    );
    expect(rows.map((r) => r.indexdef as string).join("\n")).toMatch(/\(empresa_id\)/);
    await expect(base.pool.query("delete from acceso.versiones")).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query("delete from acceso.versiones")).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query("update acceso.adendas set referencia = 'x'")).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("una solicitud aprobada lleva el vencimiento del reloj y una rechazada su motivo y fundamento", async () => {
    await expect(
      base.pool.query(`update acceso.solicitudes set estado = 'aprobada', resuelta_por = 'usuario:a',
        resuelta_en = now() where id = '${RECIBIDA}'`),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(`update acceso.solicitudes set estado = 'rechazada', resuelta_por = 'usuario:a',
        resuelta_en = now(), motivo_rechazo = 'fundado' where id = '${RECIBIDA}'`),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
