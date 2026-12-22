// La validación de un envío y el cumplimiento validado contra una base efímera real (T1-358; REQ-SUC-006; contrato
// 24.3.1; ADR 0006; migración 0030), con SQL directo como crm_app: la base no deja cambiar lo decidido, ni sacar el reloj
// de «a validar» sin la decisión de cada destino, ni decidir a quien registró el envío o cargó o asoció su evidencia.
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos> | undefined;

const id = (prefijo: string, n: number) => `${prefijo}_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SUCESO = id("suc", 3581);
const RELOJ = id("rel", 3581);
const CONCEDENTE = id("com", 3581);
const CNRT = id("com", 3582);
const EVIDENCIA = id("evi", 3581);
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });
const DECLARADA = "2027-04-10T20:00:00-03:00";
const VENCE = "2027-04-11T08:20:00-03:00";
const REGISTRO = "2027-04-11T11:00:00-03:00";

const db = () => {
  if (!base) throw new Error("Falta la base");
  return base.dbApp;
};

const comunicacion = (comunicacionId: string, destino: string) => ({
  id: comunicacionId,
  suceso_id: SUCESO,
  tipo: "hecho_relevante" as const,
  destino,
  papel: "destinatario" as const,
  destinatario: `mesa@${destino}.gob.ar`,
  canal: "correo_electronico",
  asunto: "Hecho relevante · suceso BEL-2027-3581",
  texto: "Se informa el hecho relevante…",
  huella: "a".repeat(64),
  enviada_en: DECLARADA,
  conservar_hasta: CONSERVAR,
  registrado_por: "usuario:registra",
  registrado_en: REGISTRO,
});

const constancia = (n: number, comunicacionId: string, evidenciaId = EVIDENCIA) => ({
  id: id("cdc", n),
  suceso_id: SUCESO,
  comunicacion_id: comunicacionId,
  evidencia_id: evidenciaId,
  momento: "posterior" as const,
  asociada_por: "usuario:asocia",
  asociada_en: REGISTRO,
  conservar_hasta: CONSERVAR,
});

const evidencia = (n: number) => ({
  id: id("evi", n),
  suceso_id: SUCESO,
  clave: `sucesos/${SUCESO}/${n}`,
  version_archivo: "v1",
  huella: "b".repeat(64),
  tipo: "application/pdf",
  tamano: 1024,
  autor: "usuario:carga",
  capturada_en: DECLARADA,
  origen_de_captura: "declarada" as const,
  cargada_por: "usuario:carga",
  conservar_hasta: CONSERVAR,
});

const decidir = (
  n: number,
  comunicacionId: string,
  cambios: { decidida_por?: string; cargo_ocupado?: string; decision?: "rechazada" } = {},
) =>
  db()
    .insertInto("sucesos.validaciones_de_comunicacion")
    .values({
      id: id("vdc", n),
      suceso_id: SUCESO,
      comunicacion_id: comunicacionId,
      decision: "aprobada",
      fundamento: "El acuse trae la hora del servidor de correo",
      cargo_ocupado: "jefe_up@belgrano",
      decidida_por: "usuario:jefe",
      decidida_en: "2027-04-12T10:00:00-03:00",
      conservar_hasta: CONSERVAR,
      ...cambios,
    })
    .execute();

const cumplir = (cambios: { cumplido_en?: string; a_validar_en?: string | null; vence?: string }) =>
  db().updateTable("sucesos.relojes_del_suceso").set(cambios).where("id", "=", RELOJ).execute();

const historial = (
  n: number,
  motivo: "validacion_aprobada" | "validacion_rechazada" | "constancia_asociada_a_validar",
  cumplido_en = DECLARADA,
) =>
  db()
    .insertInto("sucesos.cumplimientos_de_reloj")
    .values({
      id: id("cdr", n),
      suceso_id: SUCESO,
      reloj_id: RELOJ,
      cumplido_en,
      motivo,
      comunicacion_tipo: "hecho_relevante",
      registrado_por: "usuario:jefe",
      registrado_en: "2027-04-12T10:00:00-03:00",
      conservar_hasta: CONSERVAR,
    })
    .execute();

const inalterable = { code: "42501" };

// Cada test parte de un envío a validar con la evidencia de los dos destinos: lo decidido no se puede deshacer.
beforeEach(async () => {
  await base?.cerrar();
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  await db()
    .insertInto("sucesos.sucesos")
    .values({
      id: SUCESO,
      numero: "BEL-2027-3581",
      empresa_id: "concesionaria",
      linea: "belgrano",
      ramal: "c3",
      km: "138.420",
      clase: "accidente",
      categoria: "descarrilamiento",
      gravedad: "accidente_leve",
      registro: "accidentes",
      hora_suceso: "2027-04-10T08:15:00-03:00",
      hora_conocimiento: "2027-04-10T08:20:00-03:00",
      con_terceros: false,
      interrumpe: true,
      afecta_via_principal: true,
      registrado_por: "usuario:registra",
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await db()
    .insertInto("sucesos.relojes_del_suceso")
    .values({
      id: RELOJ,
      suceso_id: SUCESO,
      clave: "hecho_relevante",
      tipo: "hecho_relevante",
      inicio: "2027-04-10T08:20:00-03:00",
      vence: VENCE,
      cumplido_en: REGISTRO,
      a_validar_en: DECLARADA,
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await db()
    .insertInto("sucesos.comunicaciones_del_suceso")
    .values([comunicacion(CONCEDENTE, "concedente"), comunicacion(CNRT, "cnrt")])
    .execute();
  await db()
    .insertInto("sucesos.evidencias_del_suceso")
    .values([evidencia(3581), evidencia(3582)])
    .execute();
  await db()
    .insertInto("sucesos.constancias_de_comunicacion")
    .values([constancia(1, CONCEDENTE), constancia(2, CNRT)])
    .execute();
});

afterAll(() => base?.cerrar());

describe("lo validado no cambia", () => {
  it("REQ-SUC-006: una decisión no se modifica, no se borra ni se repite", async () => {
    await decidir(1, CNRT);
    await expect(
      db().updateTable("sucesos.validaciones_de_comunicacion").set({ decision: "rechazada" }).execute(),
    ).rejects.toMatchObject(inalterable);
    await expect(base?.pool.query("delete from sucesos.validaciones_de_comunicacion")).rejects.toMatchObject(
      inalterable,
    );
    await expect(base?.pool.query("truncate sucesos.validaciones_de_comunicacion")).rejects.toMatchObject(inalterable);
    await expect(decidir(2, CNRT, { decidida_por: "usuario:otro-jefe" })).rejects.toMatchObject({ code: "23505" });
    // Ni se le suma otra evidencia al envío decidido; al otro, sí.
    const insertar = (n: number, comunicacionId: string) =>
      db()
        .insertInto("sucesos.constancias_de_comunicacion")
        .values(constancia(n, comunicacionId, id("evi", 3582)))
        .execute();
    await expect(insertar(3, CNRT)).rejects.toMatchObject(inalterable);
    await insertar(4, CONCEDENTE);
  });

  it("REQ-SUC-006: el reloj no sale de «a validar» sin la decisión de cada destino, y validado no cambia más", async () => {
    const aprobado = { cumplido_en: DECLARADA, a_validar_en: null };
    await expect(cumplir(aprobado)).rejects.toMatchObject(inalterable);
    await decidir(1, CONCEDENTE);
    await expect(cumplir(aprobado)).rejects.toMatchObject(inalterable);
    await expect(historial(1, "validacion_aprobada")).rejects.toMatchObject(inalterable);

    await decidir(2, CNRT);
    await cumplir(aprobado);
    await historial(2, "validacion_aprobada");
    for (const cambio of [{ cumplido_en: REGISTRO }, { a_validar_en: DECLARADA }, { vence: REGISTRO }]) {
      await expect(cumplir(cambio), JSON.stringify(cambio)).rejects.toMatchObject(inalterable);
    }
    // Tampoco se agrega otro cumplimiento detrás: el último es el que lee el estado de situación.
    await expect(historial(3, "constancia_asociada_a_validar")).rejects.toMatchObject(inalterable);
    // La conservación sí se extiende.
    await db()
      .updateTable("sucesos.relojes_del_suceso")
      .set({ conservar_hasta: conservarHasta({ finDeConcesion: "2080-02-28" }) })
      .where("id", "=", RELOJ)
      .execute();
  });
});

describe("un destino rechazado", () => {
  it("REQ-SUC-006: con un destino rechazado el reloj sale de «a validar» sin el otro, solo como rechazado y a la hora del registro", async () => {
    await decidir(1, CONCEDENTE, { decision: "rechazada" });
    await expect(cumplir({ cumplido_en: DECLARADA, a_validar_en: null })).rejects.toMatchObject(inalterable);
    await expect(historial(1, "validacion_aprobada", REGISTRO)).rejects.toMatchObject(inalterable);
    await cumplir({ a_validar_en: null });
    await historial(2, "validacion_rechazada", REGISTRO);
    await expect(cumplir({ a_validar_en: DECLARADA })).rejects.toMatchObject(inalterable);
    // La decisión que falta se registra igual (contrato 24.3.3).
    await decidir(2, CNRT);
  });
});

describe("quién y qué se valida", () => {
  it.each(["usuario:registra", "usuario:carga", "usuario:asocia"])(
    "REQ-SUC-006: la base rechaza la decisión de %s, que intervino en el envío",
    async (decidida_por) => {
      await expect(decidir(1, CNRT, { decidida_por })).rejects.toMatchObject({ code: "23514" });
    },
  );

  it("REQ-SUC-006: la decisión lleva el cargo de Jefe de UP y un envío con evidencia", async () => {
    await expect(decidir(1, CNRT, { cargo_ocupado: "referente_so@belgrano" })).rejects.toMatchObject({ code: "23514" });
    const sinEvidencia = id("com", 3583);
    await db()
      .insertInto("sucesos.comunicaciones_del_suceso")
      .values({ ...comunicacion(sinEvidencia, "art"), tipo: "arrollamiento" })
      .execute();
    await expect(decidir(2, sinEvidencia)).rejects.toMatchObject({ code: "23514" });
  });
});
