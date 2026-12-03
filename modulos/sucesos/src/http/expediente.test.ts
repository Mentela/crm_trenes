// Expediente del suceso (T1-24) contra PostgreSQL real (ADR 0006) con `fastify.inject`: documentos de los
// formularios del SO-PE-001, sus versiones y firmas, el acta conjunta con el operador, el reloj de 5 días hábiles y la
// presentación solo con el expediente completo. Cada escenario usa su propia empresa.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");

/** Martes 6 de julio de 2027: el viernes 9 es feriado nacional (Independencia, inamovible). */
const HORA_DEL_SUCESO = "2027-07-06T10:00:00-03:00";

const incidente = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  interrumpe: false,
  ...cambios,
});

const descarrilamiento = () =>
  incidente({
    clase: "accidente",
    categoria: "descarrilamiento",
    subtipo: "falla_tecnica",
    gravedad: "accidente_leve",
    interrumpe: true,
  });

/** Colisión con un vehículo en zona de vía: con terceros, pide el informe /03 y la denuncia. */
const conTerceros = () =>
  incidente({ clase: "accidente", categoria: "colision", subtipo: "zona_via", gravedad: "accidente_leve" });

async function suceso(usuario: Usuario, cuerpo: Record<string, unknown>, datos: Record<string, unknown> = {}) {
  const alta = await pedir(usuario, "POST", "/sucesos", cuerpo);
  expect(alta.statusCode, alta.body).toBe(201);
  const id = alta.json().id as string;
  const abierto = await pedir(usuario, "POST", `/sucesos/${id}/expediente`, {
    conOperador: false,
    conDanos: false,
    pasoANivel: null,
    ...datos,
  });
  expect(abierto.statusCode, abierto.body).toBe(201);
  return id;
}

