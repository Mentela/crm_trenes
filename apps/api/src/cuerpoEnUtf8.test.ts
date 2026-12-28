// El cuerpo y la consulta que no son UTF-8 válido (T1-523; REQ-PLA-003), con una ruta de prueba: qué se rechaza, con qué
// respuesta, en qué orden, y que el lector de JSON de Fastify conserva sus controles. El recorrido de todas las rutas de
// los módulos está en textosNoAdmitidos.test.ts.
import { request as pedirPorHttp } from "node:http";
import { Writable } from "node:stream";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { crearLog } from "./log.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";
import { crearContadorEnCurso } from "./topesAntesDeParsear.ts";

const SECRETO = "Rosa";
const { concesionario, cnrt } = USUARIOS_DE_EJEMPLO;
const escribir = { permiso: { accion: "escribir", recurso: "prueba.nota" } } as const;
const leer = { permiso: { accion: "leer", recurso: "prueba.nota" } } as const;
const objeto = (campo: string) =>
  ({ type: "object", additionalProperties: false, properties: { [campo]: { type: "string" } } }) as const;
const LIMITE_GRANDE = 2 * 1024 * 1024;

const bytes = (latin1: string) => Buffer.from(latin1, "latin1");
const INVALIDOS: [string, Buffer][] = [
  ["en Latin-1", bytes(`{"texto":"${SECRETO} Raz\xf3n"}`)],
  ["con una secuencia cortada al final del texto", bytes(`{"texto":"${SECRETO} Raz\xc3"}`)],
  ["con una secuencia cortada al final del cuerpo", bytes(`{"texto":"${SECRETO} Raz\xc3`)],
  ["con una secuencia inválida en el medio", bytes(`{"texto":"${SECRETO} \xc3\xb3 \xff\xfe \xc3\xb3"}`)],
  ["con un surrogate escrito en bytes", bytes(`{"texto":"${SECRETO} \xed\xa0\x80"}`)],
  ["con una forma más larga que la debida", bytes(`{"texto":"${SECRETO} \xc0\xaf"}`)],
  ["en UTF-16 con BOM", Buffer.from(`\ufeff{"texto":"${SECRETO} Razón"}`, "utf16le")],
];

let base: BaseDePrueba;
let app: FastifyInstance;
let log = "";
/** Los errores tal como los da el lector, antes de que la API los ponga en su forma. */
let codigos: (string | undefined)[] = [];
let recibidos: unknown[] = [];
let consultas: unknown[] = [];
const enCurso = crearContadorEnCurso({ maximo: 1 });
let autorizacion: { authorization: string };
let soloLectura: { authorization: string };

const notas: FastifyPluginAsync = async (modulo) => {
  const guardar = async (pedido: { body: unknown }) => {
    recibidos.push(pedido.body);
    return { ok: true };
  };
  modulo.post("/notas", { config: escribir, schema: { body: objeto("texto") } }, guardar);
  modulo.post("/grandes", { config: escribir, bodyLimit: LIMITE_GRANDE, schema: { body: objeto("texto") } }, guardar);
  modulo.post("/sin-cuerpo", { config: escribir }, guardar);
  const consultar = async (pedido: { query: unknown }) => {
    consultas.push(pedido.query);
    return {};
  };
  modulo.get("/busqueda", { config: leer, schema: { querystring: objeto("texto") } }, consultar);
  modulo.get("/sin-consulta", { config: leer }, async () => ({}));
};

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const { emisor, verificar } = await identidadDePrueba();
  autorizacion = { authorization: `Bearer ${await emisor.tokenDe(concesionario, { expiraEn: "1h" })}` };
  soloLectura = { authorization: `Bearer ${await emisor.tokenDe(cnrt, { expiraEn: "1h" })}` };
  const destino = new Writable({
    write(parte, _codificacion, listo) {
      log += String(parte);
      listo();
    },
  });
  app = crearApp({
    db: base.db,
    verificar,
    modulos: [notas],
    log: crearLog("trace", destino),
    topeDeCuerposGrandes: { enCurso },
  });
  app.addHook("onError", async (_pedido, _respuesta, error) => void codigos.push(error.code));
  await app.listen({ port: 0, host: "127.0.0.1" });
});
beforeEach(() => {
  log = "";
  codigos = [];
  recibidos = [];
  consultas = [];
});
afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

const mandar = (payload: Buffer | string, tipo = "application/json", url = "/notas", headers = autorizacion) =>
  app.inject({ method: "POST", url, payload, headers: { ...headers, "content-type": tipo } });

