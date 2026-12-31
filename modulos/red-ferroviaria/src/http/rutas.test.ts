// Rutas HTTP de la red contra una base efímera real (ADR 0006), migrada con todo el monorepo, con `fastify.inject` y la
// app armada como `apps/api` (identidad, problem+json y OpenAPI): ramales por línea para el selector de alcance, tramos
// a una fecha, versiones de un tramo, ficha de una ubicación, informe de carga y listados para relevar. Cada ruta filtra
// por el alcance del usuario (línea y ramal; contrato 7.2.10.2): lo ajeno no se ve y pedirlo responde 404.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { type ConsultaAuditable, crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarEjeDeRamal } from "../aplicacion/eje.ts";
import { cambiarProgresivas } from "../aplicacion/progresivas.ts";
import { cambiarSituacion } from "../aplicacion/situacion.ts";
import { registrarTramo } from "../aplicacion/tramos.ts";
import { FUERA_DE_LA_CONCESION, SIN_DATO } from "../contratos.ts";
import { crearPluginDeRedFerroviaria } from "./index.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:carga-1" };
const ENERO = relojFijo("2026-01-01T15:00:00Z");
/** El cambio de progresivas se registra antes de regir: no es retroactivo. */
const MAYO = relojFijo("2026-05-25T15:00:00Z");
const MARZO = "2026-03-01";
const JULIO = "2026-07-01";

/** Eje de la troncal: vértices cada 0,05° de latitud sobre el meridiano 58° O, de 31° S a 31,9° S (km 200 a 300). */
const EJE_TRONCAL: [number, number][] = Array.from({ length: 19 }, (_, i) => [-58, -(31 + i * 0.05)]);
/** Eje de Concordia: sobre el meridiano 59° O, de 31° S a 31,5° S (km 0 a 50). */
const EJE_CONCORDIA: [number, number][] = Array.from({ length: 11 }, (_, i) => [-59, -(31 + i * 0.05)]);

