// La marca de la conciliación de las cargas de evidencia (migración 0025, T1-334; REQ-SUC-010; técnico 8.3.4) contra
// una base efímera real (ADR 0006), como crm_app: la aplicación inserta y lee las marcas, pero no las cambia ni las
// borra (solo extiende su conservación); una carga tiene a lo sumo una marca y la marca es de la carga y del suceso de
// la carga.
import type { Insertable } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const SUCESO = "suc_00000000-0000-4000-8000-000000003341";
const OTRO_SUCESO = "suc_00000000-0000-4000-8000-000000003342";
const CARGA = "evi_00000000-0000-4000-8000-000000003341";
const OTRA_CARGA = "evi_00000000-0000-4000-8000-000000003342";
const TERCERA_CARGA = "evi_00000000-0000-4000-8000-000000003343";
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });
const HUELLA = "a".repeat(64);
const TABLA = "sucesos.conciliaciones_de_cargas_de_evidencia";

const suceso = (id: string, numero: string): Insertable<TablasDeSucesos["sucesos.sucesos"]> => ({
  id,
  numero,
  empresa_id: "concesionaria",
  linea: "belgrano",
  ramal: "c3",
  km: "138.420",
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: null,
  gravedad: "accidente_leve",
  registro: "accidentes",
  hora_suceso: "2027-04-10T08:15:00-03:00",
  hora_conocimiento: "2027-04-10T08:20:00-03:00",
  con_terceros: false,
  interrumpe: true,
  afecta_via_principal: true,
  registrado_por: "usuario:operador",
  conservar_hasta: CONSERVAR,
});

const carga = (id: string, sucesoId: string): Insertable<TablasDeSucesos["sucesos.cargas_de_evidencia"]> => ({
  id,
  suceso_id: sucesoId,
  clave: `sucesos/${sucesoId}/evidencias/${id}.png`,
  tipo: "image/png",
  tamano: 72,
  huella: HUELLA,
  cargada_por: "usuario:operador",
  iniciada_en: "2027-04-10T09:00:00-03:00",
  conservar_hasta: CONSERVAR,
});

const marca = (
  extra: Partial<Insertable<TablasDeSucesos["sucesos.conciliaciones_de_cargas_de_evidencia"]>> = {},
): Insertable<TablasDeSucesos["sucesos.conciliaciones_de_cargas_de_evidencia"]> => ({
  carga_id: CARGA,
  suceso_id: SUCESO,
  estado: "huerfana",
  motivo: "sin-evidencia",
  version_encontrada: "v-1",
  huella_encontrada: HUELLA,
  conciliada_en: "2027-04-10T10:05:00-03:00",
  conservar_hasta: CONSERVAR,
  ...extra,
});

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  await base.dbApp
    .insertInto("sucesos.sucesos")
    .values([suceso(SUCESO, "BEL-2027-3341"), suceso(OTRO_SUCESO, "BEL-2027-3342")])
    .execute();
  await base.dbApp
    .insertInto("sucesos.cargas_de_evidencia")
    .values([carga(CARGA, SUCESO), carga(OTRA_CARGA, SUCESO), carga(TERCERA_CARGA, OTRO_SUCESO)])
    .execute();
});

afterAll(() => base?.cerrar());

