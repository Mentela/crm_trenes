// Pasivos detectados después de la TdP, su clasificación contra la línea de base aprobada y el reloj del aviso del
// preexistente no conocido, contra PostgreSQL + PostGIS y S3 reales (ADR 0006) con `fastify.inject`. Cada escenario
// usa su propia empresa para no depender de la línea de base que aprueban los demás.
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leerPasivoDetectado } from "../aplicacion/index.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";
import { crearPluginDeAmbiente } from "./index.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: después de la TdP (1/3/2027), para detectar; el acto de la AC del 5/2/2027 no es futuro. */
const HOY = "2027-04-20T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const PASIVOS = "/ambiente/linea-de-base/pasivos";
const VERSIONES = "/ambiente/linea-de-base/versiones";
const DETECTADOS = "/ambiente/pasivos-detectados";

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

const foto = () => ({
  tipo: "image/jpeg",
  contenido: enBase64(
    jpegConExif({
      fechaHora: "2027:01:10 10:30:00",
      desfase: "-03:00",
      posicion: { lat: -26.75, lon: -65.2 },
      relleno: ++semilla,
    }),
  ),
});

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>, estado = 201) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  return respuesta.json();
}

const pasivoDeLaBase = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, PASIVOS, {
    linea: "belgrano",
    ramal: "c3",
    kmInicio: 2,
    kmFin: 2.4,
    tipo: "basural",
    extensionEstimadaM: 400,
    relevadoEl: "2027-01-12",
    fotos: [foto()],
    ...cambios,
  });

/**
 * Congela la línea de base de Belgrano de la empresa y, si se pide, la presenta a la AC y la AC la resuelve (la AC solo
 * resuelve lo que se le presentó por el CRM: decisión de dominio del 2026-11-28, T1-95).
 */
async function lineaDeBase(usuario: Usuario, resultado: "aprobada" | "observada" | null = "aprobada") {
  const version = await crear(usuario, VERSIONES, { linea: "belgrano" });
  if (resultado === null) return version;
  const presentada = await crear(
    usuario,
    `${VERSIONES}/${version.id}/presentacion`,
    {
      presentadaEn: "2027-02-04T10:00:00-03:00",
      medio: "mesa_de_entradas",
      referencia: "Nota 1/2027",
      version: version.version,
    },
    200,
  );
  return crear(
    usuario,
    `${VERSIONES}/${version.id}/acto-de-la-ac`,
    { resultado, fecha: "2027-02-05", referencia: "Nota CNRT 77/2027", version: presentada.version },
    200,
  );
}

const nuevoDetectado = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  kmInicio: 2.1,
  kmFin: 2.3,
  tipo: "basural",
  descripcion: "Residuos a la vera de la vía",
  detectadoEn: "2027-03-15T10:00:00-03:00",
  ...cambios,
});

const detectar = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, DETECTADOS, nuevoDetectado(cambios));

const clasificar = (usuario: Usuario, pasivo: { id: string; version: number }, cuerpo: Record<string, unknown>) =>
  pedir(usuario, "POST", `${DETECTADOS}/${pasivo.id}/clasificacion`, { version: pasivo.version, ...cuerpo });

