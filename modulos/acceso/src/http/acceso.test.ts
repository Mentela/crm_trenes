// Rutas del acceso abierto contra PostgreSQL real (ADR 0006), con `fastify.inject`: alta de operadores con su
// inscripción en el RNOF y su marca, solicitudes, aprobación con el reloj de 60 días, convenios, separación de
// funciones, autorización por recurso entre operadores, auditoría y outbox.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

const OPERADORES = "/acceso/operadores";
const SOLICITUDES = "/acceso/solicitudes";
const CONVENIOS = "/acceso/convenios";
const TRANSICION = "2026-06-10T15:00:00-03:00";

const { concesionarioA, concesionarioB, operadorNorte, operadorSur, cnrt } = USUARIOS;

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

const nuevoOperador = (operadorEmpresaId: string, cambios: Record<string, unknown> = {}) => ({
  operadorEmpresaId,
  razonSocial: `Operador ${operadorEmpresaId} SA`,
  linea: "belgrano",
  inscripcion: { numero: `RNOF-${operadorEmpresaId}`, inscriptoEl: "2026-05-10", constancia: "Disposición 12/2026" },
  vinculacion: { vinculado: false, causa: null, vigenteDesde: "2026-05-10", fundamento: "Declaración jurada" },
  ...cambios,
});

