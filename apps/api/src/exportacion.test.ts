// Montaje del módulo de exportación completa en la API (REQ-PLA-011; técnico 9.2.6; ADR 0015 y 0016; T1-61): las
// rutas del pedido viven en `modulos/exportacion` y la API solo las monta con sus puertos. Integración contra la base
// real (ADR 0006), con el verificador real de la API (T1-103: `empresaConcesionaria`).
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { crearAlmacen } from "@crm/archivos";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { crearPluginDeExportacion } from "@crm/exportacion/http";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import Fastify, { type FastifyInstance, type RouteOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { adaptarAlmacenDeExportaciones, componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const EMPRESA = "concesionaria";
const PEDIDOS = "/exportacion/pedidos";
const MOTIVO = "Fin de la concesión: entrega a la CNRT";

const deLaConcesionaria = (id: string, roles: Usuario["roles"]): Usuario => ({
  id,
  nombre: id,
  empresa: EMPRESA,
  roles,
  alcance: { empresas: [EMPRESA], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

const ANA = deLaConcesionaria("u-ana", ["concesionario", "administracion"]);
const BETO = deLaConcesionaria("u-beto", ["concesionario", "administracion"]);
const CARLA = deLaConcesionaria("u-carla", ["concesionario", "administracion"]);
const conAdministracion = (usuario: Usuario): Usuario => ({
  ...usuario,
  roles: [...usuario.roles, "administracion"],
});

/** Quien no puede tocar un pedido de la concesionaria: con sus roles de base y con `administracion` sumado. */
const AJENOS: Record<string, Usuario> = {
  operador: USUARIOS_DE_EJEMPLO.operador,
  "operador con administracion": conAdministracion(USUARIOS_DE_EJEMPLO.operador),
  subcontratista: USUARIOS_DE_EJEMPLO.subcontratista,
  "subcontratista con administracion": conAdministracion(USUARIOS_DE_EJEMPLO.subcontratista),
  cnrt: USUARIOS_DE_EJEMPLO.cnrt,
  "cnrt con administracion": conAdministracion(USUARIOS_DE_EJEMPLO.cnrt),
  "otra empresa": {
    id: "u-otra",
    nombre: "u-otra",
    empresa: "otra-concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["otra-concesionaria"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
  },
  "otra empresa con administracion": {
    id: "u-otra-admin",
    nombre: "u-otra-admin",
    empresa: "otra-concesionaria",
    roles: ["concesionario", "administracion"],
    alcance: { empresas: ["otra-concesionaria"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
  },
};

let base: BaseDePrueba;
let app: FastifyInstance;
let tokenDe: (usuario: Usuario, opciones?: { expiraEn?: string }) => Promise<string>;
const montadas: RouteOptions[] = [];

beforeAll(async () => {
  base = await baseMigrada();
  // El verificador como lo arma el arranque: los roles reservados valen solo en la empresa concesionaria (T1-103).
  const { verificar, emisor } = await identidadDePrueba({ empresaConcesionaria: EMPRESA });
  tokenDe = (usuario, opciones) => emisor.tokenDe(usuario, opciones);
  // Con la credencial de la aplicación (`crm_app`, ADR 0011), como en producción: si le faltara un permiso que el
  // caso de uso necesita (p. ej. publicar la aprobación en `eventos.outbox`, T1-227), estas pruebas fallan con 42501.
  // `base.pool` (administrador) queda solo para inspeccionar el resultado. La configuración de desarrollo: ninguna de
  // estas pruebas llega al almacén (la descarga de un pedido que no está listo responde antes).
  app = crearApp({
    db: base.dbApp,
    verificar,
    modulos: componerModulos({ pool: base.poolApp, configuracion: leerConfiguracionDeLosModulos({}) }),
  });
  app.addHook("onRoute", (ruta) => void montadas.push(ruta));
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown, token?: string) {
  return app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${token ?? (await tokenDe(usuario))}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function nuevoPedido(usuario: Usuario = ANA): Promise<string> {
  const respuesta = await pedir(usuario, "POST", PEDIDOS, { incluyeReservados: true, motivo: MOTIVO });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json().id;
}

const filaDelPedido = async (id: string) =>
  (
    await base.pool.query<{ estado: string; resuelto_por: string | null }>(
      "select estado, resuelto_por from exportacion.pedidos where id = $1",
      [id],
    )
  ).rows[0];

const cantidadDePedidos = async () =>
  Number((await base.pool.query<{ n: string }>("select count(*) as n from exportacion.pedidos")).rows[0]?.n);

describe("rutas de exportación montadas en la API (T1-61)", () => {
  it("REQ-PLA-011: un administrador pide; otro de la misma empresa lee el pedido completo y lo aprueba", async () => {
    const id = await nuevoPedido(ANA);

    const lectura = await pedir(BETO, "GET", `${PEDIDOS}/${id}`);
    expect(lectura.statusCode, lectura.body).toBe(200);
    expect(lectura.json()).toMatchObject({
      id,
      estado: "pedido",
      pedidoPor: ANA.id,
      incluyeReservados: true,
      motivo: MOTIVO,
    });

    const pendientes = await pedir(BETO, "GET", `${PEDIDOS}?estado=pedido`);
    expect(pendientes.statusCode, pendientes.body).toBe(200);
    expect(JSON.stringify(pendientes.json())).toContain(id);

    const aprobacion = await pedir(BETO, "POST", `${PEDIDOS}/${id}/aprobar`);
    expect(aprobacion.statusCode, aprobacion.body).toBe(200);
    expect(aprobacion.json()).toMatchObject({ id, estado: "aprobado" });
    expect(await filaDelPedido(id)).toEqual({ estado: "aprobado", resuelto_por: BETO.id });

    // El evento que hace correr el trabajo, en la misma transacción (outbox, ADR 0003).
    const { rows } = await base.pool.query("select tipo from eventos.outbox where datos->>'pedidoId' = $1", [id]);
    expect(rows).toEqual([{ tipo: "exportacion.pedido-aprobado" }]);
  });

  it("REQ-PLA-011: otro administrador de la misma empresa rechaza con motivo", async () => {
    const id = await nuevoPedido(ANA);
    const rechazo = await pedir(CARLA, "POST", `${PEDIDOS}/${id}/rechazar`, { motivo: "No corresponde todavía" });
    expect(rechazo.statusCode, rechazo.body).toBe(200);
    expect(await filaDelPedido(id)).toEqual({ estado: "rechazado", resuelto_por: CARLA.id });
  });

  it("REQ-PLA-011: quien pidió recibe 403 al aprobar o rechazar el propio, también con otro token", async () => {
    const id = await nuevoPedido(ANA);
    const otroToken = await tokenDe(ANA, { expiraEn: "10m" });
    expect(otroToken).not.toBe(await tokenDe(ANA));
    for (const token of [undefined, otroToken]) {
      const aprobar = await pedir(ANA, "POST", `${PEDIDOS}/${id}/aprobar`, undefined, token);
      expect(aprobar.statusCode, aprobar.body).toBe(403);
      const rechazar = await pedir(ANA, "POST", `${PEDIDOS}/${id}/rechazar`, { motivo: "Me arrepentí" }, token);
      expect(rechazar.statusCode, rechazar.body).toBe(403);
    }
    expect(await filaDelPedido(id)).toEqual({ estado: "pedido", resuelto_por: null });
  });

  for (const [quien, usuario] of Object.entries(AJENOS)) {
    it(`REQ-PLA-011: ${quien} recibe 403 o 404 en cada ruta y no cambia nada`, async () => {
      const id = await nuevoPedido(ANA);
      const antes = await cantidadDePedidos();
      const rutas: [metodo: "GET" | "POST", url: string, cuerpo?: unknown][] = [
        ["POST", PEDIDOS, { incluyeReservados: true, motivo: MOTIVO }],
        ["GET", PEDIDOS],
        ["GET", `${PEDIDOS}/${id}`],
        ["POST", `${PEDIDOS}/${id}/aprobar`],
        ["POST", `${PEDIDOS}/${id}/rechazar`, { motivo: "No corresponde" }],
        ["GET", `${PEDIDOS}/${id}/descarga`],
      ];
      for (const [metodo, url, cuerpo] of rutas) {
        const respuesta = await pedir(usuario, metodo, url, cuerpo);
        expect([403, 404], `${metodo} ${url}: ${respuesta.body}`).toContain(respuesta.statusCode);
      }
      expect(await cantidadDePedidos()).toBe(antes);
      expect(await filaDelPedido(id)).toEqual({ estado: "pedido", resuelto_por: null });
    });
  }
});

describe("la API solo monta el módulo de exportación (ADR 0016)", () => {
  const carpeta = import.meta.dirname;
  const PAQUETE = ["@crm", "exportacion"].join("/");

  async function fuentesDeLaApi(): Promise<{ archivo: string; texto: string }[]> {
    const entradas = await readdir(carpeta, { recursive: true, withFileTypes: true });
    const archivos = entradas
      .filter((e) => e.isFile() && /\.tsx?$/.test(e.name))
      .map((e) => path.join(e.parentPath, e.name));
    return Promise.all(archivos.map(async (archivo) => ({ archivo, texto: await readFile(archivo, "utf8") })));
  }

  it("REQ-PLA-011: apps/api no importa nada de @crm/exportacion fuera de su entrada http", async () => {
    const especificadores = new RegExp(`["'](${PAQUETE}(?:/[^"']*)?)["']`, "g");
    const usados = new Set<string>();
    for (const { archivo, texto } of await fuentesDeLaApi()) {
      for (const [, especificador] of texto.matchAll(especificadores)) {
        expect(especificador, path.relative(carpeta, archivo)).toBe(`${PAQUETE}/http`);
        usados.add(String(especificador));
      }
    }
    expect([...usados]).toEqual([`${PAQUETE}/http`]);
  });

  it("REQ-PLA-011: apps/api no define rutas /exportacion/*: las montadas son exactamente las del plugin del módulo", async () => {
    // Fuera de los tests ningún archivo de la API nombra una ruta del módulo.
    for (const { archivo, texto } of await fuentesDeLaApi()) {
      if (/\.test(-utils)?\.ts$/.test(archivo)) continue;
      expect(texto, path.relative(carpeta, archivo)).not.toMatch(/["'`]\/exportacion\//);
    }
    // Las rutas montadas bajo /exportacion son las que registra el plugin del módulo solo, ni una más.
    const delModulo: string[] = [];
    const solo = Fastify();
    solo.addHook("onRoute", (ruta) => void delModulo.push(`${ruta.method} ${ruta.url}`));
    solo.register(
      crearPluginDeExportacion({
        db: base.dbApp as never,
        almacen: { existe: async () => false, urlFirmada: async () => "" },
      }),
    );
    await solo.ready();
    await solo.close();
    const enLaApi = montadas
      .filter((r) => r.url === "/exportacion" || r.url.startsWith("/exportacion/"))
      .map((r) => `${r.method} ${r.url}`);
    expect(delModulo.length).toBeGreaterThan(0);
    expect(enLaApi.sort()).toEqual(delModulo.sort());
  });

  it("REQ-PLA-011: el almacén común nunca firma una clave exportaciones/*, y el de exportaciones solo firma esas", async () => {
    const configuracion = leerConfiguracionDeLosModulos({});
    const comun = crearAlmacen(configuracion.archivos);
    await expect(
      comun.urlFirmada({ clave: "exportaciones/pedidos/p-1/intento-1.tar", version: "v-1" }),
    ).rejects.toMatchObject({ codigo: "clave-de-otro-almacen" });

    const deExportaciones = adaptarAlmacenDeExportaciones(configuracion);
    await expect(deExportaciones.urlFirmada("evidencias/una-foto.png", "v-1", 60)).rejects.toMatchObject({
      codigo: "clave-de-otro-almacen",
    });
    await expect(deExportaciones.existe("evidencias/una-foto.png", "v-1")).rejects.toMatchObject({
      codigo: "clave-de-otro-almacen",
    });
  });
});
