// Versiones congeladas de la línea de base, acto de la AC, reloj hasta la TdP y exportación de pasivos, contra
// PostgreSQL + PostGIS y S3 reales (ADR 0006) con `fastify.inject`. Cada escenario usa su propia empresa para no
// depender de lo que congelan los demás.
import { createHash } from "node:crypto";
import { crearDb, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jsonCanonico } from "../dominio/versiones.ts";
import { CONCESION, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";
import { crearTareasDeAmbiente, RELOJ_DE_LA_TDP } from "../worker.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy, para las reglas que miran la fecha: el acto de la AC no puede ser futuro. */
const HOY = "2027-02-10T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const PUNTOS = "/ambiente/linea-de-base/puntos";
const PASIVOS = "/ambiente/linea-de-base/pasivos";
const VERSIONES = "/ambiente/linea-de-base/versiones";
const EXPORTACION = `${PASIVOS}/exportacion`;

/** Concesionario de una empresa propia del escenario, con toda la red a la vista. */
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

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const crearPunto = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, PUNTOS, {
    linea: "belgrano",
    ramal: "c3",
    km: 5.25,
    descripcion: "Alcantarilla con residuos acumulados",
    relevadoEl: "2027-01-10",
    fotos: [foto()],
    ...cambios,
  });

const crearPasivo = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, PASIVOS, {
    linea: "belgrano",
    ramal: "c3",
    kmInicio: 2,
    kmFin: 2.4,
    tipo: "basural",
    extensionEstimadaM: 400,
    relevadoEl: "2027-01-12",
    fotos: [foto(), foto()],
    ...cambios,
  });

async function congelar(usuario: Usuario, linea = "belgrano") {
  return pedir(usuario, "POST", VERSIONES, { linea });
}

/**
 * Presenta la versión a la AC con constancia (T1-78): la AC solo resuelve lo que se le presentó por el CRM (decisión de
 * dominio del 2026-11-28, T1-95).
 */
