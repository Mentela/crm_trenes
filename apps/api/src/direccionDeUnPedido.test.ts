// Qué queda de la dirección de un pedido en el log, en el `instance` de los errores y en la auditoría (T1-538;
// REQ-PLA-003; Ley 25.326, art. 4; contrato 24.3.3). Un servidor tiene que aceptar la forma absoluta (RFC 9112, 3.2.2),
// que puede traer un usuario y una clave. Los pedidos van por un socket: `app.inject` y el cliente HTTP de Node
// reescriben la dirección o no la mandan. Se atiende como crm_app; la auditoría se mira con la dueña de la base.
import { connect } from "node:net";
import { Writable } from "node:stream";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { type Reloj, soloElCamino } from "@crm/nucleo";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";
import { crearModoDegradado } from "./modoDegradado.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const DECISIONES = "/trafico/decisiones-de-sistema";
const CONFIGURACION = leerConfiguracionDeLosModulos({ CONCESION_TOMA_DE_POSESION: "2026-03-01T00:00:00-03:00" });
const reloj: Reloj = { ahora: () => new Date("2026-12-10T12:00:00-03:00") };
const NO_QUEDA = /usuario|clave|servidor|reservado/;
const absoluta = (camino: string) => `http://usuario:clave@servidor${camino}?dato=reservado`;

type LineaDelLog = { msg: string; traceId?: string; req?: { url: string } };

let base: BaseDePrueba;
let app: FastifyInstance;
let puerto: number;
let concesionario: string;
let cnrt: string;
let decision: string;
let lineas: LineaDelLog[] = [];

/** Un GET escrito byte por byte, con su respuesta entera. Al volver, el log ya tiene el pedido terminado. */
async function pedir(direccion: string, token: string) {
  const texto = await new Promise<string>((listo, fallar) => {
    let recibido = "";
    const socket = connect(puerto, "127.0.0.1", () =>
      socket.write(
        `GET ${direccion} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${token}\r\nConnection: close\r\n\r\n`,
      ),
    );
    socket.setEncoding("utf8");
    socket.on("data", (parte) => {
      recibido += parte;
    });
    socket.on("end", () => listo(recibido));
    socket.on("error", fallar);
  });
  const [encabezado = "", ...cuerpo] = texto.split("\r\n\r\n");
  const traceId = /^x-trace-id: (.+)$/im.exec(encabezado)?.[1]?.trim();
  if (traceId) {
    await expect.poll(() => lineas.some((l) => l.traceId === traceId && l.msg === "request completed")).toBe(true);
  }
  return { estado: Number(encabezado.split(" ")[1]), cuerpo: cuerpo.join("\r\n\r\n"), traceId };
}

const direccionesEnElLog = () => lineas.flatMap((l) => (l.req ? [l.req.url] : []));

async function auditadas(): Promise<{ url: string }[]> {
  const { rows } = await base.pool.query<{ fila: { url: string } }>(
    "select despues as fila from auditoria.registro where despues ? 'traceId' order by secuencia",
  );
  return rows.map((r) => r.fila);
}

beforeAll(async () => {
  base = await baseMigrada();
  const { verificar, emisor } = await identidadDePrueba();
  concesionario = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
  cnrt = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.cnrt);
  const modulos = componerModulos({ pool: base.poolApp, configuracion: CONFIGURACION });

  // La decisión se carga con la línea habilitada: con el modo degradado, el alta ya se corta.
  const previa = crearApp({ db: base.dbApp, verificar, modulos });
  try {
    const alta = await previa.inject({
      method: "POST",
      url: DECISIONES,
      headers: { authorization: `Bearer ${concesionario}` },
      payload: { linea: "belgrano", firmaDelContrato: "2025-11-02", tomaDePosesion: "2026-03-01" },
    });
    expect(alta.statusCode, alta.body).toBe(201);
    decision = alta.json().id;
  } finally {
    await previa.close();
  }

  const modoDegradado = crearModoDegradado({
    empresa: CONFIGURACION.concesion.empresa,
    evaluar: async () => [{ linea: "belgrano", motivo: "sin-sistema", detalle: "sin sistema" }],
    db: base.dbApp,
    log: crearLog("silent"),
    reloj,
  });
  const destino = new Writable({
    write(parte, _codificacion, listo) {
      for (const linea of String(parte).split("\n").filter(Boolean)) lineas.push(JSON.parse(linea));
      listo();
    },
  });
  app = crearApp({ db: base.dbApp, verificar, modulos, modoDegradado, log: crearLog("info", destino) });
  await modoDegradado.iniciar();
  await app.listen({ port: 0, host: "127.0.0.1" });
  puerto = (app.server.address() as { port: number }).port;
}, 60_000);

beforeEach(() => {
  lineas = [];
});

afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

