// El modo degradado del STC no depende de cómo se escribe la dirección (T1-526; REQ-STC-002 y REQ-TRA-002; contrato
// 7.7.2; ADR 0019). RFC 9112, 3.2.2: un servidor tiene que aceptar la forma absoluta (`PATCH http://x/trafico/…`). Los
// pedidos van por la red: `app.inject` reescribe la dirección y descarta lo que sigue al «#». Se atiende como crm_app; lo
// guardado se mira con la dueña de la base.
import { randomUUID } from "node:crypto";
import { request as pedirPorHttp } from "node:http";
import type { BaseDePrueba } from "@crm/db/pruebas";
import type { Usuario, Verificador } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import type { Reloj } from "@crm/nucleo";
import type { FastifyInstance, RouteOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";
import { crearModoDegradado, type LineaDegradada, PREFIJOS_DE_CONFIGURACION } from "./modoDegradado.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const DECISIONES = "/trafico/decisiones-de-sistema";
const CONFIGURACION = leerConfiguracionDeLosModulos({ CONCESION_TOMA_DE_POSESION: "2026-03-01T00:00:00-03:00" });
const reloj: Reloj = { ahora: () => new Date("2026-12-10T12:00:00-03:00") };
const BELGRANO_DEGRADADA: LineaDegradada = {
  linea: "belgrano",
  motivo: "sin-sistema",
  detalle: "La línea belgrano no tiene un sistema conectado vigente",
};

const porCiento = (texto: string) => `%${texto.charCodeAt(0).toString(16)}${texto.slice(1)}`;
/** Las maneras de escribir la misma dirección: el enrutador las lleva todas a la misma ruta. */
const FORMAS: Record<string, (camino: string) => string> = {
  normal: (camino) => camino,
  absoluta: (camino) => `http://x${camino}`,
  "absoluta con https, mayúsculas y puerto": (camino) => `HTTPS://X:8443${camino}`,
  "absoluta con usuario": (camino) => `http://u:c@x${camino}`,
  "absoluta con consulta": (camino) => `http://x${camino}?a=/b/c`,
  "con #": (camino) => `${camino}#a`,
  "con # y barras": (camino) => `${camino}#/a/b?c`,
  "con ? y #": (camino) => `${camino}?a=b#/c`,
  "con el prefijo codificado": (camino) => `/${porCiento(camino.slice(1))}`,
  "con todos los segmentos codificados": (camino) =>
    camino
      .split("/")
      .map((s) => s && porCiento(s))
      .join("/"),
};

type Respuesta = { estado: number; cuerpo: string };
type Api = { app: FastifyInstance; rutas: RouteOptions[]; puerto: number };

let base: BaseDePrueba;
let verificar: Verificador;
let tokenDe: (usuario: Usuario) => Promise<string>;
let autorizacion: { authorization: string };
/** Una decisión de la línea degradada y una de otra línea. */
let deBelgrano: string;
let deUrquiza: string;
const abiertas: FastifyInstance[] = [];

/** La API escuchando en un puerto, con belgrano degradada. `antes`: ganchos de la raíz, previos a cargar los módulos. */
async function escuchar(antes: (app: FastifyInstance) => void = () => {}): Promise<Api> {
  const modoDegradado = crearModoDegradado({
    empresa: CONFIGURACION.concesion.empresa,
    evaluar: async () => [BELGRANO_DEGRADADA],
    db: base.dbApp,
    log: crearLog("silent"),
    reloj,
  });
  const app = crearApp({
    db: base.dbApp,
    verificar,
    modulos: componerModulos({ pool: base.poolApp, configuracion: CONFIGURACION }),
    modoDegradado,
  });
  abiertas.push(app);
  const rutas: RouteOptions[] = [];
  app.addHook("onRoute", (ruta) => void rutas.push(ruta));
  antes(app);
  await modoDegradado.iniciar();
  await app.listen({ port: 0, host: "127.0.0.1" });
  return { app, rutas, puerto: (app.server.address() as { port: number }).port };
}

/** El pedido tal cual, sin que ningún cliente reescriba la dirección. */
function pedir(
  { puerto }: Api,
  method: string,
  path: string,
  payload?: object,
  encabezados: { authorization: string } = autorizacion,
): Promise<Respuesta> {
  const headers = { ...encabezados, ...(payload ? { "content-type": "application/json" } : {}) };
  return new Promise((listo, fallar) => {
    pedirPorHttp({ port: puerto, host: "127.0.0.1", method, path, headers }, (respuesta) => {
      let cuerpo = "";
      respuesta.on("data", (parte) => {
        cuerpo += String(parte);
      });
      respuesta.on("end", () => listo({ estado: respuesta.statusCode ?? 0, cuerpo }));
    })
      .on("error", fallar)
      .end(payload && JSON.stringify(payload));
  });
}

/** Las filas de STC y tráfico, la auditoría y el outbox, con su versión: ni una nueva ni una reescrita. */
async function guardado(): Promise<Record<string, string[]>> {
  const { rows: tablas } = await base.pool.query<{ nombre: string }>(
    `select format('%I.%I', schemaname, tablename) as nombre from pg_tables
      where schemaname in ('stc', 'trafico', 'auditoria', 'eventos') order by 1`,
  );
  expect(tablas.map((t) => t.nombre)).toEqual(
    expect.arrayContaining([
      "auditoria.registro",
      "eventos.outbox",
      "trafico.comunicaciones_de_sistema",
      "trafico.decisiones_de_sistema",
    ]),
  );
  const filas: Record<string, string[]> = {};
  for (const { nombre } of tablas) {
    const { rows } = await base.pool.query<{ fila: string }>(
      `select t.xmin::text || ' ' || t::text as fila from ${nombre} t order by 1`,
    );
    filas[nombre] = rows.map((r) => r.fila);
  }
  return filas;
}

const versionDe = async (id: string) => {
  const { rows } = await base.pool.query<{ version: number }>(
    "select version from trafico.decisiones_de_sistema where id = $1",
    [id],
  );
  return rows[0]?.version as number;
};

const decision = (version: number) => ({ version, decision: "mantener_bcyl", decididaEl: "2025-12-01" });
const comunicacion = (version: number) => ({
  version,
  comunicadaEl: "2026-01-15",
  referencia: "NO-2026-1",
  constancia: { tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7\n%%EOF\n").toString("base64") },
});

function esStcNoHabilitado({ estado, cuerpo }: Respuesta, caso: string) {
  expect(estado, `${caso}: ${cuerpo}`).toBe(503);
  expect(JSON.parse(cuerpo), caso).toMatchObject({ status: 503, codigo: "stc-no-habilitado" });
  expect(JSON.parse(cuerpo).detail, caso).toContain("La línea belgrano no tiene un sistema conectado vigente");
}

beforeAll(async () => {
  base = await baseMigrada();
  const identidad = await identidadDePrueba();
  verificar = identidad.verificar;
  tokenDe = (usuario) => identidad.emisor.tokenDe(usuario);
  autorizacion = { authorization: `Bearer ${await tokenDe(USUARIOS_DE_EJEMPLO.concesionario)}` };

  const previa = crearApp({
    db: base.dbApp,
    verificar,
    modulos: componerModulos({ pool: base.poolApp, configuracion: CONFIGURACION }),
  });
  try {
    const alta = async (linea: string): Promise<string> => {
      const respuesta = await previa.inject({
        method: "POST",
        url: DECISIONES,
        headers: autorizacion,
        payload: { linea, firmaDelContrato: "2025-11-02", tomaDePosesion: "2026-03-01" },
      });
      expect(respuesta.statusCode, respuesta.body).toBe(201);
      return respuesta.json().id;
    };
    deBelgrano = await alta("belgrano");
    deUrquiza = await alta("urquiza");
  } finally {
    await previa.close();
  }
}, 60_000);

afterAll(async () => {
  for (const app of abiertas) await app.close();
  await base?.cerrar();
});

describe("el corte por línea no depende de cómo se escribe la dirección (T1-526; contrato 7.7.2)", () => {
  let api: Api;
  beforeAll(async () => {
    api = await escuchar();
  });

  it.each(Object.keys(FORMAS))(
    "REQ-STC-002 y REQ-TRA-002: con la línea degradada, dirección %s: 503 y nada escrito",
    async (forma) => {
      const escribir = FORMAS[forma] as (camino: string) => string;
      const recurso = `${DECISIONES}/${deBelgrano}`;
      const version = await versionDe(deBelgrano);
      const antes = await guardado();
      const pedidos: [string, string, object?][] = [
        ["GET", recurso],
        ["PATCH", recurso, decision(version)],
        ["POST", `${recurso}/comunicaciones`, comunicacion(version)],
        ["POST", DECISIONES, { linea: "belgrano", firmaDelContrato: "2025-11-02", tomaDePosesion: "2026-03-01" }],
      ];
      for (const [metodo, camino, cuerpo] of pedidos) {
        esStcNoHabilitado(await pedir(api, metodo, escribir(camino), cuerpo), `${metodo} ${camino}`);
      }
      expect(await guardado()).toEqual(antes);
    },
  );

  it.each(Object.keys(FORMAS))(
    "REQ-STC-002 y REQ-TRA-002: con otra línea, dirección %s: responde normal",
    async (forma) => {
      const escribir = FORMAS[forma] as (camino: string) => string;
      const recurso = `${DECISIONES}/${deUrquiza}`;
      expect((await pedir(api, "GET", escribir(recurso))).estado).toBe(200);
      const version = await versionDe(deUrquiza);
      const cambio = await pedir(api, "PATCH", escribir(recurso), {
        ...decision(version),
        fundamento: `Dirección ${forma}`,
      });
      expect(cambio.estado, cambio.cuerpo).toBe(200);
      expect(await versionDe(deUrquiza)).toBe(version + 1);
      // Contesta el caso de uso: la versión que se manda es la vieja. Así no hace falta el almacén de archivos.
      const vieja = await pedir(api, "POST", escribir(`${recurso}/comunicaciones`), comunicacion(version));
      expect(vieja.estado, vieja.cuerpo).toBe(409);
    },
  );

  it("REQ-STC-002: pasar un recurso de otra línea a la degradada responde 503 también con la dirección absoluta", async () => {
    const antes = await guardado();
    const cambio = { version: await versionDe(deUrquiza), linea: "belgrano" };
    for (const [forma, escribir] of Object.entries(FORMAS)) {
      esStcNoHabilitado(await pedir(api, "PATCH", escribir(`${DECISIONES}/${deUrquiza}`), cambio), forma);
    }
    expect(await guardado()).toEqual(antes);
  });

  it("REQ-STC-002: un id que no existe o fuera del alcance lo contesta la ruta, sin la configuración del STC, en cualquier forma", async () => {
    const antes = await guardado();
    const operador = { authorization: `Bearer ${await tokenDe(USUARIOS_DE_EJEMPLO.operador)}` };
    for (const [forma, escribir] of Object.entries(FORMAS)) {
      const inexistente = await pedir(api, "PATCH", escribir(`${DECISIONES}/${randomUUID()}`), decision(1));
      expect(inexistente.estado, `${forma}: ${inexistente.cuerpo}`).toBe(404);
      const ajeno = await pedir(api, "PATCH", escribir(`${DECISIONES}/${deBelgrano}`), decision(1), operador);
      expect([403, 404], `${forma}: ${ajeno.cuerpo}`).toContain(ajeno.estado);
      for (const { cuerpo } of [inexistente, ajeno]) expect(cuerpo).not.toContain("sistema conectado");
    }
    expect(await guardado()).toEqual(antes);
  });

  it("REQ-STC-002: el parámetro se vuelve a codificar: un id con «#», «?» o «/» no se lee como otro recurso", async () => {
    // Sin codificar, la lectura previa encontraría la decisión de belgrano y respondería 503 por un id que no existe.
    for (const resto of ["%23z", "%3Fz", "%2F..%2F"]) {
      const cola = resto.endsWith("%2F") ? deBelgrano : "";
      const respuesta = await pedir(api, "PATCH", `${DECISIONES}/${deBelgrano}${resto}${cola}`, decision(1));
      expect(respuesta.estado, `${resto}: ${respuesta.cuerpo}`).toBe(404);
    }
  });
});

describe("la lectura previa que no puede decir de qué línea es el recurso (T1-526; contrato 7.7.2)", () => {
  // Lo que responde la lectura previa, sin tocar la escritura: la base que falla justo ahí, o el token que vence
  // mientras llega el cuerpo.
  let respuestaDeLaLectura: number;
  let api: Api;
  beforeAll(async () => {
    api = await escuchar((app) =>
      app.addHook("onRequest", async (request, reply) => {
        // Un texto: un objeto pasaría por el esquema de la respuesta, y si no lo cumple el estado sería siempre 500.
        if (request.method === "GET") return reply.code(respuestaDeLaLectura).type("text/plain").send("falla secreta");
      }),
    );
  });

  it.each([500, 502, 503, 504, 401, 429, 400, 204])(
    "REQ-STC-002: si la lectura previa responde %i, la escritura no pasa: 503 y nada escrito",
    async (estado) => {
      respuestaDeLaLectura = estado;
      expect((await pedir(api, "GET", `${DECISIONES}/${deBelgrano}`)).estado).toBe(estado);
      const version = await versionDe(deBelgrano);
      const antes = await guardado();
      for (const escribir of Object.values(FORMAS)) {
        for (const [metodo, camino, cuerpo] of [
          ["PATCH", `${DECISIONES}/${deBelgrano}`, decision(version)],
          ["POST", `${DECISIONES}/${deBelgrano}/comunicaciones`, comunicacion(version)],
        ] as const) {
          const respuesta = await pedir(api, metodo, escribir(camino), cuerpo);
          expect(respuesta.estado, respuesta.cuerpo).toBe(503);
          expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ status: 503, codigo: "linea-no-comprobada" });
          // No dice nada de la configuración del STC ni de lo que falló (contrato 7.2.10.2).
          expect(respuesta.cuerpo).not.toMatch(/belgrano|secreta/);
        }
      }
      expect(await guardado()).toEqual(antes);
    },
  );

  it.each([403, 404])("REQ-STC-002: si la lectura previa responde %i, contesta la ruta", async (estado) => {
    respuestaDeLaLectura = estado;
    // Una versión vieja: 409 del caso de uso, sin escribir.
    const vieja = await pedir(api, "PATCH", `${DECISIONES}/${deUrquiza}`, decision((await versionDe(deUrquiza)) + 7));
    expect(vieja.estado, vieja.cuerpo).toBe(409);
  });
});

