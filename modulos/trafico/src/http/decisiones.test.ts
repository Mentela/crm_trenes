// Rutas de la decisión del sistema de tráfico contra PostgreSQL y S3 reales (ADR 0006), con `fastify.inject`: alta,
// lectura, listado y edición con autorización por recurso, comunicación a la AC con su constancia, auditoría y outbox.
import { huellaSha256 } from "@crm/archivos";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const DECISIONES = "/trafico/decisiones-de-sistema";

const nuevaDecision = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  firmaDelContrato: "2026-11-02",
  tomaDePosesion: "2027-03-01",
  ...cambios,
});

let semilla = 0;
/** Un PDF mínimo con contenido (y huella) único. */
const pdf = () => new TextEncoder().encode(`%PDF-1.7\n% nota a la AC ${++semilla}\n%%EOF\n`);
const enBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(usuario: Usuario, cambios: Record<string, unknown> = {}) {
  const respuesta = await pedir(usuario, "POST", DECISIONES, nuevaDecision(cambios));
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

async function comunicar(usuario: Usuario, decision: { id: string; version: number }, cambios = {}) {
  const bytes = pdf();
  const respuesta = await pedir(usuario, "POST", `${DECISIONES}/${decision.id}/comunicaciones`, {
    version: decision.version,
    comunicadaEl: "2027-01-10",
    referencia: "NO-2027-00001234-APN-CNRT",
    constancia: { tipo: "application/pdf", contenido: enBase64(bytes) },
    ...cambios,
  });
  return { respuesta, bytes };
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

async function eventos(tipo: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>'decisionId' = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function auditados(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string }>`
    select accion, actor from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

describe("alta de la decisión de una línea", () => {
  it("REQ-TRA-002: registra la transición de la línea con la empresa del usuario, la audita y publica el evento", async () => {
    const usuario = concesionarioDe("alta-1");
    const respuesta = await pedir(usuario, "POST", DECISIONES, nuevaDecision());
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const decision = respuesta.json();
    expect(respuesta.headers.location).toBe(`${DECISIONES}/${decision.id}`);
    expect(decision).toMatchObject({
      id: expect.stringMatching(/^dst_/),
      empresaId: "alta-1",
      linea: "belgrano",
      firmaDelContrato: "2026-11-02",
      tomaDePosesion: "2027-03-01",
      decision: null,
      decididaEl: null,
      sistema: null,
      fundamento: null,
      version: 1,
      registradoPor: "usuario:u-alta-1",
      comunicaciones: [],
      comunicacionVigente: false,
      // El 15 de enero, sin comunicación: faltan más de 30 días para los dos hitos.
      hitos: [
        { hito: "dia-120", venceEl: "2027-03-02", estado: "en_curso" },
        { hito: "toma-de-posesion", venceEl: "2027-02-28", estado: "en_curso" },
      ],
    });
    expect(await auditados(`trafico.decision-de-sistema/${decision.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-alta-1" },
    ]);
    expect(await eventos("trafico.decision-del-sistema-registrada", decision.id)).toEqual([
      {
        decisionId: decision.id,
        empresaId: "alta-1",
        linea: "belgrano",
        firmaDelContrato: "2026-11-02",
        tomaDePosesion: "2027-03-01",
        decision: null,
        decididaEl: null,
        sistema: null,
        fundamento: null,
        comunicacionVigente: false,
      },
    ]);
  });

  it("REQ-TRA-002: registra la decisión por línea con su fecha: mantener BCyL o un sistema alternativo con nombre", async () => {
    const usuario = concesionarioDe("alta-2");
    expect(
      await crear(usuario, {
        linea: "san-martin",
        decision: "mantener_bcyl",
        decididaEl: "2026-12-10",
        fundamento: "Licencias del STC de BCyL",
      }),
    ).toMatchObject({ decision: "mantener_bcyl", decididaEl: "2026-12-10", fundamento: "Licencias del STC de BCyL" });
    expect(
      await crear(usuario, {
        linea: "urquiza",
        decision: "sistema_alternativo",
        decididaEl: "2026-12-11",
        sistema: "SGCTF propio",
      }),
    ).toMatchObject({ decision: "sistema_alternativo", sistema: "SGCTF propio" });
  });

  it("REQ-TRA-002: las faltas salen todas juntas en un 422", async () => {
    const respuesta = await pedir(
      concesionarioDe("alta-3"),
      "POST",
      DECISIONES,
      nuevaDecision({ tomaDePosesion: "2026-10-01", decision: "sistema_alternativo", decididaEl: "2026-12-10" }),
    );
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json().codigo).toBe("decision-invalida");
    expect(campos(respuesta)).toEqual(["tomaDePosesion", "sistema"]);
  });

  it("REQ-TRA-002: la empresa sale del usuario, nunca del cuerpo", async () => {
    // Fastify descarta los campos que el esquema no declara: el `empresaId` del cuerpo no llega al caso de uso.
    const creada = await crear(concesionarioDe("alta-4"), { empresaId: "otra-empresa" });
    expect(creada.empresaId).toBe("alta-4");
  });

  it("REQ-TRA-002: una línea fuera del alcance del usuario se rechaza como si no existiera", async () => {
    const respuesta = await pedir(concesionarioDe("alta-5", ["belgrano"]), "POST", DECISIONES, {
      ...nuevaDecision(),
      linea: "urquiza",
    });
    expect(respuesta.statusCode).toBe(404);
  });

  it("REQ-TRA-002: un usuario restringido a ramales no registra decisiones de la línea entera", async () => {
    expect((await pedir(USUARIOS.subcontratista, "POST", DECISIONES, nuevaDecision())).statusCode).toBe(404);
  });

  it("REQ-TRA-002: una sola decisión por línea y empresa: la segunda es un 409", async () => {
    const usuario = concesionarioDe("alta-6");
    await crear(usuario);
    const respuesta = await pedir(usuario, "POST", DECISIONES, nuevaDecision());
    expect(respuesta.statusCode).toBe(409);
  });

  it("la CNRT lee pero no escribe; sin token, 401", async () => {
    expect((await pedir(USUARIOS.cnrt, "POST", DECISIONES, nuevaDecision())).statusCode).toBe(403);
    expect((await pedir(null, "POST", DECISIONES, nuevaDecision())).statusCode).toBe(401);
  });
});

