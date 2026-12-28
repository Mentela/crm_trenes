// La migración 0038 (T1-494) sobre una base con un registro semestral ya emitido y con textos de la auditoría cargados: no
// cambia ninguna fila y deja guardar las reservas a mano y su motivo. La tabla nueva es reservada e inalterable.
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;
const [SUCESO, OTRO_SUCESO, MEDIDA, DOCUMENTO] = [nuevoId("suc"), nuevoId("suc"), nuevoId("med"), nuevoId("inf")];
const TIPOS_ANTERIORES = ["valor_anterior", "acceso", "motivo_de_correccion", "fundamento_de_descarte"];
const RESERVADOS = [{ numero: "BEL-2027-0001", campo: "causas" }];
const TABLAS = ["sucesos", "medidas_del_suceso", "documentos_a_la_cnrt", "textos_de_la_auditoria"];

const guardarTexto = async (tipo: string) => {
  const id = nuevoId("tau");
  await sql`insert into sucesos.textos_de_la_auditoria
    (id, tipo, recurso, campo, texto, empresa_id, linea, conservar_hasta, registrado_por)
    values (${id}, ${tipo}, ${`sucesos.documento-a-la-cnrt/${DOCUMENTO}`}, 'reservasAMano.0.motivo', 'Un motivo', 'emp',
      'belgrano', '2087-02-28', 'usuario:so')`.execute(base.dbApp);
  return id;
};
const reservar = async (cambios: Record<string, unknown> = {}) =>
  base.dbApp
    .insertInto("sucesos.reservas_a_mano")
    .values({
      ...{ id: nuevoId("rma"), documento_id: DOCUMENTO, suceso_id: SUCESO, campo: "medidas", medida_id: MEDIDA },
      ...{ version_del_texto: 1, huella_del_texto: "a".repeat(64), en_claro: false },
      motivo_id: await guardarTexto("motivo_de_reserva"),
      ...{ reservado_por: "usuario:so", reservado_en: "2027-09-10T12:00:00-03:00", conservar_hasta: "2087-02-28" },
      ...cambios,
    })
    .execute();
const filas = async () => {
  const leidas: Record<string, object[]> = {};
  for (const tabla of TABLAS) {
    leidas[tabla] = (
      await sql<object>`select * from ${sql.table(`sucesos.${tabla}`)} order by id`.execute(base.db)
    ).rows;
  }
  return leidas;
};

let antes: Awaited<ReturnType<typeof filas>>;

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([{ ...fuenteDeMigracionesSucesos, hasta: "0037" }]);
  for (const [id, numero] of [
    [SUCESO, "BEL-2027-0001"],
    [OTRO_SUCESO, "BEL-2027-0002"],
  ]) {
    await sql`insert into sucesos.sucesos (id, numero, empresa_id, linea, ramal, km, clase, categoria, gravedad, registro,
        hora_suceso, hora_conocimiento, con_terceros, interrumpe, conservar_hasta, registrado_por)
      values (${id}, ${numero}, 'emp', 'belgrano', 'c3', 210.5, 'accidente', 'descarrilamiento', 'accidente_leve',
        'accidentes', '2027-07-06T10:00:00-03:00', '2027-07-06T10:10:00-03:00', false, false, '2087-02-28',
        'usuario:so')`.execute(base.dbApp);
  }
  await sql`insert into sucesos.medidas_del_suceso (id, suceso_id, origen, descripcion, responsable, vence, conservar_hasta,
      registrado_por)
    values (${MEDIDA}, ${SUCESO}, 'cnrt', 'Avisar a Quirós', 'Vía y Obras', '2027-09-30', '2087-02-28',
      'usuario:so')`.execute(base.dbApp);
  await sql`insert into sucesos.documentos_a_la_cnrt (id, tipo, empresa_id, linea, periodo, plantilla, version_plantilla, corte, huella,
      sucesos, textos_reservados, emitido_por, emitido_en, conservar_hasta)
    values (${DOCUMENTO}, 'registro_semestral', 'emp', 'belgrano', '1', 'sucesos.registro-semestral-de-sucesos', 1,
      '2027-09-05T10:00:00-03:00', ${"b".repeat(64)}, ${JSON.stringify([SUCESO])}, ${JSON.stringify(RESERVADOS)}, 'usuario:so',
      '2027-09-10T12:00:00-03:00', '2087-02-28')`.execute(base.dbApp);
  for (const tipo of TIPOS_ANTERIORES) await guardarTexto(tipo);
  await expect(guardarTexto("motivo_de_reserva")).rejects.toMatchObject({ code: "23514" });
  await expect(guardarTexto("motivo_de_envio_en_claro")).rejects.toMatchObject({ code: "23514" });
  antes = await filas();
  await base.migrar([fuenteDeMigracionesSucesos]);
}, 60_000);

