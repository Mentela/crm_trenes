// La migración 0034 (T1-474) sobre una base con anulaciones y validaciones de antes: no les inventa la causa, no cambia
// ninguna de sus columnas y las deja extender la conservación, que es lo único que se les puede cambiar.
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { documentoDePrueba } from "./documentosALaCnrt.test-utils.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;
let antes: { anulaciones: object[]; validaciones: object[] };
const ENVIO = nuevoId("env");
const VALIDACION = nuevoId("vec");
const DEL_PERIODO = {
  empresa: "concesionaria",
  linea: "belgrano",
  tipo: "parte_diario",
  periodo: "2027-07-06",
} as const;

const filas = async () => ({
  anulaciones: (await sql<object>`select * from sucesos.anulaciones_de_envio_a_la_cnrt`.execute(base.db)).rows,
  validaciones: (await sql<object>`select * from sucesos.validaciones_de_envio_a_la_cnrt`.execute(base.db)).rows,
});

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([{ ...fuenteDeMigracionesSucesos, hasta: "0033" }]);
  const documento = await documentoDePrueba(base.dbApp, { ...DEL_PERIODO, emitidoEn: "2027-07-07T08:00:00-03:00" });
  const { empresa: empresa_id, linea, tipo, periodo } = DEL_PERIODO;
  await base.dbApp
    .insertInto("sucesos.envios_a_la_cnrt")
    .values({
      id: ENVIO,
      empresa_id,
      linea,
      tipo,
      periodo,
      ...documento,
      enviado_en: "2027-07-07T09:00:00-03:00",
      archivo_clave: "sucesos/envios-a-la-cnrt/0033.pdf",
      archivo_version: "v1",
      archivo_huella: "a".repeat(64),
      archivo_tipo: "application/pdf",
      registrado_por: "usuario:so",
      conservar_hasta: "2087-02-28",
    })
    .execute();
  await sql`insert into sucesos.validaciones_de_envio_a_la_cnrt
    (id, envio_id, empresa_id, linea, decision, fundamento, cargo_ocupado, decidida_por, decidida_en, conservar_hasta)
    values (${VALIDACION}, ${ENVIO}, ${empresa_id}, ${linea}, 'rechazada', 'El acuse es de otro día',
      'jefe_up@belgrano', 'usuario:jefe', '2027-07-10T09:00:00-03:00', '2087-02-28')`.execute(base.dbApp);
  await sql`insert into sucesos.anulaciones_de_envio_a_la_cnrt
    (id, envio_id, validacion_id, empresa_id, linea, motivo, anulado_por, anulado_en, conservar_hasta)
    values (${nuevoId("ane")}, ${ENVIO}, ${VALIDACION}, ${empresa_id}, ${linea}, 'El correo rebotó', 'usuario:so',
      '2027-07-11T09:00:00-03:00', '2087-02-28')`.execute(base.dbApp);
  antes = await filas();
  await base.migrar([fuenteDeMigracionesSucesos]);
});

afterAll(() => base?.cerrar());

describe("migración 0034: la causa de las anulaciones", () => {
  it("REQ-SUC-014: las que ya existían quedan sin causa y con todo lo demás igual", async () => {
    const [anulacion] = antes.anulaciones;
    const [validacion] = antes.validaciones;
    expect(await filas()).toEqual({
      anulaciones: [{ ...anulacion, causa: null }],
      validaciones: [{ ...validacion, rechazo_anterior_id: null }],
    });
  });

  it("REQ-SUC-014: a una sin causa se le extiende la conservación, y no se le puede escribir una causa después", async () => {
    const tabla = sql.table("sucesos.anulaciones_de_envio_a_la_cnrt");
    await sql`update ${tabla} set conservar_hasta = '2099-12-31'`.execute(base.dbApp);
    await expect(sql`update ${tabla} set causa = 'otra'`.execute(base.dbApp)).rejects.toMatchObject({ code: "42501" });
  });
});
