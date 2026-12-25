// Rutas del sistema conectado contra PostgreSQL real (ADR 0006), con `fastify.inject`: alta, validación, autorización
// por recurso, edición con versión, auditoría y outbox; y los avisos de vencimiento y el control del arranque sobre lo
// que quedó en la base.
import { type Kysely, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { fechaCivilAR } from "@crm/plazos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluarConfiguracionDeArranque } from "../aplicacion/arranque.ts";
import { avisarVencimientosDeLicencias } from "../aplicacion/avisos.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { crearTareasDeStc } from "../worker.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const SISTEMAS = "/stc/sistemas-conectados";

const licencia = (cambios: Record<string, unknown> = {}) => ({
  tipo: "licencia",
  referencia: "LIC-BCYL-0038",
  vigenteDesde: "2027-01-01",
  venceEl: "2028-12-31",
  ...cambios,
});

const nuevoSistema = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  tipo: "stc_bcyl",
  nombre: "STC de Belgrano Cargas y Logística (BS 38)",
  instrumento: licencia(),
  rigeDesde: "2027-03-01",
  ...cambios,
});

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(usuario: Usuario, cambios: Record<string, unknown> = {}) {
  const respuesta = await pedir(usuario, "POST", SISTEMAS, nuevoSistema(cambios));
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

async function eventos(tipo: string, id: string) {
  const { rows } = await entorno.base.pool.query<{ datos: Record<string, unknown> }>(
    "select datos from eventos.outbox where tipo = $1 and datos->>'sistemaId' = $2 order by seq",
    [tipo, id],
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

// Una línea por bloque: hay un sistema conectado por empresa y línea.
let belgrano: { id: string; version: number };

describe("alta del sistema conectado de una línea", () => {
  it("REQ-STC-002: guarda el sistema, la licencia con su vigencia y la fecha desde la que rige, auditado y publicado", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", SISTEMAS, {
      ...nuevoSistema(),
      // La empresa sale del usuario autenticado: el cuerpo no la puede traer.
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const sistema = respuesta.json();
    belgrano = sistema;
    expect(respuesta.headers.location).toBe(`${SISTEMAS}/${sistema.id}`);
    expect(sistema).toMatchObject({
      id: expect.stringMatching(/^sco_/),
      empresaId: "concesionaria",
      linea: "belgrano",
      tipo: "stc_bcyl",
      nombre: "STC de Belgrano Cargas y Logística (BS 38)",
      instrumento: licencia(),
      renovaciones: [],
      rigeDesde: "2027-03-01",
      conservarHasta: "2087-02-28",
      version: 1,
      registradoPor: "usuario:u-concesionario",
    });

    expect(await auditados(`stc.sistema-conectado/${sistema.id}`)).toEqual([
      expect.objectContaining({ accion: "crear", actor: "usuario:u-concesionario" }),
    ]);
    expect(await eventos("stc.sistema-conectado-registrado", sistema.id)).toEqual([
      {
        sistemaId: sistema.id,
        empresaId: "concesionaria",
        linea: "belgrano",
        tipo: "stc_bcyl",
        nombre: "STC de Belgrano Cargas y Logística (BS 38)",
        instrumento: licencia(),
        rigeDesde: "2027-03-01",
        conservarHasta: "2087-02-28",
      },
    ]);
  });

  it("REQ-STC-002: el cuerpo no puede elegir la empresa: se descarta y queda la del usuario", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", SISTEMAS, {
      ...nuevoSistema({ linea: "urquiza", tipo: "simulador", instrumento: null, nombre: "Simulador del STC" }),
      empresaId: "otra",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect(respuesta.json()).toMatchObject({ empresaId: "concesionaria", linea: "urquiza", instrumento: null });
  });

  it("REQ-STC-002: una línea ya configurada por la empresa desde la misma fecha da 409: se corrige con una edición", async () => {
    const respuesta = await pedir(
      USUARIOS.concesionario,
      "POST",
      SISTEMAS,
      nuevoSistema({ tipo: "simulador", instrumento: null }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(409);
  });

  it("REQ-STC-002: un sistema real sin licencia, un simulador con licencia o una línea ajena a la concesión dan 422", async () => {
    const sinLicencia = await pedir(
      USUARIOS.concesionario,
      "POST",
      SISTEMAS,
      nuevoSistema({ linea: "urquiza", instrumento: null }),
    );
    expect(sinLicencia.statusCode).toBe(422);
    expect(sinLicencia.json()).toMatchObject({ codigo: "sistema-conectado-invalido" });
    expect(campos(sinLicencia)).toEqual(["instrumento"]);

    const simuladorConLicencia = await pedir(
      USUARIOS.concesionario,
      "POST",
      SISTEMAS,
      nuevoSistema({ linea: "urquiza", tipo: "simulador" }),
    );
    expect(campos(simuladorConLicencia)).toEqual(["instrumento"]);

    const vencimientoAntes = await pedir(
      USUARIOS.concesionario,
      "POST",
      SISTEMAS,
      nuevoSistema({ linea: "urquiza", instrumento: licencia({ venceEl: "2026-12-31" }) }),
    );
    expect(campos(vencimientoAntes)).toEqual(["instrumento.venceEl"]);

    const otraLinea = await pedir(USUARIOS.concesionario, "POST", SISTEMAS, nuevoSistema({ linea: "roca" }));
    expect(campos(otraLinea)).toEqual(["linea"]);
  });

  it("REQ-STC-002: rechaza una línea fuera del alcance del usuario (404, sin confirmar nada)", async () => {
    const respuesta = await pedir(USUARIOS.deBelgrano, "POST", SISTEMAS, nuevoSistema({ linea: "urquiza" }));
    expect(respuesta.statusCode).toBe(404);
  });

  it("REQ-STC-002: separación de funciones: un operador o un subcontratista no dan de alta el sistema conectado (403)", async () => {
    // Contrato 5.2.1 inc. 7 y 7.7.2: elegir y documentar el sistema de cada línea es del concesionario.
    const operador = await pedir(USUARIOS.operador, "POST", SISTEMAS, nuevoSistema({ linea: "urquiza" }));
    expect(operador.statusCode).toBe(403);
    const subcontratista = await pedir(USUARIOS.subcontratista, "POST", SISTEMAS, nuevoSistema());
    expect(subcontratista.statusCode).toBe(403);
    const { rows } = await entorno.base.pool.query(
      "select count(*)::int as n from stc.sistemas_conectados where empresa_id in ('operador-ejemplo', 'via-norte')",
    );
    expect(rows[0]?.n).toBe(0);
  });

  it("la CNRT no escribe (403) y sin token no hay acceso (401)", async () => {
    expect((await pedir(USUARIOS.cnrt, "POST", SISTEMAS, nuevoSistema({ linea: "urquiza" }))).statusCode).toBe(403);
    expect((await pedir(null, "GET", SISTEMAS)).statusCode).toBe(401);
  });
});

describe("lectura y listado con autorización por recurso", () => {
  let ajeno: { id: string; version: number };

  beforeAll(async () => {
    ajeno = await crear(USUARIOS.otraEmpresa, { linea: "san-martin", tipo: "simulador", instrumento: null });
  });

  it("REQ-STC-002: un usuario de otra empresa no ve nada ajeno en el listado", async () => {
    const respuesta = await pedir(USUARIOS.otraEmpresa, "GET", SISTEMAS);
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json().sistemas.map((s: { id: string }) => s.id)).toEqual([ajeno.id]);

    const delConcesionario = (await pedir(USUARIOS.concesionario, "GET", SISTEMAS)).json().sistemas;
    expect(delConcesionario.map((s: { id: string }) => s.id)).toContain(belgrano.id);
    expect(delConcesionario.map((s: { id: string }) => s.id)).toContain(ajeno.id);
  });

  it("REQ-STC-002: un usuario de otra empresa recibe 404 al leer o modificar el sistema conectado de la línea", async () => {
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${SISTEMAS}/${belgrano.id}`)).statusCode).toBe(404);
    const modificar = await pedir(USUARIOS.otraEmpresa, "PATCH", `${SISTEMAS}/${belgrano.id}`, {
      version: 1,
      tipo: "simulador",
      instrumento: null,
    });
    expect(modificar.statusCode).toBe(404);
    const leido = await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}/${belgrano.id}`);
    expect(leido.json()).toMatchObject({ tipo: "stc_bcyl", version: 1 });
  });

  it("REQ-STC-002: el subcontratista de un ramal no ve el sistema de la línea entera, ni en el listado ni por id", async () => {
    expect((await pedir(USUARIOS.subcontratista, "GET", SISTEMAS)).json().sistemas).toEqual([]);
    expect((await pedir(USUARIOS.subcontratista, "GET", `${SISTEMAS}/${belgrano.id}`)).statusCode).toBe(404);
  });

  it("filtra por línea y pagina por id", async () => {
    const porLinea = (await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}?linea=urquiza`)).json();
    expect(porLinea.sistemas.map((s: { linea: string; empresaId: string }) => [s.linea, s.empresaId])).toEqual([
      ["urquiza", "concesionaria"],
    ]);

    const primera = (await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}?limite=1`)).json();
    expect(primera.sistemas).toHaveLength(1);
    expect(primera.siguiente).toBe(primera.sistemas[0].id);
    const segunda = (
      await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}?limite=1&despuesDe=${primera.siguiente}`)
    ).json();
    expect(segunda.sistemas[0].id > primera.siguiente).toBe(true);
  });

  it("un id que no existe da 404", async () => {
    expect((await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}/sco_no-existe`)).statusCode).toBe(404);
  });
});