/** El mismo pedido por la red, en esas partes y sin `Content-Length`. */
function mandarPorPartes(url: string, partes: Buffer[]): Promise<number | undefined> {
  const { port } = app.server.address() as { port: number };
  return new Promise((listo, fallar) => {
    const pedido = pedirPorHttp(
      {
        port,
        host: "127.0.0.1",
        path: url,
        method: "POST",
        headers: { ...autorizacion, "content-type": "application/json" },
      },
      (respuesta) => {
        respuesta.resume();
        respuesta.on("end", () => listo(respuesta.statusCode));
      },
    );
    pedido.on("error", fallar);
    const escribirDesde = (i: number) => {
      const parte = partes[i];
      if (parte) pedido.write(parte, () => setImmediate(escribirDesde, i + 1));
      else pedido.end();
    };
    escribirDesde(0);
  });
}

describe("un cuerpo que no es UTF-8 válido", () => {
  it.each(INVALIDOS)(
    "REQ-PLA-003: %s responde 400, sin llegar al manejador ni repetir lo recibido",
    async (_, cuerpo) => {
      for (const url of ["/notas", "/grandes", "/sin-cuerpo"]) {
        const respuesta = await mandar(cuerpo, "application/json", url);
        expect(respuesta.statusCode, respuesta.body).toBe(400);
        expect(respuesta.headers["content-type"]).toContain("application/problem+json");
        expect(respuesta.json()).toMatchObject({
          codigo: "cuerpo-no-utf-8",
          title: "El cuerpo no está en UTF-8",
          detail: expect.stringContaining("no se guardó nada"),
          instance: url,
        });
        expect(respuesta.body).not.toContain(SECRETO);
      }
      expect(recibidos).toEqual([]);
      expect(enCurso.claves()).toBe(0);
      expect(log).toContain("cuerpo-no-utf-8");
      for (const texto of [SECRETO, "Raz", "\ufffd"]) expect(log).not.toContain(texto);
    },
  );

  it("REQ-PLA-003: también si llega por partes, y una letra partida entre dos partes se acepta", async () => {
    const [, latin1] = INVALIDOS[0] as [string, Buffer];
    const bien = Buffer.from('{"texto":"Razón 🚂"}');
    const corte = bien.indexOf(0xc3) + 1;
    for (const url of ["/notas", "/grandes"]) {
      expect(await mandarPorPartes(url, [latin1.subarray(0, 12), latin1.subarray(12)])).toBe(400);
      expect(recibidos).toEqual([]);
      expect(await mandarPorPartes(url, [bien.subarray(0, corte), bien.subarray(corte)])).toBe(200);
      expect(recibidos.splice(0)).toEqual([{ texto: "Razón 🚂" }]);
    }
  });

  it("REQ-PLA-003: el carácter U+FFFD bien escrito se acepta, en bytes o como escape, y el BOM de UTF-8 no cambia nada", async () => {
    for (const cuerpo of ['{"texto":"a\ufffdñ"}', '{"texto":"a\\ufffdñ"}', '\ufeff{"texto":"a\ufffdñ"}']) {
      expect((await mandar(cuerpo)).statusCode).toBe(200);
    }
    expect(recibidos).toEqual([{ texto: "a\ufffdñ" }, { texto: "a\ufffdñ" }, { texto: "a\ufffdñ" }]);
  });

  it("REQ-PLA-003: va en el lugar del JSON mal escrito: después del 401, el 403, el 413 y el 429", async () => {
    for (const [, cuerpo] of [...INVALIDOS, ["mal escrito", Buffer.from("{no es json")] as const]) {
      expect((await mandar(cuerpo, "application/json", "/notas", {} as typeof autorizacion)).statusCode).toBe(401);
      expect((await mandar(cuerpo, "application/json", "/notas", soloLectura)).statusCode).toBe(403);
      const lugar = enCurso.tomar(concesionario.id);
      expect((await mandar(cuerpo, "application/json", "/grandes")).statusCode).toBe(429);
      lugar?.liberar();
      const pasado = Buffer.concat([cuerpo, Buffer.alloc(LIMITE_GRANDE, 0xf3)]);
      for (const url of ["/notas", "/grandes"]) {
        expect((await mandar(pasado, "application/json", url)).statusCode).toBe(413);
      }
    }
    expect(recibidos).toEqual([]);
  });
});

