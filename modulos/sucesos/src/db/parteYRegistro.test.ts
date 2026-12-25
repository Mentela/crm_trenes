// Las tablas de los envíos a la CNRT y de las alertas de remisión (0015, T1-36) contra una base efímera real
// (ADR 0006), como crm_app: nada se borra ni cambia (salvo extender la conservación), el período corresponde al
// documento y cada alerta queda una sola vez por estado.
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import { documentoDePrueba } from "./documentosALaCnrt.test-utils.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const ENVIO = "env_00000000-0000-4000-8000-000000000001";
const ALERTA = "alr_00000000-0000-4000-8000-000000000001";
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });

// Desde 0031 (T1-72) todo envío nombra el documento emitido que se mandó, con su huella y su constancia.
let documento: Awaited<ReturnType<typeof documentoDePrueba>>;

const envio = (cambios: Record<string, unknown> = {}) => ({
  id: ENVIO,
  empresa_id: "concesionaria",
  linea: "belgrano",
  tipo: "parte_diario" as const,
  periodo: "2027-07-06",
  enviado_en: "2027-07-07T09:00:00-03:00",
  registrado_por: "usuario:so",
  conservar_hasta: CONSERVAR,
  ...documento,
  ...cambios,
});

const alerta = (cambios: Record<string, unknown> = {}) => ({
  id: ALERTA,
  empresa_id: "concesionaria",
  linea: "belgrano",
  tipo: "registro_semestral" as const,
  periodo: "1",
  estado: "por_vencer" as const,
  vence: "2027-09-30T23:59:59.999-03:00",
  avisado_en: "2027-09-21T06:37:00-03:00",
  conservar_hasta: CONSERVAR,
  ...cambios,
});

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  documento = await documentoDePrueba(base.dbApp, {
    empresa: "concesionaria",
    linea: "belgrano",
    tipo: "parte_diario",
    periodo: "2027-07-06",
    emitidoEn: "2027-07-07T08:00:00-03:00",
  });
  await base.dbApp.insertInto("sucesos.envios_a_la_cnrt").values(envio()).execute();
  await base.dbApp.insertInto("sucesos.alertas_de_remision").values(alerta()).execute();
});

afterAll(() => base?.cerrar());

describe("envíos a la CNRT y alertas de remisión", () => {
  it("REQ-SUC-018: un envío y una alerta no se borran ni cambian", async () => {
    const db = base.dbApp;
    for (const tabla of ["envios_a_la_cnrt", "alertas_de_remision"]) {
      await expect(sql`delete from ${sql.table(`sucesos.${tabla}`)}`.execute(db)).rejects.toMatchObject({
        code: "42501",
      });
    }
    await expect(
      db.updateTable("sucesos.envios_a_la_cnrt").set({ enviado_en: "2027-07-08T09:00:00-03:00" }).execute(),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.updateTable("sucesos.alertas_de_remision").set({ estado: "vencido" }).execute(),
    ).rejects.toMatchObject({ code: "42501" });
    // La conservación se extiende.
    await db.updateTable("sucesos.envios_a_la_cnrt").set({ conservar_hasta: "2099-12-31" }).execute();
  });

  it("REQ-SUC-014: el período corresponde al documento: un día para el parte, un número para el registro", async () => {
    const db = base.dbApp;
    const id = (n: number) => `env_00000000-0000-4000-8000-00000000000${n}`;
    await expect(
      db
        .insertInto("sucesos.envios_a_la_cnrt")
        .values(envio({ id: id(2), periodo: "1" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db
        .insertInto("sucesos.envios_a_la_cnrt")
        .values(envio({ id: id(3), tipo: "registro_semestral", periodo: "2027-07-06" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    const delRegistro = await documentoDePrueba(db, {
      empresa: "concesionaria",
      linea: "belgrano",
      tipo: "registro_semestral",
      periodo: "12",
      emitidoEn: "2027-07-07T08:00:00-03:00",
    });
    await db
      .insertInto("sucesos.envios_a_la_cnrt")
      .values(envio({ ...delRegistro, id: id(4), tipo: "registro_semestral", periodo: "12" }))
      .execute();
  });

  it("REQ-SUC-014: una alerta por empresa, línea, documento, período y estado; el parte solo alerta sin enviar", async () => {
    const db = base.dbApp;
    await expect(
      db
        .insertInto("sucesos.alertas_de_remision")
        .values(alerta({ id: "alr_00000000-0000-4000-8000-000000000002" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      db
        .insertInto("sucesos.alertas_de_remision")
        .values(alerta({ id: "alr_00000000-0000-4000-8000-000000000003", tipo: "parte_diario", periodo: "2027-07-06" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