async function presentar(usuario: Usuario, id: string) {
  const respuesta = await pedir(usuario, "POST", `${VERSIONES}/${id}/presentacion`, {
    presentadaEn: "2027-02-04T10:00:00-03:00",
    medio: "mesa_de_entradas",
    referencia: "Nota 1/2027",
    version: 1,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

async function eventos(tipo: string, clave: string, valor: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>${clave} = ${valor} order by seq`.execute(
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

describe("congelar la línea de base", () => {
  it("REQ-AMB-003: congelar crea una versión con la huella de sus puntos, pasivos y fotos", async () => {
    const usuario = concesionarioDe("congela-sa");
    const punto = await crearPunto(usuario);
    const pasivo = await crearPasivo(usuario);
    await crearPunto(usuario, { linea: "urquiza", ramal: "u1" });

    const respuesta = await congelar(usuario);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const version = respuesta.json();
    expect(respuesta.headers.location).toBe(`${VERSIONES}/${version.id}`);
    expect(version).toMatchObject({
      id: expect.stringMatching(/^vlb_/),
      empresaId: "congela-sa",
      linea: "belgrano",
      numero: 1,
      estado: "congelada",
      cantidadDePuntos: 1,
      cantidadDePasivos: 1,
      cantidadDeFotos: 3,
      congeladaPor: "usuario:u-congela-sa",
      presentadaEn: null,
      acto: null,
      conservarHasta: "2087-02-28",
    });
    // Solo la línea pedida: el punto de Urquiza no entra.
    expect(version.contenido.puntos.map((p: { id: string }) => p.id)).toEqual([punto.id]);
    expect(version.contenido.pasivos[0]).toMatchObject({ id: pasivo.id, ramal: "c3", kmInicio: 2, kmFin: 2.4 });
    expect(version.contenido.pasivos[0].fotos.map((f: { huella: string }) => f.huella)).toEqual(
      pasivo.fotos.map((f: { huella: string }) => f.huella),
    );
    // Cualquiera puede verificar la huella con el contenido que devuelve la versión.
    expect(version.huella).toBe(createHash("sha256").update(jsonCanonico(version.contenido)).digest("hex"));

    expect(await auditados(`ambiente.version-linea-base/${version.id}`)).toEqual([
      { accion: "congelar", actor: "usuario:u-congela-sa" },
    ]);
    const [evento] = await eventos("ambiente.linea-de-base-congelada", "versionId", version.id);
    expect(evento).toMatchObject({ empresaId: "congela-sa", linea: "belgrano", numero: 1, huella: version.huella });
  });

  it("REQ-AMB-003: sin cambios devuelve la misma versión; un cambio posterior crea otra y conserva la anterior", async () => {
    const usuario = concesionarioDe("cambia-sa");
    const punto = await crearPunto(usuario);
    const primera = (await congelar(usuario)).json();

    const otraVez = await congelar(usuario);
    expect(otraVez.statusCode).toBe(200);
    expect(otraVez.json()).toMatchObject({ id: primera.id, numero: 1, huella: primera.huella });

    const editado = await pedir(usuario, "PATCH", `${PUNTOS}/${punto.id}`, { version: 1, descripcion: "Limpio" });
    expect(editado.statusCode, editado.body).toBe(200);
    const segunda = await congelar(usuario);
    expect(segunda.statusCode).toBe(201);
    expect(segunda.json()).toMatchObject({ numero: 2, estado: "congelada" });
    expect(segunda.json().huella).not.toBe(primera.huella);
    expect(segunda.json().contenido.puntos[0]).toMatchObject({ descripcion: "Limpio", version: 2 });

    const releida = (await pedir(usuario, "GET", `${VERSIONES}/${primera.id}`)).json();
    expect(releida).toMatchObject({ numero: 1, huella: primera.huella });
    expect(releida.contenido).toEqual(primera.contenido);
    expect(releida.contenido.puntos[0].descripcion).toBe("Alcantarilla con residuos acumulados");

    const listado = (await pedir(usuario, "GET", `${VERSIONES}?linea=belgrano`)).json();
    expect(listado.versiones.map((v: { numero: number }) => v.numero).sort()).toEqual([1, 2]);
    expect(listado.versiones[0].contenido).toBeUndefined();
  });

  it("REQ-AMB-003: una línea sin puntos ni pasivos no se congela", async () => {
    const respuesta = await congelar(concesionarioDe("vacia-sa"));
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({ codigo: "linea-de-base-vacia" });
  });
});

describe("acto de la AC", () => {
  it("REQ-AMB-003: la versión pasa a «aprobada» solo al registrar el acto de la AC con su fecha", async () => {
    const usuario = concesionarioDe("aprueba-sa");
    await crearPasivo(usuario);
    const version = (await congelar(usuario)).json();
    expect(version.estado).toBe("congelada");
    await presentar(usuario, version.id);

    const respuesta = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/acto-de-la-ac`, {
      resultado: "aprobada",
      fecha: "2027-02-05",
      referencia: "Nota CNRT 123/2027",
      version: 2,
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      estado: "aprobada",
      version: 3,
      huella: version.huella,
      acto: { resultado: "aprobada", fecha: "2027-02-05", referencia: "Nota CNRT 123/2027", observaciones: null },
    });
    expect((await auditados(`ambiente.version-linea-base/${version.id}`)).map((a) => a.accion)).toEqual([
      "congelar",
      "presentar",
      "registrar-acto-ac",
    ]);
    const [evento] = await eventos("ambiente.acto-de-la-ac-sobre-la-linea-de-base-registrado", "versionId", version.id);
    expect(evento).toMatchObject({ resultado: "aprobada", fecha: "2027-02-05", huella: version.huella });
  });

  it("REQ-AMB-003: la AC observa una versión; se corrige con una versión nueva, que arranca congelada", async () => {
    const usuario = concesionarioDe("observa-sa");
    const pasivo = await crearPasivo(usuario);
    const version = (await congelar(usuario)).json();
    await presentar(usuario, version.id);
    const observada = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/acto-de-la-ac`, {
      resultado: "observada",
      fecha: "2027-02-10",
      referencia: "Nota CNRT 9/2027",
      observaciones: "Falta el tramo del km 2",
      version: 2,
    });
    expect(observada.json()).toMatchObject({ estado: "observada", acto: { observaciones: "Falta el tramo del km 2" } });

    const otroActo = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/acto-de-la-ac`, {
      resultado: "aprobada",
      fecha: "2027-02-10",
      referencia: "Nota CNRT 10/2027",
      version: 3,
    });
    expect(otroActo.statusCode).toBe(409);
    expect(otroActo.json()).toMatchObject({ codigo: "version-ya-resuelta" });

    await pedir(usuario, "PATCH", `${PASIVOS}/${pasivo.id}`, { version: 1, kmFin: 2.6 });
    const nueva = (await congelar(usuario)).json();
    expect(nueva).toMatchObject({ numero: 2, estado: "congelada", acto: null });
    expect((await pedir(usuario, "GET", `${VERSIONES}/${version.id}`)).json().estado).toBe("observada");
  });

  it("REQ-AMB-003: un acto sin fecha válida, anterior al congelamiento o futuro no cambia el estado", async () => {
    const usuario = concesionarioDe("fechas-sa");
    await crearPunto(usuario);
    const version = (await congelar(usuario)).json();
    const url = `${VERSIONES}/${version.id}/acto-de-la-ac`;
    const acto = { resultado: "aprobada", referencia: "Nota 1", version: 1 };

    const futura = await pedir(usuario, "POST", url, { ...acto, fecha: "2027-02-11" });
    expect(futura.statusCode).toBe(422);
    expect(futura.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["fecha"]);
    const antes = await pedir(usuario, "POST", url, { ...acto, fecha: "2020-01-01" });
    expect(antes.statusCode).toBe(422);
    const sinFecha = await pedir(usuario, "POST", url, { ...acto, fecha: undefined });
    expect(sinFecha.statusCode).toBe(400);
    const vieja = await pedir(usuario, "POST", url, { ...acto, fecha: "2027-02-10", version: 7 });
    expect(vieja.statusCode).toBe(409);

    expect((await pedir(usuario, "GET", `${VERSIONES}/${version.id}`)).json()).toMatchObject({
      estado: "congelada",
      acto: null,
    });
  });
});

