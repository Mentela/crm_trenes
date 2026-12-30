// Una respuesta que falla al enviarse (T1-593; REQ-PLA-003; Ley 25.326, arts. 4 y 9; RFC 9457): el usuario recibe
// siempre el mismo problem+json, sin el mensaje del error, y con su `traceId` se encuentra la falla en el log. Las
// consultas que fallan son de PostgreSQL de verdad, con la credencial de la aplicación (crm_app), y citan a una persona
// inventada.
import { connect } from "node:net";
import { Readable } from "node:stream";
import { crearDb, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import type { FastifyInstance, FastifyPluginAsync, FastifyReply } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { crearApp, type OpcionesApp } from "./app.ts";
import { crearLog } from "./log.ts";
import type { ModoDegradado } from "./modoDegradado.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";
import { UMBRAL_DE_CUERPO_GRANDE } from "./topeDeCuerposGrandes.ts";
import { crearContadorEnCurso } from "./topesAntesDeParsear.ts";

const NOMBRE = "Juana Inventada";
const publica = { config: { permiso: "publico" as const } };
const FALLO_EL_ENVIO = "la respuesta de error no se pudo enviar";
const CONCESIONARIO = USUARIOS_DE_EJEMPLO.concesionario;

type Linea = Record<string, unknown> & { msg?: string; falla?: Record<string, unknown> };

let base: BaseDePrueba<object>;
let db: Kysely<object>;
let app: FastifyInstance | undefined;
let escrito = "";

beforeAll(async () => {
  base = await crearBaseDePrueba<object>();
  db = crearDb<object>(base.poolApp);
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  escrito = "";
});
afterAll(() => base?.cerrar());

const lineas = (): Linea[] =>
  escrito
    .split("\n")
    .filter(Boolean)
    .map((linea) => JSON.parse(linea));
const lineasDe = (msg: string) => lineas().filter((l) => l.msg === msg);

/** 22P02: PostgreSQL repite en el mensaje el texto que no pudo leer. */
const falla = async (): Promise<never> => {
  await sql`select ${NOMBRE}::text::int`.execute(db);
  throw new Error("la consulta tenía que fallar");
};

/** Un gancho `onSend` que falla las primeras `veces`. */
const queFalla = (veces: number, fallar: () => Promise<never> = falla) => {
  let llamadas = 0;
  return async () => {
    llamadas += 1;
    if (llamadas <= veces) await fallar();
  };
};
const SIEMPRE = Number.POSITIVE_INFINITY;

async function crear(rutas: (app: FastifyInstance) => void, opciones: Partial<OpcionesApp> = {}) {
  const { emisor, verificar } = await identidadDePrueba({ empresaConcesionaria: CONCESIONARIO.empresa });
  const modulo: FastifyPluginAsync = async (instancia) => rutas(instancia);
  const log = crearLog("trace", {
    write: (texto: string) => {
      escrito += texto;
    },
  });
  app = crearApp({ db, verificar, log, modulos: [modulo], ...opciones });
  return { app, autorizacion: `Bearer ${await emisor.tokenDe(CONCESIONARIO)}` };
}

type Respuesta = { estado: number; texto?: string; encabezados: Record<string, unknown>; cuerpo: string };

/** La respuesta fija y nada más; el nombre, en ningún lado. Devuelve su `traceId`. */
function esLaFija({ estado, encabezados, cuerpo }: Respuesta): string {
  const traceId = String(encabezados["x-trace-id"]);
  expect(cuerpo).not.toContain("Inventada");
  expect(estado).toBe(500);
  expect(encabezados["content-type"]).toBe("application/problem+json; charset=utf-8");
  expect(JSON.parse(cuerpo)).toEqual({
    type: "https://crm-ferroviario.ar/problemas/error-interno",
    title: "Error interno",
    status: 500,
    detail: "Ocurrió un error inesperado. Ya quedó registrado.",
    codigo: "error-interno",
    traceId,
  });
  expect(encabezados["content-length"]).toBe(String(Buffer.byteLength(cuerpo)));
  expect(JSON.stringify(encabezados)).not.toContain("Inventada");
  return traceId;
}

async function pedir(instancia: FastifyInstance, url: string): Promise<Respuesta> {
  const r = await instancia.inject({ url });
  return { estado: r.statusCode, texto: r.statusMessage, encabezados: r.headers, cuerpo: r.body };
}

/** Manda el texto por un socket y junta lo que llega hasta que `listo` o se cierra. */
async function porSocket(instancia: FastifyInstance, texto: string, listo: (recibido: string) => boolean) {
  await instancia.listen({ port: 0, host: "127.0.0.1" });
  const direccion = instancia.server.address();
  if (direccion === null || typeof direccion === "string") throw new Error("sin puerto");
  const socket = connect(direccion.port, "127.0.0.1");
  let recibido = "";
  try {
    await new Promise<void>((resolver, rechazar) => {
      socket.on("data", (parte) => {
        recibido += parte.toString("utf8");
        if (listo(recibido)) resolver();
      });
      socket.on("close", () => resolver());
      socket.on("error", rechazar);
      socket.write(texto);
    });
  } finally {
    socket.destroy();
  }
  return recibido;
}

describe("un gancho que falla al enviar la respuesta y también la de error", () => {
  it.each([
    ["un error de PostgreSQL", falla, { clase: "DatabaseError", codigo: "22P02" }],
    ["un texto", () => Promise.reject(NOMBRE), {}],
    ["un objeto que no es un Error", () => Promise.reject({ message: NOMBRE, detail: NOMBRE }), {}],
    [
      "un error con su propio estado y encabezados",
      () =>
        Promise.reject(Object.assign(new Error(NOMBRE), { statusCode: 404, headers: { "x-persona": "J. Inventada" } })),
      { clase: "Error" },
    ],
    [
      "un error con los encabezados en null",
      () => Promise.reject(Object.assign(new Error(NOMBRE), { headers: null })),
      { clase: "Error" },
    ],
  ])(
    "REQ-PLA-003: %s que cita a una persona: sale la respuesta fija y con su traceId se encuentra la falla",
    async (_, fallar, queda) => {
      const { app: instancia } = await crear((a) => {
        for (const veces of [2, 3, SIEMPRE]) {
          a.get(`/personas-${veces}/:id`, { ...publica, onSend: queFalla(veces, fallar) }, async () => ({ hola: 1 }));
        }
      });
      for (const veces of [2, 3, SIEMPRE]) {
        escrito = "";
        const traceId = esLaFija(await pedir(instancia, `/personas-${veces}/7?nombre=x`));

        expect(escrito).not.toContain("Inventada");
        const [linea, ...otras] = lineasDe(FALLO_EL_ENVIO);
        expect(otras).toEqual([]);
        expect(linea).toMatchObject({ level: 50, traceId, ruta: `/personas-${veces}/:id`, falla: queda });
        expect(linea).not.toHaveProperty("err");
        expect(lineasDe("request completed")).toMatchObject([{ traceId, res: { statusCode: 500 } }]);
      }
    },
  );

  it("REQ-PLA-003: el log dice en qué línea falló el gancho, que no vuelve a correr con la respuesta fija", async () => {
    let veces = 0;
    const onSend = async () => {
      veces += 1;
      await falla();
    };
    const { app: instancia } = await crear((a) => a.get("/x", { ...publica, onSend }, async () => 1));
    esLaFija(await pedir(instancia, "/x"));
    expect(JSON.stringify(lineasDe(FALLO_EL_ENVIO)[0]?.falla?.pila)).toContain("respuestaQueFalla.test.ts:");
    expect(veces).toBe(2);
  });

  it("REQ-PLA-003: también si lo que no se pudo enviar era un rechazo, y en un 404 sin ruta", async () => {
    const { app: instancia } = await crear((a) =>
      a.get("/rechazo", { ...publica, onSend: queFalla(SIEMPRE) }, async () => {
        throw new ErrorDeDominio({ codigo: "plazo-vencido", titulo: "El plazo venció", estado: 409 });
      }),
    );
    instancia.addHook("onSend", async (request) => {
      if (request.is404) await falla();
    });
    esLaFija(await pedir(instancia, "/rechazo"));
    esLaFija(await pedir(instancia, "/no-existe"));
    expect(escrito).not.toContain("Inventada");
    expect(lineasDe(FALLO_EL_ENVIO)).toHaveLength(2);
  });

  it("REQ-PLA-003: si falla una sola vez, la respuesta es la de cualquier error no controlado", async () => {
    const { app: instancia } = await crear((a) => a.get("/x", { ...publica, onSend: queFalla(1) }, async () => 1));
    const { estado, cuerpo } = await pedir(instancia, "/x");
    expect(estado).toBe(500);
    expect(JSON.parse(cuerpo)).toMatchObject({ codigo: "error-interno", instance: "/x" });
    expect(lineasDe(FALLO_EL_ENVIO)).toEqual([]);
  });
});

describe("un error que llega después de la respuesta fija", () => {
  const OTRO_ERROR = "otro error después de responder";

  // El número es cuántos errores llegan tarde: se los espera a todos antes de mirar qué quedó sin atender. El gancho corre
  // con la respuesta y otra vez con la de error, y solo los dos primeros avisos no son tardíos.
  it.each<[string, number, (a: FastifyInstance) => void]>([
    [
      "la ruta responde y además termina, y falla el gancho de las dos respuestas",
      1,
      (a) =>
        a.get("/dos", { ...publica, onSend: queFalla(SIEMPRE) }, async (_, reply) => {
          reply.code(200).send({ hola: 1 });
        }),
    ],
    [
      "un gancho avisa dos veces que falló",
      2,
      (a) =>
        a.get(
          "/dos",
          {
            ...publica,
            onSend: (_request, _reply, _cuerpo, listo) => {
              listo(new Error(NOMBRE));
              setTimeout(() => listo(new Error(NOMBRE)), 30);
            },
          },
          async () => ({ hola: 1 }),
        ),
    ],
    [
      "lo mismo, muchas veces y con lo que no salió sin cuerpo",
      6,
      (a) =>
        a.get(
          "/dos",
          {
            ...publica,
            onError: async () => {},
            onSend: (_request, _reply, _cuerpo, listo) => {
              for (const ms of [0, 10, 20, 30]) setTimeout(() => listo(new Error(NOMBRE)), ms);
            },
          },
          async (_, reply) => reply.code(204).send(),
        ),
    ],
  ])(
    "REQ-PLA-003: si %s, sale una sola respuesta, no queda nada sin atender y la API sigue",
    async (_, tardios, ruta) => {
      const sinAtender: unknown[] = [];
      const anotar = (error: unknown) => sinAtender.push(error);
      process.on("uncaughtException", anotar);
      process.on("unhandledRejection", anotar);
      try {
        const { app: instancia } = await crear((a) => {
          ruta(a);
          a.get("/bien", publica, async () => "todo bien");
        });
        const url = await instancia.listen({ port: 0, host: "127.0.0.1" });
        const r = await fetch(`${url}/dos`);
        esLaFija({ estado: r.status, encabezados: Object.fromEntries(r.headers), cuerpo: await r.text() });
        await vi.waitFor(() => expect(lineasDe(OTRO_ERROR)).toHaveLength(tardios), 5000);
        expect(sinAtender).toEqual([]);
        expect(await (await fetch(`${url}/bien`)).text()).toBe("todo bien");
        expect(lineasDe(FALLO_EL_ENVIO)).toHaveLength(1);
        // Lo que llega después queda en el log con su resumen.
        for (const linea of lineasDe(OTRO_ERROR)) expect(linea).toMatchObject({ level: 50, ruta: "/dos" });
        expect(lineasDe("error sin descripción")).toEqual([]);
        expect(escrito).not.toContain("Inventada");
      } finally {
        process.off("uncaughtException", anotar);
        process.off("unhandledRejection", anotar);
      }
    },
  );

  it.each([
    ["con la fija", 200],
    ["cortando la conexión", 204],
  ])(
    "REQ-PLA-003: después de terminar %s, otro envío no sale ni pasa por los ganchos, y el log lo avisa",
    async (_, estado) => {
      let ganchos = 0;
      let respuesta: FastifyReply | undefined;
      const { app: instancia } = await crear((a) =>
        a.get(
          "/tarde",
          {
            ...publica,
            onSend: async () => {
              ganchos += 1;
              // En el 204 no falla el gancho sino Node, por el encabezado: es lo que hace cortar.
              if (estado === 200) throw new Error(NOMBRE);
            },
          },
          async (_request, reply) => {
            respuesta = reply;
            return reply.code(estado).header("content-type", `${NOMBRE}\n`).send();
          },
        ),
      );
      await porSocket(instancia, "GET /tarde HTTP/1.1\r\nhost: x\r\n\r\n", (r) => r.includes("traceId"));
      await vi.waitFor(() => expect(lineasDe(FALLO_EL_ENVIO)).toHaveLength(1), 5000);
      const antes = { ganchos, avisos: lineas().filter((l) => l.level === 40).length };
      respuesta?.send("tarde");
      expect(ganchos).toBe(antes.ganchos);
      expect(lineas().filter((l) => l.level === 40)).toHaveLength(antes.avisos + 1);
      expect(escrito).not.toContain("Inventada");
    },
  );
});

describe("lo que quedó puesto de la respuesta que no salió", () => {
  it("REQ-PLA-003: un encabezado que Node rechaza no deja sin respuesta, y no quedan los de la descarga", async () => {
    const { app: instancia } = await crear((a) =>
      a.get("/acta", publica, async (_, reply) =>
        reply
          .header("content-disposition", `attachment; filename="${NOMBRE}\n.pdf"`)
          .header("content-encoding", "gzip")
          .header("connection", "close")
          .type("application/pdf")
          .send(Buffer.from("%PDF-1.7")),
      ),
    );
    const respuesta = await pedir(instancia, "/acta");
    const traceId = esLaFija(respuesta);
    expect(respuesta.texto).toBe("Internal Server Error");
    for (const nombre of ["content-disposition", "content-encoding"]) {
      expect(respuesta.encabezados).not.toHaveProperty(nombre);
    }
    // El que cierra la conexión sí: lo pone quien deja el cuerpo del pedido sin leer (topesAntesDeParsear.ts).
    expect(respuesta.encabezados.connection).toBe("close");
    expect(lineasDe(FALLO_EL_ENVIO)).toMatchObject([{ traceId, falla: { codigo: "ERR_INVALID_CHAR" } }]);
    expect(escrito).not.toContain("Inventada");
  });

  it("REQ-PLA-003: el `connection` que traiga el error no se copia, salvo `close`", async () => {
    const conConnection = (valor: string) => () =>
      Promise.reject(Object.assign(new Error(NOMBRE), { headers: { connection: valor } }));
    const { app: instancia } = await crear((a) => {
      a.get("/persona", { ...publica, onSend: queFalla(SIEMPRE, conConnection("J. Inventada")) }, async () => 1);
      a.get("/cerrar", { ...publica, onSend: queFalla(SIEMPRE, conConnection("Close")) }, async () => 1);
    });
    const respuesta = await pedir(instancia, "/persona");
    esLaFija(respuesta);
    expect(respuesta.encabezados.connection).toBe("keep-alive");
    expect((await pedir(instancia, "/cerrar")).encabezados.connection).toBe("close");
  });

  it("REQ-PLA-003: una descarga que falla antes del primer dato", async () => {
    const { app: instancia } = await crear((a) =>
      a.get("/descarga", publica, async (_, reply) => {
        const cuerpo = new Readable({
          read() {
            falla().catch((error: Error) => this.destroy(error));
          },
        });
        return reply
          .header("content-disposition", `attachment; filename="Inventada.pdf"`)
          .header("content-length", "9999")
          .type("application/pdf")
          .send(cuerpo);
      }),
    );
    // Deja pasar el flujo y falla con la respuesta de error.
    instancia.addHook("onSend", async (_request, reply) => {
      if (reply.statusCode === 500) await falla();
    });
    const respuesta = await pedir(instancia, "/descarga");
    esLaFija(respuesta);
    expect(respuesta.encabezados).not.toHaveProperty("content-disposition");
    expect(escrito).not.toContain("Inventada");
  });
});

describe("casos en los que no se puede mandar la respuesta fija entera", () => {
  it("REQ-PLA-003: HEAD: los encabezados de la fija, sin cuerpo, y la conexión sirve para el pedido siguiente", async () => {
    const { app: instancia } = await crear((a) => {
      a.get("/x", { ...publica, onSend: queFalla(SIEMPRE) }, async () => ({ hola: 1 }));
      a.get("/bien", publica, async () => "todo bien");
    });
    const recibido = await porSocket(
      instancia,
      "HEAD /x HTTP/1.1\r\nHost: a\r\n\r\nGET /bien HTTP/1.1\r\nHost: a\r\n\r\n",
      (texto) => texto.includes("todo bien"),
    );
    const [primera, siguiente] = recibido.split("\r\n\r\n");
    expect(primera).toMatch(/^HTTP\/1\.1 500 Internal Server Error\r\n/);
    expect(primera).toContain("application/problem+json; charset=utf-8");
    expect(siguiente).toMatch(/^HTTP\/1\.1 200 OK\r\n/);
    expect(recibido + escrito).not.toContain("Inventada");
    expect(lineasDe(FALLO_EL_ENVIO)).toHaveLength(1);
  });

  it("REQ-PLA-003: con la respuesta ya empezada se corta la conexión, sin agregarle nada, y la API sigue", async () => {
    const { app: instancia } = await crear((a) => {
      a.get("/a-medias", publica, async (_, reply) => {
        reply.raw.writeHead(200, { "content-type": "text/plain" });
        reply.raw.write("primera parte");
        return await falla();
      });
      a.get("/bien", publica, async () => "todo bien");
    });
    let veces = 0;
    instancia.addHook("onSend", async () => {
      veces += 1;
    });
    const recibido = await porSocket(instancia, "GET /a-medias HTTP/1.1\r\nHost: a\r\n\r\n", () => false);
    expect(veces).toBe(1);
    expect(recibido).toMatch(/^HTTP\/1\.1 200 OK\r\n/);
    // Sin el trozo final (`0`), el cliente sabe que le falta una parte.
    expect(recibido).toMatch(/primera parte\r\n$/);
    expect(lineasDe(FALLO_EL_ENVIO)).toHaveLength(1);
    expect(escrito).not.toContain("Inventada");
    expect((await pedir(instancia, "/bien")).cuerpo).toBe("todo bien");
  });

  it.each([
    [
      "la ruta falla",
      async (): Promise<unknown> => {
        throw new Error("falla");
      },
    ],
    ["la ruta devuelve otra respuesta", async (): Promise<unknown> => ({ hola: 1 })],
  ])(
    "REQ-PLA-003: con la respuesta ya empezada, si %s el log no guarda la consulta de la dirección",
    async (_, terminar) => {
      const { app: instancia } = await crear((a) =>
        a.get("/a-medias", publica, async (_request, reply) => {
          reply.raw.writeHead(200, { "content-type": "text/plain" });
          reply.raw.write("primera parte");
          return await terminar();
        }),
      );
      const pedido = "GET /a-medias?nombre=Juana%20Inventada HTTP/1.1\r\nHost: a\r\n\r\n";
      await porSocket(instancia, pedido, () => false);
      expect(lineasDe(FALLO_EL_ENVIO)).toHaveLength(1);
      // La línea de Fastify sigue, sin la dirección que copia entera.
      expect(lineasDe('Reply was already sent, did you forget to "return reply" in the route?')).not.toEqual([]);
      expect(escrito).not.toContain("Inventada");
    },
  );

  it.each([
    [204, "x-a", undefined],
    [304, "x-a", undefined],
    // El texto del estado lo puede haber puesto la ruta.
    [204, "x-a", "Sin datos"],
    [103, "x-a", undefined],
    // Fastify saca estos dos antes de la respuesta de error, que sale bien armada y sin su cuerpo.
    [204, "content-type", undefined],
    [304, "content-length", undefined],
  ])(
    "REQ-PLA-003: si lo que no salió era un %i, que no lleva cuerpo, con %s inválido y el texto %s, se corta y no se mezcla con la respuesta siguiente",
    async (estado, encabezado, texto) => {
      const { app: instancia } = await crear((a) => {
        a.get("/vacia", publica, async (_, reply) => {
          if (texto) reply.raw.statusMessage = texto;
          return reply.code(estado).header(encabezado, `${NOMBRE}\n`).send();
        });
        a.get("/bien", publica, async () => "todo bien");
      });
      const recibido = await porSocket(
        instancia,
        "GET /vacia HTTP/1.1\r\nHost: a\r\n\r\nGET /bien HTTP/1.1\r\nHost: a\r\n\r\n",
        (texto) => texto.includes("todo bien"),
      );
      expect(recibido).toBe("");
      expect(lineasDe(FALLO_EL_ENVIO)).toHaveLength(1);
      expect(escrito).not.toContain("Inventada");
      expect((await pedir(instancia, "/bien")).cuerpo).toBe("todo bien");
    },
  );

  it("REQ-PLA-003: si lo que no salió iba en trozos, la fija llega entera y la conexión sirve para el pedido siguiente", async () => {
    const { app: instancia } = await crear((a) => {
      a.get("/en-trozos", publica, async (_, reply) =>
        reply.header("transfer-encoding", "chunked").header("x-a", `${NOMBRE}\n`).send("hola"),
      );
      a.get("/bien", publica, async () => "todo bien");
    });
    const recibido = await porSocket(
      instancia,
      "GET /en-trozos HTTP/1.1\r\nHost: a\r\n\r\nGET /bien HTTP/1.1\r\nHost: a\r\n\r\n",
      (texto) => texto.includes("todo bien"),
    );
    const encabezados = recibido.split("\r\n\r\n", 1)[0] ?? "";
    // El largo va en bytes.
    const resto = Buffer.from(recibido.slice(encabezados.length + 4));
    expect(encabezados).toMatch(/^HTTP\/1\.1 500 Internal Server Error\r\n/);
    const largo = Number(/content-length: (\d+)/i.exec(encabezados)?.[1]);
    expect(JSON.parse(resto.subarray(0, largo).toString())).toMatchObject({ codigo: "error-interno" });
    expect(resto.subarray(largo).toString()).toMatch(/^HTTP\/1\.1 200 OK\r\n/);
    expect(recibido + escrito).not.toContain("Inventada");
  });

  it("REQ-PLA-003: una descarga que se corta a la mitad se corta igual que antes", async () => {
    const { app: instancia } = await crear((a) =>
      a.get("/descarga", publica, async (_, reply) =>
        reply.type("text/plain").send(
          Readable.from(
            (async function* () {
              yield "primera parte";
              await new Promise((listo) => setTimeout(listo, 50));
              await falla();
            })(),
          ),
        ),
      ),
    );
    instancia.addHook("onSend", async (_request, reply) => {
      if (reply.statusCode === 500) await falla();
    });
    const recibido = await porSocket(instancia, "GET /descarga HTTP/1.1\r\nHost: a\r\n\r\n", () => false);
    expect(recibido).toMatch(/primera parte\r\n$/);
    expect(lineasDe("response terminated with an error with headers already sent")).toHaveLength(1);
    expect(escrito).not.toContain("Inventada");
  });

  it("REQ-PLA-003: una respuesta que ya se mandó entera no se corta, aunque todavía esté viajando", async () => {
    const largo = 20_000_000;
    const { app: instancia } = await crear((a) =>
      a.get("/entera", publica, async () => {
        await falla();
      }),
    );
    instancia.addHook("onSend", async (_request, reply) => {
      reply.raw.end(Buffer.alloc(largo, "a"));
      await falla();
    });
    const url = await instancia.listen({ port: 0, host: "127.0.0.1" });
    const respuesta = await fetch(`${url}/entera`);
    expect((await respuesta.arrayBuffer()).byteLength).toBe(largo);
    expect(lineasDe(FALLO_EL_ENVIO)).toHaveLength(1);
    expect(escrito).not.toContain("Inventada");
  });
});

describe("con los demás ganchos onSend de la API", () => {
  const subida = {
    bodyLimit: UMBRAL_DE_CUERPO_GRANDE + 1,
    config: { permiso: { accion: "escribir", recurso: "sucesos.suceso" } as const },
  };

  it("REQ-PLA-003, REQ-PLA-010: la respuesta fija libera el lugar del tope de cuerpos grandes", async () => {
    const enCurso = crearContadorEnCurso({ maximo: 1 });
    const durante: number[] = [];
    const { app: instancia, autorizacion } = await crear(
      (a) => {
        a.post("/subida", { ...subida, onSend: queFalla(SIEMPRE) }, async () => {
          durante.push(enCurso.claves());
          return { hola: 1 };
        });
        a.post("/a-medias", subida, async (_, reply) => {
          durante.push(enCurso.claves());
          reply.raw.write("primera parte");
          return await falla();
        });
      },
      { topeDeCuerposGrandes: { enCurso } },
    );
    const url = await instancia.listen({ port: 0, host: "127.0.0.1" });
    const subir = (camino: string) =>
      fetch(url + camino, {
        method: "POST",
        headers: { authorization: autorizacion, "content-type": "application/json" },
        body: "{}",
      });
    for (let i = 0; i < 2; i++) {
      const r = await subir("/subida");
      expect([r.status, ((await r.json()) as { codigo: string }).codigo]).toEqual([500, "error-interno"]);
      await vi.waitFor(() => expect(enCurso.claves()).toBe(0));
    }
    await expect(subir("/a-medias").then((r) => r.text())).rejects.toThrow();
    await vi.waitFor(() => expect(enCurso.claves()).toBe(0));
    expect(durante).toEqual([1, 1, 1]);
  });

  it("REQ-PLA-003, REQ-PLA-010: si el cliente cortó mientras el manejador corría, el lugar también se libera", async () => {
    const enCurso = crearContadorEnCurso({ maximo: 1 });
    let seguir = () => {};
    const espera = new Promise<void>((resolver) => {
      seguir = resolver;
    });
    let atendiendo = false;
    let cortado = false;
    const { app: instancia, autorizacion } = await crear(
      (a) =>
        a.post("/subida", { ...subida, onSend: queFalla(SIEMPRE) }, async (_, reply) => {
          reply.raw.once("close", () => {
            cortado = true;
          });
          atendiendo = true;
          await espera;
          return { hola: 1 };
        }),
      { topeDeCuerposGrandes: { enCurso } },
    );
    const url = await instancia.listen({ port: 0, host: "127.0.0.1" });
    const cancelar = new AbortController();
    const pedido = fetch(`${url}/subida`, {
      method: "POST",
      headers: { authorization: autorizacion, "content-type": "application/json" },
      body: "{}",
      signal: cancelar.signal,
    }).catch(() => undefined);
    await vi.waitFor(() => expect(atendiendo).toBe(true));
    cancelar.abort();
    await pedido;
    await vi.waitFor(() => expect(cortado).toBe(true));
    expect(enCurso.claves()).toBe(1);
    seguir();
    await vi.waitFor(() => expect(lineasDe(FALLO_EL_ENVIO)).toHaveLength(1));
    await vi.waitFor(() => expect(enCurso.claves()).toBe(0));
    expect(escrito).not.toContain("Inventada");
  });

  it("REQ-PLA-003: una lectura cortada por el modo degradado no muestra lo que se iba a leer", async () => {
    const modoDegradado: ModoDegradado = {
      iniciar: async () => [],
      vigentes: async () => [{ linea: "belgrano", motivo: "control-no-disponible", detalle: "sin control" }],
      invalidar: () => {},
      cerrar: async () => {},
      esperarAuditoria: async () => {},
      empresa: CONCESIONARIO.empresa,
    };
    const lectura = { config: { permiso: { accion: "leer", recurso: "sucesos.suceso" } as const } };
    const { app: instancia, autorizacion } = await crear(
      (a) => {
        a.get("/trafico/cortada", lectura, async () => ({ linea: "belgrano", secreto: NOMBRE }));
        a.get("/trafico/falla", { ...lectura, onSend: queFalla(SIEMPRE) }, async () => ({
          linea: "belgrano",
          secreto: NOMBRE,
        }));
      },
      { modoDegradado },
    );
    const headers = { authorization: autorizacion };
    const cortada = await instancia.inject({ url: "/trafico/cortada", headers });
    expect(cortada.statusCode).toBe(503);
    expect(cortada.json().codigo).toBe("stc-no-habilitado");
    const r = await instancia.inject({ url: "/trafico/falla", headers });
    esLaFija({ estado: r.statusCode, encabezados: r.headers, cuerpo: r.body });
  });
});
