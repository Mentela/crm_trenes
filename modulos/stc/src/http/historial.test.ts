// Historial del sistema conectado de cada línea contra PostgreSQL real (ADR 0006), con `fastify.inject`: la renovación
// de la licencia se carga por adelantado sin tocar la vigente, un cambio de sistema con fecha futura no reemplaza al
// actual hasta esa fecha, y el arranque y los avisos toman el instrumento vigente a cada fecha (REQ-STC-002, T1-93).
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluarConfiguracionDeArranque } from "../aplicacion/arranque.ts";
import { avisarVencimientosDeLicencias } from "../aplicacion/avisos.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const SISTEMAS = "/stc/sistemas-conectados";

/** Mediodía argentino de una fecha. */
const el = (fecha: string) => new Date(`${fecha}T12:00:00-03:00`);

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(USUARIOS.concesionario, "POST", SISTEMAS, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string; version: number };
}

async function renovar(sistemaId: string, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(USUARIOS.concesionario, "POST", `${SISTEMAS}/${sistemaId}/renovaciones`, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string; version: number };
}

async function eventos(tipo: string, campo: string, id: string) {
  const { rows } = await entorno.base.pool.query<{ datos: Record<string, unknown> }>(
    "select datos from eventos.outbox where tipo = $1 and datos->>$2 = $3 order by seq",
    [tipo, campo, id],
  );
  return rows.map((r) => r.datos);
}

async function auditados(recurso: string) {
  const { rows } = await entorno.base.pool.query<{ accion: string; actor: string; antes: unknown; despues: unknown }>(
    "select accion, actor, antes, despues from auditoria.registro where recurso = $1 order by secuencia",
    [recurso],
  );
  return rows;
}

const arranque = (fecha: Date, linea: string) =>
  evaluarConfiguracionDeArranque(entorno.db, { empresa: "concesionaria", ahora: fecha, lineas: [linea] });

const L1 = { tipo: "licencia", referencia: "LIC-BCYL-1", vigenteDesde: "2027-01-01", venceEl: "2028-12-31" };
const L2 = { tipo: "licencia", referencia: "LIC-BCYL-2", vigenteDesde: "2029-01-01", venceEl: "2030-12-31" };