describe("cambio del sistema conectado", () => {
  it("REQ-STC-002: cambiar la licencia queda auditado con el antes y el después, y se publica", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${SISTEMAS}/${belgrano.id}`, {
      version: 1,
      instrumento: licencia({ referencia: "LIC-BCYL-0038-R1", venceEl: "2029-12-31" }),
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      version: 2,
      empresaId: "concesionaria",
      instrumento: licencia({ referencia: "LIC-BCYL-0038-R1", venceEl: "2029-12-31" }),
    });
    const auditoria = await auditados(`stc.sistema-conectado/${belgrano.id}`);
    expect(auditoria.map((a) => a.accion)).toEqual(["crear", "modificar"]);
    expect(auditoria[1]).toMatchObject({
      antes: expect.objectContaining({ instrumento: licencia() }),
      despues: expect.objectContaining({
        instrumento: licencia({ referencia: "LIC-BCYL-0038-R1", venceEl: "2029-12-31" }),
      }),
    });
    expect(await eventos("stc.sistema-conectado-actualizado", belgrano.id)).toEqual([
      expect.objectContaining({ cambios: ["instrumento"], version: 2 }),
    ]);
  });

  it("con una versión vieja da 409 y sin cambios no audita nada nuevo", async () => {
    const vieja = await pedir(USUARIOS.concesionario, "PATCH", `${SISTEMAS}/${belgrano.id}`, {
      version: 1,
      nombre: "X",
    });
    expect(vieja.statusCode).toBe(409);
    const igual = await pedir(USUARIOS.concesionario, "PATCH", `${SISTEMAS}/${belgrano.id}`, { version: 2 });
    expect(igual.json().version).toBe(2);
    expect(await auditados(`stc.sistema-conectado/${belgrano.id}`)).toHaveLength(2);
  });

  it("REQ-STC-002: pasar a una línea fuera del alcance del usuario se rechaza y la empresa no cambia nunca", async () => {
    const mover = await pedir(USUARIOS.deBelgrano, "PATCH", `${SISTEMAS}/${belgrano.id}`, {
      version: 2,
      linea: "urquiza",
    });
    expect(mover.statusCode).toBe(404);
    const leido = (await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}/${belgrano.id}`)).json();
    expect(leido).toMatchObject({ linea: "belgrano", empresaId: "concesionaria", version: 2 });
  });

  it("REQ-STC-002: pasar a una línea que la empresa ya configuró da 409", async () => {
    const mover = await pedir(USUARIOS.concesionario, "PATCH", `${SISTEMAS}/${belgrano.id}`, {
      version: 2,
      linea: "urquiza",
    });
    expect(mover.statusCode).toBe(409);
  });

  it("REQ-STC-002: separación de funciones: un operador o un subcontratista no editan el sistema conectado (403)", async () => {
    for (const usuario of [USUARIOS.operador, USUARIOS.subcontratista]) {
      const respuesta = await pedir(usuario, "PATCH", `${SISTEMAS}/${belgrano.id}`, { version: 2, nombre: "Otro" });
      expect(respuesta.statusCode).toBe(403);
    }
    const leido = (await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}/${belgrano.id}`)).json();
    expect(leido).toMatchObject({ nombre: "STC de Belgrano Cargas y Logística (BS 38)", version: 2 });
  });

  it("una edición inválida da 422 con todas las faltas", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${SISTEMAS}/${belgrano.id}`, {
      version: 2,
      tipo: "simulador",
      nombre: " ",
    });
    expect(respuesta.statusCode).toBe(422);
    expect(campos(respuesta)).toEqual(["nombre", "instrumento"]);
  });
});

