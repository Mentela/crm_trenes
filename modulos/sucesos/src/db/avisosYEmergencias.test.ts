// Las tablas de los avisos, la difusión validada, los contactos y recursos de emergencia y las alertas de los relojes
// (0009, T1-27) contra una base efímera real (ADR 0006), como crm_app: lo que constata no se modifica ni se borra, el
// aviso cita una validación de su mismo suceso y la base exige la jurisdicción de los contactos de emergencias.
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const SUCESO = "suc_00000000-0000-4000-8000-000000000027";
const VALIDACION = "vdi_00000000-0000-4000-8000-000000000001";
const AVISO = "avi_00000000-0000-4000-8000-000000000001";
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });
const HUELLA = "a".repeat(64);

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  const db = base.dbApp;
  await db
    .insertInto("sucesos.sucesos")
    .values({
      id: SUCESO,
      numero: "BEL-2027-0027",
      empresa_id: "concesionaria",
      linea: "belgrano",
      ramal: "c3",
      km: "210.500",
      clase: "accidente",
      categoria: "descarrilamiento",
      subtipo: "falla_tecnica",
      gravedad: "accidente_leve",
      registro: "accidentes",
      hora_suceso: "2027-07-06T10:00:00-03:00",
      hora_conocimiento: "2027-07-06T10:10:00-03:00",
      con_terceros: false,
      interrumpe: true,
      registrado_por: "usuario:u",
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await db
    .insertInto("sucesos.validaciones_de_difusion")
    .values({
      id: VALIDACION,
      suceso_id: SUCESO,
      destino: "operadores_ramal",
      huella: HUELLA,
      validado_por: "usuario:u",
      conservar_hasta: CONSERVAR,
    })
    .execute();
});

afterAll(() => base?.cerrar());

const aviso = (cambios: Record<string, unknown> = {}) => ({
  id: AVISO,
  suceso_id: SUCESO,
  tipo: "interrupcion" as const,
  destino: "operadores_ramal",
  motivo: "Aviso de interrupción a los operadores",
  norma: "Contrato 7.3.9",
  obligatorio: true,
  destinatario: "Operadores del ramal",
  canal: "correo_electronico",
  enviado_en: "2027-07-06T10:30:00-03:00",
  huella: HUELLA,
  validacion_id: VALIDACION,
  conservar_hasta: CONSERVAR,
  registrado_por: "usuario:u",
  ...cambios,
});

describe("avisos y difusión (0009)", () => {
  it("REQ-SUC-025: un aviso no cita la validación de otro suceso", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.avisos_del_suceso")
        .values(
          aviso({
            id: "avi_00000000-0000-4000-8000-000000000099",
            validacion_id: "vdi_00000000-0000-4000-8000-000000000099",
          }),
        )
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("REQ-SUC-025: el aviso y la validación que cita no se modifican ni se borran", async () => {
    await base.dbApp.insertInto("sucesos.avisos_del_suceso").values(aviso()).execute();
    await expect(
      base.dbApp
        .updateTable("sucesos.avisos_del_suceso")
        .set({ destinatario: "otro" })
        .where("id", "=", AVISO)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.dbApp
        .updateTable("sucesos.validaciones_de_difusion")
        .set({ huella: "b".repeat(64) })
        .where("id", "=", VALIDACION)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.dbApp.deleteFrom("sucesos.validaciones_de_difusion").execute()).rejects.toMatchObject({
      code: "42501",
    });
  });
});

describe("contactos de emergencia (0009)", () => {
  const contacto = (id: string, cambios: Record<string, unknown>) => ({
    id,
    empresa_id: "concesionaria",
    linea: "belgrano",
    ramal: "c3",
    tipo: "policia" as const,
    denominacion: "Comisaría",
    telefono: "911",
    conservar_hasta: CONSERVAR,
    registrado_por: "usuario:u",
    ...cambios,
  });

  it("REQ-SUC-023: un contacto de emergencias lleva provincia y uno del ramal no lleva jurisdicción; no se borran", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.contactos_de_emergencia")
        .values(contacto("cem_00000000-0000-4000-8000-000000000001", { provincia: null }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.dbApp
        .insertInto("sucesos.contactos_de_emergencia")
        .values(contacto("cem_00000000-0000-4000-8000-000000000002", { tipo: "guardia_legal", provincia: "AR-B" }))
        .execute(),
    ).rejects.toMatchObject({ code: "23514" });
    await base.dbApp
      .insertInto("sucesos.contactos_de_emergencia")
      .values(contacto("cem_00000000-0000-4000-8000-000000000003", { provincia: "AR-B" }))
      .execute();
    await expect(base.dbApp.deleteFrom("sucesos.contactos_de_emergencia").execute()).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      base.dbApp
        .updateTable("sucesos.contactos_de_emergencia")
        .set({ empresa_id: "otra" })
        .where("id", "=", "cem_00000000-0000-4000-8000-000000000003")
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