const usuario = (id: string, roles: Usuario["roles"], alcance: Partial<Usuario["alcance"]>): Usuario => ({
  id,
  nombre: id,
  empresa: "concesionaria",
  roles,
  alcance: { empresas: ["concesionaria"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION, ...alcance },
});

const USUARIOS = {
  concesionario: usuario("u-concesionario", ["concesionario"], {}),
  soloBelgrano: usuario("u-belgrano", ["concesionario"], { lineas: ["belgrano"] }),
  /** Subcontratista de la concesionaria restringido al ramal C-3 de Belgrano. */
  subcontratistaC3: usuario("u-sub-c3", ["subcontratista"], { lineas: ["belgrano"], ramales: ["c3"] }),
  cnrt: usuario("u-cnrt", ["cnrt"], { empresas: SIN_RESTRICCION }),
  sinRol: usuario("u-sin-rol", [], {}),
  /** Un alcance sin ninguna empresa: no ve nada, tampoco la red. */
  sinEmpresas: usuario("u-sin-empresas", ["concesionario"], { empresas: [] }),
} as const;

let base: BaseDePrueba;
let app: FastifyInstance;
let token: (usuario: Usuario) => Promise<string>;
const auditadas: ConsultaAuditable[] = [];
const tramos: Record<string, string> = {};
const importaciones: Record<string, string> = {};

/** Normaliza los 4xx de Fastify como `apps/api/src/app.ts`: problem+json con los errores de validación. */
function normalizar(error: unknown): unknown {
  if (error instanceof ErrorDeDominio) return error;
  const e = error as Partial<FastifyError>;
  const estado = typeof e.statusCode === "number" ? e.statusCode : 0;
  if (estado < 400 || estado > 499) return error;
  return new ErrorDeDominio({
    codigo: e.validation ? "validacion" : `http-${estado}`,
    titulo: "Solicitud rechazada",
    estado,
    ...(e.validation
      ? { errores: e.validation.map((v) => ({ campo: v.instancePath, mensaje: v.message ?? "valor inválido" })) }
      : {}),
  });
}

async function pedir(quien: Usuario | null, url: string) {
  return app.inject({
    method: "GET",
    url,
    headers: quien ? { authorization: `Bearer ${await token(quien)}` } : {},
  });
}

async function ok(quien: Usuario, url: string) {
  const respuesta = await pedir(quien, url);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

async function problema(quien: Usuario | null, url: string, estado: number) {
  const respuesta = await pedir(quien, url);
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  expect(respuesta.headers["content-type"]).toContain("application/problem+json");
  return respuesta.json();
}

async function importacion(linea: string, listado: string, archivo: string) {
  const informe = {
    archivo,
    linea,
    filas: { leidas: 3, cargadas: 2, observadas: 0, rechazadas: 1 },
    entradas: [
      {
        archivo,
        lineaDelArchivo: 3,
        pagina: 22,
        fila: 3,
        texto: ";;0;0",
        estado: "rechazada",
        motivo: "sin-ramal",
        detalle: "La fila no trae el ramal",
      },
    ],
  };
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
    values (${linea}, ${listado}, ${archivo}, ${"a".repeat(64)}, '2026-01-01', ${JSON.stringify(informe)}::jsonb,
            ${ACTOR.actor})
    returning id::text as id`.execute(base.db);
  return rows[0]?.id as string;
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
    await darDeAltaRamal(trx, { id: "c14", linea: "belgrano", nombre: "Ramal C-14" });
    await darDeAltaRamal(trx, { id: "u-troncal", linea: "urquiza", nombre: "Troncal" });
    await darDeAltaRamal(trx, { id: "u-concordia", linea: "urquiza", nombre: "Concordia" });
  });
  for (const [ramal, linea, kmDesde, kmHasta, fila] of [
    ["c3", "belgrano", 0, 100, 1],
    ["c14", "belgrano", 0, 50, 2],
    ["u-troncal", "urquiza", 200, 290, 1],
    ["u-concordia", "urquiza", 0, 50, 2],
  ] as const) {
    const { tramoId } = await registrarTramo(
      base.db,
      { ramal, kmDesde, kmHasta, origen: { tipo: "anexo-i", linea, pagina: 22, fila }, vigenteDesde: "2026-01-01" },
      ACTOR,
    );
    tramos[ramal] = tramoId;
  }
  // REQ-RED-003: desde julio el C-3 llega al km 110.
  await cambiarProgresivas(
    base.db,
    {
      tramoId: tramos.c3 as string,
      kmDesde: 0,
      kmHasta: 110,
      vigenteDesde: JULIO,
      acto: "Nota AC 12/2026",
      actoFecha: "2026-05-20",
    },
    ACTOR,
    MAYO,
  );
  for (const [ramal, vertices, kmInicial, kmFinal] of [
    ["u-troncal", EJE_TRONCAL, 200, 300],
    ["u-concordia", EJE_CONCORDIA, 0, 50],
  ] as const) {
    await registrarEjeDeRamal(
      base.db,
      { ramal, vertices, kmInicial, kmFinal, vigenteDesde: "2026-01-01", fundamento: "Relevamiento GPS del eje" },
      ACTOR,
      ENERO,
    );
  }
  importaciones.belgrano = await importacion("belgrano", "ramales", "PBCP Belgrano anexo 1, p. 22");
  importaciones.urquiza = await importacion("urquiza", "anexo-iii", "PBCP Urquiza anexo III");

  const emisor = await crearEmisorDePrueba();
  token = (u) => emisor.tokenDe(u);
  app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    const p = aProblema(normalizar(error), { instance: request.url.split("?")[0] ?? request.url });
    reply.status(p.status).type("application/problem+json").send(p);
  });
  await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "pruebas", version: "0" } } });
  await app.register(identidad, {
    verificar: crearVerificador({ emisor: emisor.emisor, audiencia: emisor.audiencia, claves: emisor.claves }),
    auditarConsulta: async (consulta) => {
      auditadas.push(consulta);
    },
  });
  await app.register(crearPluginDeRedFerroviaria({ db: base.db, tomaDePosesion: "2025-01-01" }));
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

describe("GET /red/ramales", () => {
  it("devuelve los ramales agrupados por línea, ordenados por nombre", async () => {
    expect(await ok(USUARIOS.concesionario, "/red/ramales")).toEqual({
      lineas: [
        {
          codigo: "belgrano",
          nombre: "Belgrano",
          ramales: [
            { id: "c14", nombre: "Ramal C-14" },
            { id: "c3", nombre: "Ramal C-3" },
          ],
        },
        {
          codigo: "urquiza",
          nombre: "Urquiza",
          ramales: [
            { id: "u-concordia", nombre: "Concordia" },
            { id: "u-troncal", nombre: "Troncal" },
          ],
        },
      ],
    });
  });

  it("filtra por la línea y el ramal del alcance: un usuario fuera de alcance no ve ramales ajenos", async () => {
    const belgrano = await ok(USUARIOS.soloBelgrano, "/red/ramales");
    expect(belgrano.lineas.map((l: { codigo: string }) => l.codigo)).toEqual(["belgrano"]);
    expect(await ok(USUARIOS.subcontratistaC3, "/red/ramales")).toEqual({
      lineas: [{ codigo: "belgrano", nombre: "Belgrano", ramales: [{ id: "c3", nombre: "Ramal C-3" }] }],
    });
  });

  it("sin token responde 401 y sin rol que lea 403, como problem+json", async () => {
    expect(await problema(null, "/red/ramales", 401)).toMatchObject({ status: 401 });
    expect(await problema(USUARIOS.sinRol, "/red/ramales", 403)).toMatchObject({ codigo: "prohibido" });
  });

  it("la empresa no restringe la red (datos maestros, ADR 0009 §2), pero un alcance sin empresas no ve nada", async () => {
    const otra = usuario("u-otra", ["operador"], { empresas: ["otra-empresa"] });
    expect((await ok(otra, "/red/ramales")).lineas).toHaveLength(2);
    expect(await ok(USUARIOS.sinEmpresas, "/red/ramales")).toEqual({ lineas: [] });
    expect((await ok(USUARIOS.sinEmpresas, `/red/tramos?fecha=${MARZO}`)).tramos).toEqual([]);
    await problema(USUARIOS.sinEmpresas, `/red/ficha?fecha=${MARZO}&ramal=u-troncal&km=250`, 404);
  });

  it("la CNRT lee toda la red y cada consulta suya queda auditada (técnico 10.2)", async () => {
    const red = await ok(USUARIOS.cnrt, "/red/ramales");
    expect(red.lineas).toHaveLength(2);
    expect(auditadas.at(-1)).toMatchObject({ ruta: "/red/ramales", recurso: "red-ferroviaria.red" });
  });
});

describe("GET /red/tramos", () => {
  type Tramo = { ramal: string; kmDesde: number; kmHasta: number; cambio: Record<string, unknown> | null };
  const ramales = (pagina: { tramos: Tramo[] }) => pagina.tramos.map((t) => t.ramal);

  it("REQ-RED-033: los tramos que regían a la fecha, ordenados por ramal y km, con su origen en el anexo I", async () => {
    const pagina = await ok(USUARIOS.concesionario, `/red/tramos?fecha=${MARZO}`);
    expect(ramales(pagina)).toEqual(["c14", "c3", "u-concordia", "u-troncal"]);
    expect(pagina.siguiente).toBeNull();
    expect(pagina.tramos[1]).toEqual({
      tramoId: tramos.c3,
      versionId: tramos.c3,
      linea: "belgrano",
      ramal: "c3",
      kmDesde: 0,
      kmHasta: 100,
      origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 1 },
      vigenteDesde: "2026-01-01",
      vigenteHasta: JULIO,
      cambio: null,
    });
  });

  it("REQ-RED-003: a una fecha posterior al cambio sale la versión nueva, con su acto y sin el autor", async () => {
    const pagina = await ok(USUARIOS.concesionario, `/red/tramos?fecha=${JULIO}&ramal=c3`);
    expect(pagina.tramos).toHaveLength(1);
    expect(pagina.tramos[0]).toMatchObject({ tramoId: tramos.c3, kmHasta: 110, vigenteDesde: JULIO });
    expect(pagina.tramos[0].cambio).toEqual({
      vigenteDesde: JULIO,
      acto: "Nota AC 12/2026",
      actoFecha: "2026-05-20",
      fundamento: null,
      retroactivo: false,
    });
    expect(JSON.stringify(pagina)).not.toContain("usuario:carga-1");
  });

  it("filtra por el alcance en la consulta y pedir una línea o un ramal ajenos responde 404", async () => {
    expect(ramales(await ok(USUARIOS.subcontratistaC3, `/red/tramos?fecha=${MARZO}`))).toEqual(["c3"]);
    expect(ramales(await ok(USUARIOS.soloBelgrano, `/red/tramos?fecha=${MARZO}`))).toEqual(["c14", "c3"]);
    await problema(USUARIOS.subcontratistaC3, `/red/tramos?fecha=${MARZO}&ramal=c14`, 404);
    await problema(USUARIOS.soloBelgrano, `/red/tramos?fecha=${MARZO}&linea=urquiza`, 404);
    await problema(USUARIOS.concesionario, `/red/tramos?fecha=${MARZO}&ramal=no-existe`, 404);
  });

  it("pagina con cursor sobre el mismo orden, sin repetir ni saltear", async () => {
    const primera = await ok(USUARIOS.concesionario, `/red/tramos?fecha=${MARZO}&limite=3`);
    expect(ramales(primera)).toEqual(["c14", "c3", "u-concordia"]);
    expect(primera.siguiente).toEqual(expect.any(String));
    const segunda = await ok(
      USUARIOS.concesionario,
      `/red/tramos?fecha=${MARZO}&limite=3&cursor=${encodeURIComponent(primera.siguiente)}`,
    );
    expect(ramales(segunda)).toEqual(["u-troncal"]);
    expect(segunda.siguiente).toBeNull();
  });

  it("valida la entrada: sin fecha, con una fecha inválida o un cursor ajeno responde 400", async () => {
    await problema(USUARIOS.concesionario, "/red/tramos", 400);
    expect(await problema(USUARIOS.concesionario, "/red/tramos?fecha=2026-02-30", 400)).toMatchObject({
      codigo: "ubicacion-invalida",
    });
    expect(await problema(USUARIOS.concesionario, `/red/tramos?fecha=${MARZO}&cursor=xyz`, 400)).toMatchObject({
      codigo: "cursor-invalido",
    });
    await problema(USUARIOS.concesionario, `/red/tramos?fecha=${MARZO}&limite=0`, 400);
  });

  it("REQ-RED-001: un cursor armado a mano con un ramal que la base no admite responde 400, no 500", async () => {
    for (const ramal of ["c\u0000", "c\ud800"]) {
      const cursor = Buffer.from(JSON.stringify([ramal, "0", MARZO, "1"])).toString("base64url");
      const url = `/red/tramos?fecha=${MARZO}&cursor=${cursor}`;
      expect(await problema(USUARIOS.concesionario, url, 400)).toMatchObject({ codigo: "cursor-invalido" });
    }
  });
});

describe("GET /red/tramos/:tramoId", () => {
  it("REQ-RED-003: todas las versiones del tramo, de la primera a la vigente", async () => {
    const respuesta = await ok(USUARIOS.subcontratistaC3, `/red/tramos/${tramos.c3}`);
    expect(respuesta.tramoId).toBe(tramos.c3);
    expect(respuesta.versiones.map((v: { kmHasta: number }) => v.kmHasta)).toEqual([100, 110]);
  });

  it("un tramo de un ramal ajeno, o que no existe, responde 404", async () => {
    await problema(USUARIOS.subcontratistaC3, `/red/tramos/${tramos.c14}`, 404);
    await problema(USUARIOS.concesionario, "/red/tramos/999999", 404);
    await problema(USUARIOS.concesionario, "/red/tramos/abc", 400);
  });
});

describe("GET /red/ficha", () => {
  it("REQ-RED-035: por ramal y km, lo que regía en ese punto a la fecha", async () => {
    const ficha = await ok(USUARIOS.concesionario, `/red/ficha?fecha=${MARZO}&ramal=u-troncal&km=250&distanciaKm=5`);
    expect(ficha).toMatchObject({
      ramal: "u-troncal",
      km: 250,
      fecha: MARZO,
      distanciaKm: 5,
      dentro: true,
      tramo: { tramoId: tramos["u-troncal"], linea: "urquiza" },
      proyeccion: null,
      clase: SIN_DATO,
      estaciones: [],
    });
  });

  it("REQ-RED-035: por coordenada WGS 84 se proyecta al eje del ramal más cercano", async () => {
    const ficha = await ok(USUARIOS.concesionario, `/red/ficha?fecha=${MARZO}&lon=-58.001&lat=-31.5`);
    expect(ficha).toMatchObject({ ramal: "u-troncal", dentro: true, distanciaKm: 1 });
    expect(ficha.km).toBeCloseTo(255.5, 0);
    expect(ficha.proyeccion.desvioM).toBeGreaterThan(0);
  });

  it("fuera de la concesión lo dice, sin inventar el tramo", async () => {
    const ficha = await ok(USUARIOS.concesionario, `/red/ficha?fecha=${MARZO}&ramal=u-troncal&km=295`);
    expect(ficha).toMatchObject({ dentro: false, tramo: null, situacion: FUERA_DE_LA_CONCESION });
  });

  it("un ramal ajeno, pedido o proyectado desde la coordenada, responde 404", async () => {
    await problema(USUARIOS.soloBelgrano, `/red/ficha?fecha=${MARZO}&ramal=u-troncal&km=250`, 404);
    await problema(USUARIOS.soloBelgrano, `/red/ficha?fecha=${MARZO}&lon=-58.001&lat=-31.5`, 404);
  });

  it("valida la entrada: coordenada incompleta o mezclada con el km, sin fecha o distancia fuera de rango", async () => {
    expect(await problema(USUARIOS.concesionario, `/red/ficha?fecha=${MARZO}&lon=-58`, 400)).toMatchObject({
      codigo: "ubicacion-invalida",
    });
    await problema(USUARIOS.concesionario, `/red/ficha?fecha=${MARZO}&lon=-58&lat=-31.5&km=3`, 400);
    await problema(USUARIOS.concesionario, `/red/ficha?ramal=u-troncal&km=250`, 400);
    await problema(USUARIOS.concesionario, `/red/ficha?fecha=${MARZO}&ramal=u-troncal&km=250&distanciaKm=2000`, 400);
    expect(await problema(USUARIOS.concesionario, `/red/ficha?fecha=${MARZO}`, 400)).toMatchObject({
      codigo: "ubicacion-invalida",
    });
  });
});

describe("GET /red/importaciones", () => {
  type Resumen = { importacionId: string; linea: string };

  it("REQ-RED-004: las importaciones con el resumen de su informe, de la más nueva a la más vieja, sin el actor", async () => {
    const pagina = await ok(USUARIOS.concesionario, "/red/importaciones");
    expect(pagina.importaciones.map((i: Resumen) => i.importacionId)).toEqual([
      importaciones.urquiza,
      importaciones.belgrano,
    ]);
    expect(pagina.importaciones[1]).toEqual({
      importacionId: importaciones.belgrano,
      linea: "belgrano",
      listado: "ramales",
      archivo: "PBCP Belgrano anexo 1, p. 22",
      huella: "a".repeat(64),
      vigenteDesde: "2026-01-01",
      registradoEn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      filas: { leidas: 3, cargadas: 2, observadas: 0, rechazadas: 1 },
    });
    expect(JSON.stringify(pagina)).not.toContain("usuario:carga-1");
  });

  it("REQ-RED-004: una importación trae su informe completo con cada fila rechazada", async () => {
    const detalle = await ok(USUARIOS.soloBelgrano, `/red/importaciones/${importaciones.belgrano}`);
    expect(detalle.informe.entradas).toEqual([
      expect.objectContaining({ pagina: 22, fila: 3, motivo: "sin-ramal", estado: "rechazada" }),
    ]);
  });

  it("filtra por la línea del alcance; con el ramal restringido no ve el informe de la línea entera", async () => {
    const belgrano = await ok(USUARIOS.soloBelgrano, "/red/importaciones");
    expect(belgrano.importaciones.map((i: Resumen) => i.linea)).toEqual(["belgrano"]);
    expect((await ok(USUARIOS.subcontratistaC3, "/red/importaciones")).importaciones).toEqual([]);
    await problema(USUARIOS.soloBelgrano, "/red/importaciones?linea=urquiza", 404);
    await problema(USUARIOS.soloBelgrano, `/red/importaciones/${importaciones.urquiza}`, 404);
    await problema(USUARIOS.subcontratistaC3, `/red/importaciones/${importaciones.belgrano}`, 404);
  });

  it("pagina con cursor y filtra por listado", async () => {
    const primera = await ok(USUARIOS.concesionario, "/red/importaciones?limite=1");
    expect(primera.importaciones).toHaveLength(1);
    const segunda = await ok(
      USUARIOS.concesionario,
      `/red/importaciones?limite=1&cursor=${encodeURIComponent(primera.siguiente)}`,
    );
    expect(segunda.importaciones.map((i: Resumen) => i.importacionId)).toEqual([importaciones.belgrano]);
    expect(segunda.siguiente).toBeNull();
    const anexoIII = await ok(USUARIOS.concesionario, "/red/importaciones?listado=anexo-iii");
    expect(anexoIII.importaciones.map((i: Resumen) => i.linea)).toEqual(["urquiza"]);
    await problema(USUARIOS.concesionario, "/red/importaciones?listado=otro", 400);
  });
});

describe("GET /red/relevar/*", () => {
  type Grupo = { capa?: string; linea: string; km: number; huecos: { ramal: string }[] };

  it("REQ-RED-008: los huecos de cada capa por línea; con el ramal restringido, solo los suyos y su total", async () => {
    const todo = await ok(USUARIOS.concesionario, `/red/relevar/huecos?fecha=${MARZO}`);
    const clase = todo.capas.filter((g: Grupo) => g.capa === "clase");
    expect(clase.map((g: Grupo) => [g.linea, g.km])).toEqual([
      ["belgrano", 150],
      ["urquiza", 140],
    ]);
    const propio = await ok(USUARIOS.subcontratistaC3, `/red/relevar/huecos?fecha=${MARZO}`);
    const claseC3 = propio.capas.filter((g: Grupo) => g.capa === "clase");
    expect(claseC3).toEqual([
      { capa: "clase", linea: "belgrano", km: 100, huecos: [expect.objectContaining({ ramal: "c3", longitud: 100 })] },
    ]);
    expect(propio.jurisdiccion.map((h: { ramal: string }) => h.ramal)).toEqual(["c3"]);
    expect(propio.zonas.flatMap((g: Grupo) => g.huecos.map((h) => h.ramal))).toEqual(["c3"]);
  });

  it("REQ-RED-011: lo que quedó sin dato, de las líneas del alcance", async () => {
    const sinDato = await ok(USUARIOS.soloBelgrano, `/red/relevar/sin-dato?fecha=${MARZO}`);
    expect(Object.keys(sinDato)).toEqual(["fecha", "superestructura", "pasosANivel", "obrasDeArte"]);
    expect(sinDato.superestructura.map((g: Grupo) => g.linea)).toEqual(["belgrano"]);
    await problema(USUARIOS.soloBelgrano, `/red/relevar/sin-dato?fecha=${MARZO}&linea=urquiza`, 404);
  });

  it("REQ-RED-024: el control de calibración pide el umbral y no deja pedir un ramal ajeno", async () => {
    const control = await ok(USUARIOS.concesionario, `/red/relevar/calibracion?fecha=${MARZO}&umbralM=50`);
    expect(control).toEqual({ fecha: MARZO, umbralM: 50, estaciones: [], paraCalibrar: [], sinPosicionSobreElEje: [] });
    await problema(USUARIOS.concesionario, `/red/relevar/calibracion?fecha=${MARZO}`, 400);
    await problema(USUARIOS.soloBelgrano, `/red/relevar/calibracion?fecha=${MARZO}&umbralM=50&ramal=u-troncal`, 404);
  });
});

describe("GET /red/capa", () => {
  type Tramo = { tramoId: string; ramal: string; operativo: boolean; motivo?: string };
  type Capa = {
    type: string;
    fecha: string;
    sistema: { nombre: string; epsg: number };
    features: { type: string; geometry: { type: string; coordinates: [number, number][] }; properties: Tramo }[];
    sinGeometria: Tramo[];
  };
  const ramalesCon = (capa: Capa) => capa.features.map((f) => f.properties.ramal).sort();
  const ramalesSin = (capa: Capa) => capa.sinGeometria.map((t) => [t.ramal, t.motivo]).sort();

  it("REQ-RED-024: la capa de la concesión a la fecha en WGS 84, con el estado de cada tramo y los que no tienen eje", async () => {
    const capa: Capa = await ok(USUARIOS.concesionario, `/red/capa?fecha=${MARZO}`);
    expect(capa).toMatchObject({ type: "FeatureCollection", fecha: MARZO, sistema: { nombre: "wgs84", epsg: 4326 } });
    expect(ramalesCon(capa)).toEqual(["u-concordia", "u-troncal"]);
    const troncal = capa.features.find((f) => f.properties.ramal === "u-troncal");
    expect(troncal?.properties).toMatchObject({
      tramoId: tramos["u-troncal"],
      kmDesde: 200,
      kmHasta: 290,
      operativo: true,
    });
    expect(troncal?.geometry.type).toBe("LineString");
    expect(troncal?.geometry.coordinates[0]?.[0]).toBeCloseTo(-58, 6);
    expect(ramalesSin(capa)).toEqual([
      ["c14", "sin-eje"],
      ["c3", "sin-eje"],
    ]);
  });

  it("REQ-RED-024: filtra por la línea pedida y por el alcance del usuario, en la consulta", async () => {
    const urquiza: Capa = await ok(USUARIOS.concesionario, `/red/capa?fecha=${MARZO}&linea=urquiza`);
    expect(ramalesCon(urquiza)).toEqual(["u-concordia", "u-troncal"]);
    expect(urquiza.sinGeometria).toEqual([]);
    const belgrano: Capa = await ok(USUARIOS.soloBelgrano, `/red/capa?fecha=${MARZO}`);
    expect(belgrano.features).toEqual([]);
    expect(ramalesSin(belgrano)).toEqual([
      ["c14", "sin-eje"],
      ["c3", "sin-eje"],
    ]);
    const c3: Capa = await ok(USUARIOS.subcontratistaC3, `/red/capa?fecha=${MARZO}`);
    expect(ramalesSin(c3)).toEqual([["c3", "sin-eje"]]);
    expect(c3.features).toEqual([]);
  });

  it("una línea ajena responde 404 y una fecha inválida o ausente 400", async () => {
    await problema(USUARIOS.soloBelgrano, `/red/capa?fecha=${MARZO}&linea=urquiza`, 404);
    await problema(USUARIOS.concesionario, "/red/capa", 400);
    expect(await problema(USUARIOS.concesionario, "/red/capa?fecha=2026-02-30", 400)).toMatchObject({
      codigo: "ubicacion-invalida",
    });
    await problema(null, `/red/capa?fecha=${MARZO}`, 401);
    await problema(USUARIOS.sinRol, `/red/capa?fecha=${MARZO}`, 403);
  });
});

describe("GET /red/situaciones", () => {
  type Situacion = { tramoId: string; situacion: string; causa: string; vigenteDesde: string; cambio?: unknown };

  beforeAll(async () => {
    // REQ-RED-005: el C-14 opera desde enero y queda sin circulación desde junio; el C-3 no tiene situación cargada.
    const datos = { causa: "Anexo I: en operación", acto: "Acta de toma de posesión", actoFecha: "2026-01-01" };
    await cambiarSituacion(
      base.db,
      { tramoId: tramos.c14 as string, situacion: "en-operacion", ...datos, fundamento: "Carga inicial" },
      ACTOR,
      ENERO,
    );
    await cambiarSituacion(
      base.db,
      {
        tramoId: tramos.c14 as string,
        situacion: "sin-circulacion",
        causa: "Corte por crecida",
        acto: "Nota GO 3/2026",
        actoFecha: "2026-05-20",
        vigenteDesde: "2026-06-01",
      },
      ACTOR,
      MAYO,
    );
  });

  it("REQ-RED-005: la situación de todos los tramos del ramal a la fecha en un solo pedido, sin el autor del cambio", async () => {
    const marzo = await ok(USUARIOS.concesionario, `/red/situaciones?fecha=${MARZO}&ramal=c14`);
    expect(marzo).toMatchObject({ fecha: MARZO, ramal: "c14" });
    expect(marzo.situaciones).toHaveLength(1);
    expect(marzo.situaciones[0]).toMatchObject({
      tramoId: tramos.c14,
      ramal: "c14",
      situacion: "en-operacion",
      causa: "Anexo I: en operación",
      vigenteDesde: "2026-01-01",
      vigenteHasta: "2026-06-01",
    });
    expect(marzo.situaciones[0]).not.toHaveProperty("cambio");
    const julio = await ok(USUARIOS.concesionario, `/red/situaciones?fecha=${JULIO}&ramal=c14`);
    expect(julio.situaciones.map((s: Situacion) => [s.tramoId, s.situacion])).toEqual([
      [tramos.c14, "sin-circulacion"],
    ]);
    // Un tramo sin situación cargada no aparece: la tira lo muestra «sin situación registrada».
    expect(await ok(USUARIOS.concesionario, `/red/situaciones?fecha=${MARZO}&ramal=c3`)).toEqual({
      fecha: MARZO,
      ramal: "c3",
      situaciones: [],
    });
  });

  it("REQ-RED-005: un ramal fuera del alcance o que no existe responde 404, y sin fecha o sin ramal 400", async () => {
    await problema(USUARIOS.subcontratistaC3, `/red/situaciones?fecha=${MARZO}&ramal=c14`, 404);
    await problema(USUARIOS.soloBelgrano, `/red/situaciones?fecha=${MARZO}&ramal=u-troncal`, 404);
    await problema(USUARIOS.concesionario, `/red/situaciones?fecha=${MARZO}&ramal=no-existe`, 404);
    await problema(USUARIOS.concesionario, "/red/situaciones?ramal=c14", 400);
    await problema(USUARIOS.concesionario, `/red/situaciones?fecha=${MARZO}`, 400);
    expect(await problema(USUARIOS.concesionario, "/red/situaciones?fecha=2026-02-30&ramal=c14", 400)).toMatchObject({
      codigo: "ubicacion-invalida",
    });
    await problema(null, `/red/situaciones?fecha=${MARZO}&ramal=c14`, 401);
    await problema(USUARIOS.sinRol, `/red/situaciones?fecha=${MARZO}&ramal=c14`, 403);
  });
});

describe("OpenAPI", () => {
  it("cada ruta del módulo aparece con su resumen, sus parámetros y sus errores problem+json", () => {
    const documento = app.swagger() as unknown as { paths: Record<string, Record<string, Record<string, unknown>>> };
    // Las que escriben (`post`) las cubren `cargaInicial.test.ts` y `correcciones.test.ts`.
    const rutas = Object.keys(documento.paths).filter((r) => r.startsWith("/red/") && documento.paths[r]?.get);
    expect(rutas.sort()).toEqual([
      "/red/actas-de-tdp",
      "/red/actas-de-tdp/textos-corregidos",
      "/red/actas-de-tdp/{actaId}",
      "/red/actas-de-tdp/{actaId}/pdf",
      "/red/bajas-y-correcciones",
      "/red/capa",
      "/red/ficha",
      "/red/importaciones",
      "/red/importaciones/{importacionId}",
      "/red/prestaciones",
      "/red/ramales",
      "/red/relevar/calibracion",
      "/red/relevar/fuera-de-los-tramos",
      "/red/relevar/huecos",
      "/red/relevar/sin-dato",
      "/red/segmentos-de-capa",
      "/red/situaciones",
      "/red/tramos",
      "/red/tramos/{tramoId}",
    ]);
    for (const ruta of rutas) {
      const get = documento.paths[ruta]?.get as { summary?: string; responses: Record<string, unknown> };
      expect(get.summary, ruta).toEqual(expect.any(String));
      expect(Object.keys(get.responses), ruta).toEqual(expect.arrayContaining(["200", "401", "403", "404"]));
    }
  });
});

describe("las lecturas a una fecha", () => {
  it("REQ-RED-033: una fecha del año 0000, que la base no tiene, responde 400 en todas", async () => {
    type Parametro = { name: string; in: string };
    const { paths } = app.swagger() as unknown as { paths: Record<string, { get?: { parameters?: Parametro[] } }> };
    const aUnaFecha = Object.entries(paths).filter(([, { get }]) => get?.parameters?.some((p) => p.name === "fecha"));
    expect(aUnaFecha.map(([ruta]) => ruta)).toEqual(expect.arrayContaining(["/red/tramos", "/red/capa", "/red/ficha"]));
    expect(aUnaFecha.length).toBeGreaterThan(7);
    const otros: Record<string, string> = { ramal: "c14", km: "10", umbralM: "5", kmDesde: "10", kmHasta: "20" };
    for (const [ruta, { get }] of aUnaFecha) {
      const mas = (get?.parameters ?? []).flatMap((p) => (otros[p.name] ? [`&${p.name}=${otros[p.name]}`] : []));
      for (const [fecha, estado] of [
        ["0000-01-01", 400],
        ["0000-12-31", 400],
        [MARZO, 200],
      ] as const) {
        const url = `${ruta}?fecha=${fecha}${mas.join("")}`;
        const r = await app.inject({
          url,
          headers: { authorization: `Bearer ${await token(USUARIOS.concesionario)}` },
        });
        expect(r.statusCode, `${url}: ${r.body.slice(0, 200)}`).toBe(estado);
      }
    }
  });
});