describe("avisos de vencimiento de la licencia", () => {
  it("REQ-STC-002: a 90 y a 30 días del vencimiento avisa una sola vez cada umbral, auditado y publicado", async () => {
    // Belgrano: licencia LIC-BCYL-0038-R1 que vence el 2029-12-31; las otras dos líneas tienen el simulador.
    const antes = await avisarVencimientosDeLicencias(entorno.db, new Date("2029-10-01T12:00:00-03:00"));
    expect(antes).toEqual([]);

    const a90 = await avisarVencimientosDeLicencias(entorno.db, new Date("2029-10-02T12:00:00-03:00"));
    expect(a90).toEqual([
      expect.objectContaining({
        sistemaId: belgrano.id,
        empresaId: "concesionaria",
        linea: "belgrano",
        tipoDeInstrumento: "licencia",
        referencia: "LIC-BCYL-0038-R1",
        venceEl: "2029-12-31",
        umbralDias: 90,
        restanteDias: 90,
      }),
    ]);
    // Correr la tarea de nuevo no repite el aviso.
    expect(await avisarVencimientosDeLicencias(entorno.db, new Date("2029-10-03T12:00:00-03:00"))).toEqual([]);

    const a30 = await avisarVencimientosDeLicencias(entorno.db, new Date("2029-12-01T12:00:00-03:00"));
    expect(a30.map((a) => [a.umbralDias, a.restanteDias])).toEqual([[30, 30]]);

    const publicados = await eventos("stc.licencia-por-vencer", belgrano.id);
    expect(publicados.map((d) => d.umbralDias)).toEqual([90, 30]);
    const avisoId = publicados[0]?.avisoId as string;
    expect(await auditados(`stc.aviso-de-licencia/${avisoId}`)).toEqual([
      expect.objectContaining({ accion: "crear", actor: "sistema:stc.avisos-de-licencia" }),
    ]);
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from stc.avisos_de_licencia`.execute(
      entorno.db,
    );
    expect(rows[0]?.n).toBe(2);
  });

  it("REQ-STC-002: la tarea programada del worker emite el aviso con la hora del sistema y una segunda corrida no suma nada", async () => {
    const hoy = fechaCivilAR(new Date());
    const dentroDe = (dias: number) =>
      new Date(Date.parse(`${hoy}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
    // La TdP a un año: ninguna línea llega a sus umbrales de 30 y 7 días y la licencia es lo único que se avisa.
    const [tarea] = crearTareasDeStc({
      empresa: "concesionaria",
      lineas: ["belgrano", "san-martin", "urquiza"],
      tomaDePosesion: dentroDe(365),
    });
    expect(tarea).toMatchObject({ nombre: "stc.avisos-de-licencia", zonaHoraria: "America/Argentina/Buenos_Aires" });
    // Una licencia que, con la hora real, vence en 60 días: la tarea tiene que emitir el aviso de 90.
    const porVencer = await crear(USUARIOS.otraEmpresa, {
      linea: "belgrano",
      rigeDesde: dentroDe(-10),
      instrumento: licencia({ referencia: "LIC-HOY", vigenteDesde: dentroDe(-300), venceEl: dentroDe(60) }),
    });
    const correr = () =>
      tarea?.manejar({
        trabajoId: "t-1",
        db: entorno.db as unknown as Kysely<object>,
        senal: new AbortController().signal,
      });
    const enOutbox = async () =>
      (await sql<{ n: number }>`select count(*)::int as n from eventos.outbox`.execute(entorno.dbDuena)).rows[0]?.n;

    await correr();
    expect(await eventos("stc.licencia-por-vencer", porVencer.id)).toEqual([
      expect.objectContaining({ referencia: "LIC-HOY", venceEl: dentroDe(60), umbralDias: 90 }),
    ]);
    const despuesDeLaPrimera = await enOutbox();
    await correr();
    expect(await enOutbox()).toBe(despuesDeLaPrimera);
    expect(await eventos("stc.licencia-por-vencer", porVencer.id)).toHaveLength(1);
  });
});