async function documento(usuario: Usuario, sucesoId: string, tipo: string, contenido: Record<string, string> = {}) {
  const r = await pedir(usuario, "POST", `/sucesos/${sucesoId}/expediente/documentos`, { tipo, contenido });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

async function firmar(usuario: Usuario, documentoId: string, firmante: string, version = 1) {
  const r = await pedir(usuario, "POST", `/sucesos/documentos/${documentoId}/firmas`, { firmante, version });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

const expediente = async (usuario: Usuario, sucesoId: string) => {
  const r = await pedir(usuario, "GET", `/sucesos/${sucesoId}/expediente`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
};

const presentar = (usuario: Usuario, sucesoId: string, version: number) =>
  pedir(usuario, "POST", `/sucesos/${sucesoId}/expediente/presentar`, { version });

/** Otra persona del mismo concesionario: cada cargo lo firma alguien distinto. */
const colegaDe = (usuario: Usuario, quien: string): Usuario => ({ ...usuario, id: `${usuario.id}-${quien}` });

const camposDe = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

describe("reloj del expediente", () => {
  it("REQ-SUC-008: vence al final del quinto día hábil posterior al suceso, sin feriados nacionales, y se cumple al presentarlo", async () => {
    const usuario = concesionarioDe("emp-exp-reloj");
    const id = await suceso(usuario, incidente());

    const antes = await expediente(usuario, id);
    // Miércoles 7, jueves 8, (viernes 9 feriado), lunes 12, martes 13 y miércoles 14 a las 24 h de Argentina.
    expect(antes.reloj).toEqual({
      inicio: new Date(HORA_DEL_SUCESO).toISOString(),
      vence: "2027-07-15T02:59:59.999Z",
      cumplidoEn: null,
    });
    expect(antes).toMatchObject({ presentadoEn: null, completo: false });

    const informe = await documento(usuario, id, "informe_incidente");
    await firmar(usuario, informe.id, "referente_so");
    const presentado = await presentar(usuario, id, antes.version);
    expect(presentado.statusCode, presentado.body).toBe(200);
    expect(presentado.json().presentadoEn).toBe(new Date(HOY).toISOString());
    expect(presentado.json().presentadoPor).toBe(`usuario:${usuario.id}`);
    expect(presentado.json().reloj.cumplidoEn).toBe(new Date(HOY).toISOString());

    const delSuceso = (await pedir(usuario, "GET", `/sucesos/${id}`)).json();
    const reloj = delSuceso.relojes.find((r: { clave: string }) => r.clave === "expediente");
    expect(reloj.cumplidoEn).toBe(new Date(HOY).toISOString());

    const eventos = await entorno.eventos("sucesos.expediente-presentado", "sucesoId", id);
    expect(eventos).toEqual([
      expect.objectContaining({
        sucesoId: id,
        empresaId: "emp-exp-reloj",
        presentadoEn: new Date(HOY).toISOString(),
        vence: "2027-07-15T02:59:59.999Z",
        enPlazo: true,
      }),
    ]);
    expect((await entorno.auditados(`sucesos.expediente/${antes.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "presentar",
    ]);

    // Se presenta una sola vez, y lo presentado ya no cambia.
    expect((await presentar(usuario, id, presentado.json().version)).statusCode).toBe(409);
    const cambio = await pedir(usuario, "PATCH", `/sucesos/${id}/expediente`, {
      version: presentado.json().version,
      conDanos: true,
    });
    expect(cambio.statusCode).toBe(409);
  });
});

describe("completitud del expediente", () => {
  it("REQ-SUC-008: un descarrilamiento no se presenta sin el informe /02 con las cuatro firmas y la planilla /04", async () => {
    const usuario = concesionarioDe("emp-exp-desc");
    const id = await suceso(usuario, descarrilamiento());

    const vacio = await presentar(usuario, id, 1);
    expect(vacio.statusCode).toBe(422);
    expect(vacio.json().codigo).toBe("expediente-incompleto");
    expect(camposDe(vacio)).toEqual(["informe_descarrilamiento", "planilla_recursos"]);

    const informe = await documento(usuario, id, "informe_descarrilamiento");
    // Cada jefe es una persona distinta: una misma persona no firma dos cargos de la misma versión.
    for (const firmante of ["jefe_via_y_obras", "jefe_transporte", "jefe_mecanica"]) {
      await firmar(colegaDe(usuario, firmante), informe.id, firmante);
    }
    const planilla = await documento(usuario, id, "planilla_recursos");
    await firmar(colegaDe(usuario, "jefe_up"), planilla.id, "jefe_up");

    const sinUnaFirma = await presentar(usuario, id, 1);
    expect(sinUnaFirma.statusCode).toBe(422);
    expect(camposDe(sinUnaFirma)).toEqual(["informe_descarrilamiento"]);
    expect(sinUnaFirma.json().errores[0].mensaje).toContain("Jefe de UP");
    const leido = await expediente(usuario, id);
    expect(leido.completo).toBe(false);
    expect(leido.faltantes).toEqual([
      expect.objectContaining({
        tipo: "informe_descarrilamiento",
        motivo: "incompleto",
        documentoId: informe.id,
        firmas: ["jefe_up"],
      }),
    ]);

    await firmar(colegaDe(usuario, "jefe_up"), informe.id, "jefe_up");
    expect((await expediente(usuario, id)).completo).toBe(true);
    const presentado = await presentar(usuario, id, 1);
    expect(presentado.statusCode, presentado.body).toBe(200);
  });

  it("REQ-SUC-008: corregir un documento firmado crea una versión nueva que se vuelve a firmar, y la anterior queda", async () => {
    const usuario = concesionarioDe("emp-exp-version");
    const id = await suceso(usuario, incidente());
    const informe = await documento(usuario, id, "informe_incidente", { descripcion: "Señal transpuesta" });
    await firmar(usuario, informe.id, "referente_so");

    const sinMotivo = await pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/versiones`, {
      contenido: { descripcion: "Señal 14 transpuesta" },
      motivo: " ",
    });
    expect(sinMotivo.statusCode).toBe(422);

    const corregido = await pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/versiones`, {
      contenido: { descripcion: "Señal 14 transpuesta" },
      motivo: "Faltaba el número de señal",
    });
    expect(corregido.statusCode, corregido.body).toBe(201);
    expect(corregido.json()).toMatchObject({ version: 2, firmas: [] });

    // La firma vieja no vale para la versión nueva: falta firmar de nuevo.
    expect(camposDe(await presentar(usuario, id, 1))).toEqual(["informe_incidente"]);
    const viejaFirma = await pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/firmas`, {
      firmante: "referente_so",
      version: 1,
    });
    expect(viejaFirma.statusCode).toBe(409);

    const firma = await firmar(usuario, informe.id, "referente_so", 2);
    expect(firma.huella).toBe(corregido.json().huella);
    const leido = (await pedir(usuario, "GET", `/sucesos/documentos/${informe.id}`)).json();
    expect(leido.versiones.map((v: { numero: number; firmas: unknown[] }) => [v.numero, v.firmas.length])).toEqual([
      [1, 1],
      [2, 1],
    ]);
    expect(leido.versiones[0].contenido).toEqual({ descripcion: "Señal transpuesta" });
    expect(leido.versiones[1].motivo).toBe("Faltaba el número de señal");
    expect((await presentar(usuario, id, 1)).statusCode).toBe(200);
  });

  it("REQ-SUC-008: una firma que el formulario no pide, o repetida, se rechaza", async () => {
    const usuario = concesionarioDe("emp-exp-firma");
    const id = await suceso(usuario, incidente());
    const informe = await documento(usuario, id, "informe_incidente");
    const ajena = await pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/firmas`, {
      firmante: "jefe_mecanica",
      version: 1,
    });
    expect(ajena.statusCode).toBe(422);
    await firmar(usuario, informe.id, "referente_so");
    const repetida = await pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/firmas`, {
      firmante: "referente_so",
      version: 1,
    });
    expect(repetida.statusCode).toBe(409);
  });

  it("REQ-SUC-011: con operador, el acta conjunta con una sola firma queda pendiente y bloquea la presentación", async () => {
    const usuario = concesionarioDe("emp-exp-acta");
    const operador = operadorDe("emp-exp-acta-op");
    const id = await suceso(usuario, incidente(), { conOperador: true, empresaOperadora: operador.empresa });
    const informe = await documento(usuario, id, "informe_incidente");
    await firmar(usuario, informe.id, "referente_so");

    expect(camposDe(await presentar(usuario, id, 1))).toEqual(["acta_conjunta"]);

    const acta = await documento(usuario, id, "acta_conjunta", {
      hecho: "Colisión en playa",
      mecanica: "Maniobra sin autorización",
      causas: "Señal mal interpretada",
    });
    await firmar(usuario, acta.id, "concesionario");

    const leido = await expediente(usuario, id);
    expect(leido.requisitos.map((r: { tipo: string }) => r.tipo)).toEqual(["informe_incidente", "acta_conjunta"]);
    expect(leido.faltantes).toEqual([
      expect.objectContaining({ tipo: "acta_conjunta", motivo: "incompleto", firmas: ["operador"], campos: [] }),
    ]);
    const conUnaFirma = await presentar(usuario, id, 1);
    expect(conUnaFirma.statusCode).toBe(422);
    expect(camposDe(conUnaFirma)).toEqual(["acta_conjunta"]);

    // La firma del operador la pone un usuario de la empresa operadora, no el concesionario.
    await firmar(operador, acta.id, "operador");
    expect((await presentar(usuario, id, 1)).statusCode).toBe(200);
  });

  it("REQ-SUC-011: el concesionario no firma el acta conjunta como operador, ni un subcontratista como concesionario", async () => {
    const usuario = concesionarioDe("emp-exp-suplanta");
    const operador = operadorDe("emp-exp-suplanta-op");
    const id = await suceso(usuario, incidente(), { conOperador: true, empresaOperadora: operador.empresa });
    const acta = await documento(usuario, id, "acta_conjunta", { hecho: "h", mecanica: "m", causas: "c" });
    const porElOperador = await pedir(colegaDe(usuario, "otro"), "POST", `/sucesos/documentos/${acta.id}/firmas`, {
      firmante: "operador",
      version: 1,
    });
    expect(porElOperador.statusCode).toBe(403);
    const subcontratista = subcontratistaDe("emp-exp-suplanta", ["c3"]);
    const porElConcesionario = await pedir(subcontratista, "POST", `/sucesos/documentos/${acta.id}/firmas`, {
      firmante: "concesionario",
      version: 1,
    });
    expect(porElConcesionario.statusCode).toBe(403);
    // El operador tampoco firma por el concesionario.
    const alReves = await pedir(operador, "POST", `/sucesos/documentos/${acta.id}/firmas`, {
      firmante: "concesionario",
      version: 1,
    });
    expect(alReves.statusCode).toBe(403);
    expect((await expediente(usuario, id)).documentos[0].firmas).toEqual([]);
  });

  it("REQ-SUC-011: sin la empresa operadora registrada nadie firma por el operador, y no puede ser la del suceso", async () => {
    const usuario = concesionarioDe("emp-exp-sin-op");
    const id = await suceso(usuario, incidente(), { conOperador: true });
    const acta = await documento(usuario, id, "acta_conjunta", { hecho: "h", mecanica: "m", causas: "c" });
    const sinOperadora = await pedir(operadorDe("emp-exp-sin-op-op"), "POST", `/sucesos/documentos/${acta.id}/firmas`, {
      firmante: "operador",
      version: 1,
    });
    expect(sinOperadora.statusCode).toBe(404);
    const porElConcesionario = await pedir(usuario, "POST", `/sucesos/documentos/${acta.id}/firmas`, {
      firmante: "operador",
      version: 1,
    });
    expect(porElConcesionario.statusCode).toBe(422);
    const propia = await pedir(usuario, "PATCH", `/sucesos/${id}/expediente`, {
      version: 1,
      empresaOperadora: usuario.empresa,
    });
    expect(propia.statusCode).toBe(422);
  });

  it("REQ-SUC-011: el operador registrado lee y firma el acta conjunta, pero no ve el resto del expediente; otro operador, nada", async () => {
    const usuario = concesionarioDe("emp-exp-op-acceso");
    const operador = operadorDe("emp-exp-op-acceso-op");
    const id = await suceso(usuario, incidente(), { conOperador: true, empresaOperadora: operador.empresa });
    const informe = await documento(usuario, id, "informe_incidente");
    const acta = await documento(usuario, id, "acta_conjunta", { hecho: "h", mecanica: "m", causas: "c" });

    const leida = await pedir(operador, "GET", `/sucesos/documentos/${acta.id}`);
    expect(leida.statusCode, leida.body).toBe(200);
    expect(leida.json().contenido).toEqual({ hecho: "h", mecanica: "m", causas: "c" });
    const firma = await firmar(operador, acta.id, "operador");
    expect(firma.firmadoPor).toBe(`usuario:${operador.id}`);

    for (const ruta of [`/sucesos/${id}/expediente`, `/sucesos/documentos/${informe.id}`, `/sucesos/${id}`]) {
      expect((await pedir(operador, "GET", ruta)).statusCode, ruta).toBe(404);
    }
    const informeAjeno = await pedir(operador, "POST", `/sucesos/documentos/${informe.id}/firmas`, {
      firmante: "referente_so",
      version: 1,
    });
    expect(informeAjeno.statusCode).toBe(404);

    const otro = operadorDe("emp-exp-op-acceso-otro");
    expect((await pedir(otro, "GET", `/sucesos/documentos/${acta.id}`)).statusCode).toBe(404);
    const ajena = await pedir(otro, "POST", `/sucesos/documentos/${acta.id}/firmas`, {
      firmante: "operador",
      version: 1,
    });
    expect(ajena.statusCode).toBe(404);

    // Con la firma del operador puesta, la empresa operadora ya no cambia.
    const cambio = await pedir(usuario, "PATCH", `/sucesos/${id}/expediente`, {
      version: 1,
      empresaOperadora: "emp-exp-op-acceso-otro",
    });
    expect(cambio.statusCode).toBe(409);
  });

  it("REQ-SUC-008: una misma persona no firma dos cargos de la misma versión", async () => {
    const usuario = concesionarioDe("emp-exp-dos-cargos");
    const id = await suceso(usuario, descarrilamiento());
    const informe = await documento(usuario, id, "informe_descarrilamiento");
    await firmar(usuario, informe.id, "jefe_via_y_obras");
    const segunda = await pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/firmas`, {
      firmante: "jefe_transporte",
      version: 1,
    });
    expect(segunda.statusCode).toBe(409);
    await firmar(colegaDe(usuario, "transporte"), informe.id, "jefe_transporte");
  });

  it("REQ-SUC-011: el acta conjunta sin el hecho, la mecánica o las causas no completa el expediente", async () => {
    const usuario = concesionarioDe("emp-exp-acta-campos");
    const operador = operadorDe("emp-exp-acta-campos-op");
    const id = await suceso(usuario, incidente(), { conOperador: true, empresaOperadora: operador.empresa });
    const informe = await documento(usuario, id, "informe_incidente");
    await firmar(usuario, informe.id, "referente_so");
    const acta = await documento(usuario, id, "acta_conjunta", { hecho: "Colisión en playa", causas: " " });
    await firmar(usuario, acta.id, "concesionario");
    await firmar(operador, acta.id, "operador");
    const leido = await expediente(usuario, id);
    expect(leido.faltantes).toEqual([
      expect.objectContaining({ tipo: "acta_conjunta", firmas: [], campos: ["mecanica", "causas"] }),
    ]);
    expect((await presentar(usuario, id, 1)).statusCode).toBe(422);
  });

  it("REQ-SUC-011: marcar el operador después de abrir el expediente suma el acta conjunta", async () => {
    const usuario = concesionarioDe("emp-exp-operador");
    const id = await suceso(usuario, incidente());
    const informe = await documento(usuario, id, "informe_incidente");
    await firmar(usuario, informe.id, "referente_so");
    const cambio = await pedir(usuario, "PATCH", `/sucesos/${id}/expediente`, { version: 1, conOperador: true });
    expect(cambio.statusCode, cambio.body).toBe(200);
    expect(cambio.json()).toMatchObject({ conOperador: true, version: 2, completo: false });
    expect((await presentar(usuario, id, 1)).statusCode).toBe(409);
    expect(camposDe(await presentar(usuario, id, 2))).toEqual(["acta_conjunta"]);
    expect((await entorno.eventos("sucesos.expediente-actualizado", "sucesoId", id)).map((e) => e.cambios)).toEqual([
      ["conOperador"],
    ]);
  });
});

describe("datos del expediente que deciden qué se exige", () => {
  it("REQ-SUC-011: con la empresa operadora registrada no se quita el operador, ni se borra la empresa, y el acta sigue exigida", async () => {
    const usuario = concesionarioDe("emp-exp-quita-op");
    const operador = operadorDe("emp-exp-quita-op-op");
    const subcontratista = subcontratistaDe("emp-exp-quita-op", ["c3"]);
    const id = await suceso(usuario, incidente(), { conOperador: true, empresaOperadora: operador.empresa });
    const informe = await documento(subcontratista, id, "informe_incidente");
    await firmar(usuario, informe.id, "referente_so");
    expect(camposDe(await presentar(usuario, id, 1))).toEqual(["acta_conjunta"]);

    for (const cambios of [
      { conOperador: false },
      { conOperador: false, empresaOperadora: null },
      { empresaOperadora: null },
    ]) {
      for (const quien of [subcontratista, usuario]) {
        const quitar = await pedir(quien, "PATCH", `/sucesos/${id}/expediente`, { version: 1, ...cambios });
        expect(quitar.statusCode, JSON.stringify(cambios)).toBe(409);
      }
    }
    const leido = await expediente(usuario, id);
    expect(leido).toMatchObject({ conOperador: true, empresaOperadora: operador.empresa, version: 1 });
    expect(leido.faltantes.map((f: { tipo: string }) => f.tipo)).toEqual(["acta_conjunta"]);
    expect(camposDe(await presentar(usuario, id, 1))).toEqual(["acta_conjunta"]);
    // T1-89: el subcontratista carga documentos, pero presentar es del concesionario (separación de funciones).
    expect((await presentar(subcontratista, id, 1)).statusCode).toBe(403);
    expect((await entorno.eventos("sucesos.expediente-actualizado", "sucesoId", id)).length).toBe(0);
  });

  it("REQ-SUC-011: sin operador no se registra una empresa operadora", async () => {
    const usuario = concesionarioDe("emp-exp-op-incoherente");
    const alta = await pedir(usuario, "POST", "/sucesos", incidente());
    expect(alta.statusCode, alta.body).toBe(201);
    const id = alta.json().id as string;
    const abierto = await pedir(usuario, "POST", `/sucesos/${id}/expediente`, {
      conOperador: false,
      conDanos: false,
      pasoANivel: null,
      empresaOperadora: "emp-exp-op-incoherente-op",
    });
    expect(abierto.statusCode).toBe(422);
    expect(camposDe(abierto)).toEqual(["empresaOperadora"]);
    await suceso(usuario, incidente());
    const otro = await suceso(usuario, incidente());
    const cambio = await pedir(usuario, "PATCH", `/sucesos/${otro}/expediente`, {
      version: 1,
      empresaOperadora: "emp-exp-op-incoherente-op",
    });
    expect(cambio.statusCode).toBe(422);
    expect(camposDe(cambio)).toEqual(["empresaOperadora"]);
  });

  it("REQ-SUC-008: un dato que deja de exigir un documento ya cargado no se cambia", async () => {
    const usuario = concesionarioDe("emp-exp-quita-danos");
    const id = await suceso(usuario, conTerceros(), { conDanos: true });
    await documento(usuario, id, "planilla_recursos");
    const quitar = await pedir(subcontratistaDe("emp-exp-quita-danos", ["c3"]), "PATCH", `/sucesos/${id}/expediente`, {
      version: 1,
      conDanos: false,
    });
    expect(quitar.statusCode).toBe(409);
    expect(camposDe(quitar)).toEqual(["planilla_recursos"]);
    expect((await expediente(usuario, id)).conDanos).toBe(true);
    // Sin documentos cargados que dependan del dato, la corrección se puede hacer.
    const otro = await suceso(usuario, conTerceros(), { conDanos: true });
    const corregido = await pedir(usuario, "PATCH", `/sucesos/${otro}/expediente`, { version: 1, conDanos: false });
    expect(corregido.statusCode, corregido.body).toBe(200);
  });

  it("REQ-SUC-008: reclasificar el suceso tampoco deja de exigir un documento ya cargado", async () => {
    const usuario = concesionarioDe("emp-exp-reclasifica");
    const id = await suceso(usuario, conTerceros());
    await documento(usuario, id, "informe_tercero");
    await documento(usuario, id, "denuncia");
    const { version } = (await pedir(usuario, "GET", `/sucesos/${id}`)).json();
    // Una colisión entre trenes no tiene terceros: dejaría de pedir el /03 (sin la firma del Jefe de UP) y la denuncia.
    const reclasificar = await pedir(usuario, "PATCH", `/sucesos/${id}`, {
      version,
      subtipo: "entre_trenes",
      conTerceros: false,
    });
    expect(reclasificar.statusCode, reclasificar.body).toBe(409);
    expect(camposDe(reclasificar).sort()).toEqual(["denuncia", "informe_tercero"]);
    const delSuceso = (await pedir(usuario, "GET", `/sucesos/${id}`)).json();
    expect(delSuceso).toMatchObject({ subtipo: "zona_via", conTerceros: true, version });
    const tipos = (await expediente(usuario, id)).requisitos.map((r: { tipo: string }) => r.tipo);
    expect(tipos).toEqual(expect.arrayContaining(["informe_tercero", "denuncia"]));
    const sinPresentar = await presentar(usuario, id, 1);
    expect(sinPresentar.statusCode).toBe(422);
    // Sin documentos cargados que dependan de la clasificación, la corrección se puede hacer.
    const otro = await suceso(usuario, conTerceros());
    const otraVersion = (await pedir(usuario, "GET", `/sucesos/${otro}`)).json().version;
    const corregido = await pedir(usuario, "PATCH", `/sucesos/${otro}`, {
      version: otraVersion,
      subtipo: "entre_trenes",
      conTerceros: false,
    });
    expect(corregido.statusCode, corregido.body).toBe(200);
  });
});

describe("altas del expediente", () => {
  it("el expediente se abre una vez, y sin abrirlo no se cargan documentos", async () => {
    const usuario = concesionarioDe("emp-exp-abrir");
    const alta = await pedir(usuario, "POST", "/sucesos", incidente());
    const id = alta.json().id;
    const sinAbrir = await pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, {
      tipo: "informe_incidente",
      contenido: {},
    });
    expect(sinAbrir.statusCode).toBe(409);
    expect((await pedir(usuario, "GET", `/sucesos/${id}/expediente`)).statusCode).toBe(404);
    const datos = { conOperador: false, conDanos: false, pasoANivel: null };
    expect((await pedir(usuario, "POST", `/sucesos/${id}/expediente`, datos)).statusCode).toBe(201);
    expect((await pedir(usuario, "POST", `/sucesos/${id}/expediente`, datos)).statusCode).toBe(409);
    const malTipo = await pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, {
      tipo: "otro",
      contenido: {},
    });
    expect(malTipo.statusCode).toBe(400);
  });

  it("REQ-SUC-008: cada documento y firma se audita y publica su evento", async () => {
    const usuario = concesionarioDe("emp-exp-auditoria");
    const id = await suceso(usuario, incidente());
    const informe = await documento(usuario, id, "informe_incidente", { descripcion: "Primera" });
    const firma = await firmar(usuario, informe.id, "referente_so");
    await pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/versiones`, {
      contenido: { descripcion: "Segunda" },
      motivo: "Corrección",
    });

    expect((await entorno.auditados(`sucesos.documento/${informe.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "corregir",
    ]);
    expect(await entorno.auditados(`sucesos.firma/${firma.id}`)).toEqual([
      { accion: "firmar", actor: `usuario:${usuario.id}` },
    ]);
    const [registrado] = await entorno.eventos("sucesos.documento-registrado", "documentoId", informe.id);
    expect(registrado).toMatchObject({
      sucesoId: id,
      empresaId: "emp-exp-auditoria",
      ramal: "c3",
      tipo: "informe_incidente",
      reservado: false,
      version: 1,
    });
    const [corregido] = await entorno.eventos("sucesos.documento-corregido", "documentoId", informe.id);
    expect(corregido).toMatchObject({ sucesoId: id, version: 2 });
    const [firmado] = await entorno.eventos("sucesos.documento-firmado", "documentoId", informe.id);
    expect(firmado).toMatchObject({ sucesoId: id, firmaId: firma.id, firmante: "referente_so", version: 1 });
  });
});

describe("documentos reservados", () => {
  const TESTIGO = "María Testigo";
  const DNI = "30111222";
  const DENUNCIA = "D-4455/27";

  async function conReservados(empresa: string) {
    const usuario = concesionarioDe(empresa);
    const id = await suceso(usuario, conTerceros());
    const informe = await documento(usuario, id, "informe_tercero", {
      testigos: `${TESTIGO}, DNI ${DNI}`,
      victimas: "Sin víctimas",
    });
    const firma = await firmar(usuario, informe.id, "jefe_up");
    const denuncia = await documento(usuario, id, "denuncia", {
      comisaria: "Comisaría 5ta",
      fecha: "2027-07-06",
      numero: DENUNCIA,
    });
    return { usuario, id, informe, firma, denuncia };
  }

  it("REQ-SUC-008: el informe /03 y la denuncia se guardan marcados reservados y cuentan para la completitud sin mostrarse", async () => {
    const { usuario, id, informe, denuncia } = await conReservados("emp-exp-reservado");
    expect(informe).toMatchObject({ reservado: true, contenido: null, huella: null });
    expect(denuncia).toMatchObject({ reservado: true, contenido: null });
    const { rows } = await sql<{ tipo: string; reservado: boolean }>`
      select tipo, reservado from sucesos.documentos_del_suceso where suceso_id = ${id} order by tipo`.execute(
      entorno.db,
    );
    expect(rows).toEqual([
      { tipo: "denuncia", reservado: true },
      { tipo: "informe_tercero", reservado: true },
    ]);
    const leido = await expediente(usuario, id);
    expect(leido.documentos.map((d: { tipo: string; reservado: boolean }) => [d.tipo, d.reservado])).toEqual([
      ["informe_tercero", true],
      ["denuncia", true],
    ]);
    // Los dos existen, firmados y completos: el expediente está completo aunque no muestre su contenido.
    expect(leido).toMatchObject({ completo: true, faltantes: [] });
    expect((await presentar(usuario, id, 1)).statusCode).toBe(200);
  });

  it("un subcontratista y la CNRT dentro del alcance no obtienen el contenido reservado por ninguna ruta del módulo", async () => {
    const { usuario, id, informe, firma, denuncia } = await conReservados("emp-exp-reservado-rutas");
    const subcontratista = subcontratistaDe("emp-exp-reservado-rutas", ["c3"]);
    const prohibidos = [TESTIGO, DNI, DENUNCIA, sha256(DNI), sha256(DENUNCIA)];
    const rutas = [
      `/sucesos/${id}/expediente`,
      `/sucesos/documentos/${informe.id}`,
      `/sucesos/documentos/${denuncia.id}`,
      `/sucesos/firmas/${firma.id}`,
      "/sucesos/expedientes",
      `/sucesos/${id}`,
      "/sucesos",
    ];
    for (const quien of [subcontratista, CNRT, usuario]) {
      for (const ruta of rutas) {
        const r = await pedir(quien, "GET", ruta);
        expect(r.statusCode, `${quien.id} ${ruta}`).toBe(200);
        for (const dato of prohibidos) expect(r.body, `${quien.id} ${ruta}`).not.toContain(dato);
      }
    }
    // Ni la huella SHA-256 del contenido: un dato chico se recupera probando candidatos.
    const { rows } = await sql<{ huella: string }>`
      select v.huella from sucesos.versiones_de_documento v where v.suceso_id = ${id}`.execute(entorno.db);
    for (const ruta of rutas) {
      const r = await pedir(CNRT, "GET", ruta);
      for (const { huella } of rows) expect(r.body).not.toContain(huella);
    }
  });

  it("la auditoría y los eventos de lo reservado guardan solo ids: ni el dato ni su SHA-256", async () => {
    const { id, informe, firma, denuncia } = await conReservados("emp-exp-reservado-auditoria");
    const { rows: huellas } = await sql<{ huella: string }>`
      select huella from sucesos.versiones_de_documento where suceso_id = ${id}`.execute(entorno.db);
    const prohibidos = [TESTIGO, DNI, DENUNCIA, sha256(DNI), sha256(DENUNCIA), ...huellas.map((h) => h.huella)];

    const { rows } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r
      where recurso in (${`sucesos.documento/${informe.id}`}, ${`sucesos.documento/${denuncia.id}`},
        ${`sucesos.firma/${firma.id}`})`.execute(entorno.db);
    expect(rows).toHaveLength(3);
    for (const { fila } of rows) {
      expect(fila).toContain('"reservado": true');
      for (const dato of prohibidos) expect(fila).not.toContain(dato);
    }
    const { rows: eventos } = await sql<{ datos: string }>`
      select datos::text from eventos.outbox where datos->>'sucesoId' = ${id}`.execute(entorno.db);
    expect(eventos.length).toBeGreaterThan(0);
    for (const { datos } of eventos) for (const dato of prohibidos) expect(datos).not.toContain(dato);
  });
});

describe("autorización por recurso", () => {
  it("otra empresa y otro ramal reciben 404 en el expediente, sus documentos y sus firmas, y no lo ven en los listados", async () => {
    const duenio = concesionarioDe("emp-exp-alcance");
    const id = await suceso(duenio, incidente());
    const informe = await documento(duenio, id, "informe_incidente");
    const firma = await firmar(duenio, informe.id, "referente_so");
    const ajena = concesionarioDe("emp-exp-ajena");
    const deOtroRamal = subcontratistaDe("emp-exp-alcance", ["c14"]);

    for (const usuario of [ajena, deOtroRamal]) {
      const pedidos = [
        pedir(usuario, "GET", `/sucesos/${id}/expediente`),
        pedir(usuario, "POST", `/sucesos/${id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null }),
        pedir(usuario, "PATCH", `/sucesos/${id}/expediente`, { version: 1, conDanos: true }),
        pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, { tipo: "informe_incidente", contenido: {} }),
        pedir(usuario, "POST", `/sucesos/${id}/expediente/presentar`, { version: 1 }),
        pedir(usuario, "GET", `/sucesos/documentos/${informe.id}`),
        pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/versiones`, { contenido: {}, motivo: "x" }),
        pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/firmas`, { firmante: "referente_so", version: 1 }),
        pedir(usuario, "GET", `/sucesos/firmas/${firma.id}`),
      ];
      for (const r of await Promise.all(pedidos)) expect(r.statusCode, `${usuario.id} ${r.body}`).toBe(404);
      const listado = await pedir(usuario, "GET", "/sucesos/expedientes");
      expect(listado.statusCode).toBe(200);
      expect(listado.body).not.toContain(id);
    }

    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from sucesos.documentos_del_suceso where suceso_id = ${id}`.execute(entorno.db);
    expect(rows).toEqual([{ n: 1 }]);
    const propio = await pedir(duenio, "GET", "/sucesos/expedientes?estado=pendiente");
    expect(propio.json().expedientes.map((e: { sucesoId: string }) => e.sucesoId)).toEqual([id]);
    expect(propio.json().expedientes[0]).toMatchObject({ vence: "2027-07-15T02:59:59.999Z", presentadoEn: null });
  });

  it("la CNRT lee el expediente pero no lo escribe", async () => {
    const duenio = concesionarioDe("emp-exp-cnrt");
    const id = await suceso(duenio, incidente());
    const informe = await documento(duenio, id, "informe_incidente", { descripcion: "Visible" });
    expect((await pedir(CNRT, "GET", `/sucesos/${id}/expediente`)).json().documentos[0].contenido).toEqual({
      descripcion: "Visible",
    });
    const escrituras = [
      pedir(CNRT, "POST", `/sucesos/${id}/expediente/documentos`, { tipo: "informe_incidente", contenido: {} }),
      pedir(CNRT, "POST", `/sucesos/documentos/${informe.id}/firmas`, { firmante: "referente_so", version: 1 }),
      pedir(CNRT, "POST", `/sucesos/${id}/expediente/presentar`, { version: 1 }),
    ];
    for (const r of await Promise.all(escrituras)) expect(r.statusCode).toBe(403);
  });

  it("el listado pagina por id y filtra por estado", async () => {
    const usuario = concesionarioDe("emp-exp-listado");
    const ids = [await suceso(usuario, incidente()), await suceso(usuario, incidente())];
    const primera = await pedir(usuario, "GET", "/sucesos/expedientes?limite=1");
    expect(primera.json().expedientes).toHaveLength(1);
    const segunda = await pedir(usuario, "GET", `/sucesos/expedientes?limite=1&despuesDe=${primera.json().siguiente}`);
    expect(segunda.json().siguiente).toBeNull();
    const vistos = [...primera.json().expedientes, ...segunda.json().expedientes].map(
      (e: { sucesoId: string }) => e.sucesoId,
    );
    expect(vistos.sort()).toEqual([...ids].sort());
    expect((await pedir(usuario, "GET", "/sucesos/expedientes?estado=presentado")).json().expedientes).toEqual([]);
  });
});

describe("contrato publicado", () => {
  it("cada ruta del expediente tiene su esquema, sus errores RFC 9457 y su permiso en el OpenAPI", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, Record<string, unknown>>>;
    };
    const rutas = [
      ["/sucesos/expedientes", "get"],
      ["/sucesos/{id}/expediente", "get"],
      ["/sucesos/{id}/expediente", "post"],
      ["/sucesos/{id}/expediente", "patch"],
      ["/sucesos/{id}/expediente/documentos", "post"],
      ["/sucesos/{id}/expediente/presentar", "post"],
      ["/sucesos/documentos/{id}", "get"],
      ["/sucesos/documentos/{id}/versiones", "post"],
      ["/sucesos/documentos/{id}/firmas", "post"],
      ["/sucesos/firmas/{id}", "get"],
    ] as const;
    for (const [ruta, metodo] of rutas) {
      const operacion = documento.paths[ruta]?.[metodo] as { responses: Record<string, unknown>; summary: string };
      expect(operacion, `${metodo} ${ruta}`).toBeDefined();
      expect(operacion.summary).toBeTruthy();
      expect(Object.keys(operacion.responses)).toEqual(expect.arrayContaining(["400", "401", "403", "404"]));
    }
  });
});