async function eventos(tipo: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>'pasivoDetectadoId' = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function auditados(id: string) {
  const { rows } = await sql<{ accion: string; actor: string; antes: unknown; despues: Record<string, unknown> }>`
    select accion, actor, antes, despues from auditoria.registro
     where recurso = ${`ambiente.pasivo-detectado/${id}`} order by secuencia`.execute(entorno.dbDuena);
  return rows;
}

describe("registrar un pasivo detectado", () => {
  it("REQ-AMB-006: al registrarlo muestra los pasivos de la línea de base aprobada del mismo ramal dentro de la tolerancia", async () => {
    const usuario = concesionarioDe("coincide-sa");
    const encima = await pasivoDeLaBase(usuario);
    const cerca = await pasivoDeLaBase(usuario, { kmInicio: 2.35, kmFin: 2.6, tipo: "derrame" });
    await pasivoDeLaBase(usuario, { kmInicio: 5, kmFin: 5.2 });
    await pasivoDeLaBase(usuario, { ramal: "c14" });
    const aprobada = await lineaDeBase(usuario);
    // Cargado después de la aprobación: no está en la línea de base aprobada.
    await pasivoDeLaBase(usuario, { kmInicio: 2.2, kmFin: 2.25 });

    const respuesta = await pedir(usuario, "POST", DETECTADOS, nuevoDetectado());
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const detectado = respuesta.json();
    expect(respuesta.headers.location).toBe(`${DETECTADOS}/${detectado.id}`);
    expect(detectado).toMatchObject({
      id: expect.stringMatching(/^pdt_/),
      empresaId: "coincide-sa",
      linea: "belgrano",
      ramal: "c3",
      kmInicio: 2.1,
      kmFin: 2.3,
      detectadoEn: "2027-03-15T13:00:00.000Z",
      clasificacion: null,
      reloj: null,
      lineaDeBaseAprobada: { versionId: aprobada.id, numero: 1, aprobadaEl: "2027-02-05" },
      toleranciaKm: 0.1,
      conservarHasta: "2087-02-28",
      version: 1,
    });
    expect(
      detectado.coincidencias.map((c: { pasivoId: string; distanciaKm: number }) => [c.pasivoId, c.distanciaKm]),
    ).toEqual([
      [encima.id, 0],
      [cerca.id, 0.05],
    ]);
    expect(detectado.coincidencias[1]).toMatchObject({ tipo: "derrame", relevadoEl: "2027-01-12", cantidadDeFotos: 1 });

    const leido = (await pedir(usuario, "GET", `${DETECTADOS}/${detectado.id}`)).json();
    expect(leido.coincidencias).toEqual(detectado.coincidencias);
    expect(await auditados(detectado.id)).toMatchObject([{ accion: "crear", actor: "usuario:u-coincide-sa" }]);
    const [evento] = await eventos("ambiente.pasivo-detectado-registrado", detectado.id);
    expect(evento).toMatchObject({ empresaId: "coincide-sa", ramal: "c3", clasificacion: null, avisoVenceEn: null });
  });

  it("REQ-AMB-006: la tolerancia de la coincidencia es configurable", async () => {
    const usuario = concesionarioDe("tolerancia-sa");
    const lejos = await pasivoDeLaBase(usuario, { kmInicio: 2.6, kmFin: 2.8 });
    await lineaDeBase(usuario);
    const detectado = await detectar(usuario);
    expect(detectado.coincidencias).toEqual([]);
    const amplia = await leerPasivoDetectado(
      { ...entorno.dependencias, toleranciaDeCoincidenciaKm: 0.5 },
      usuario,
      detectado.id,
    );
    expect(amplia.toleranciaKm).toBe(0.5);
    expect(amplia.coincidencias.map((c) => [c.pasivoId, c.distanciaKm])).toEqual([[lejos.id, 0.3]]);
    const mal = Fastify();
    await expect(
      mal.register(crearPluginDeAmbiente({ ...entorno.dependencias, toleranciaDeCoincidenciaKm: -1 })).ready(),
    ).rejects.toThrow(/tolerancia/);
    await mal.close();
  });

  it("REQ-AMB-006: sin línea de base aprobada no propone coincidencias", async () => {
    const usuario = concesionarioDe("sin-aprobar-sa");
    await pasivoDeLaBase(usuario);
    await lineaDeBase(usuario, null);
    const detectado = await detectar(usuario);
    expect(detectado).toMatchObject({ lineaDeBaseAprobada: null, coincidencias: [] });
  });

  it("REQ-AMB-006: un pasivo detectado se detecta después de la TdP y no en el futuro, con todas las faltas juntas", async () => {
    const usuario = concesionarioDe("faltas-sa");
    const antes = await pedir(
      usuario,
      "POST",
      DETECTADOS,
      nuevoDetectado({ detectadoEn: "2027-02-27T10:00:00-03:00" }),
    );
    expect(antes.statusCode).toBe(422);
    expect(antes.json()).toMatchObject({ codigo: "pasivo-detectado-invalido", errores: [{ campo: "detectadoEn" }] });
    const futuro = await pedir(
      usuario,
      "POST",
      DETECTADOS,
      nuevoDetectado({ detectadoEn: "2027-05-01T10:00:00-03:00", kmInicio: 3, kmFin: 2, descripcion: " " }),
    );
    expect(futuro.statusCode).toBe(422);
    expect(futuro.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "kmFin",
      "descripcion",
      "detectadoEn",
    ]);
    const fueraDelEje = await pedir(usuario, "POST", DETECTADOS, nuevoDetectado({ kmFin: 40 }));
    expect(fueraDelEje.statusCode).toBe(422);
    expect(fueraDelEje.json().errores).toEqual([{ campo: "kmFin", mensaje: expect.any(String) }]);
  });
});