describe("autorización por recurso", () => {
  it("REQ-AMB-003: otra empresa no ve versiones ajenas en el listado y recibe 404 al leerlas o modificarlas", async () => {
    const usuario = concesionarioDe("propia-sa");
    await crearPunto(usuario);
    const version = (await congelar(usuario)).json();

    const listado = (await pedir(USUARIOS.otraEmpresa, "GET", VERSIONES)).json();
    expect(listado.versiones.filter((v: { empresaId: string }) => v.empresaId !== "operador-ejemplo")).toEqual([]);
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${VERSIONES}/${version.id}`)).statusCode).toBe(404);
    const acto = await pedir(USUARIOS.otraEmpresa, "POST", `${VERSIONES}/${version.id}/acto-de-la-ac`, {
      resultado: "aprobada",
      fecha: "2027-02-10",
      referencia: "Nota 1",
      version: 1,
    });
    expect(acto.statusCode).toBe(404);
    expect((await pedir(usuario, "GET", `${VERSIONES}/${version.id}`)).json().estado).toBe("congelada");
  });

  it("REQ-AMB-003: la empresa de la versión es la del usuario y un ramal suelto no congela toda la línea", async () => {
    await crearPunto(USUARIOS.subcontratista);
    const respuesta = await congelar(USUARIOS.subcontratista);
    expect(respuesta.statusCode).toBe(404);
    const listado = (await pedir(USUARIOS.subcontratista, "GET", VERSIONES)).json();
    expect(listado.versiones).toEqual([]);
    // Una línea fuera del alcance tampoco.
    const restringido: Usuario = {
      ...concesionarioDe("solo-urquiza"),
      alcance: { empresas: ["solo-urquiza"], lineas: ["urquiza"], ramales: SIN_RESTRICCION },
    };
    expect((await congelar(restringido, "belgrano")).statusCode).toBe(404);
  });

  it("REQ-AMB-003: la CNRT lee las versiones pero no registra actos", async () => {
    const usuario = concesionarioDe("leida-sa");
    await crearPunto(usuario);
    const version = (await congelar(usuario)).json();
    expect((await pedir(USUARIOS.cnrt, "GET", `${VERSIONES}/${version.id}`)).statusCode).toBe(200);
    const acto = await pedir(USUARIOS.cnrt, "POST", `${VERSIONES}/${version.id}/acto-de-la-ac`, {
      resultado: "aprobada",
      fecha: "2027-02-10",
      referencia: "Nota 1",
      version: 1,
    });
    expect(acto.statusCode).toBe(403);
  });
});

describe("exportación de los pasivos", () => {
  it("REQ-AMB-002: el listado de pasivos por línea y ramal se exporta con sus fotos y coordenadas", async () => {
    const usuario = concesionarioDe("exporta-sa");
    const enC3 = await crearPasivo(usuario);
    const enC14 = await crearPasivo(usuario, { ramal: "c14", kmInicio: 1, kmFin: 1.5 });
    await crearPasivo(usuario, { linea: "urquiza", ramal: "u1" });

    const linea = await pedir(usuario, "GET", `${EXPORTACION}?linea=belgrano`);
    expect(linea.statusCode, linea.body).toBe(200);
    expect(linea.json()).toMatchObject({ linea: "belgrano", ramal: null, generadaEn: "2027-02-10T15:00:00.000Z" });
    expect(linea.json().pasivos.map((p: { id: string }) => p.id)).toEqual([enC14.id, enC3.id]);

    const ramal = (await pedir(usuario, "GET", `${EXPORTACION}?linea=belgrano&ramal=c3`)).json();
    expect(ramal.pasivos).toHaveLength(1);
    const [exportado] = ramal.pasivos;
    expect(exportado).toMatchObject({ id: enC3.id, ramal: "c3", kmInicio: 2, kmFin: 2.4 });
    expect(exportado.coordenadasInicio.posgar07).toMatchObject({ faja: 3, epsg: 5345 });
    expect(exportado.coordenadasFin.wgs84.lon).toBeCloseTo(-65.2, 4);
    expect(exportado.fotos.map((f: { huella: string }) => f.huella)).toEqual(
      enC3.fotos.map((f: { huella: string }) => f.huella),
    );
  });

  it("REQ-AMB-002: en CSV va una fila por foto con el pasivo, sus coordenadas y la huella", async () => {
    const usuario = concesionarioDe("csv-sa");
    const pasivo = await crearPasivo(usuario);
    const respuesta = await pedir(usuario, "GET", `${EXPORTACION}?linea=belgrano&ramal=c3&formato=csv`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(respuesta.headers["content-disposition"]).toBe(
      'attachment; filename="pasivos-linea-de-base-belgrano-c3.csv"',
    );
    const filas = respuesta.body.trimEnd().split("\r\n");
    expect(filas[0]?.startsWith("pasivo_id,linea,ramal,km_inicio,km_fin")).toBe(true);
    expect(filas).toHaveLength(3);
    expect(filas[1]).toContain(pasivo.fotos[0].huella);
    expect(filas[2]).toContain(pasivo.fotos[1].huella);
  });

  it("REQ-AMB-002: la exportación filtra el alcance: nada ajeno, y el subcontratista solo su ramal", async () => {
    await crearPasivo(concesionarioDe("ajena-sa"));
    const ajenos = (await pedir(USUARIOS.otraEmpresa, "GET", `${EXPORTACION}?linea=belgrano`)).json();
    expect(ajenos.pasivos.filter((p: { empresaId: string }) => p.empresaId !== "operador-ejemplo")).toEqual([]);

    await crearPasivo(USUARIOS.subcontratista);
    const propios = (await pedir(USUARIOS.subcontratista, "GET", `${EXPORTACION}?linea=belgrano`)).json();
    expect(propios.pasivos.length).toBeGreaterThan(0);
    for (const p of propios.pasivos) expect(p).toMatchObject({ empresaId: "via-norte", ramal: "c3" });
  });
});

describe("reloj hasta la TdP", () => {
  const avisos = async (empresa: string) =>
    (await eventos("ambiente.reloj-de-la-linea-de-base-avisado", "empresaId", empresa)).map((d) => d.estado);

  async function correrReloj(ahora: string) {
    const [tarea] = crearTareasDeAmbiente({ concesion: CONCESION, avisoDiasAntes: 15, reloj: relojFijo(ahora) });
    if (!tarea) throw new Error("falta la tarea del reloj");
    expect(tarea.nombre).toBe(RELOJ_DE_LA_TDP);
    // Como el worker: un Kysely sin tipos de tablas sobre el mismo pool.
    const db = crearDb<object>(entorno.base.pool);
    await tarea.manejar({ trabajoId: "prueba", db, senal: new AbortController().signal });
  }

  it("REQ-AMB-003: sin versión presentada avisa antes de la TdP y al vencer, una sola vez por estado", async () => {
    const usuario = concesionarioDe("reloj-sa");
    await crearPunto(usuario);
    await congelar(usuario);

    await correrReloj("2027-02-01T12:00:00-03:00");
    expect(await avisos("reloj-sa")).toEqual([]);

    await correrReloj("2027-02-20T12:00:00-03:00");
    await correrReloj("2027-02-21T12:00:00-03:00");
    expect(await avisos("reloj-sa")).toEqual(["por_vencer"]);
    const [aviso] = await eventos("ambiente.reloj-de-la-linea-de-base-avisado", "empresaId", "reloj-sa");
    expect(aviso).toMatchObject({ linea: "belgrano", vence: CONCESION.tomaDePosesion.toISOString() });

    await correrReloj("2027-03-01T00:00:00-03:00");
    await correrReloj("2027-03-02T00:00:00-03:00");
    expect(await avisos("reloj-sa")).toEqual(["por_vencer", "vencido"]);
  });

  it("REQ-AMB-003: con una versión sobre la que la AC ya se expidió, el reloj se cumple y no avisa", async () => {
    const usuario = concesionarioDe("cumple-sa");
    await crearPunto(usuario);
    const version = (await congelar(usuario)).json();
    await presentar(usuario, version.id);
    const acto = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/acto-de-la-ac`, {
      resultado: "aprobada",
      fecha: "2027-02-10",
      referencia: "Nota 5",
      version: 2,
    });
    expect(acto.statusCode, acto.body).toBe(200);
    await correrReloj("2027-02-20T12:00:00-03:00");
    await correrReloj("2027-03-02T00:00:00-03:00");
    expect(await avisos("cumple-sa")).toEqual([]);
  });

  it("el worker recibe la tarea del reloj con un cron que corre cada hora", () => {
    const [tarea] = crearTareasDeAmbiente({ concesion: CONCESION });
    expect(tarea).toMatchObject({ nombre: "ambiente.reloj-de-la-linea-de-base", cron: "7 * * * *" });
  });
});

describe("contrato", () => {
  it("las rutas de las versiones y la exportación entran al OpenAPI", () => {
    const openapi = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(openapi.paths[VERSIONES] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(openapi.paths[`${VERSIONES}/{id}`] ?? {})).toEqual(["get"]);
    expect(Object.keys(openapi.paths[`${VERSIONES}/{id}/acto-de-la-ac`] ?? {})).toEqual(["post"]);
    expect(Object.keys(openapi.paths[EXPORTACION] ?? {})).toEqual(["get"]);
  });
});
