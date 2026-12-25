// Las tablas de los documentos emitidos para la CNRT, sus envíos y las validaciones (0031, T1-72) contra una base efímera
// real (ADR 0006), como crm_app: nada se borra ni cambia, el envío no puede declarar otra huella ni otro período que los
// de su documento, y no valida un envío quien lo registró.
import { type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DocumentoDePrueba, documentoDePrueba } from "./documentosALaCnrt.test-utils.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const PARTE: DocumentoDePrueba = {
  empresa: "concesionaria",
  linea: "belgrano",
  tipo: "parte_diario",
  periodo: "2027-07-06",
  emitidoEn: "2027-07-07T08:00:00-03:00",
};
const ARCHIVO = {
  archivo_clave: "sucesos/envios-a-la-cnrt/1.pdf",
  archivo_version: "v1",
  archivo_huella: "a".repeat(64),
  archivo_tipo: "application/pdf",
};
let documento: Awaited<ReturnType<typeof documentoDePrueba>>;

const enviar = async (cambios: Record<string, unknown> = {}) => {
  const id = nuevoId("env");
  await base.dbApp
    .insertInto("sucesos.envios_a_la_cnrt")
    .values({
      id,
      empresa_id: PARTE.empresa,
      linea: PARTE.linea,
      tipo: PARTE.tipo,
      periodo: PARTE.periodo,
      ...documento,
      enviado_en: "2027-07-07T09:00:00-03:00",
      registrado_por: "usuario:so",
      conservar_hasta: "2087-02-28",
      ...cambios,
    })
    .execute();
  return id;
};

const validar = (envioId: string, cambios: Record<string, unknown> = {}) =>
  base.dbApp
    .insertInto("sucesos.validaciones_de_envio_a_la_cnrt")
    .values({
      id: nuevoId("vec"),
      envio_id: envioId,
      empresa_id: PARTE.empresa,
      linea: PARTE.linea,
      decision: "aprobada",
      fundamento: "El acuse prueba la hora",
      cargo_ocupado: "jefe_up@belgrano",
      decidida_por: "usuario:jefe",
      decidida_en: "2027-07-10T09:00:00-03:00",
      conservar_hasta: "2087-02-28",
      ...cambios,
    })
    .execute();

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  documento = await documentoDePrueba(base.dbApp, PARTE);
});

afterAll(() => base?.cerrar());

const anular = (envioId: string, cambios: Record<string, unknown> = {}, db: Kysely<TablasDeSucesos> = base.dbApp) =>
  db
    .insertInto("sucesos.anulaciones_de_envio_a_la_cnrt")
    .values({
      id: nuevoId("ane"),
      envio_id: envioId,
      validacion_id: null,
      empresa_id: PARTE.empresa,
      linea: PARTE.linea,
      motivo: "El correo rebotó",
      anulado_por: "usuario:so",
      anulado_en: "2027-07-11T09:00:00-03:00",
      conservar_hasta: "2087-02-28",
      ...cambios,
    })
    .execute();