describe("la dirección absoluta con usuario y clave (Ley 25.326, art. 4)", () => {
  it("REQ-PLA-003: el log lleva solo el camino", async () => {
    expect((await pedir(absoluta("/salud"), concesionario)).estado).toBe(200);
    expect(direccionesEnElLog()).toEqual(["/salud"]);
    expect(JSON.stringify(lineas)).not.toMatch(NO_QUEDA);
  });

  it.each([
    ["una ruta que no existe", "/no-existe", 404, "http-404"],
    ["un pedido que la ruta rechaza", `${DECISIONES}/no-es-un-id`, 404, "no-encontrado"],
  ])("REQ-PLA-003: el instance de %s lleva solo el camino, y el log también", async (_caso, camino, estado, codigo) => {
    const respuesta = await pedir(absoluta(camino), concesionario);
    expect(respuesta.estado, respuesta.cuerpo).toBe(estado);
    expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ codigo, instance: camino });
    expect(respuesta.cuerpo).not.toMatch(NO_QUEDA);
    expect(direccionesEnElLog()).toEqual([camino]);
    expect(JSON.stringify(lineas)).not.toMatch(NO_QUEDA);
  });

  it("REQ-STC-002 y REQ-PLA-003: el instance del 503 de una línea degradada lleva solo el camino, y el log también", async () => {
    const camino = `${DECISIONES}/${decision}`;
    // Una lectura por id: la contesta el modo degradado al responder, no el manejador de errores de la API.
    const respuesta = await pedir(absoluta(camino), concesionario);
    expect(respuesta.estado, respuesta.cuerpo).toBe(503);
    expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ codigo: "stc-no-habilitado", instance: camino });
    expect(respuesta.cuerpo).not.toMatch(NO_QUEDA);
    expect(direccionesEnElLog()).toEqual([camino]);
    expect(JSON.stringify(lineas)).not.toMatch(NO_QUEDA);
  });

  it("REQ-PLA-003: una dirección absoluta sin camino queda como «/»", async () => {
    const respuesta = await pedir("http://usuario:clave@servidor", concesionario);
    expect(respuesta.estado).toBe(404);
    expect(JSON.parse(respuesta.cuerpo).instance).toBe("/");
    expect(direccionesEnElLog()).toEqual(["/"]);
  });
});

describe("las direcciones sin esquema o con un blanco adelante, por la red", () => {
  // Límite de `soloElCamino` (T1-537): toma `//usuario:clave@servidor/camino` entera como camino, y así queda en el log y
  // en el `instance`. La regla se cambia en el núcleo, no acá; estos asserts valen antes y después de ese cambio.
  it("REQ-PLA-003: «//usuario:clave@servidor/camino» no llega a ninguna ruta ni a la auditoría; al log y al instance, lo que da el núcleo", async () => {
    const antes = await auditadas();
    for (const camino of [DECISIONES, `${DECISIONES}/${decision}`, "/salud"]) {
      lineas = [];
      const direccion = `//usuario:clave@servidor${camino}`;
      const respuesta = await pedir(`${direccion}?dato=reservado`, cnrt);
      expect(respuesta.estado, respuesta.cuerpo).toBe(404);
      expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ codigo: "http-404", instance: soloElCamino(direccion) });
      expect(direccionesEnElLog()).toEqual([soloElCamino(direccion)]);
      expect(respuesta.cuerpo + JSON.stringify(lineas)).not.toContain("reservado");
    }
    expect(await auditadas()).toEqual(antes);

    // El mismo usuario por una ruta que existe sí se audita: la comparación de arriba mira lo que corresponde.
    expect((await pedir(absoluta("/sucesos"), cnrt)).estado).toBe(200);
    expect((await auditadas()).slice(antes.length)).toMatchObject([{ url: "/sucesos" }]);
  });

  it("REQ-PLA-003: un espacio adelante lo saca el lector HTTP de Node: a la API llega la dirección sin él", async () => {
    for (const blancos of [" ", "   "]) {
      lineas = [];
      expect((await pedir(`${blancos}${absoluta("/salud")}`, concesionario)).estado).toBe(200);
      expect(direccionesEnElLog()).toEqual(["/salud"]);
      expect(JSON.stringify(lineas)).not.toMatch(NO_QUEDA);
    }
  });

  it("REQ-PLA-003: un salto de línea o una tabulación adelante los rechaza el lector HTTP de Node: a la API no llega nada", async () => {
    for (const blanco of ["\n", "\r\n", "\r", "\t"]) {
      const respuesta = await pedir(`${blanco}${absoluta("/salud")}`, concesionario);
      expect(respuesta.estado, JSON.stringify(blanco)).toBe(400);
      expect(respuesta.traceId, JSON.stringify(blanco)).toBeUndefined();
      expect(respuesta.cuerpo).not.toMatch(NO_QUEDA);
    }
    expect(lineas).toEqual([]);
  });
});