async function altaDeOperador(
  operadorEmpresaId: string,
  cambios: Record<string, unknown> = {},
  usuario = concesionarioA,
) {
  const respuesta = await pedir(usuario, "POST", OPERADORES, nuevoOperador(operadorEmpresaId, cambios));
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

async function solicitar(usuario: Usuario, linea = "belgrano") {
  const respuesta = await pedir(usuario, "POST", SOLICITUDES, { linea, descripcion: "Dos trenes de granos por día" });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

async function aprobar(id: string, usuario = concesionarioA) {
  const respuesta = await pedir(usuario, "POST", `${SOLICITUDES}/${id}/aprobacion`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

const nuevoConvenio = (solicitudId: string, cambios: Record<string, unknown> = {}) => ({
  solicitudId,
  firmadoPorOperadorEl: "2026-07-01",
  firmadoPorConcesionarioEl: "2026-07-03",
  clausulas: {
    acceso: "Cláusula 3: acceso a la red y franjas",
    seguridadYMantenimiento: "Cláusula 5: estándares de seguridad y mantenimiento",
    peaje: "Cláusula 7: peaje",
    resolucionDeConflictos: "Cláusula 12: resolución de conflictos",
  },
  modeloVersionId: modeloDePrueba.id,
  ...cambios,
});

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

async function eventos(tipo: string, clave: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>${clave} = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function auditados(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string; antes: unknown; despues: unknown }>`
    select accion, actor, antes, despues from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

let operadorDelNorte: { id: string };

/**
 * Versión 1 del convenio modelo (REQ-ACC-003), aprobada antes de las firmas: el convenio solo se registra con una
 * versión que rige a la fecha de la firma (técnico 5.4.2.3).
 */
let modeloDePrueba: { id: string };

beforeAll(async () => {
  entorno = await prepararEntorno();
  const modelo = await pedir(concesionarioA, "POST", "/acceso/convenio-modelo/versiones", {
    titulo: "Convenio de circulación modelo",
    referencia: "EX-2026-0001",
  });
  expect(modelo.statusCode, modelo.body).toBe(201);
  modeloDePrueba = modelo.json();
  const ruta = `/acceso/convenio-modelo/versiones/${modeloDePrueba.id}`;
  const presentada = await pedir(concesionarioA, "POST", `${ruta}/presentacion`, {
    presentadaEl: "2026-06-01",
    constancia: "Nota de presentación",
  });
  expect(presentada.statusCode, presentada.body).toBe(200);
  const aprobada = await pedir(concesionarioB, "POST", `${ruta}/aprobacion`, {
    aprobadaEl: "2026-06-02",
    acto: "Resolución AR 1/2026",
  });
  expect(aprobada.statusCode, aprobada.body).toBe(200);
  operadorDelNorte = await altaDeOperador("cargas-norte");
  // cargas-sur está inscripto, pero su inscripción venció antes de la transición.
  await altaDeOperador("cargas-sur", {
    inscripcion: { numero: "RNOF-77", inscriptoEl: "2024-01-10", constancia: "Disp. 1/2024", venceEl: "2026-01-10" },
  });
});

afterAll(() => entorno?.cerrar());

describe("alta de un operador", () => {
  it("REQ-ACC-001: guarda la inscripción en el RNOF con fecha y constancia, la marca y su historial, audita y publica", async () => {
    entorno.reloj.fijar(TRANSICION);
    const respuesta = await pedir(
      concesionarioA,
      "POST",
      OPERADORES,
      nuevoOperador("granos-del-este", {
        vinculacion: {
          vinculado: true,
          causa: "mismo_grupo",
          vigenteDesde: "2026-05-10",
          fundamento: "Comparte accionistas con la concesionaria",
        },
      }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const operador = respuesta.json();
    expect(respuesta.headers.location).toBe(`${OPERADORES}/${operador.id}`);
    expect(operador).toMatchObject({
      id: expect.stringMatching(/^ope_/),
      empresaId: "concesionaria",
      operadorEmpresaId: "granos-del-este",
      linea: "belgrano",
      inscripcion: {
        numero: "RNOF-granos-del-este",
        inscriptoEl: "2026-05-10",
        constancia: "Disposición 12/2026",
        venceEl: null,
      },
      vinculacion: { vinculado: true, causa: "mismo_grupo", vigenteDesde: "2026-05-10" },
      esLaConcesionaria: false,
      altaConfirmada: true,
      conservarHasta: "2087-02-28",
      registradoPor: "usuario:u-conc-a",
    });
    expect(operador.historialDeVinculacion).toHaveLength(1);
    expect(await auditados(`acceso.operador/${operador.id}`)).toMatchObject([
      { accion: "crear", actor: "usuario:u-conc-a" },
    ]);
    expect(await eventos("acceso.operador-registrado", "operadorId", operador.id)).toMatchObject([
      { operadorEmpresaId: "granos-del-este", vinculacion: { vinculado: true, causa: "mismo_grupo" } },
    ]);
  });

  it("REQ-ACC-001: sin número, fecha o constancia de inscripción en el RNOF no entra (422 con todas las faltas)", async () => {
    const respuesta = await pedir(
      concesionarioA,
      "POST",
      OPERADORES,
      nuevoOperador("sin-rnof", { inscripcion: { numero: " ", inscriptoEl: "", constancia: "" } }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(campos(respuesta)).toEqual(["inscripcion.numero", "inscripcion.inscriptoEl", "inscripcion.constancia"]);
  });

  it("REQ-ACC-001: la marca «vinculado» sin su causa no entra", async () => {
    const respuesta = await pedir(
      concesionarioA,
      "POST",
      OPERADORES,
      nuevoOperador("sin-causa", { vinculacion: { vinculado: true, vigenteDesde: "2026-05-10", fundamento: "x" } }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(campos(respuesta)).toEqual(["vinculacion.causa"]);
  });

  it("una línea que no está en la red no entra, y un segundo alta de la misma empresa y línea es un 409", async () => {
    const sinLinea = await pedir(concesionarioA, "POST", OPERADORES, nuevoOperador("otra-linea", { linea: "mitre" }));
    expect(sinLinea.statusCode, sinLinea.body).toBe(422);
    expect(campos(sinLinea)).toEqual(["linea"]);
    const repetido = await pedir(concesionarioA, "POST", OPERADORES, nuevoOperador("cargas-norte"));
    expect(repetido.statusCode, repetido.body).toBe(409);
  });

  it("REQ-ACC-001: un operador no se da de alta a sí mismo (403), ni un usuario concesionario de su empresa", async () => {
    const propio = await pedir(operadorNorte, "POST", OPERADORES, nuevoOperador("cargas-norte", { linea: "belgrano" }));
    expect(propio.statusCode, propio.body).toBe(403);
    const conflicto = await pedir(USUARIOS.concesionarioDelOperador, "POST", OPERADORES, nuevoOperador("cargas-norte"));
    expect(conflicto.statusCode, conflicto.body).toBe(403);
    expect(conflicto.json().codigo).toBe("conflicto-de-interes");
  });
});

describe("marca de vinculación", () => {
  it("REQ-ACC-001: cada cambio queda en el historial y en la auditoría con fecha de vigencia y fundamento", async () => {
    const operador = await altaDeOperador("ferro-oeste");
    const respuesta = await pedir(concesionarioB, "POST", `${OPERADORES}/${operador.id}/vinculacion`, {
      vinculado: true,
      causa: "controlada",
      vigenteDesde: "2026-06-01",
      fundamento: "La concesionaria compró el 60 % de las acciones (acta 14)",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const cambiado = respuesta.json();
    expect(cambiado.vinculacion).toEqual({
      vinculado: true,
      causa: "controlada",
      vigenteDesde: "2026-06-01",
      fundamento: "La concesionaria compró el 60 % de las acciones (acta 14)",
    });
    expect(cambiado.version).toBe(2);
    expect(cambiado.historialDeVinculacion).toMatchObject([
      { vinculado: false, causa: null, vigenteDesde: "2026-05-10", registradoPor: "usuario:u-conc-a" },
      { vinculado: true, causa: "controlada", vigenteDesde: "2026-06-01", registradoPor: "usuario:u-conc-b" },
    ]);
    const auditoria = await auditados(`acceso.operador/${operador.id}`);
    expect(auditoria.map((a) => a.accion)).toEqual(["crear", "cambiar-vinculacion"]);
    expect(auditoria[1]).toMatchObject({
      actor: "usuario:u-conc-b",
      antes: { vinculacion: { vinculado: false, vigenteDesde: "2026-05-10" } },
      despues: {
        vinculacion: {
          vinculado: true,
          causa: "controlada",
          vigenteDesde: "2026-06-01",
          fundamento: "La concesionaria compró el 60 % de las acciones (acta 14)",
        },
      },
    });
    expect(await eventos("acceso.vinculacion-cambiada", "operadorId", operador.id)).toMatchObject([
      { anterior: { vinculado: false }, vinculacion: { vinculado: true, causa: "controlada" }, version: 2 },
    ]);
  });

  it("REQ-ACC-001: el cambio exige fundamento y no rige antes que la marca vigente", async () => {
    const operador = await altaDeOperador("ferro-sur");
    const sinFundamento = await pedir(concesionarioA, "POST", `${OPERADORES}/${operador.id}/vinculacion`, {
      vinculado: false,
      vigenteDesde: "2026-04-01",
      fundamento: " ",
    });
    expect(sinFundamento.statusCode, sinFundamento.body).toBe(422);
    expect(campos(sinFundamento)).toEqual(["vinculacion.fundamento"]);
    const anterior = await pedir(concesionarioA, "POST", `${OPERADORES}/${operador.id}/vinculacion`, {
      vinculado: false,
      vigenteDesde: "2026-04-01",
      fundamento: "Rectificación",
    });
    expect(anterior.statusCode, anterior.body).toBe(422);
    expect(campos(anterior)).toEqual(["vinculacion.vigenteDesde"]);
  });

  it("REQ-ACC-001: el operador no cambia su propia marca de vinculación (403)", async () => {
    const respuesta = await pedir(operadorNorte, "POST", `${OPERADORES}/${operadorDelNorte.id}/vinculacion`, {
      vinculado: false,
      vigenteDesde: "2026-06-10",
      fundamento: "Ya no somos del grupo",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(403);
  });
});

describe("solicitudes de acceso", () => {
  it("la empresa de la solicitud es la del usuario autenticado, nunca la del cuerpo", async () => {
    entorno.reloj.fijar(TRANSICION);
    const solicitud = await solicitar(operadorNorte);
    expect(solicitud).toMatchObject({
      id: expect.stringMatching(/^sol_/),
      empresaId: "cargas-norte",
      operadorEmpresaId: "cargas-norte",
      linea: "belgrano",
      estado: "recibida",
      plazoDelConvenio: null,
      registradoPor: "usuario:u-op-norte",
    });
    const ajena = await pedir(operadorNorte, "POST", SOLICITUDES, {
      linea: "belgrano",
      descripcion: "x",
      operadorEmpresaId: "cargas-sur",
    });
    // Fastify descarta el campo de más: la empresa sigue siendo la del usuario.
    expect(ajena.statusCode, ajena.body).toBe(201);
    expect(ajena.json()).toMatchObject({ operadorEmpresaId: "cargas-norte", empresaId: "cargas-norte" });
    expect(await eventos("acceso.solicitud-recibida", "solicitudId", solicitud.id)).toHaveLength(1);
  });

  it("una línea fuera del alcance del operador se rechaza (404) y una descripción vacía es un 422", async () => {
    const fuera = await pedir(operadorNorte, "POST", SOLICITUDES, { linea: "urquiza", descripcion: "x" });
    expect(fuera.statusCode, fuera.body).toBe(404);
    const vacia = await pedir(operadorNorte, "POST", SOLICITUDES, { linea: "belgrano", descripcion: "  " });
    expect(vacia.statusCode, vacia.body).toBe(422);
  });

  it("REQ-ACC-001: la solicitud de un operador sin inscripción vigente se recibe, no se aprueba y su rechazo cita el motivo", async () => {
    entorno.reloj.fijar(TRANSICION);
    const solicitud = await solicitar(operadorSur);
    expect(solicitud.estado).toBe("recibida");
    const aprobacion = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/aprobacion`);
    expect(aprobacion.statusCode, aprobacion.body).toBe(422);
    expect(aprobacion.json()).toMatchObject({
      codigo: "operador-sin-inscripcion-vigente",
      detail: expect.stringContaining("inscripción vigente en el RNOF"),
    });
    expect((await pedir(concesionarioA, "GET", `${SOLICITUDES}/${solicitud.id}`)).json().estado).toBe("recibida");

    const rechazo = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/rechazo`, {});
    expect(rechazo.statusCode, rechazo.body).toBe(200);
    expect(rechazo.json()).toMatchObject({
      estado: "rechazada",
      resueltaPor: "usuario:u-conc-a",
      rechazo: {
        motivo: "sin-inscripcion-vigente",
        fundamento: expect.stringContaining("inscripción vigente en el RNOF"),
      },
    });
    expect(await eventos("acceso.solicitud-rechazada", "solicitudId", solicitud.id)).toMatchObject([
      { motivo: "sin-inscripcion-vigente" },
    ]);
    expect((await auditados(`acceso.solicitud/${solicitud.id}`)).map((a) => a.accion)).toEqual(["crear", "rechazar"]);
  });

  it("REQ-ACC-001: la solicitud de una empresa sin alta como operador se recibe pero no se aprueba", async () => {
    const solicitud = await solicitar(operadorSur, "urquiza");
    const aprobacion = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/aprobacion`);
    expect(aprobacion.statusCode, aprobacion.body).toBe(422);
    expect(aprobacion.json().detail).toMatch(/no está dado de alta/);
  });

  it("el rechazo de un operador inscripto exige fundamento y una solicitud resuelta no se vuelve a resolver (409)", async () => {
    const solicitud = await solicitar(operadorNorte);
    const sinFundamento = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/rechazo`, {});
    expect(sinFundamento.statusCode, sinFundamento.body).toBe(422);
    const rechazo = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/rechazo`, {
      fundamento: "Capacidad agotada en el tramo pedido",
    });
    expect(rechazo.json().rechazo).toEqual({ motivo: "fundado", fundamento: "Capacidad agotada en el tramo pedido" });
    const otraVez = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/aprobacion`);
    expect(otraVez.statusCode, otraVez.body).toBe(409);
  });
});

describe("aprobación y convenio de circulación", () => {
  it("REQ-ACC-005: aprobar abre un reloj de 60 días corridos que cumple el convenio firmado por las dos partes", async () => {
    entorno.reloj.fijar(TRANSICION);
    const solicitud = await solicitar(operadorNorte);
    const aprobada = await aprobar(solicitud.id);
    expect(aprobada).toMatchObject({
      estado: "aprobada",
      resueltaPor: "usuario:u-conc-a",
      plazoDelConvenio: { venceEl: "2026-08-09", estado: "en_curso", cumplidoEl: null, aTiempo: null },
    });
    expect(await eventos("acceso.solicitud-aprobada", "solicitudId", solicitud.id)).toMatchObject([
      { convenioVenceEl: "2026-08-09" },
    ]);
    const otraVez = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/aprobacion`);
    expect(otraVez.statusCode).toBe(409);

    entorno.reloj.fijar("2026-07-10T10:00:00-03:00");
    const respuesta = await pedir(concesionarioB, "POST", CONVENIOS, nuevoConvenio(solicitud.id));
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const convenio = respuesta.json();
    expect(respuesta.headers.location).toBe(`${CONVENIOS}/${convenio.id}`);
    expect(convenio).toMatchObject({
      id: expect.stringMatching(/^cnv_/),
      solicitudId: solicitud.id,
      operadorId: operadorDelNorte.id,
      operadorEmpresaId: "cargas-norte",
      linea: "belgrano",
      firmadoEl: "2026-07-03",
      // Contrato 5.2.4: firmado en la transición, rige desde la TdP.
      vigenteDesde: "2027-03-01",
      modeloVersionId: modeloDePrueba.id,
      modeloVersion: "v1",
      plazo: { venceEl: "2026-08-09", estado: "cumplido", cumplidoEl: "2026-07-03", aTiempo: true },
      conservarHasta: "2087-02-28",
    });
    const leida = (await pedir(operadorNorte, "GET", `${SOLICITUDES}/${solicitud.id}`)).json();
    expect(leida).toMatchObject({ convenioId: convenio.id, plazoDelConvenio: { estado: "cumplido", aTiempo: true } });
    expect(await eventos("acceso.convenio-registrado", "convenioId", convenio.id)).toMatchObject([
      { firmadoEl: "2026-07-03", vigenteDesde: "2027-03-01", firmadoATiempo: true, modeloVersion: "v1" },
    ]);
    expect(await auditados(`acceso.convenio/${convenio.id}`)).toMatchObject([
      { accion: "crear", actor: "usuario:u-conc-b" },
    ]);

    const segundo = await pedir(concesionarioA, "POST", CONVENIOS, nuevoConvenio(solicitud.id));
    expect(segundo.statusCode, segundo.body).toBe(409);
  });

  it("REQ-ACC-005: el convenio no se registra sin las cuatro cláusulas ni la versión del modelo, ni sin las dos firmas", async () => {
    entorno.reloj.fijar(TRANSICION);
    const solicitud = await solicitar(operadorNorte);
    await aprobar(solicitud.id);
    entorno.reloj.fijar("2026-07-10T10:00:00-03:00");
    const respuesta = await pedir(concesionarioA, "POST", CONVENIOS, {
      solicitudId: solicitud.id,
      firmadoPorOperadorEl: "2026-07-01",
      clausulas: { acceso: "Cláusula 3" },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(campos(respuesta)).toEqual([
      "firmadoPorConcesionarioEl",
      "clausulas.seguridadYMantenimiento",
      "clausulas.peaje",
      "clausulas.resolucionDeConflictos",
      "modeloVersionId",
    ]);
    const listado = (await pedir(concesionarioA, "GET", CONVENIOS)).json();
    expect(listado.convenios.some((c: { solicitudId: string }) => c.solicitudId === solicitud.id)).toBe(false);
  });

  it("REQ-ACC-005: el reloj vence a los 60 días y una firma posterior lo cumple tarde; firmado después de la TdP rige desde la firma", async () => {
    entorno.reloj.fijar("2027-03-10T09:00:00-03:00");
    const solicitud = await solicitar(operadorNorte);
    await aprobar(solicitud.id);
    entorno.reloj.fijar("2027-05-20T09:00:00-03:00");
    const vencida = (await pedir(operadorNorte, "GET", `${SOLICITUDES}/${solicitud.id}`)).json();
    expect(vencida.plazoDelConvenio).toMatchObject({ venceEl: "2027-05-09", estado: "vencido" });

    const respuesta = await pedir(
      concesionarioA,
      "POST",
      CONVENIOS,
      nuevoConvenio(solicitud.id, { firmadoPorOperadorEl: "2027-05-15", firmadoPorConcesionarioEl: "2027-05-18" }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect(respuesta.json()).toMatchObject({
      firmadoEl: "2027-05-18",
      vigenteDesde: "2027-05-18",
      plazo: { estado: "cumplido", aTiempo: false },
    });
  });

  it("REQ-ACC-005: el convenio solo se registra sobre una solicitud aprobada", async () => {
    const solicitud = await solicitar(operadorNorte);
    const respuesta = await pedir(concesionarioA, "POST", CONVENIOS, nuevoConvenio(solicitud.id));
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(respuesta.json().codigo).toBe("solicitud-no-aprobada");
    const inexistente = await pedir(concesionarioA, "POST", CONVENIOS, nuevoConvenio("sol_no-existe"));
    expect(inexistente.statusCode).toBe(404);
  });
});

describe("separación de funciones", () => {
  it("REQ-ACC-001: un usuario operador recibe 403 al aprobar o rechazar su solicitud o registrar su convenio", async () => {
    entorno.reloj.fijar(TRANSICION);
    const propia = await solicitar(operadorNorte);
    for (const accion of ["aprobacion", "rechazo"]) {
      const respuesta = await pedir(operadorNorte, "POST", `${SOLICITUDES}/${propia.id}/${accion}`, {
        fundamento: "x",
      });
      expect(respuesta.statusCode, `${accion}: ${respuesta.body}`).toBe(403);
    }
    await aprobar(propia.id);
    entorno.reloj.fijar("2026-07-10T10:00:00-03:00");
    const convenio = await pedir(operadorNorte, "POST", CONVENIOS, nuevoConvenio(propia.id));
    expect(convenio.statusCode, convenio.body).toBe(403);
  });

  it("la CNRT lee pero no escribe", async () => {
    expect((await pedir(cnrt, "GET", SOLICITUDES)).statusCode).toBe(200);
    expect((await pedir(cnrt, "POST", OPERADORES, nuevoOperador("cnrt-op"))).statusCode).toBe(403);
    expect((await pedir(null, "GET", SOLICITUDES)).statusCode).toBe(401);
  });

  it("REQ-ACC-001: la concesionaria inscripta como operador se trata con dos usuarios: carga uno y resuelve otro", async () => {
    entorno.reloj.fijar(TRANSICION);
    const noVinculada = await pedir(concesionarioA, "POST", OPERADORES, nuevoOperador("concesionaria"));
    expect(noVinculada.statusCode, noVinculada.body).toBe(422);
    expect(campos(noVinculada)).toEqual(["vinculacion.causa"]);

    const alta = await altaDeOperador("concesionaria", {
      vinculacion: {
        vinculado: true,
        causa: "concesionario",
        vigenteDesde: "2026-05-10",
        fundamento: "Circular 4, modificación 1: la sociedad del contrato opera trenes",
      },
    });
    expect(alta).toMatchObject({ esLaConcesionaria: true, altaConfirmada: false });

    // Mientras el alta no se confirme, la solicitud no se aprueba.
    const solicitud = await solicitar(concesionarioA);
    const antes = await pedir(concesionarioB, "POST", `${SOLICITUDES}/${solicitud.id}/aprobacion`);
    expect(antes.statusCode, antes.body).toBe(422);
    expect(antes.json().detail).toMatch(/confirmación/);

    const mismaPersona = await pedir(concesionarioA, "POST", `${OPERADORES}/${alta.id}/confirmacion`);
    expect(mismaPersona.statusCode, mismaPersona.body).toBe(403);
    expect(mismaPersona.json().codigo).toBe("misma-persona");
    const confirmada = await pedir(concesionarioB, "POST", `${OPERADORES}/${alta.id}/confirmacion`);
    expect(confirmada.statusCode, confirmada.body).toBe(200);
    expect(confirmada.json()).toMatchObject({ altaConfirmada: true, altaConfirmadaPor: "usuario:u-conc-b" });
    expect((await pedir(concesionarioB, "POST", `${OPERADORES}/${alta.id}/confirmacion`)).statusCode).toBe(409);

    // La marca queda fija en «vinculado».
    const cambio = await pedir(concesionarioB, "POST", `${OPERADORES}/${alta.id}/vinculacion`, {
      vinculado: false,
      vigenteDesde: "2026-06-10",
      fundamento: "x",
    });
    expect(cambio.statusCode, cambio.body).toBe(422);
    expect(cambio.json().codigo).toBe("marca-fija");

    // Quien cargó la solicitud no la aprueba, no la rechaza ni registra su convenio; otro usuario concesionario sí.
    const propia = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/aprobacion`);
    expect(propia.statusCode, propia.body).toBe(403);
    const rechazoPropio = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/rechazo`, {
      fundamento: "x",
    });
    expect(rechazoPropio.statusCode, rechazoPropio.body).toBe(403);
    await aprobar(solicitud.id, concesionarioB);
    entorno.reloj.fijar("2026-07-10T10:00:00-03:00");
    const convenioPropio = await pedir(concesionarioA, "POST", CONVENIOS, nuevoConvenio(solicitud.id));
    expect(convenioPropio.statusCode, convenioPropio.body).toBe(403);
    const convenio = await pedir(concesionarioB, "POST", CONVENIOS, nuevoConvenio(solicitud.id));
    expect(convenio.statusCode, convenio.body).toBe(201);

    const otra = await solicitar(concesionarioB);
    const rechazo = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${otra.id}/rechazo`, {
      fundamento: "Duplicada",
    });
    expect(rechazo.statusCode, rechazo.body).toBe(200);
  });
});

describe("autorización por recurso entre operadores", () => {
  it("REQ-ACC-005: dos operadores no ven la solicitud ni el convenio del otro y reciben 404 al leerlos o modificarlos", async () => {
    entorno.reloj.fijar(TRANSICION);
    const delNorte = await solicitar(operadorNorte);
    await aprobar(delNorte.id);
    const delSur = await solicitar(operadorSur);
    entorno.reloj.fijar("2026-07-10T10:00:00-03:00");
    const convenio = (await pedir(concesionarioA, "POST", CONVENIOS, nuevoConvenio(delNorte.id))).json();

    const listaSur = (await pedir(operadorSur, "GET", SOLICITUDES)).json();
    expect(listaSur.solicitudes.length).toBeGreaterThan(0);
    expect(listaSur.solicitudes.every((s: { operadorEmpresaId: string }) => s.operadorEmpresaId === "cargas-sur")).toBe(
      true,
    );
    const listaNorte = (await pedir(operadorNorte, "GET", SOLICITUDES)).json();
    expect(
      listaNorte.solicitudes.every((s: { operadorEmpresaId: string }) => s.operadorEmpresaId === "cargas-norte"),
    ).toBe(true);
    expect(listaNorte.solicitudes.map((s: { id: string }) => s.id)).not.toContain(delSur.id);
    expect((await pedir(operadorSur, "GET", CONVENIOS)).json().convenios).toEqual([]);
    const operadoresSur = (await pedir(operadorSur, "GET", OPERADORES)).json().operadores;
    expect(operadoresSur.map((o: { operadorEmpresaId: string }) => o.operadorEmpresaId)).toEqual(["cargas-sur"]);

    for (const [usuario, solicitud] of [
      [operadorSur, delNorte],
      [operadorNorte, delSur],
    ] as const) {
      expect((await pedir(usuario, "GET", `${SOLICITUDES}/${solicitud.id}`)).statusCode).toBe(404);
      expect((await pedir(usuario, "POST", `${SOLICITUDES}/${solicitud.id}/aprobacion`)).statusCode).toBe(404);
      expect(
        (await pedir(usuario, "POST", `${SOLICITUDES}/${solicitud.id}/rechazo`, { fundamento: "x" })).statusCode,
      ).toBe(404);
    }
    expect((await pedir(operadorSur, "GET", `${CONVENIOS}/${convenio.id}`)).statusCode).toBe(404);
    expect((await pedir(operadorSur, "POST", CONVENIOS, nuevoConvenio(delNorte.id))).statusCode).toBe(404);
    expect((await pedir(operadorSur, "GET", `${OPERADORES}/${operadorDelNorte.id}`)).statusCode).toBe(404);
    // El dueño sí los ve.
    expect((await pedir(operadorNorte, "GET", `${CONVENIOS}/${convenio.id}`)).statusCode).toBe(200);
  });

  it("REQ-ACC-001: un usuario de otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar", async () => {
    entorno.reloj.fijar(TRANSICION);
    const solicitud = await solicitar(operadorNorte);
    const ajeno = USUARIOS.subcontratista;
    for (const ruta of [OPERADORES, SOLICITUDES, CONVENIOS]) {
      const listado = (await pedir(ajeno, "GET", ruta)).json();
      expect(Object.values(listado)[0], ruta).toEqual([]);
    }
    expect((await pedir(ajeno, "GET", `${SOLICITUDES}/${solicitud.id}`)).statusCode).toBe(404);
    expect((await pedir(ajeno, "POST", `${SOLICITUDES}/${solicitud.id}/rechazo`, { fundamento: "x" })).statusCode).toBe(
      404,
    );
    expect(
      (
        await pedir(ajeno, "POST", `${OPERADORES}/${operadorDelNorte.id}/vinculacion`, {
          vinculado: false,
          vigenteDesde: "2026-06-10",
          fundamento: "x",
        })
      ).statusCode,
    ).toBe(404);
  });

  it("los listados se paginan por id", async () => {
    const primera = (await pedir(concesionarioA, "GET", `${SOLICITUDES}?limite=2`)).json();
    expect(primera.solicitudes).toHaveLength(2);
    expect(primera.siguiente).toBe(primera.solicitudes[1].id);
    const segunda = (
      await pedir(concesionarioA, "GET", `${SOLICITUDES}?limite=2&despuesDe=${primera.siguiente}`)
    ).json();
    expect(segunda.solicitudes[0].id > primera.siguiente).toBe(true);
    const filtrada = (await pedir(concesionarioA, "GET", `${SOLICITUDES}?estado=rechazada`)).json();
    expect(filtrada.solicitudes.every((s: { estado: string }) => s.estado === "rechazada")).toBe(true);
    const vinculados = (await pedir(concesionarioA, "GET", `${OPERADORES}?vinculado=true&linea=belgrano`)).json();
    expect(vinculados.operadores.every((o: { vinculacion: { vinculado: boolean } }) => o.vinculacion.vinculado)).toBe(
      true,
    );
  });
});

describe("contrato OpenAPI", () => {
  it("cada ruta del módulo está en el OpenAPI con su esquema", () => {
    const openapi = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(openapi.paths)).toEqual(
      expect.arrayContaining([
        "/acceso/operadores",
        "/acceso/operadores/{id}",
        "/acceso/operadores/{id}/confirmacion",
        "/acceso/operadores/{id}/vinculacion",
        "/acceso/solicitudes",
        "/acceso/solicitudes/{id}",
        "/acceso/solicitudes/{id}/aprobacion",
        "/acceso/solicitudes/{id}/rechazo",
        "/acceso/convenios",
        "/acceso/convenios/{id}",
        "/acceso/convenios/{id}/adendas",
        "/acceso/procedimiento/versiones",
        "/acceso/procedimiento/versiones/{id}",
        "/acceso/procedimiento/versiones/{id}/presentacion",
        "/acceso/procedimiento/versiones/{id}/aprobacion",
        "/acceso/convenio-modelo/versiones",
        "/acceso/convenio-modelo/versiones/{id}",
        "/acceso/convenio-modelo/versiones/{id}/presentacion",
        "/acceso/convenio-modelo/versiones/{id}/aprobacion",
        "/acceso/pendientes-de-transicion",
      ]),
    );
  });
});
