// Las tablas del vínculo con el convenio de pasajeros y de las demandas (0014, T1-32) contra una base efímera real
// (ADR 0006), como crm_app: nada se borra, el vínculo no cambia, la demanda no cambia y su aviso se completa una sola
// vez y entero, y los convenios son los del catálogo del dominio.
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import { IDS_DE_CONVENIOS } from "../dominio/convenios.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const SUCESO = "suc_00000000-0000-4000-8000-000000000032";
const VINCULO = "vcp_00000000-0000-4000-8000-000000000001";
const DEMANDA = "dem_00000000-0000-4000-8000-000000000001";
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });

const aviso = {
  aviso_enviado_en: "2027-07-09T09:00:00-03:00",
  aviso_medio: "carta_documento" as const,
  aviso_destinatario: "SOFSE",
  copia_nombre: "demanda.pdf",
  copia_huella: "a".repeat(64),
  constancia_referencia: "CD 1",
  constancia_huella: "b".repeat(64),
  aviso_registrado_por: "usuario:legales",
  aviso_registrado_en: "2027-07-09T10:00:00-03:00",
};

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  const db = base.dbApp;
  await db
    .insertInto("sucesos.sucesos")
    .values({
      id: SUCESO,
      numero: "BEL-2027-0032",
      empresa_id: "concesionaria",
      linea: "belgrano",
      ramal: "c13",
      km: "1100.000",
      clase: "accidente",
      categoria: "descarrilamiento",
      gravedad: "accidente_leve",
      registro: "accidentes",
      hora_suceso: "2027-07-06T10:00:00-03:00",
      hora_conocimiento: "2027-07-06T10:10:00-03:00",
      con_terceros: false,
      interrumpe: false,
      registrado_por: "usuario:operador",
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await db
    .insertInto("sucesos.vinculos_con_convenio")
    .values({
      id: VINCULO,
      suceso_id: SUCESO,
      convenio: "salta-2025",
      tren: "Tren 101",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:operador",
    })
    .execute();
  await db
    .insertInto("sucesos.demandas_del_suceso")
    .values({
      id: DEMANDA,
      suceso_id: SUCESO,
      vinculo_id: VINCULO,
      tipo: "demanda",
      referencia: "Expte. 1/2027",
      recibida_en: "2027-07-08T09:00:00-03:00",
      plazo: "2_dias_habiles",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:legales",
    })
    .execute();
});

afterAll(() => base?.cerrar());

describe("vínculos con convenio y demandas", () => {
  it("REQ-SUC-028: la base acepta solo los convenios del catálogo del dominio y un vínculo por suceso, que no cambia", async () => {
    const { rows } = await sql<{ definicion: string }>`
      select pg_get_constraintdef(oid) as definicion from pg_constraint
      where conrelid = 'sucesos.vinculos_con_convenio'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%convenio%'`.execute(
      base.db,
    );
    const enLaBase = [...(rows[0]?.definicion ?? "").matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
    expect(enLaBase.sort()).toEqual([...IDS_DE_CONVENIOS].sort());

    const db = base.dbApp;
    await expect(
      db
        .insertInto("sucesos.vinculos_con_convenio")
        .values({
          id: "vcp_00000000-0000-4000-8000-000000000002",
          suceso_id: SUCESO,
          convenio: "chaco-2025",
          tren: "Tren 7",
          conservar_hasta: CONSERVAR,
          registrado_por: "usuario:operador",
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      db.updateTable("sucesos.vinculos_con_convenio").set({ tren: "Tren 9" }).where("id", "=", VINCULO).execute(),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.deleteFrom("sucesos.vinculos_con_convenio").where("id", "=", VINCULO).execute(),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-SUC-029: lo recibido no cambia, el aviso va entero y una sola vez, y nada se borra", async () => {
    const db = base.dbApp;
    await expect(
      db
        .updateTable("sucesos.demandas_del_suceso")
        .set({ recibida_en: "2027-07-08T12:00:00-03:00" })
        .where("id", "=", DEMANDA)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    // Sin la constancia, el aviso no entra.
    await expect(
      db
        .updateTable("sucesos.demandas_del_suceso")
        .set({ ...aviso, constancia_referencia: null, constancia_huella: null })
        .where("id", "=", DEMANDA)
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    await db.updateTable("sucesos.demandas_del_suceso").set(aviso).where("id", "=", DEMANDA).execute();
    await expect(
      db
        .updateTable("sucesos.demandas_del_suceso")
        .set({ aviso_destinatario: "Otro" })
        .where("id", "=", DEMANDA)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.deleteFrom("sucesos.demandas_del_suceso").where("id", "=", DEMANDA).execute(),
    ).rejects.toMatchObject({ code: "42501" });
    const fila = await db
      .selectFrom("sucesos.demandas_del_suceso")
      .select(["aviso_destinatario", "referencia"])
      .where("id", "=", DEMANDA)
      .executeTakeFirstOrThrow();
    expect(fila).toEqual({ aviso_destinatario: "SOFSE", referencia: "Expte. 1/2027" });
  });
});