describe("documentos emitidos para la CNRT", () => {
  it("REQ-SUC-014: lo emitido y lo validado no se borra ni cambia; la conservación solo se extiende", async () => {
    await validar(await enviar({ ...ARCHIVO, archivo_clave: "sucesos/envios-a-la-cnrt/inalterable.pdf" }));
    const db = base.dbApp;
    for (const tabla of ["documentos_a_la_cnrt", "validaciones_de_envio_a_la_cnrt"]) {
      await expect(sql`delete from ${sql.table(`sucesos.${tabla}`)}`.execute(db)).rejects.toMatchObject({
        code: "42501",
      });
      // Tampoco la dueña del esquema: lo rechaza el trigger.
      await expect(sql`delete from ${sql.table(`sucesos.${tabla}`)}`.execute(base.db)).rejects.toThrow();
      await expect(sql`truncate ${sql.table(`sucesos.${tabla}`)} cascade`.execute(base.db)).rejects.toThrow();
      await sql`update ${sql.table(`sucesos.${tabla}`)} set conservar_hasta = '2099-12-31'`.execute(db);
      await expect(
        sql`update ${sql.table(`sucesos.${tabla}`)} set conservar_hasta = '2090-12-31'`.execute(db),
      ).rejects.toThrow();
    }
    await expect(
      db
        .updateTable("sucesos.documentos_a_la_cnrt")
        .set({ huella: "b".repeat(64) })
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.updateTable("sucesos.validaciones_de_envio_a_la_cnrt").set({ decision: "rechazada" }).execute(),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-SUC-014: un solo documento por período, versión y corte; otro corte es otro documento", async () => {
    await expect(documentoDePrueba(base.dbApp, PARTE)).rejects.toMatchObject({ code: "23505" });
    await documentoDePrueba(base.dbApp, { ...PARTE, emitidoEn: "2027-07-07T10:00:00-03:00" });
  });

  it("REQ-SUC-018: el envío lleva la huella y el período de su documento, constancia y el archivo entero o ninguno", async () => {
    await expect(enviar({ huella: "c".repeat(64) })).rejects.toMatchObject({ code: "23503" });
    await expect(enviar({ periodo: "2027-07-05" })).rejects.toMatchObject({ code: "23503" });
    await expect(enviar({ empresa_id: "otra" })).rejects.toMatchObject({ code: "23503" });
    await expect(enviar({ constancia: " " })).rejects.toMatchObject({ code: "23514" });
    await expect(enviar({ canal: "telefono" })).rejects.toMatchObject({ code: "23514" });
    await expect(enviar({ archivo_clave: "sucesos/envios-a-la-cnrt/x.pdf" })).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-SUC-014: no valida un envío quien lo registró, ni uno sin archivo, ni dos veces", async () => {
    await expect(validar(await enviar())).rejects.toMatchObject({ code: "23514" });
    const conArchivo = await enviar(ARCHIVO);
    await expect(validar(conArchivo, { decidida_por: "usuario:so" })).rejects.toMatchObject({ code: "23514" });
    await expect(validar(conArchivo, { linea: "san-martin" })).rejects.toMatchObject({ code: "23514" });
    await validar(conArchivo);
    await expect(validar(conArchivo, { decision: "rechazada" })).rejects.toMatchObject({ code: "23505" });
  });
});

describe("anulación de un envío (0032, T1-452)", () => {
  const conArchivo = (n: string) => enviar({ ...ARCHIVO, archivo_clave: `sucesos/envios-a-la-cnrt/anular-${n}.pdf` });
  const validacionDe = async (envioId: string) =>
    (
      await base.dbApp
        .selectFrom("sucesos.validaciones_de_envio_a_la_cnrt")
        .select("id")
        .where("envio_id", "=", envioId)
        .executeTakeFirstOrThrow()
    ).id;

  it("REQ-SUC-014: la anulación no se borra ni cambia, lleva motivo y hay una sola por envío; el envío queda", async () => {
    const envioId = await enviar();
    await expect(anular(envioId, { motivo: "  " })).rejects.toMatchObject({ code: "23514" });
    await expect(anular(envioId, { linea: "san-martin" })).rejects.toMatchObject({ code: "23514" });
    await expect(anular(envioId, { empresa_id: "otra" })).rejects.toMatchObject({ code: "23514" });
    await anular(envioId);
    await expect(anular(envioId)).rejects.toMatchObject({ code: "23505" });

    const tabla = sql.table("sucesos.anulaciones_de_envio_a_la_cnrt");
    await expect(sql`delete from ${tabla}`.execute(base.dbApp)).rejects.toMatchObject({ code: "42501" });
    await expect(sql`delete from ${tabla}`.execute(base.db)).rejects.toThrow();
    await expect(sql`truncate ${tabla} cascade`.execute(base.db)).rejects.toThrow();
    await expect(sql`update ${tabla} set motivo = 'otro motivo'`.execute(base.dbApp)).rejects.toMatchObject({
      code: "42501",
    });
    await sql`update ${tabla} set conservar_hasta = '2099-12-31'`.execute(base.dbApp);
    await expect(sql`update ${tabla} set conservar_hasta = '2090-12-31'`.execute(base.dbApp)).rejects.toThrow();
    const { rows } = await sql`select id from sucesos.envios_a_la_cnrt where id = ${envioId}`.execute(base.dbApp);
    expect(rows).toHaveLength(1);
  });

  it("REQ-SUC-014: un envío anulado no se valida, y uno validado se anula solo nombrando su decisión", async () => {
    const anulado = await conArchivo("1");
    await anular(anulado);
    await expect(validar(anulado)).rejects.toMatchObject({ code: "23514" });

    const validado = await conArchivo("2");
    await validar(validado);
    const otro = await conArchivo("3");
    await validar(otro);
    await expect(anular(validado)).rejects.toMatchObject({ code: "23514" });
    await expect(anular(validado, { validacion_id: await validacionDe(otro) })).rejects.toMatchObject({
      code: "23514",
    });
    await anular(validado, { validacion_id: await validacionDe(validado) });
  });

  it("REQ-SUC-014: dos conexiones a la vez, sin el candado del caso de uso: la validación espera a la anulación y no entra", async () => {
    const envioId = await conArchivo("4");
    let validacion: Promise<unknown> = Promise.resolve();
    await base.dbApp.transaction().execute(async (trx) => {
      await anular(envioId, {}, trx);
      validacion = validar(envioId).then(
        () => "entró",
        (error: { code?: string }) => error.code,
      );
      // La segunda conexión queda esperando la fila del envío.
      await expect
        .poll(async () => {
          const { rows } = await sql`select 1 from pg_locks l join pg_stat_activity a using (pid)
            where not l.granted and a.datname = current_database()`.execute(base.db);
          return rows.length;
        })
        .toBeGreaterThan(0);
    });
    expect(await validacion).toBe("23514");
  });

  it("REQ-SUC-018: la alerta se repite una vez por cada anulación del período, y no más", async () => {
    const envioId = await enviar();
    const anulacionId = nuevoId("ane");
    await anular(envioId, { id: anulacionId });
    const alertar = (anulacion: string | null) =>
      base.dbApp
        .insertInto("sucesos.alertas_de_remision")
        .values({
          id: nuevoId("alr"),
          empresa_id: PARTE.empresa,
          linea: PARTE.linea,
          tipo: PARTE.tipo,
          periodo: PARTE.periodo,
          estado: "sin_enviar",
          anulacion_id: anulacion,
          vence: "2027-07-07T23:59:59-03:00",
          avisado_en: "2027-07-08T00:23:00-03:00",
          conservar_hasta: "2087-02-28",
        })
        .execute();
    await alertar(null);
    await expect(alertar(null)).rejects.toMatchObject({ code: "23505" });
    await alertar(anulacionId);
    await expect(alertar(anulacionId)).rejects.toMatchObject({ code: "23505" });
  });
});