describe("lectura y listado con autorización por recurso", () => {
  let propia: { id: string; version: number };

  beforeAll(async () => {
    propia = await crear(USUARIOS.concesionario, { linea: "san-martin" });
    await crear(USUARIOS.concesionario, { linea: "belgrano" });
  });

  it("REQ-TRA-002: el listado filtra en SQL por empresa y línea, y por la línea pedida", async () => {
    const todas = (await pedir(USUARIOS.concesionario, "GET", DECISIONES)).json();
    expect(todas.decisiones.map((d: { empresaId: string }) => d.empresaId)).toEqual(["concesionaria", "concesionaria"]);
    const deBelgrano = (await pedir(USUARIOS.deBelgrano, "GET", DECISIONES)).json();
    expect(deBelgrano.decisiones.map((d: { linea: string }) => d.linea)).toEqual(["belgrano"]);
    const filtradas = (await pedir(USUARIOS.concesionario, "GET", `${DECISIONES}?linea=san-martin`)).json();
    expect(filtradas.decisiones.map((d: { id: string }) => d.id)).toEqual([propia.id]);
  });

  it("REQ-TRA-002: un usuario de otra empresa no ve nada ajeno en el listado y recibe 404 al leer o modificar", async () => {
    const listado = (await pedir(USUARIOS.otraEmpresa, "GET", DECISIONES)).json();
    expect(listado.decisiones).toEqual([]);
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${DECISIONES}/${propia.id}`)).statusCode).toBe(404);
    const cambio = await pedir(USUARIOS.otraEmpresa, "PATCH", `${DECISIONES}/${propia.id}`, {
      version: propia.version,
      fundamento: "ajeno",
    });
    expect(cambio.statusCode).toBe(404);
    const { respuesta } = await comunicar(USUARIOS.otraEmpresa, propia);
    expect(respuesta.statusCode).toBe(404);
    expect((await pedir(USUARIOS.concesionario, "GET", `${DECISIONES}/${propia.id}`)).json().fundamento).toBeNull();
  });

  it("REQ-TRA-002: un usuario restringido a ramales no ve las decisiones de la línea entera", async () => {
    expect((await pedir(USUARIOS.subcontratista, "GET", DECISIONES)).json().decisiones).toEqual([]);
    expect((await pedir(USUARIOS.subcontratista, "GET", `${DECISIONES}/${propia.id}`)).statusCode).toBe(404);
  });

  it("REQ-TRA-002: el detalle de una decisión visible, también para la CNRT", async () => {
    const respuesta = await pedir(USUARIOS.cnrt, "GET", `${DECISIONES}/${propia.id}`);
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json()).toMatchObject({ id: propia.id, linea: "san-martin" });
    expect((await pedir(USUARIOS.concesionario, "GET", `${DECISIONES}/dst_no-existe`)).statusCode).toBe(404);
  });

  it("el listado pagina por id", async () => {
    const primera = (await pedir(USUARIOS.concesionario, "GET", `${DECISIONES}?limite=1`)).json();
    expect(primera.decisiones).toHaveLength(1);
    expect(primera.siguiente).toBe(primera.decisiones[0].id);
    const segunda = (
      await pedir(USUARIOS.concesionario, "GET", `${DECISIONES}?limite=1&despuesDe=${primera.siguiente}`)
    ).json();
    expect(segunda.decisiones).toHaveLength(1);
    expect(segunda.decisiones[0].id).not.toBe(primera.decisiones[0].id);
    expect(segunda.siguiente).toBeNull();
  });
});

describe("edición de la decisión", () => {
  it("REQ-TRA-002: decide en la transición: guarda la decisión con su fecha, la audita y publica los cambios", async () => {
    const usuario = concesionarioDe("edicion-1");
    const creada = await crear(usuario);
    const respuesta = await pedir(usuario, "PATCH", `${DECISIONES}/${creada.id}`, {
      version: 1,
      decision: "mantener_bcyl",
      decididaEl: "2026-12-10",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({ decision: "mantener_bcyl", decididaEl: "2026-12-10", version: 2 });
    expect(await auditados(`trafico.decision-de-sistema/${creada.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-edicion-1" },
      { accion: "modificar", actor: "usuario:u-edicion-1" },
    ]);
    expect(await eventos("trafico.decision-del-sistema-actualizada", creada.id)).toEqual([
      expect.objectContaining({ decision: "mantener_bcyl", cambios: ["decision", "decididaEl"], version: 2 }),
    ]);
  });

  it("REQ-TRA-002: con una versión vieja, 409; sin cambios, devuelve la misma versión", async () => {
    const usuario = concesionarioDe("edicion-2");
    const creada = await crear(usuario);
    await pedir(usuario, "PATCH", `${DECISIONES}/${creada.id}`, { version: 1, fundamento: "a" });
    const vieja = await pedir(usuario, "PATCH", `${DECISIONES}/${creada.id}`, { version: 1, fundamento: "b" });
    expect(vieja.statusCode).toBe(409);
    const igual = await pedir(usuario, "PATCH", `${DECISIONES}/${creada.id}`, { version: 2, fundamento: "a" });
    expect(igual.json()).toMatchObject({ version: 2, fundamento: "a" });
  });

  it("REQ-TRA-002: mover la decisión a una línea fuera del alcance se rechaza; dentro del alcance, se mueve", async () => {
    const acotado = concesionarioDe("edicion-3", ["belgrano", "san-martin"]);
    const creada = await crear(acotado);
    const fuera = await pedir(acotado, "PATCH", `${DECISIONES}/${creada.id}`, { version: 1, linea: "urquiza" });
    expect(fuera.statusCode).toBe(404);
    expect((await pedir(acotado, "GET", `${DECISIONES}/${creada.id}`)).json()).toMatchObject({
      linea: "belgrano",
      version: 1,
    });
    const dentro = await pedir(acotado, "PATCH", `${DECISIONES}/${creada.id}`, { version: 1, linea: "san-martin" });
    expect(dentro.json()).toMatchObject({ linea: "san-martin", empresaId: "edicion-3", version: 2 });
  });

  it("REQ-TRA-002: la empresa no cambia nunca: la del cuerpo no se toma", async () => {
    const usuario = concesionarioDe("edicion-4");
    const creada = await crear(usuario);
    const respuesta = await pedir(usuario, "PATCH", `${DECISIONES}/${creada.id}`, {
      version: 1,
      empresaId: "otra",
      fundamento: "Licencias",
    });
    expect(respuesta.json()).toMatchObject({ empresaId: "edicion-4", fundamento: "Licencias", version: 2 });
  });

  it("REQ-TRA-002: una edición que deja datos inválidos es un 422; mover a una línea ya decidida, 409", async () => {
    const usuario = concesionarioDe("edicion-5");
    const creada = await crear(usuario);
    await crear(usuario, { linea: "urquiza" });
    const invalida = await pedir(usuario, "PATCH", `${DECISIONES}/${creada.id}`, {
      version: 1,
      decision: "mantener_bcyl",
    });
    expect(invalida.statusCode).toBe(422);
    expect(campos(invalida)).toEqual(["decididaEl"]);
    const repetida = await pedir(usuario, "PATCH", `${DECISIONES}/${creada.id}`, { version: 1, linea: "urquiza" });
    expect(repetida.statusCode).toBe(409);
  });
});