afterAll(() => base?.cerrar());

describe("migración 0038: los textos reservados a mano", () => {
  it("REQ-SUC-014: con datos ya cargados no cambia ninguna fila: lo emitido queda como estaba, sin reservas a mano", async () => {
    expect(antes.documentos_a_la_cnrt).toMatchObject([{ textos_reservados: RESERVADOS }]);
    expect(antes.textos_de_la_auditoria).toHaveLength(TIPOS_ANTERIORES.length);
    expect(await filas()).toEqual(antes);
    const { rows } = await sql`select count(*)::int as cuantas from sucesos.reservas_a_mano`.execute(base.db);
    expect(rows).toEqual([{ cuantas: 0 }]);
  });

  it("REQ-SUC-014: crm_app agrega y lee, nada más; ni la dueña cambia, borra o vacía, y toda la tabla es `reservado`", async () => {
    await reservar();
    for (const tipo of TIPOS_ANTERIORES) await guardarTexto(tipo);
    await expect(guardarTexto("otro")).rejects.toMatchObject({ code: "23514" });
    const { rows } = await sql<{ permiso: string; comentario: string }>`
      select p as permiso, obj_description('sucesos.reservas_a_mano'::regclass) as comentario
      from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
      where has_table_privilege('crm_app', 'sucesos.reservas_a_mano', p)`.execute(base.db);
    expect(rows.map((r) => r.permiso)).toEqual(["SELECT", "INSERT"]);
    expect(rows[0]?.comentario).toMatch(/^reservado\b/);
    const { rows: porColumna } = await sql`select column_name from information_schema.column_privileges
      where grantee = 'crm_app' and table_schema = 'sucesos' and table_name = 'reservas_a_mano'
        and privilege_type not in ('SELECT', 'INSERT')`.execute(base.db);
    expect(porColumna).toEqual([]);
    const tabla = sql.table("sucesos.reservas_a_mano");
    for (const db of [base.dbApp, base.db]) {
      for (const cambio of [
        sql`update ${tabla} set en_claro = true`,
        sql`update ${tabla} set reservado_por = 'otro'`,
        sql`delete from ${tabla}`,
        sql`truncate ${tabla}`,
      ]) {
        await expect(cambio.execute(db)).rejects.toMatchObject({ code: "42501" });
      }
    }
    await sql`update ${tabla} set conservar_hasta = '2099-12-31'`.execute(base.db);
  });

  it("REQ-SUC-014: la base rechaza la reserva sin origen, con el de otro suceso o repetida en el documento", async () => {
    const otra = { huella_del_texto: "c".repeat(64) };
    for (const [cambios, code] of [
      [{ ...otra, medida_id: null }, "23514"],
      [{ ...otra, campo: "causas" }, "23514"],
      [{ ...otra, suceso_id: OTRO_SUCESO }, "23503"],
      [{ ...otra, documento_id: nuevoId("inf") }, "23503"],
      [{}, "23505"],
    ] as const) {
      await expect(reservar(cambios)).rejects.toMatchObject({ code });
    }
  });

  it("REQ-SUC-014: también admite el motivo con que se asienta el envío de un corte que lleva en claro lo reservado", async () => {
    const id = await guardarTexto("motivo_de_envio_en_claro");
    const { rows } = await sql`select tipo from sucesos.textos_de_la_auditoria where id = ${id}`.execute(base.db);
    expect(rows).toEqual([{ tipo: "motivo_de_envio_en_claro" }]);
  });
});