describe("renovación de la licencia cargada por adelantado", () => {
  let belgrano: { id: string; version: number };
  let renovacion: { id: string; version: number };

  beforeAll(async () => {
    belgrano = await crear({
      linea: "belgrano",
      tipo: "stc_bcyl",
      nombre: "STC de BCyL",
      instrumento: L1,
      rigeDesde: "2027-03-01",
    });
  });

  it("REQ-STC-002: el aviso de 90 días sale para la licencia vigente mientras no hay renovación", async () => {
    const avisos = await avisarVencimientosDeLicencias(entorno.db, el("2028-10-02"));
    expect(avisos).toEqual([
      expect.objectContaining({ sistemaId: belgrano.id, referencia: "LIC-BCYL-1", umbralDias: 90, restanteDias: 90 }),
    ]);
  });

  it("REQ-STC-002: la renovación cargada un mes antes del vencimiento queda en el historial sin tocar la vigente", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", `${SISTEMAS}/${belgrano.id}/renovaciones`, L2);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    renovacion = respuesta.json();
    expect(respuesta.headers.location).toBe(`${SISTEMAS}/${belgrano.id}/renovaciones/${renovacion.id}`);
    expect(renovacion).toMatchObject({
      id: expect.stringMatching(/^ren_/),
      sistemaId: belgrano.id,
      empresaId: "concesionaria",
      linea: "belgrano",
      ...L2,
      conservarHasta: "2087-02-28",
      version: 1,
      registradoPor: "usuario:u-concesionario",
    });

    // El sistema y su licencia vigente no cambian: ni su versión.
    const sistema = (await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}/${belgrano.id}`)).json();
    expect(sistema).toMatchObject({ instrumento: L1, version: 1, renovaciones: [expect.objectContaining(L2)] });

    expect(await auditados(`stc.renovacion/${renovacion.id}`)).toEqual([
      expect.objectContaining({ accion: "crear", actor: "usuario:u-concesionario" }),
    ]);
    expect(await eventos("stc.renovacion-registrada", "renovacionId", renovacion.id)).toEqual([
      {
        renovacionId: renovacion.id,
        sistemaId: belgrano.id,
        empresaId: "concesionaria",
        linea: "belgrano",
        ...L2,
        conservarHasta: "2087-02-28",
      },
    ]);
  });

  it("REQ-STC-002: el arranque toma el instrumento vigente a cada fecha: la licencia actual hasta que vence, después la renovación", async () => {
    expect((await arranque(el("2028-12-01"), "belgrano")).permite).toBe(true);
    expect((await arranque(el("2028-12-31"), "belgrano")).permite).toBe(true);
    expect((await arranque(new Date("2029-01-01T00:30:00-03:00"), "belgrano")).permite).toBe(true);
    expect((await arranque(el("2031-01-01"), "belgrano")).problemas).toEqual([
      expect.objectContaining({ motivo: "instrumento-vencido", detalle: expect.stringContaining("LIC-BCYL-2") }),
    ]);
  });

  it("REQ-STC-002: si la renovación ya rige desde el vencimiento, el aviso de 30 días no sale; el de la renovación, a su tiempo", async () => {
    expect(await avisarVencimientosDeLicencias(entorno.db, el("2028-12-01"))).toEqual([]);
    expect(await avisarVencimientosDeLicencias(entorno.db, el("2030-10-02"))).toEqual([
      expect.objectContaining({
        sistemaId: belgrano.id,
        referencia: "LIC-BCYL-2",
        venceEl: "2030-12-31",
        umbralDias: 90,
      }),
    ]);
  });

  it("REQ-STC-002: corregir la renovación queda auditado con el antes y el después, y se publica", async () => {
    const respuesta = await pedir(
      USUARIOS.concesionario,
      "PATCH",
      `${SISTEMAS}/${belgrano.id}/renovaciones/${renovacion.id}`,
      { version: 1, referencia: " LIC-BCYL-2-BIS " },
    );
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({ referencia: "LIC-BCYL-2-BIS", version: 2 });
    const auditoria = await auditados(`stc.renovacion/${renovacion.id}`);
    expect(auditoria.map((a) => a.accion)).toEqual(["crear", "modificar"]);
    expect(auditoria[1]).toMatchObject({
      antes: expect.objectContaining({ referencia: "LIC-BCYL-2" }),
      despues: expect.objectContaining({ referencia: "LIC-BCYL-2-BIS" }),
    });
    expect(await eventos("stc.renovacion-actualizada", "renovacionId", renovacion.id)).toEqual([
      expect.objectContaining({ referencia: "LIC-BCYL-2-BIS", cambios: ["referencia"], version: 2 }),
    ]);

    const vieja = await pedir(
      USUARIOS.concesionario,
      "PATCH",
      `${SISTEMAS}/${belgrano.id}/renovaciones/${renovacion.id}`,
      {
        version: 1,
        referencia: "X",
      },
    );
    expect(vieja.statusCode).toBe(409);
    const invalida = await pedir(
      USUARIOS.concesionario,
      "PATCH",
      `${SISTEMAS}/${belgrano.id}/renovaciones/${renovacion.id}`,
      {
        version: 2,
        venceEl: "2028-01-01",
      },
    );
    expect(invalida.statusCode).toBe(422);
    expect(invalida.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["venceEl"]);
  });

  it("REQ-STC-002: una renovación repetida da 409 y una inválida da 422 con todas las faltas", async () => {
    await renovar(belgrano.id, { ...L2, referencia: "LIC-BCYL-3", vigenteDesde: "2031-01-01", venceEl: "2032-12-31" });
    const repetida = await pedir(USUARIOS.concesionario, "POST", `${SISTEMAS}/${belgrano.id}/renovaciones`, {
      ...L2,
      referencia: "LIC-BCYL-3",
      vigenteDesde: "2031-01-01",
      venceEl: "2032-12-31",
    });
    expect(repetida.statusCode).toBe(409);
    const invalida = await pedir(USUARIOS.concesionario, "POST", `${SISTEMAS}/${belgrano.id}/renovaciones`, {
      tipo: "licencia",
      referencia: " ",
      vigenteDesde: "2031-02-30",
      venceEl: "2031-01-01",
    });
    expect(invalida.statusCode).toBe(422);
    expect(invalida.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["referencia", "vigenteDesde"]);
  });

  it("REQ-STC-002: separación de funciones: un operador o un subcontratista no cargan ni corrigen renovaciones (403)", async () => {
    for (const usuario of [USUARIOS.operador, USUARIOS.subcontratista]) {
      const alta = await pedir(usuario, "POST", `${SISTEMAS}/${belgrano.id}/renovaciones`, {
        ...L2,
        referencia: "LIC-AJENA",
      });
      expect(alta.statusCode).toBe(403);
      const cambio = await pedir(usuario, "PATCH", `${SISTEMAS}/${belgrano.id}/renovaciones/${renovacion.id}`, {
        version: 2,
        referencia: "LIC-AJENA",
      });
      expect(cambio.statusCode).toBe(403);
    }
  });

  it("REQ-STC-002: un concesionario de otra empresa recibe 404 al renovar o corregir lo ajeno, y la CNRT 403", async () => {
    const alta = await pedir(USUARIOS.otraEmpresa, "POST", `${SISTEMAS}/${belgrano.id}/renovaciones`, L2);
    expect(alta.statusCode).toBe(404);
    const cambio = await pedir(
      USUARIOS.otraEmpresa,
      "PATCH",
      `${SISTEMAS}/${belgrano.id}/renovaciones/${renovacion.id}`,
      {
        version: 2,
        referencia: "X",
      },
    );
    expect(cambio.statusCode).toBe(404);
    const cnrt = await pedir(USUARIOS.cnrt, "POST", `${SISTEMAS}/${belgrano.id}/renovaciones`, L2);
    expect(cnrt.statusCode).toBe(403);
    // Una renovación pedida por otro sistema no existe.
    const otroSistema = await pedir(
      USUARIOS.concesionario,
      "PATCH",
      `${SISTEMAS}/sco_no-existe/renovaciones/${renovacion.id}`,
      {
        version: 2,
        referencia: "X",
      },
    );
    expect(otroSistema.statusCode).toBe(404);
  });
});

describe("renovación con hueco y aviso visto por primera vez con 30 días o menos", () => {
  let urquiza: { id: string };

  beforeAll(async () => {
    urquiza = await crear({
      linea: "urquiza",
      tipo: "alternativo",
      nombre: "Sistema alternativo",
      instrumento: { tipo: "contrato", referencia: "C-1", vigenteDesde: "2027-01-01", venceEl: "2028-06-30" },
      rigeDesde: "2027-03-01",
    });
    // La renovación ya está cargada, pero empieza un mes después del vencimiento: la línea queda sin cubrir.
    await renovar(urquiza.id, {
      tipo: "contrato",
      referencia: "C-2",
      vigenteDesde: "2028-08-01",
      venceEl: "2030-07-31",
    });
  });

  it("REQ-STC-002: los avisos siguen saliendo para el instrumento vigente aunque ya esté cargada la renovación, y la primera vez con 30 días o menos solo sale el de 30", async () => {
    const avisos = await avisarVencimientosDeLicencias(entorno.db, el("2028-06-10"));
    expect(avisos.filter((a) => a.sistemaId === urquiza.id)).toEqual([
      expect.objectContaining({ referencia: "C-1", venceEl: "2028-06-30", umbralDias: 30, restanteDias: 20 }),
    ]);
    expect(await avisarVencimientosDeLicencias(entorno.db, el("2028-06-11"))).toEqual([]);
    expect((await arranque(el("2028-07-15"), "urquiza")).problemas).toEqual([
      expect.objectContaining({ motivo: "instrumento-vencido", detalle: expect.stringContaining("C-1") }),
    ]);
    expect((await arranque(el("2028-08-01"), "urquiza")).permite).toBe(true);
  });

  it("REQ-STC-002: el simulador no lleva renovaciones, y un sistema con renovaciones no pasa a ser el simulador (422)", async () => {
    const simulador = await crear({
      linea: "san-martin",
      tipo: "simulador",
      nombre: "Simulador",
      instrumento: null,
      rigeDesde: "2027-03-01",
    });
    const renovarSimulador = await pedir(
      USUARIOS.concesionario,
      "POST",
      `${SISTEMAS}/${simulador.id}/renovaciones`,
      L2,
    );
    expect(renovarSimulador.statusCode).toBe(422);
    expect(renovarSimulador.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["tipo"]);

    const aSimulador = await pedir(USUARIOS.concesionario, "PATCH", `${SISTEMAS}/${urquiza.id}`, {
      version: 1,
      tipo: "simulador",
      instrumento: null,
    });
    expect(aSimulador.statusCode).toBe(422);
    expect(aSimulador.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["renovaciones"]);
  });
});

describe("cambio de sistema con fecha futura", () => {
  it("REQ-STC-002: un sistema nuevo que rige más adelante no reemplaza al actual hasta esa fecha", async () => {
    // San Martín tiene el simulador desde 2027-03-01 (bloque anterior); el STC de BCyL rige desde el 1 de septiembre.
    const nuevo = await crear({
      linea: "san-martin",
      tipo: "stc_bcyl",
      nombre: "STC de BCyL",
      instrumento: { tipo: "licencia", referencia: "LIC-SM-1", vigenteDesde: "2027-09-01", venceEl: "2029-08-31" },
      rigeDesde: "2027-09-01",
    });
    expect((await arranque(el("2027-08-31"), "san-martin")).problemas).toEqual([
      expect.objectContaining({ motivo: "simulador" }),
    ]);
    expect((await arranque(new Date("2027-09-01T00:30:00-03:00"), "san-martin")).permite).toBe(true);

    const historial = (await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}?linea=san-martin`)).json().sistemas;
    expect(historial.map((s: { tipo: string; rigeDesde: string }) => [s.tipo, s.rigeDesde]).sort()).toEqual([
      ["simulador", "2027-03-01"],
      ["stc_bcyl", "2027-09-01"],
    ]);
    expect(historial.find((s: { id: string }) => s.id === nuevo.id)).toMatchObject({ version: 1 });
  });

  it("REQ-STC-002: una configuración nueva con la misma licencia no repite el aviso ya emitido en la línea", async () => {
    const enSanMartin = async (fecha: string) =>
      (await avisarVencimientosDeLicencias(entorno.db, el(fecha))).filter((a) => a.linea === "san-martin");
    const a90 = await enSanMartin("2029-06-02");
    expect(a90.map((a) => [a.referencia, a.umbralDias])).toEqual([["LIC-SM-1", 90]]);
    // Se corrige el nombre del sistema con una configuración nueva que rige desde julio, con la misma licencia.
    const renombrado = await crear({
      linea: "san-martin",
      tipo: "stc_bcyl",
      nombre: "STC de BCyL (San Martín)",
      instrumento: { tipo: "licencia", referencia: "LIC-SM-1", vigenteDesde: "2027-09-01", venceEl: "2029-08-31" },
      rigeDesde: "2029-07-01",
    });
    expect(await enSanMartin("2029-07-02")).toEqual([]);
    expect(await enSanMartin("2029-08-01")).toEqual([
      expect.objectContaining({ sistemaId: renombrado.id, referencia: "LIC-SM-1", umbralDias: 30 }),
    ]);
  });
});
