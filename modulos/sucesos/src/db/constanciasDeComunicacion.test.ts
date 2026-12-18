// Autoría de lo comunicado, constancias y cumplimientos del reloj contra una base efímera real (T1-172; ADR 0006;
// migración 0028): como crm_app, la base no deja cambiar quién ni cuándo registró un envío, ni asociar la evidencia de
// otro suceso, ni reescribir una constancia o un cumplimiento.
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const id = (prefijo: string, n: number) => `${prefijo}_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SUCESO = id("suc", 1721);
const OTRO_SUCESO = id("suc", 1722);
const RELOJ = id("rel", 1721);
const COMUNICACION = id("com", 1721);
const EVIDENCIA = id("evi", 1721);
const EVIDENCIA_AJENA = id("evi", 1722);
const CONSTANCIA = id("cdc", 1721);
const CUMPLIMIENTO = id("cdr", 1721);
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });

const suceso = (sucesoId: string, numero: string) => ({
  id: sucesoId,
  numero,
  empresa_id: "concesionaria",
  linea: "belgrano",
  ramal: "c3",
  km: "138.420",
  clase: "accidente" as const,
  categoria: "descarrilamiento" as const,
  gravedad: "accidente_leve" as const,
  registro: "accidentes" as const,
  hora_suceso: "2027-04-10T08:15:00-03:00",
  hora_conocimiento: "2027-04-10T08:20:00-03:00",
  con_terceros: false,
  interrumpe: true,
  afecta_via_principal: true,
  registrado_por: "usuario:operador",
  conservar_hasta: CONSERVAR,
});

const evidencia = (evidenciaId: string, sucesoId: string) => ({
  id: evidenciaId,
  suceso_id: sucesoId,
  clave: `sucesos/${sucesoId}/${evidenciaId}`,
  version_archivo: "v1",
  huella: "b".repeat(64),
  tipo: "application/pdf",
  tamano: 1024,
  autor: "usuario:u-1",
  capturada_en: "2027-04-10T09:05:00-03:00",
  origen_de_captura: "declarada" as const,
  cargada_por: "usuario:u-1",
  conservar_hasta: CONSERVAR,
});

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  const db = base.dbApp;
  await db
    .insertInto("sucesos.sucesos")
    .values([suceso(SUCESO, "BEL-2027-1721"), suceso(OTRO_SUCESO, "BEL-2027-1722")])
    .execute();
  await db
    .insertInto("sucesos.relojes_del_suceso")
    .values({
      id: RELOJ,
      suceso_id: SUCESO,
      clave: "hecho_relevante",
      tipo: "hecho_relevante",
      inicio: "2027-04-10T08:20:00-03:00",
      vence: "2027-04-11T08:20:00-03:00",
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await db
    .insertInto("sucesos.comunicaciones_del_suceso")
    .values({
      id: COMUNICACION,
      suceso_id: SUCESO,
      tipo: "hecho_relevante",
      destino: "cnrt",
      papel: "destinatario",
      destinatario: "seguridad@cnrt.gob.ar",
      canal: "correo_electronico",
      asunto: "Hecho relevante · suceso BEL-2027-1721",
      texto: "Se informa el hecho relevante…",
      huella: "a".repeat(64),
      enviada_en: "2027-04-10T09:00:00-03:00",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:u-1",
      registrado_en: "2027-04-10T11:00:00-03:00",
    })
    .execute();
  await db
    .insertInto("sucesos.evidencias_del_suceso")
    .values([evidencia(EVIDENCIA, SUCESO), evidencia(EVIDENCIA_AJENA, OTRO_SUCESO)])
    .execute();
  await db
    .insertInto("sucesos.constancias_de_comunicacion")
    .values({
      id: CONSTANCIA,
      suceso_id: SUCESO,
      comunicacion_id: COMUNICACION,
      evidencia_id: EVIDENCIA,
      momento: "posterior",
      asociada_por: "usuario:u-1",
      asociada_en: "2027-04-10T12:00:00-03:00",
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await db
    .insertInto("sucesos.cumplimientos_de_reloj")
    .values({
      id: CUMPLIMIENTO,
      suceso_id: SUCESO,
      reloj_id: RELOJ,
      cumplido_en: "2027-04-10T11:00:00-03:00",
      motivo: "envio_retroactivo_sin_constancia",
      comunicacion_tipo: "hecho_relevante",
      registrado_por: "usuario:u-1",
      registrado_en: "2027-04-10T11:00:00-03:00",
      conservar_hasta: CONSERVAR,
    })
    .execute();
});

afterAll(() => base?.cerrar());

describe("autoría de lo comunicado", () => {
  it.each([
    ["registrado_por", { registrado_por: "usuario:otro" }],
    ["registrado_en", { registrado_en: "2027-04-10T09:01:00-03:00" }],
  ] as const)("REQ-SUC-006: la base no deja cambiar %s de una comunicación (42501)", async (_campo, cambio) => {
    await expect(
      base.dbApp.updateTable("sucesos.comunicaciones_del_suceso").set(cambio).where("id", "=", COMUNICACION).execute(),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no cambia") });
    const fila = await base.dbApp
      .selectFrom("sucesos.comunicaciones_del_suceso")
      .select(["registrado_por", "registrado_en"])
      .where("id", "=", COMUNICACION)
      .executeTakeFirstOrThrow();
    expect(fila).toEqual({ registrado_por: "usuario:u-1", registrado_en: new Date("2027-04-10T14:00:00Z") });
  });
});

describe("constancias y cumplimientos", () => {
  it("REQ-SUC-006: una constancia solo asocia una evidencia del mismo suceso que la comunicación", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.constancias_de_comunicacion")
        .values({
          id: id("cdc", 1722),
          suceso_id: SUCESO,
          comunicacion_id: COMUNICACION,
          evidencia_id: EVIDENCIA_AJENA,
          momento: "posterior",
          asociada_por: "usuario:u-1",
          asociada_en: "2027-04-10T12:00:00-03:00",
          conservar_hasta: CONSERVAR,
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
    // Ni declarándola del otro suceso: la comunicación no es de ese.
    await expect(
      base.dbApp
        .insertInto("sucesos.constancias_de_comunicacion")
        .values({
          id: id("cdc", 1723),
          suceso_id: OTRO_SUCESO,
          comunicacion_id: COMUNICACION,
          evidencia_id: EVIDENCIA_AJENA,
          momento: "posterior",
          asociada_por: "usuario:u-1",
          asociada_en: "2027-04-10T12:00:00-03:00",
          conservar_hasta: CONSERVAR,
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("REQ-SUC-006: la constancia y el cumplimiento no se modifican ni se borran (42501)", async () => {
    await expect(
      base.dbApp
        .updateTable("sucesos.constancias_de_comunicacion")
        .set({ asociada_en: "2027-04-10T09:00:00-03:00" })
        .where("id", "=", CONSTANCIA)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.dbApp
        .updateTable("sucesos.cumplimientos_de_reloj")
        .set({ cumplido_en: "2027-04-10T09:00:00-03:00" })
        .where("id", "=", CUMPLIMIENTO)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    for (const tabla of ["constancias_de_comunicacion", "cumplimientos_de_reloj"]) {
      await expect(base.pool.query(`delete from sucesos.${tabla}`)).rejects.toMatchObject({ code: "42501" });
    }
  });
});