describe("clasificar un pasivo detectado", () => {
  it("REQ-AMB-006: «incluido en la línea de base» vincula el pasivo de la versión aprobada y queda en la auditoría", async () => {
    const usuario = concesionarioDe("incluido-sa");
    const delaBase = await pasivoDeLaBase(usuario);
    const aprobada = await lineaDeBase(usuario);
    const detectado = await detectar(usuario);

    const respuesta = await clasificar(usuario, detectado, {
      clasificacion: "incluido_en_linea_de_base",
      fundamento: "  Es el basural relevado en la línea de base  ",
      pasivoLineaBaseId: delaBase.id,
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      clasificacion: "incluido_en_linea_de_base",
      fundamento: "Es el basural relevado en la línea de base",
      pasivoLineaBaseId: delaBase.id,
      versionLineaBaseId: aprobada.id,
      clasificadoPor: "usuario:u-incluido-sa",
      clasificadoEn: new Date(HOY).toISOString(),
      reloj: null,
      version: 2,
    });

    const auditoria = await auditados(detectado.id);
    expect(auditoria.map((a) => a.accion)).toEqual(["crear", "clasificar"]);
    expect(auditoria[1]?.antes).toMatchObject({ clasificacion: null, fundamento: null });
    expect(auditoria[1]?.despues).toMatchObject({
      clasificacion: "incluido_en_linea_de_base",
      fundamento: "Es el basural relevado en la línea de base",
      pasivoLineaBaseId: delaBase.id,
    });
    const [evento] = await eventos("ambiente.pasivo-detectado-clasificado", detectado.id);
    expect(evento).toMatchObject({
      clasificacion: "incluido_en_linea_de_base",
      clasificacionAnterior: null,
      pasivoLineaBaseId: delaBase.id,
      versionLineaBaseId: aprobada.id,
      version: 2,
    });
  });

  it("REQ-AMB-006: la clasificación es una de tres y exige fundamento", async () => {
    const usuario = concesionarioDe("tres-sa");
    const detectado = await detectar(usuario);
    const otra = await clasificar(usuario, detectado, { clasificacion: "dudoso", fundamento: "No sé" });
    expect(otra.statusCode).toBe(400);
    const sinFundamento = await clasificar(usuario, detectado, {
      clasificacion: "generado_por_obras_o_servicios",
      fundamento: "   ",
    });
    expect(sinFundamento.statusCode).toBe(422);
    expect(sinFundamento.json()).toMatchObject({ errores: [{ campo: "fundamento" }] });
    const sinCampo = await clasificar(usuario, detectado, { clasificacion: "generado_por_obras_o_servicios" });
    expect(sinCampo.statusCode).toBe(400);
    expect((await auditados(detectado.id)).map((a) => a.accion)).toEqual(["crear"]);
  });

  it("REQ-AMB-006: sin línea de base aprobada nada se clasifica como «incluido en la línea de base»", async () => {
    const usuario = concesionarioDe("observada-sa");
    const delaBase = await pasivoDeLaBase(usuario);
    await lineaDeBase(usuario, "observada");
    const detectado = await detectar(usuario);
    const respuesta = await clasificar(usuario, detectado, {
      clasificacion: "incluido_en_linea_de_base",
      fundamento: "Parece el mismo",
      pasivoLineaBaseId: delaBase.id,
    });
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({ errores: [{ campo: "clasificacion" }] });
    const releido = (await pedir(usuario, "GET", `${DETECTADOS}/${detectado.id}`)).json();
    expect(releido).toMatchObject({ clasificacion: null, version: 1 });
  });

  it("REQ-AMB-006: el pasivo vinculado tiene que ser de la versión aprobada y del mismo ramal", async () => {
    const usuario = concesionarioDe("vinculo-sa");
    const otroRamal = await pasivoDeLaBase(usuario, { ramal: "c14" });
    await pasivoDeLaBase(usuario);
    await lineaDeBase(usuario);
    const posterior = await pasivoDeLaBase(usuario, { kmInicio: 2.1, kmFin: 2.2 });
    const detectado = await detectar(usuario);
    for (const pasivoLineaBaseId of [otroRamal.id, posterior.id, undefined]) {
      const respuesta = await clasificar(usuario, detectado, {
        clasificacion: "incluido_en_linea_de_base",
        fundamento: "Mismo lugar",
        ...(pasivoLineaBaseId ? { pasivoLineaBaseId } : {}),
      });
      expect(respuesta.statusCode).toBe(422);
      expect(respuesta.json()).toMatchObject({ errores: [{ campo: "pasivoLineaBaseId" }] });
    }
  });

  it("REQ-AMB-006: con una versión vieja la clasificación no entra (409)", async () => {
    const usuario = concesionarioDe("vieja-sa");
    const detectado = await detectar(usuario);
    const primera = await clasificar(usuario, detectado, {
      clasificacion: "generado_por_obras_o_servicios",
      fundamento: "Derrame del obrador",
    });
    expect(primera.statusCode).toBe(200);
    const vieja = await clasificar(usuario, detectado, {
      clasificacion: "preexistente_no_conocido",
      fundamento: "Otra opinión",
    });
    expect(vieja.statusCode).toBe(409);
  });
});