describe("comunicación a la AC", () => {
  it("REQ-TRA-002: guarda la constancia con su huella en el almacén, audita, publica y cumple los dos hitos", async () => {
    const usuario = concesionarioDe("comunicacion-1");
    const decidida = await crear(usuario, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    const { respuesta, bytes } = await comunicar(usuario, decidida);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const decision = respuesta.json();
    expect(decision).toMatchObject({ comunicacionVigente: true, version: 1 });
    expect(decision.hitos.map((h: { estado: string }) => h.estado)).toEqual(["cumplido", "cumplido"]);
    const [comunicacion] = decision.comunicaciones;
    expect(comunicacion).toMatchObject({
      id: expect.stringMatching(/^cst_/),
      decision: "mantener_bcyl",
      sistema: null,
      comunicadaEl: "2027-01-10",
      referencia: "NO-2027-00001234-APN-CNRT",
      registradaPor: "usuario:u-comunicacion-1",
      constancia: { huella: huellaSha256(bytes), tipo: "application/pdf", tamano: bytes.length },
    });
    // La constancia quedó en el almacén con bloqueo de objeto y se lee con su huella verificada (REQ-PLA-008).
    const guardada = await entorno.dependencias.almacen.leer({
      clave: comunicacion.constancia.clave,
      version: comunicacion.constancia.version,
    });
    expect(Buffer.from(guardada.contenido)).toEqual(Buffer.from(bytes));
    expect(await auditados(`trafico.decision-de-sistema/${decidida.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-comunicacion-1" },
      { accion: "comunicar", actor: "usuario:u-comunicacion-1" },
    ]);
    expect(await eventos("trafico.sistema-comunicado-a-la-ac", decidida.id)).toEqual([
      {
        comunicacionId: comunicacion.id,
        decisionId: decidida.id,
        empresaId: "comunicacion-1",
        linea: "belgrano",
        decision: "mantener_bcyl",
        sistema: null,
        comunicadaEl: "2027-01-10",
        referencia: "NO-2027-00001234-APN-CNRT",
        huella: huellaSha256(bytes),
      },
    ]);
    const listado = (await pedir(usuario, "GET", DECISIONES)).json();
    expect(listado.decisiones[0]).toMatchObject({ comunicacionVigente: true, cantidadDeComunicaciones: 1 });
  });

  it("REQ-TRA-002: si la decisión cambia después de comunicar, hace falta comunicar de nuevo", async () => {
    const usuario = concesionarioDe("comunicacion-2");
    const decidida = await crear(usuario, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    await comunicar(usuario, decidida);
    const cambiada = await pedir(usuario, "PATCH", `${DECISIONES}/${decidida.id}`, {
      version: 1,
      decision: "sistema_alternativo",
      sistema: "SGCTF propio",
    });
    expect(cambiada.json()).toMatchObject({ comunicacionVigente: false, version: 2 });
    const { respuesta } = await comunicar(usuario, cambiada.json(), { comunicadaEl: "2027-01-14" });
    expect(respuesta.json()).toMatchObject({ comunicacionVigente: true });
    expect(respuesta.json().comunicaciones).toHaveLength(2);
  });

  it("REQ-TRA-002: lo que conoce la AC es lo último comunicado: volver a una decisión anterior sin comunicar no queda vigente", async () => {
    const usuario = concesionarioDe("comunicacion-ida-y-vuelta");
    const decidida = await crear(usuario, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    const primera = await comunicar(usuario, decidida, { comunicadaEl: "2027-01-05" });
    const cambiada = await pedir(usuario, "PATCH", `${DECISIONES}/${decidida.id}`, {
      version: primera.respuesta.json().version,
      decision: "sistema_alternativo",
      sistema: "SGCTF propio",
    });
    const segunda = await comunicar(usuario, cambiada.json(), { comunicadaEl: "2027-01-10" });
    expect(segunda.respuesta.json()).toMatchObject({ comunicacionVigente: true });
    const vuelta = await pedir(usuario, "PATCH", `${DECISIONES}/${decidida.id}`, {
      version: segunda.respuesta.json().version,
      decision: "mantener_bcyl",
      sistema: null,
    });
    expect(vuelta.statusCode).toBe(200);
    expect(vuelta.json().comunicacionVigente).toBe(false);
    // Sin comunicación vigente, el 15 de enero los dos hitos siguen corriendo (faltan más de 30 días).
    expect(vuelta.json().hitos).toEqual([
      { hito: "dia-120", venceEl: "2027-03-02", estado: "en_curso" },
      { hito: "toma-de-posesion", venceEl: "2027-02-28", estado: "en_curso" },
    ]);
    // Comunicada de nuevo, los dos hitos quedan cumplidos con esa nota.
    const tercera = await comunicar(usuario, vuelta.json(), { comunicadaEl: "2027-01-14" });
    expect(tercera.respuesta.statusCode, tercera.respuesta.body).toBe(201);
    expect(tercera.respuesta.json()).toMatchObject({ comunicacionVigente: true });
    expect(tercera.respuesta.json().hitos).toEqual([
      { hito: "dia-120", venceEl: "2027-03-02", estado: "cumplido" },
      { hito: "toma-de-posesion", venceEl: "2027-02-28", estado: "cumplido" },
    ]);
    expect(tercera.respuesta.json().comunicaciones).toHaveLength(3);
  });

  it("REQ-TRA-002: no se mueve a otra línea una decisión ya comunicada a la AC: 409 y queda en su línea", async () => {
    const usuario = concesionarioDe("comunicacion-mover");
    const decidida = await crear(usuario, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    const { respuesta } = await comunicar(usuario, decidida);
    const movida = await pedir(usuario, "PATCH", `${DECISIONES}/${decidida.id}`, {
      version: respuesta.json().version,
      linea: "urquiza",
    });
    expect(movida.statusCode).toBe(409);
    expect((await pedir(usuario, "GET", `${DECISIONES}/${decidida.id}`)).json()).toMatchObject({
      linea: "belgrano",
      comunicacionVigente: true,
    });
    expect((await pedir(usuario, "GET", `${DECISIONES}?linea=urquiza`)).json().decisiones).toEqual([]);
  });

  it("REQ-TRA-002: no se comunica una línea sin decidir, ni con fecha futura, ni sobre una versión vieja", async () => {
    const usuario = concesionarioDe("comunicacion-3");
    const sinDecidir = await crear(usuario);
    const sinDecision = await comunicar(usuario, sinDecidir);
    expect(sinDecision.respuesta.statusCode).toBe(422);
    expect(campos(sinDecision.respuesta)).toEqual(["decision"]);

    const decidida = await crear(usuario, { linea: "urquiza", decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    const futura = await comunicar(usuario, decidida, { comunicadaEl: "2027-01-16" });
    expect(campos(futura.respuesta)).toEqual(["comunicadaEl"]);
    const vieja = await comunicar(usuario, { ...decidida, version: 7 });
    expect(vieja.respuesta.statusCode).toBe(409);
    expect((await pedir(usuario, "GET", `${DECISIONES}/${decidida.id}`)).json().comunicaciones).toEqual([]);
  });

  it("REQ-TRA-002: la constancia es un PDF o una imagen de verdad", async () => {
    const usuario = concesionarioDe("comunicacion-4");
    const decidida = await crear(usuario, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    const texto = await comunicar(usuario, decidida, {
      constancia: { tipo: "text/plain", contenido: enBase64(pdf()) },
    });
    expect(texto.respuesta.statusCode).toBe(415);
    const falsa = await comunicar(usuario, decidida, {
      constancia: { tipo: "application/pdf", contenido: enBase64(new TextEncoder().encode("no soy un pdf")) },
    });
    expect(falsa.respuesta.statusCode).toBe(422);
  });

  it("REQ-TRA-002: una nota con fecha anterior a la de la última comunicación de la decisión es un 422 con el motivo", async () => {
    const usuario = concesionarioDe("comunicacion-anterior");
    const decidida = await crear(usuario, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    const primera = await comunicar(usuario, decidida, { comunicadaEl: "2027-01-10" });
    expect(primera.respuesta.statusCode, primera.respuesta.body).toBe(201);
    const anterior = await comunicar(usuario, primera.respuesta.json(), { comunicadaEl: "2027-01-09" });
    expect(anterior.respuesta.statusCode).toBe(422);
    expect(anterior.respuesta.json()).toMatchObject({
      codigo: "comunicacion-invalida",
      errores: [{ campo: "comunicadaEl", mensaje: "No anterior a la última comunicación registrada (2027-01-10)" }],
    });
    // La misma fecha sí: dos notas del mismo día se ordenan por registro.
    const mismoDia = await comunicar(usuario, primera.respuesta.json(), { comunicadaEl: "2027-01-10" });
    expect(mismoDia.respuesta.statusCode, mismoDia.respuesta.body).toBe(201);
    const leida = (await pedir(usuario, "GET", `${DECISIONES}/${decidida.id}`)).json();
    expect(leida.comunicaciones.map((c: { comunicadaEl: string }) => c.comunicadaEl)).toEqual([
      "2027-01-10",
      "2027-01-10",
    ]);
    expect((await auditados(`trafico.decision-de-sistema/${decidida.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "comunicar",
      "comunicar",
    ]);
    expect(await eventos("trafico.sistema-comunicado-a-la-ac", decidida.id)).toHaveLength(2);
  });

  it("la CNRT no comunica", async () => {
    const usuario = concesionarioDe("comunicacion-5");
    const decidida = await crear(usuario, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    expect((await comunicar(USUARIOS.cnrt, decidida)).respuesta.statusCode).toBe(403);
  });
});

describe("separación de funciones: la decisión y su comunicación a la AC son del concesionario", () => {
  const empresa = "separacion";
  /** Un operador de la misma empresa, con la línea en su alcance: ve la decisión pero no la escribe. */
  const operador: Usuario = {
    id: "u-operador-separacion",
    nombre: "operador",
    empresa,
    roles: ["operador"],
    alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
  };
  /** Un subcontratista con la línea entera (sin restricción de ramal) en su alcance. */
  const subcontratista: Usuario = {
    id: "u-subcontratista-separacion",
    nombre: "subcontratista",
    empresa: "via-separacion",
    roles: ["subcontratista"],
    alcance: { empresas: ["via-separacion", empresa], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
  };

  it("REQ-TRA-002: un operador o un subcontratista con la línea en su alcance no registra la decisión: 403", async () => {
    expect((await pedir(operador, "POST", DECISIONES, nuevaDecision())).statusCode).toBe(403);
    expect((await pedir(subcontratista, "POST", DECISIONES, nuevaDecision())).statusCode).toBe(403);
    // En la empresa del subcontratista la línea sigue libre: el rechazo no dejó nada registrado.
    expect((await pedir(concesionarioDe("via-separacion"), "POST", DECISIONES, nuevaDecision())).statusCode).toBe(201);
  });

  it("REQ-TRA-002: un operador o un subcontratista que ve la decisión no la edita ni la comunica a la AC: 403", async () => {
    const concesionario = concesionarioDe(empresa);
    const decidida = await crear(concesionario, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    for (const usuario of [operador, subcontratista]) {
      expect((await pedir(usuario, "GET", `${DECISIONES}/${decidida.id}`)).statusCode).toBe(200);
      const edicion = await pedir(usuario, "PATCH", `${DECISIONES}/${decidida.id}`, {
        version: decidida.version,
        fundamento: "ajeno",
      });
      expect(edicion.statusCode).toBe(403);
      expect((await comunicar(usuario, decidida)).respuesta.statusCode).toBe(403);
    }
    expect((await pedir(concesionario, "GET", `${DECISIONES}/${decidida.id}`)).json()).toMatchObject({
      fundamento: null,
      version: 1,
      comunicaciones: [],
    });
    expect((await auditados(`trafico.decision-de-sistema/${decidida.id}`)).map((a) => a.accion)).toEqual(["crear"]);
  });

  it("REQ-TRA-002: un concesionario de otra empresa con la decisión en su alcance la ve pero no la edita ni la comunica: 403", async () => {
    const duenia = concesionarioDe("separacion-duenia");
    const decidida = await crear(duenia, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    // Contrato 5.2.2 inc. 2: comunica a la AC el concesionario de la línea, no otro que tenga acceso a sus datos.
    const ajeno: Usuario = {
      id: "u-concesionario-ajeno",
      nombre: "concesionario ajeno",
      empresa: "separacion-ajena",
      roles: ["concesionario"],
      alcance: {
        empresas: ["separacion-ajena", "separacion-duenia"],
        lineas: SIN_RESTRICCION,
        ramales: SIN_RESTRICCION,
      },
    };
    expect((await pedir(ajeno, "GET", `${DECISIONES}/${decidida.id}`)).statusCode).toBe(200);
    const edicion = await pedir(ajeno, "PATCH", `${DECISIONES}/${decidida.id}`, {
      version: decidida.version,
      fundamento: "ajeno",
    });
    expect(edicion.statusCode).toBe(403);
    expect((await comunicar(ajeno, decidida)).respuesta.statusCode).toBe(403);
    expect((await pedir(duenia, "GET", `${DECISIONES}/${decidida.id}`)).json()).toMatchObject({
      fundamento: null,
      version: 1,
      comunicaciones: [],
    });
    expect((await auditados(`trafico.decision-de-sistema/${decidida.id}`)).map((a) => a.accion)).toEqual(["crear"]);
  });

  it("REQ-TRA-002: quien suma el rol de subcontratista u operador al de concesionario no registra, edita ni comunica: 403", async () => {
    const empresaMixta = "separacion-mixta";
    const concesionario = concesionarioDe(empresaMixta);
    const decidida = await crear(concesionario, {
      linea: "san-martin",
      decision: "mantener_bcyl",
      decididaEl: "2026-12-10",
    });
    const alcance: Usuario["alcance"] = { empresas: [empresaMixta], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION };
    const mixtos: Usuario[] = [
      {
        id: "u-mixto-sub",
        nombre: "mixto",
        empresa: empresaMixta,
        roles: ["subcontratista", "concesionario"],
        alcance,
      },
      { id: "u-mixto-op", nombre: "mixto", empresa: empresaMixta, roles: ["concesionario", "operador"], alcance },
    ];
    for (const usuario of mixtos) {
      expect((await pedir(usuario, "POST", DECISIONES, nuevaDecision({ linea: "urquiza" }))).statusCode).toBe(403);
      const edicion = await pedir(usuario, "PATCH", `${DECISIONES}/${decidida.id}`, {
        version: decidida.version,
        fundamento: "mixto",
      });
      expect(edicion.statusCode).toBe(403);
      expect((await comunicar(usuario, decidida)).respuesta.statusCode).toBe(403);
    }
    // Urquiza sigue libre en la empresa: ningún rechazo dejó nada registrado.
    expect((await crear(concesionario, { linea: "urquiza" })).linea).toBe("urquiza");
    expect((await auditados(`trafico.decision-de-sistema/${decidida.id}`)).map((a) => a.accion)).toEqual(["crear"]);
  });

  it("REQ-TRA-002: en el alta, quien no puede registrar recibe 403 antes de que se valide el cuerpo", async () => {
    // Datos que el dominio rechaza (TdP antes de la firma, alternativo sin nombre): sin permiso, 403 y no 422.
    const invalidos = nuevaDecision({
      tomaDePosesion: "2026-10-01",
      decision: "sistema_alternativo",
      decididaEl: "2026-12-10",
    });
    expect((await pedir(operador, "POST", DECISIONES, invalidos)).statusCode).toBe(403);
    expect((await pedir(subcontratista, "POST", DECISIONES, invalidos)).statusCode).toBe(403);
    // Un cuerpo que ni siquiera cumple el esquema (faltan las fechas, tipos equivocados): 403 y no 400.
    const malformado = { linea: "belgrano", firmaDelContrato: 20261102 };
    expect((await pedir(operador, "POST", DECISIONES, malformado)).statusCode).toBe(403);
    expect((await pedir(subcontratista, "POST", DECISIONES, malformado)).statusCode).toBe(403);
    // Fuera del alcance sigue siendo 404 aunque el cuerpo esté mal (contrato 7.2.10.2); el concesionario ve el 422.
    expect((await pedir(USUARIOS.subcontratista, "POST", DECISIONES, malformado)).statusCode).toBe(404);
    expect((await pedir(concesionarioDe(empresa), "POST", DECISIONES, invalidos)).statusCode).toBe(422);
  });
});

// ADR 0011: la API atiende como crm_app, no como la dueña de la base. Cada ruta que escribe corre de punta a punta con
// esa credencial (la del entorno) y se inspecciona con la dueña: la fila del módulo, la auditoría y el outbox, que
// crm_app no puede leer.
describe("las rutas que escriben corren con la credencial de la aplicación (crm_app)", () => {
  async function filaDe(tabla: "decisiones_de_sistema" | "comunicaciones_de_sistema", id: string) {
    const { rows } = await sql<Record<string, unknown>>`
      select * from ${sql.table(`trafico.${tabla}`)} where id = ${id}`.execute(entorno.dbDuena);
    return rows;
  }

  async function publicados(id: string) {
    const { rows } = await sql<{ tipo: string }>`
      select tipo from eventos.outbox where datos->>'decisionId' = ${id} order by seq`.execute(entorno.dbDuena);
    return rows.map((r) => r.tipo);
  }

  it("REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base", async () => {
    const { rows } = await sql<{ rol: string }>`select current_user as rol`.execute(entorno.db);
    expect(rows).toEqual([{ rol: "crm_app" }]);
    const { rows: duena } = await sql<{ rol: string }>`select current_user as rol`.execute(entorno.dbDuena);
    // La dueña es el rol administrador de DATABASE_URL (`crearBaseDePrueba`).
    expect(duena).toEqual([{ rol: new URL(entorno.base.url).username }]);
  });

  it("REQ-PLA-004: el alta escribe la decisión, la audita y publica el evento en la misma transacción", async () => {
    const usuario = concesionarioDe("app-alta");
    const decision = await crear(usuario);
    expect(await filaDe("decisiones_de_sistema", decision.id)).toEqual([
      expect.objectContaining({ empresa_id: "app-alta", linea: "belgrano", version: 1 }),
    ]);
    expect(await auditados(`trafico.decision-de-sistema/${decision.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-app-alta" },
    ]);
    expect(await publicados(decision.id)).toEqual(["trafico.decision-del-sistema-registrada"]);
  });

  it("REQ-PLA-004: la edición cambia la decisión, la audita y publica el evento en la misma transacción", async () => {
    const usuario = concesionarioDe("app-edicion");
    const creada = await crear(usuario);
    const respuesta = await pedir(usuario, "PATCH", `${DECISIONES}/${creada.id}`, {
      version: 1,
      decision: "mantener_bcyl",
      decididaEl: "2026-12-10",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(await filaDe("decisiones_de_sistema", creada.id)).toEqual([
      expect.objectContaining({ decision: "mantener_bcyl", version: 2 }),
    ]);
    expect(await auditados(`trafico.decision-de-sistema/${creada.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-app-edicion" },
      { accion: "modificar", actor: "usuario:u-app-edicion" },
    ]);
    expect(await publicados(creada.id)).toEqual([
      "trafico.decision-del-sistema-registrada",
      "trafico.decision-del-sistema-actualizada",
    ]);
  });

  it("REQ-PLA-004: la comunicación a la AC guarda la comunicación, la audita y publica el evento en la misma transacción", async () => {
    const usuario = concesionarioDe("app-comunicacion");
    const decidida = await crear(usuario, { decision: "mantener_bcyl", decididaEl: "2026-12-10" });
    const { respuesta, bytes } = await comunicar(usuario, decidida);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const [comunicacion] = respuesta.json().comunicaciones;
    expect(await filaDe("comunicaciones_de_sistema", comunicacion.id)).toEqual([
      expect.objectContaining({
        decision_id: decidida.id,
        huella: huellaSha256(bytes),
        referencia: "NO-2027-00001234-APN-CNRT",
      }),
    ]);
    expect(await auditados(`trafico.decision-de-sistema/${decidida.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-app-comunicacion" },
      { accion: "comunicar", actor: "usuario:u-app-comunicacion" },
    ]);
    expect(await publicados(decidida.id)).toEqual([
      "trafico.decision-del-sistema-registrada",
      "trafico.sistema-comunicado-a-la-ac",
    ]);
  });
});