describe("configuración para arrancar en producción", () => {
  it("REQ-STC-002: con el simulador en alguna línea no permite arrancar y dice cuáles", async () => {
    const evaluacion = await evaluarConfiguracionDeArranque(entorno.db, {
      empresa: "concesionaria",
      ahora: new Date("2028-01-01T12:00:00-03:00"),
    });
    expect(evaluacion.permite).toBe(false);
    expect(evaluacion.problemas.map((p) => [p.linea, p.motivo])).toEqual([
      ["san-martin", "sin-sistema"],
      ["urquiza", "simulador"],
    ]);
  });

  it("REQ-STC-002: con la licencia vencida tampoco", async () => {
    const evaluacion = await evaluarConfiguracionDeArranque(entorno.db, {
      empresa: "concesionaria",
      ahora: new Date("2030-01-01T12:00:00-03:00"),
      lineas: ["belgrano"],
    });
    expect(evaluacion.problemas).toEqual([
      expect.objectContaining({ linea: "belgrano", motivo: "instrumento-vencido" }),
    ]);
    const vigente = await evaluarConfiguracionDeArranque(entorno.db, {
      empresa: "concesionaria",
      ahora: new Date("2029-12-31T12:00:00-03:00"),
      lineas: ["belgrano"],
    });
    expect(vigente.permite).toBe(true);
  });
});

describe("contrato OpenAPI", () => {
  it("las rutas del módulo publican su esquema con los errores en problem+json", () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: object }>>;
    };
    expect(Object.keys(documento.paths[SISTEMAS] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(documento.paths[`${SISTEMAS}/{id}`] ?? {})).toEqual(["get", "patch"]);
    expect(Object.keys(documento.paths[`${SISTEMAS}/{id}/renovaciones`] ?? {})).toEqual(["post"]);
    expect(Object.keys(documento.paths[`${SISTEMAS}/{id}/renovaciones/{renovacionId}`] ?? {})).toEqual(["patch"]);
    expect(Object.keys(documento.paths[SISTEMAS]?.post?.responses ?? {})).toEqual(
      expect.arrayContaining(["201", "404", "409", "422"]),
    );
  });
});