describe("un cuerpo que declara otra codificación", () => {
  it.each([
    "charset=iso-8859-1",
    "charset=ISO-8859-1",
    'charset="windows-1252"',
    "charset=utf-16",
    "charset=utf-16le",
    "charset=us-ascii",
    "charset = latin1",
    "charset=",
    "charset=utf-8; charset=iso-8859-1",
    "charset=iso-8859-1; charset=utf-8",
    "version=1; charset=iso-8859-1",
  ])("REQ-PLA-003: %s responde 415, aunque los bytes sean UTF-8 válido", async (parametro) => {
    for (const cuerpo of [bytes(`{"texto":"${SECRETO} Raz\xf3n"}`), Buffer.from(`{"texto":"${SECRETO} Razon"}`)]) {
      const respuesta = await mandar(cuerpo, `application/json; ${parametro}`);
      expect(respuesta.statusCode, respuesta.body).toBe(415);
      expect(respuesta.json()).toMatchObject({ codigo: "http-415", detail: expect.stringContaining("UTF-8") });
      expect(respuesta.body).not.toContain(SECRETO);
    }
    expect(recibidos).toEqual([]);
    expect(log).not.toContain(SECRETO);
  });

  it.each(["charset=utf-8", "charset=UTF-8", 'charset="utf-8"', "charset=utf8", "version=1"])(
    "REQ-PLA-003: %s se lee como UTF-8",
    async (parametro) => {
      expect((await mandar('{"texto":"Razón"}', `application/json;${parametro}`)).statusCode).toBe(200);
      expect(recibidos).toEqual([{ texto: "Razón" }]);
      const [, latin1] = INVALIDOS[0] as [string, Buffer];
      expect((await mandar(latin1, `application/json; ${parametro}`)).json().codigo).toBe("cuerpo-no-utf-8");
    },
  );
});

describe("los controles del lector de JSON de Fastify", () => {
  /** Los códigos de un Fastify sin nada nuestro, para el mismo pedido. */
  async function deFastify(payload: Buffer | string, headers: Record<string, string>) {
    const crudo = Fastify();
    const suyos: (string | undefined)[] = [];
    crudo.addHook("onError", async (_pedido, _respuesta, error) => void suyos.push(error.code));
    crudo.post("/notas", async () => ({}));
    const respuesta = await crudo.inject({ method: "POST", url: "/notas", payload, headers });
    await crudo.close();
    return { estado: respuesta.statusCode, codigos: suyos };
  }

  it.each<[string, string, Record<string, string>, number, string]>([
    ["un cuerpo vacío", "", {}, 400, "FST_ERR_CTP_EMPTY_JSON_BODY"],
    ["un JSON mal escrito", "{no es json", {}, 400, "FST_ERR_CTP_INVALID_JSON_BODY"],
    ["`__proto__`", '{"__proto__":{"x":1}}', {}, 400, "FST_ERR_CTP_INVALID_JSON_BODY"],
    ["`__proto__` escapado", '{"\\u005f_proto__":{"x":1}}', {}, 400, "FST_ERR_CTP_INVALID_JSON_BODY"],
    [
      "`constructor.prototype`",
      '{"a":{"constructor":{"prototype":{"x":1}}}}',
      {},
      400,
      "FST_ERR_CTP_INVALID_JSON_BODY",
    ],
    // Los ceros de un UTF-16 sin BOM son UTF-8 válido, pero no JSON.
    ["UTF-16 sin BOM y sin acentos", [...'{"a":"b"}'].join("\0"), {}, 400, "FST_ERR_CTP_INVALID_JSON_BODY"],
    ["un cuerpo que pasa el límite", `"${"a".repeat(1024 * 1024)}"`, {}, 413, "FST_ERR_CTP_BODY_TOO_LARGE"],
    [
      "un Content-Length de menos",
      '{"texto":"a"}',
      { "content-length": "5" },
      400,
      "FST_ERR_CTP_INVALID_CONTENT_LENGTH",
    ],
    [
      "un Content-Length de más",
      '{"texto":"a"}',
      { "content-length": "50" },
      400,
      "FST_ERR_CTP_INVALID_CONTENT_LENGTH",
    ],
    ["otro tipo de contenido", "<a/>", { "content-type": "application/xml" }, 415, "FST_ERR_CTP_INVALID_MEDIA_TYPE"],
  ])("REQ-PLA-001: %s da el mismo error que en Fastify", async (_, cuerpo, extra, estado, codigo) => {
    const headers = { "content-type": "application/json", ...extra };
    expect(await deFastify(cuerpo, headers)).toEqual({ estado, codigos: [codigo] });
    const respuesta = await app.inject({
      method: "POST",
      url: "/notas",
      payload: cuerpo,
      headers: { ...autorizacion, ...headers },
    });
    expect({ estado: respuesta.statusCode, codigos }).toEqual({ estado, codigos: [codigo] });
    expect(respuesta.json().codigo).toBe(`http-${estado}`);
    expect(recibidos).toEqual([]);
  });

  it("REQ-PLA-003: un módulo no puede poner otro lector de JSON encima", async () => {
    const otra = crearApp({
      db: base.db,
      verificar: async () => concesionario,
      modulos: [
        async (modulo) => {
          modulo.addContentTypeParser("application/json", { parseAs: "string" }, (_p, cuerpo, listo) =>
            listo(null, cuerpo),
          );
        },
      ],
    });
    await expect(otra.ready()).rejects.toThrow(/already present/);
    await otra.close().catch(() => {});
  });
});

