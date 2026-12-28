// Una escritura cuya plantilla de ruta no dice de qué recurso es no pasa en modo degradado (T1-538; REQ-STC-002;
// contrato 7.7.2; ADR 0019). Hoy ninguna ruta es así: acá se suman a la API unas de prueba. Se atiende como crm_app.
import type { BaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";
import { crearModoDegradado, type LineaDegradada } from "./modoDegradado.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const EMPRESA = leerConfiguracionDeLosModulos({ CONCESION_TOMA_DE_POSESION: "2026-03-01T00:00:00-03:00" }).concesion
  .empresa;
const BELGRANO: LineaDegradada = { linea: "belgrano", motivo: "sin-sistema", detalle: "sin sistema" };

/** Plantilla → un camino que le corresponde. Con cada una, `GET` responde un recurso de belgrano. */
const SIN_RECURSO: Record<string, string> = {
  "/trafico/comodin/*": "/trafico/comodin/uno/dos",
  "/trafico/pl-:id": "/trafico/pl-7",
  // El `:nota` se puede leer, pero el recurso está antes: con él se armaría una dirección que no existe.
  "/trafico/pl-:id/notas/:nota": "/trafico/pl-7/notas/3",
  "/trafico/archivos/:id.pdf": "/trafico/archivos/7.pdf",
};

let base: BaseDePrueba;
const abiertas: FastifyInstance[] = [];
let degradada: FastifyInstance;
let normal: FastifyInstance;
let authorization: string;
let escrituras: string[] = [];

const rutas: FastifyPluginAsync = async (app) => {
  const leer = { config: { permiso: { accion: "leer", recurso: "trafico.prueba" } as const } };
  const escribir = { config: { permiso: { accion: "escribir", recurso: "trafico.prueba" } as const } };
  const alta = (plantilla: string) =>
    app.post(plantilla, escribir, async () => {
      escrituras.push(plantilla);
      return { hecho: true };
    });
  for (const plantilla of Object.keys(SIN_RECURSO)) {
    app.get(plantilla, leer, async () => ({ linea: "belgrano" }));
    alta(plantilla);
  }
  app.get<{ Params: { id: string } }>("/trafico/recursos/:id", leer, async ({ params }) => ({ linea: params.id }));
  alta("/trafico/recursos/:id/archivos/*");
  alta("/trafico/recursos");
};

beforeAll(async () => {
  base = await baseMigrada();
  const { verificar, emisor } = await identidadDePrueba();
  authorization = `Bearer ${await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario)}`;
  const crear = async (lineas: LineaDegradada[]) => {
    const modoDegradado = crearModoDegradado({
      empresa: EMPRESA,
      evaluar: async () => lineas,
      db: base.dbApp,
      log: crearLog("silent"),
      reloj: { ahora: () => new Date("2026-12-10T12:00:00-03:00") },
    });
    const app = crearApp({ db: base.dbApp, verificar, modulos: [rutas], modoDegradado });
    abiertas.push(app);
    await modoDegradado.iniciar();
    return app;
  };
  degradada = await crear([BELGRANO]);
  normal = await crear([]);
}, 60_000);

beforeEach(() => {
  escrituras = [];
});

afterAll(async () => {
  for (const app of abiertas) await app.close();
  await base?.cerrar();
});

const publicar = (app: FastifyInstance, url: string, payload: object = {}) =>
  app.inject({ method: "POST", url, headers: { authorization }, payload });

describe("la plantilla que no se lee frena la escritura (ADR 0019)", () => {
  it.each(Object.entries(SIN_RECURSO))(
    "REQ-STC-002: con una línea degradada, una escritura en %s no pasa, diga lo que diga el cuerpo",
    async (plantilla, camino) => {
      for (const cuerpo of [{}, { linea: "urquiza" }, { linea: "belgrano" }]) {
        const respuesta = await publicar(degradada, camino, cuerpo);
        expect(respuesta.statusCode, respuesta.body).toBe(500);
        // El motivo va al log: la respuesta no dice nada de la plantilla ni de la línea (contrato 7.2.10.2).
        expect(respuesta.body).not.toMatch(/plantilla|ADR 0019|belgrano/);
      }
      expect(escrituras).toEqual([]);

      // Sin líneas degradadas no hay nada que comprobar: la ruta anda.
      expect((await publicar(normal, camino)).statusCode).toBe(200);
      expect(escrituras).toEqual([plantilla]);
    },
  );

  it("REQ-STC-002: un alta, sin «:» ni «*», se corta por la línea del cuerpo, como antes", async () => {
    const deBelgrano = await publicar(degradada, "/trafico/recursos", { linea: "belgrano" });
    expect(deBelgrano.statusCode).toBe(503);
    expect(deBelgrano.json()).toMatchObject({ codigo: "stc-no-habilitado" });
    expect(escrituras).toEqual([]);

    expect((await publicar(degradada, "/trafico/recursos", { linea: "urquiza" })).statusCode).toBe(200);
    expect((await publicar(degradada, "/trafico/recursos")).statusCode).toBe(200);
    expect(escrituras).toEqual(["/trafico/recursos", "/trafico/recursos"]);
  });

  it("REQ-STC-002: un «*» después del recurso no molesta: se comprueba la línea del recurso", async () => {
    const deBelgrano = await publicar(degradada, "/trafico/recursos/belgrano/archivos/a/b");
    expect(deBelgrano.statusCode, deBelgrano.body).toBe(503);
    expect(escrituras).toEqual([]);
    expect((await publicar(degradada, "/trafico/recursos/urquiza/archivos/a/b")).statusCode).toBe(200);
    expect(escrituras).toEqual(["/trafico/recursos/:id/archivos/*"]);
  });
});