describe("todas las rutas de operación de STC y tráfico con parámetros (T1-526; contrato 7.7.2)", () => {
  const bajo = (prefijo: string, url: string) => url === prefijo || url.startsWith(`${prefijo}/`);
  // Escrito acá y no tomado de modoDegradado.ts: si alguien saca un prefijo de ahí, este recorrido tiene que fallar.
  const deOperacion = ({ url }: RouteOptions) =>
    (bajo("/stc", url) || bajo("/trafico", url)) && !bajo("/stc/sistemas-conectados", url);
  const conParametros = ({ url }: RouteOptions) => /[:*]/.test(url);
  /**
   * Un recurso de la línea degradada por cada colección. Una ruta nueva de una colección que ya está queda cubierta
   * sola; una colección nueva hace fallar el test hasta sumar acá uno de sus recursos.
   */
  const recursos = (): Record<string, string> => ({ [`${DECISIONES}/:id`]: `${DECISIONES}/${deBelgrano}` });

  /** El camino de la ruta con el recurso degradado; los demás parámetros, uno cualquiera. */
  function caminoDe({ method, url }: RouteOptions): string {
    const [plantilla, camino] = Object.entries(recursos()).find(([p]) => bajo(p, url)) ?? [];
    if (!plantilla || !camino) {
      throw new Error(
        `${method} ${url}: ruta de operación nueva. Sumá a \`recursos\` uno de la línea degradada (ADR 0019)`,
      );
    }
    return camino + url.slice(plantilla.length).replace(/:[^/]+|\*/g, randomUUID());
  }

  it("REQ-STC-002 y REQ-TRA-002: cada una responde 503 con la línea degradada, en cualquier forma, sin escribir nada", async () => {
    // Sin validar la forma: el corte va después, y así cada ruta llega a él sin que este test conozca su cuerpo.
    const api = await escuchar((app) => app.setValidatorCompiler(() => () => true));
    const rutas = api.rutas.filter((ruta) => deOperacion(ruta) && conParametros(ruta));
    const nombres = rutas.map(({ method, url }) => `${method} ${url}`);
    expect(nombres).toEqual(
      expect.arrayContaining([
        `GET ${DECISIONES}/:id`,
        `PATCH ${DECISIONES}/:id`,
        `POST ${DECISIONES}/:id/comunicaciones`,
      ]),
    );

    const antes = await guardado();
    const distintas: string[] = [];
    for (const ruta of rutas) {
      const camino = caminoDe(ruta);
      for (const metodo of [ruta.method].flat()) {
        for (const [forma, escribir] of Object.entries(FORMAS)) {
          const cuerpo = metodo === "GET" || metodo === "HEAD" ? undefined : {};
          const respuesta = await pedir(api, metodo, escribir(camino), cuerpo);
          // Un HEAD no trae cuerpo: alcanza con el estado.
          const codigo = metodo === "HEAD" ? "stc-no-habilitado" : JSON.parse(respuesta.cuerpo).codigo;
          if (respuesta.estado !== 503 || codigo !== "stc-no-habilitado") {
            distintas.push(`${metodo} ${ruta.url}, ${forma}: ${respuesta.estado} ${codigo}`);
          }
        }
      }
    }
    expect(distintas).toEqual([]);
    expect(await guardado()).toEqual(antes);
  });

  it("REQ-STC-002: lo único que queda fuera del corte es la configuración del sistema conectado (ADR 0019 §1)", () => {
    expect(PREFIJOS_DE_CONFIGURACION).toEqual(["/stc/sistemas-conectados"]);
  });
});