describe("una consulta que no es UTF-8 válido", () => {
  it.each([
    ["en Latin-1", "%F3"],
    ["con una secuencia cortada", "%C3"],
    ["con una secuencia inválida", "%C3%B3%FF%C3%B3"],
    ["con un surrogate", "%ED%A0%80"],
    ["con un % suelto", "%C3%B3%"],
  ])("REQ-PLA-003: %s responde 400 si la ruta usa la consulta, sin repetirla", async (_, mal) => {
    for (const consulta of [`texto=${SECRETO}${mal}`, `${SECRETO}${mal}=a`]) {
      const respuesta = await app.inject({ url: `/busqueda?${consulta}`, headers: autorizacion });
      expect(respuesta.statusCode, respuesta.body).toBe(400);
      expect(respuesta.json()).toMatchObject({ codigo: "consulta-no-utf-8", instance: "/busqueda" });
      expect(respuesta.body).not.toContain(SECRETO);
      expect((await app.inject({ url: `/busqueda?${consulta}` })).statusCode).toBe(401);
      // La que no la declara no la lee: sigue igual.
      expect((await app.inject({ url: `/sin-consulta?${consulta}`, headers: autorizacion })).statusCode).toBe(200);
    }
    expect(consultas).toEqual([]);
    expect(log).not.toContain(SECRETO);
  });

  it("REQ-PLA-003: también si la dirección la separa con «#», como la corta el enrutador", async () => {
    // Por la red: `app.inject` no manda el «#».
    const { port } = app.server.address() as { port: number };
    const consultarPorLaRed = (path: string) =>
      new Promise<{ estado: number | undefined; cuerpo: string }>((listo, fallar) => {
        pedirPorHttp({ port, host: "127.0.0.1", path, headers: autorizacion }, (respuesta) => {
          let cuerpo = "";
          respuesta.on("data", (parte) => {
            cuerpo += String(parte);
          });
          respuesta.on("end", () => listo({ estado: respuesta.statusCode, cuerpo }));
        })
          .on("error", fallar)
          .end();
      });
    for (const consulta of [`#texto=${SECRETO}%F3`, `#texto=${SECRETO}%F3?a=b`, `?a=b#texto=${SECRETO}%F3`]) {
      const { estado, cuerpo } = await consultarPorLaRed(`/busqueda${consulta}`);
      expect(estado, consulta).toBe(400);
      expect(cuerpo).toContain("consulta-no-utf-8");
      expect(cuerpo).not.toContain(SECRETO);
    }
    expect(consultas).toEqual([]);
    expect((await consultarPorLaRed("/busqueda#texto=Raz%C3%B3n")).estado).toBe(200);
    expect(consultas).toEqual([{ texto: "Razón" }]);
    // Tampoco la repite la respuesta de una ruta que no existe, ni queda en el log.
    const { estado, cuerpo } = await consultarPorLaRed(`/no-existe#texto=${SECRETO}`);
    expect(estado).toBe(404);
    expect(JSON.parse(cuerpo)).toMatchObject({ instance: "/no-existe" });
    expect(log).toContain("/no-existe");
    expect(log).not.toContain(SECRETO);
  });

  it("REQ-PLA-003: una consulta bien escrita se lee como antes, también con U+FFFD", async () => {
    for (const consulta of ["texto=Raz%C3%B3n+%EF%BF%BD%25", "", "texto="]) {
      expect((await app.inject({ url: `/busqueda?${consulta}`, headers: autorizacion })).statusCode).toBe(200);
    }
    expect(consultas).toEqual([{ texto: "Razón \ufffd%" }, {}, { texto: "" }]);
  });

  it("REQ-PLA-003: en el camino, esos bytes responden 400 y no llegan a ninguna ruta", async () => {
    for (const mal of ["%F3", "%C3", "%FF"]) {
      expect((await app.inject({ url: `/busqueda${mal}`, headers: autorizacion })).statusCode).toBe(400);
    }
  });
});