describe("conciliaciones_de_cargas_de_evidencia (0025)", () => {
  it("REQ-SUC-010: crm_app inserta y lee la marca de una carga", async () => {
    await base.dbApp.insertInto(TABLA).values(marca()).execute();
    const fila = await base.dbApp
      .selectFrom(TABLA)
      .select(["carga_id", "suceso_id", "estado", "motivo", "version_encontrada", "huella_encontrada"])
      .where("carga_id", "=", CARGA)
      .executeTakeFirstOrThrow();
    expect(fila).toEqual({
      carga_id: CARGA,
      suceso_id: SUCESO,
      estado: "huerfana",
      motivo: "sin-evidencia",
      version_encontrada: "v-1",
      huella_encontrada: HUELLA,
    });
  });

  it("REQ-SUC-010: crm_app no puede cambiar ni borrar una marca, salvo extender su conservación", async () => {
    await expect(
      base.dbApp.updateTable(TABLA).set({ estado: "fallida" }).where("carga_id", "=", CARGA).execute(),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.dbApp
        .updateTable(TABLA)
        .set({ huella_encontrada: "b".repeat(64) })
        .where("carga_id", "=", CARGA)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.dbApp.deleteFrom(TABLA).where("carga_id", "=", CARGA).execute()).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.pool.query(`delete from ${TABLA}`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query(`truncate ${TABLA}`)).rejects.toMatchObject({ code: "42501" });
    // Acortar la conservación tampoco.
    await expect(
      base.dbApp.updateTable(TABLA).set({ conservar_hasta: "2030-01-01" }).where("carga_id", "=", CARGA).execute(),
    ).rejects.toThrow();
    await base.dbApp.updateTable(TABLA).set({ conservar_hasta: "2097-02-28" }).where("carga_id", "=", CARGA).execute();
    const fila = await base.dbApp
      .selectFrom(TABLA)
      .select(["estado", "conservar_hasta"])
      .where("carga_id", "=", CARGA)
      .executeTakeFirstOrThrow();
    expect(fila.estado).toBe("huerfana");
    expect(String(fila.conservar_hasta)).toContain("2097");
  });

  it("REQ-SUC-010: una carga tiene una sola marca, del suceso de la carga", async () => {
    await expect(
      base.dbApp
        .insertInto(TABLA)
        .values(
          marca({ estado: "fallida", motivo: "archivo-ausente", version_encontrada: null, huella_encontrada: null }),
        )
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      base.dbApp
        .insertInto(TABLA)
        .values(marca({ carga_id: OTRA_CARGA, suceso_id: OTRO_SUCESO }))
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      base.dbApp
        .insertInto(TABLA)
        .values(marca({ carga_id: "evi_00000000-0000-4000-8000-000000003349" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("REQ-SUC-010: el estado y el motivo van juntos, y una fallida no tiene versión ni huella", async () => {
    // Fallida con versión: no.
    await expect(
      base.dbApp
        .insertInto(TABLA)
        .values(marca({ carga_id: OTRA_CARGA, estado: "fallida", motivo: "archivo-ausente" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    // Huérfana con el motivo de una fallida: no.
    await expect(
      base.dbApp
        .insertInto(TABLA)
        .values(marca({ carga_id: OTRA_CARGA, motivo: "archivo-ausente" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    // Un estado desconocido o una huella mal formada: no.
    await expect(
      base.dbApp
        .insertInto(TABLA)
        .values(marca({ carga_id: OTRA_CARGA, estado: "pendiente" as "huerfana" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.dbApp
        .insertInto(TABLA)
        .values(marca({ carga_id: OTRA_CARGA, huella_encontrada: "no-es-una-huella" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    await base.dbApp
      .insertInto(TABLA)
      .values(
        marca({
          carga_id: OTRA_CARGA,
          estado: "fallida",
          motivo: "archivo-ausente",
          version_encontrada: null,
          huella_encontrada: null,
        }),
      )
      .execute();
    await base.dbApp
      .insertInto(TABLA)
      .values(
        marca({
          carga_id: TERCERA_CARGA,
          suceso_id: OTRO_SUCESO,
          estado: "asentada",
          motivo: "evidencia-registrada",
        }),
      )
      .execute();
  });

  it("REQ-SUC-010: una marca fallida se corrige una sola vez a huérfana por subida tardía, con su versión y su huella; nada más cambia", async () => {
    const CUARTA = "evi_00000000-0000-4000-8000-000000003344";
    await base.dbApp.insertInto("sucesos.cargas_de_evidencia").values(carga(CUARTA, SUCESO)).execute();
    await base.dbApp
      .insertInto(TABLA)
      .values(
        marca({
          carga_id: CUARTA,
          estado: "fallida",
          motivo: "archivo-ausente",
          version_encontrada: null,
          huella_encontrada: null,
        }),
      )
      .execute();
    const corregir = (cambio: Record<string, unknown>) =>
      base.dbApp
        .updateTable(TABLA)
        .set(cambio as never)
        .where("carga_id", "=", CUARTA)
        .execute();
    // Sin huella, con otro motivo o cambiando la hora de la conciliación: no.
    await expect(
      corregir({ estado: "huerfana", motivo: "subida-tardia", version_encontrada: "v-9", huella_encontrada: null }),
    ).rejects.toThrow();
    await expect(
      corregir({ estado: "huerfana", motivo: "sin-evidencia", version_encontrada: "v-9", huella_encontrada: HUELLA }),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      corregir({
        estado: "huerfana",
        motivo: "subida-tardia",
        version_encontrada: "v-9",
        huella_encontrada: HUELLA,
        conciliada_en: "2027-04-11T10:05:00-03:00",
      }),
    ).rejects.toMatchObject({ code: "42501" });
    // Una subida tardía solo es de una huérfana.
    await expect(
      base.dbApp
        .insertInto(TABLA)
        .values(marca({ carga_id: OTRA_CARGA, estado: "asentada", motivo: "subida-tardia" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    await corregir({
      estado: "huerfana",
      motivo: "subida-tardia",
      version_encontrada: "v-9",
      huella_encontrada: HUELLA,
    });
    expect(
      await base.dbApp
        .selectFrom(TABLA)
        .select(["estado", "motivo", "version_encontrada", "huella_encontrada"])
        .where("carga_id", "=", CUARTA)
        .executeTakeFirstOrThrow(),
    ).toEqual({ estado: "huerfana", motivo: "subida-tardia", version_encontrada: "v-9", huella_encontrada: HUELLA });
    // Ya huérfana, es final.
    await expect(
      corregir({ estado: "fallida", motivo: "archivo-ausente", version_encontrada: null, huella_encontrada: null }),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(corregir({ version_encontrada: "v-10" })).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-SUC-010: crm_app no tiene el permiso de borrar la tabla", async () => {
    const { rows } = await base.pool.query(
      "select has_table_privilege('crm_app', $1, 'DELETE') as borra, has_table_privilege('crm_app', $1, 'INSERT') as agrega",
      [TABLA],
    );
    expect(rows[0]).toEqual({ borra: false, agrega: true });
  });
});