describe("reloj del preexistente no conocido", () => {
  it("REQ-AMB-007: «preexistente no conocido» abre un reloj que vence al final del vigésimo día hábil desde la detección", async () => {
    const usuario = concesionarioDe("reloj-sa");
    const detectado = await detectar(usuario);
    const respuesta = await clasificar(usuario, detectado, {
      clasificacion: "preexistente_no_conocido",
      fundamento: "No estaba en la línea de base",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    // Detectado el lunes 15/3/2027; no cuentan el 24/3, el 26/3 (Viernes Santo) ni el 2/4: vence el jueves 15/4.
    const venceEn = new Date("2027-04-15T23:59:59.999-03:00").toISOString();
    expect(respuesta.json().reloj).toEqual({ venceEn, estado: "vencido" });
    const [evento] = await eventos("ambiente.pasivo-detectado-clasificado", detectado.id);
    expect(evento).toMatchObject({ clasificacion: "preexistente_no_conocido", avisoVenceEn: venceEn });

    const reciente = await detectar(usuario, { detectadoEn: "2027-04-19T08:00:00-03:00" });
    const abierto = await clasificar(usuario, reciente, {
      clasificacion: "preexistente_no_conocido",
      fundamento: "Nuevo hallazgo",
    });
    expect(abierto.json().reloj).toEqual({
      venceEn: new Date("2027-05-17T23:59:59.999-03:00").toISOString(),
      estado: "en_curso",
    });
    const pendientes = (await pedir(usuario, "GET", `${DETECTADOS}?clasificacion=preexistente_no_conocido`)).json();
    expect(pendientes.pasivos.map((p: { id: string }) => p.id).sort()).toEqual([detectado.id, reciente.id].sort());
    expect(pendientes.pasivos.every((p: { reloj: unknown }) => p.reloj !== null)).toBe(true);
  });

  it("REQ-AMB-007: si la detección cambia, el vencimiento también; reclasificado en otra clase, el reloj se cierra", async () => {
    const usuario = concesionarioDe("recalcula-sa");
    const detectado = await detectar(usuario);
    const clasificado = (
      await clasificar(usuario, detectado, { clasificacion: "preexistente_no_conocido", fundamento: "No relevado" })
    ).json();
    const editado = await pedir(usuario, "PATCH", `${DETECTADOS}/${detectado.id}`, {
      version: clasificado.version,
      detectadoEn: "2027-04-19T08:00:00-03:00",
    });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json().reloj).toEqual({
      venceEn: new Date("2027-05-17T23:59:59.999-03:00").toISOString(),
      estado: "en_curso",
    });

    const reclasificado = await clasificar(usuario, editado.json(), {
      clasificacion: "generado_por_obras_o_servicios",
      fundamento: "Lo dejó la obra del paso a nivel",
    });
    expect(reclasificado.json()).toMatchObject({ clasificacion: "generado_por_obras_o_servicios", reloj: null });
    const [, segundo] = await eventos("ambiente.pasivo-detectado-clasificado", detectado.id);
    expect(segundo).toMatchObject({ clasificacionAnterior: "preexistente_no_conocido", avisoVenceEn: null });
    expect((await auditados(detectado.id)).map((a) => a.accion)).toEqual([
      "crear",
      "clasificar",
      "modificar",
      "clasificar",
    ]);
  });
});

describe("autorización por recurso (contrato 7.2.10.2)", () => {
  it("REQ-AMB-006: el alta toma la empresa del usuario autenticado, nunca la del cuerpo", async () => {
    const detectado = await detectar(USUARIOS.subcontratista, { empresaId: "concesionaria" });
    expect(detectado.empresaId).toBe("via-norte");
  });

  it("REQ-AMB-006: el alta rechaza una línea o un ramal fuera del alcance del usuario", async () => {
    const otroRamal = await pedir(USUARIOS.subcontratista, "POST", DETECTADOS, nuevoDetectado({ ramal: "c14" }));
    expect(otroRamal.statusCode).toBe(404);
    const otraLinea = await pedir(
      USUARIOS.subcontratista,
      "POST",
      DETECTADOS,
      nuevoDetectado({ linea: "urquiza", ramal: "u1" }),
    );
    expect(otraLinea.statusCode).toBe(404);
  });

  it("REQ-AMB-006: un usuario de otra empresa no ve nada ajeno en los listados y recibe 404 al leer, modificar o clasificar", async () => {
    const ajeno = await detectar(USUARIOS.concesionario);
    const propio = await detectar(USUARIOS.otraEmpresa, { linea: "urquiza", ramal: "u1" });

    const listado = (await pedir(USUARIOS.otraEmpresa, "GET", `${DETECTADOS}?limite=200`)).json();
    expect(listado.pasivos.map((p: { id: string }) => p.id)).toContain(propio.id);
    expect(listado.pasivos.every((p: { empresaId: string }) => p.empresaId === "operador-ejemplo")).toBe(true);

    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${DETECTADOS}/${ajeno.id}`)).statusCode).toBe(404);
    const editar = await pedir(USUARIOS.otraEmpresa, "PATCH", `${DETECTADOS}/${ajeno.id}`, {
      version: 1,
      descripcion: "Cambiado",
    });
    expect(editar.statusCode).toBe(404);
    const clasificacion = await clasificar(USUARIOS.otraEmpresa, ajeno, {
      clasificacion: "generado_por_obras_o_servicios",
      fundamento: "Ajeno",
    });
    expect(clasificacion.statusCode).toBe(404);
    const inexistente = await pedir(
      USUARIOS.otraEmpresa,
      "GET",
      `${DETECTADOS}/pdt_00000000-0000-0000-0000-000000000000`,
    );
    expect(inexistente.statusCode).toBe(404);
    expect((await pedir(USUARIOS.concesionario, "GET", `${DETECTADOS}/${ajeno.id}`)).json()).toMatchObject({
      descripcion: "Residuos a la vera de la vía",
      version: 1,
    });
  });

  it("REQ-AMB-006: el subcontratista solo ve lo de su empresa en su ramal", async () => {
    const suyo = await detectar(USUARIOS.subcontratista);
    await detectar(USUARIOS.concesionario, { ramal: "c14" });
    const vistos = (await pedir(USUARIOS.subcontratista, "GET", `${DETECTADOS}?limite=200`)).json().pasivos as {
      empresaId: string;
      ramal: string;
    }[];
    expect(vistos.length).toBeGreaterThan(0);
    expect(vistos.every((p) => p.empresaId === "via-norte" && p.ramal === "c3")).toBe(true);
    expect((await pedir(USUARIOS.subcontratista, "GET", `${DETECTADOS}/${suyo.id}`)).statusCode).toBe(200);
  });

  it("REQ-AMB-006: mover un pasivo detectado a un ramal fuera del alcance se rechaza y la empresa no cambia", async () => {
    const detectado = await detectar(USUARIOS.subcontratista);
    const mover = await pedir(USUARIOS.subcontratista, "PATCH", `${DETECTADOS}/${detectado.id}`, {
      version: 1,
      ramal: "c14",
    });
    expect(mover.statusCode).toBe(404);
    const conEmpresa = await pedir(USUARIOS.subcontratista, "PATCH", `${DETECTADOS}/${detectado.id}`, {
      version: 1,
      empresaId: "concesionaria",
      kmFin: 2.35,
    });
    expect(conEmpresa.statusCode, conEmpresa.body).toBe(200);
    expect(conEmpresa.json()).toMatchObject({ empresaId: "via-norte", ramal: "c3", kmFin: 2.35, version: 2 });
    const [evento] = await eventos("ambiente.pasivo-detectado-actualizado", detectado.id);
    expect(evento).toMatchObject({ cambios: ["kmFin"], version: 2 });
  });

  it("REQ-AMB-006: un pasivo incluido en la línea de base no cambia de ramal sin reclasificarlo", async () => {
    const usuario = concesionarioDe("mueve-sa");
    const delaBase = await pasivoDeLaBase(usuario);
    await lineaDeBase(usuario);
    const detectado = await detectar(usuario);
    const incluido = (
      await clasificar(usuario, detectado, {
        clasificacion: "incluido_en_linea_de_base",
        fundamento: "El mismo",
        pasivoLineaBaseId: delaBase.id,
      })
    ).json();
    const mover = await pedir(usuario, "PATCH", `${DETECTADOS}/${detectado.id}`, {
      version: incluido.version,
      ramal: "c14",
    });
    expect(mover.statusCode).toBe(422);
    expect(mover.json()).toMatchObject({ errores: [{ campo: "ramal" }] });
    const sinCambios = await pedir(usuario, "PATCH", `${DETECTADOS}/${detectado.id}`, {
      version: incluido.version,
      detectadoEn: "2027-03-15T13:00:00Z",
    });
    expect(sinCambios.json()).toMatchObject({ version: incluido.version });
    const vieja = await pedir(usuario, "PATCH", `${DETECTADOS}/${detectado.id}`, { version: 1, kmFin: 2.35 });
    expect(vieja.statusCode).toBe(409);
  });
});
