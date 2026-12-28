// El control de textos en su lugar del pedido (T1-520; REQ-PLA-003): qué corre antes y qué después, qué impide arrancar
// y qué no toca. El recorrido de todas las rutas de los módulos está en textosNoAdmitidos.test.ts.
import { Readable, Writable } from "node:stream";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { noEncontrado, prohibido } from "@crm/nucleo";
import type { FastifyPluginAsync, InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp, type OpcionesApp } from "./app.ts";
import { crearLog } from "./log.ts";
import type { ModoDegradado } from "./modoDegradado.ts";
import { identidadDePrueba } from "./pruebas.test-utils.ts";
import { crearContadorEnCurso } from "./topesAntesDeParsear.ts";

const SECRETO = "Rosa Razón";
const { concesionario, cnrt } = USUARIOS_DE_EJEMPLO;
const escribir = { permiso: { accion: "escribir", recurso: "prueba.nota" } } as const;
const id = { type: "object", required: ["id"], properties: { id: { type: "string" } } } as const;
const nota = {
  type: "object",
  additionalProperties: false,
  required: ["linea", "texto"],
  properties: { linea: { type: "string", enum: ["belgrano"] }, texto: { type: "string" } },
} as const;

let base: BaseDePrueba;
let identidad: Awaited<ReturnType<typeof identidadDePrueba>>;
beforeAll(async () => {
  base = await crearBaseDePrueba();
  identidad = await identidadDePrueba();
});
afterAll(() => base?.cerrar());

/** Una API con ese módulo, que se cierra sola, y cómo pedirle con el concesionario. */
async function conApi(
  modulo: FastifyPluginAsync,
  probar: (pedir: (pedido: InjectOptions) => Promise<{ status: number; body: string }>) => Promise<void>,
  opciones: Partial<OpcionesApp<Record<string, never>>> = {},
  usuario: typeof concesionario | typeof cnrt | null = concesionario,
) {
  const app = crearApp({ db: base.db, verificar: identidad.verificar, modulos: [modulo], ...opciones });
  try {
    await app.ready();
    const authorization = usuario ? { authorization: `Bearer ${await identidad.emisor.tokenDe(usuario)}` } : {};
    await probar(async (pedido) => {
      const respuesta = await app.inject({ ...pedido, headers: { ...authorization, ...pedido.headers } });
      return { status: respuesta.statusCode, body: respuesta.body };
    });
  } finally {
    await app.close();
  }
}

/** Una ruta que guarda lo que recibe: `guardadas` son los cuerpos que llegaron al manejador. */
function moduloDeNotas(url = "/notas/:id") {
  const guardadas: unknown[] = [];
  const modulo: FastifyPluginAsync = async (app) => {
    const schema = { body: nota, ...(url.includes(":id") ? { params: id } : {}) };
    app.post(url, { config: escribir, schema }, async (request) => {
      guardadas.push(request.body);
      return { ok: true };
    });
  };
  return { guardadas, modulo };
}

const bien = { linea: "belgrano", texto: "Ñandú 🚂" };
const MAL = { linea: "belgrano", texto: `${SECRETO}\u0000` };

describe("el control de textos de la API", () => {
  it.each([
    ["la dirección", { params: { ...id, patternProperties: { "^x": { type: "string" } } } }],
    ["la consulta", { querystring: { type: "object", properties: { filtro: {} }, additionalProperties: false } }],
    ["el cuerpo", { body: { type: "object", additionalProperties: true } }],
  ])(
    "REQ-PLA-003: una ruta con un esquema que el control no sabe recorrer en %s impide arrancar, nombrando la ruta",
    async (entrada, schema) => {
      const app = crearApp({
        db: base.db,
        verificar: identidad.verificar,
        modulos: [async (modulo) => void modulo.post("/notas/:id", { config: escribir, schema }, async () => ({}))],
      });
      await expect(app.ready()).rejects.toThrow(
        new RegExp(`^La ruta POST /notas/:id no se puede montar, por ${entrada}\\. El control de textos no puede`),
      );
      await app.close().catch(() => {});
    },
  );

  it("REQ-PLA-003: si un módulo reemplaza los ganchos de su ruta y saca el control, la API no arranca", async () => {
    const app = crearApp({
      db: base.db,
      verificar: identidad.verificar,
      modulos: [
        async (modulo) => {
          modulo.addHook("onRoute", (ruta) => {
            ruta.preValidation = async () => {};
          });
          await modulo.register(moduloDeNotas().modulo);
        },
      ],
    });
    await expect(app.ready()).rejects.toThrow(/La ruta POST \/notas\/:id se quedó sin el control de textos/);
    await app.close().catch(() => {});
  });

  it("REQ-PLA-003: una ruta montada por fuera de los módulos también lo tiene", async () => {
    const app = crearApp({ db: base.db, verificar: identidad.verificar });
    app.get("/suelta/:id", { config: { permiso: "publico" }, schema: { params: id } }, async () => ({}));
    try {
      const respuesta = await app.inject({ method: "GET", url: "/suelta/a%00" });
      expect(respuesta.statusCode).toBe(422);
      expect(respuesta.json()).toMatchObject({ codigo: "texto-no-admitido", errores: [{ campo: "id" }] });
    } finally {
      await app.close();
    }
  });

  it("REQ-PLA-003: el 401 y el 403 van antes, también el 403 y el 404 que un módulo decide antes de validar la forma", async () => {
    const pedido = { method: "POST", url: "/notas/1", payload: MAL } as const;
    await conApi(moduloDeNotas().modulo, async (pedir) => expect((await pedir(pedido)).status).toBe(401), {}, null);
    await conApi(moduloDeNotas().modulo, async (pedir) => expect((await pedir(pedido)).status).toBe(403), {}, cnrt);

    for (const [error, status] of [
      [prohibido(), 403],
      [noEncontrado("Nota", "1"), 404],
    ] as const) {
      const propio: FastifyPluginAsync = async (app) => {
        const preValidation = async () => {
          throw error;
        };
        app.post("/notas/:id", { config: escribir, preValidation, schema: { body: nota } }, async () => ({}));
      };
      await conApi(propio, async (pedir) => expect((await pedir(pedido)).status).toBe(status));
    }
  });

  it("REQ-PLA-003: va antes de validar la forma, con todos los campos juntos, y no cambia los demás 400", async () => {
    const { guardadas, modulo } = moduloDeNotas();
    await conApi(modulo, async (pedir) => {
      const mal = await pedir({
        method: "POST",
        url: "/notas/a%00",
        payload: { linea: "otra\u0000", texto: "a\ud800" },
      });
      expect(mal.status, mal.body).toBe(422);
      expect(JSON.parse(mal.body).errores).toEqual([
        { campo: "id", mensaje: "No puede contener el carácter nulo (U+0000)" },
        { campo: "linea", mensaje: "No puede contener el carácter nulo (U+0000)" },
        { campo: "texto", mensaje: "No puede contener un surrogate UTF-16 sin pareja" },
      ]);
      // Le falta `texto`, pero el control responde primero.
      expect((await pedir({ method: "POST", url: "/notas/1", payload: { linea: "x\u0000" } })).status).toBe(422);
      expect((await pedir({ method: "POST", url: "/notas/1", payload: { linea: "otra", texto: "a" } })).status).toBe(
        400,
      );
      expect(guardadas).toEqual([]);
      expect((await pedir({ method: "POST", url: "/notas/1", payload: bien })).status).toBe(200);
      expect(guardadas).toEqual([bien]);
    });
  });

  it("REQ-PLA-003: ni la respuesta ni el log repiten lo recibido, venga en la dirección, en la consulta o en el cuerpo", async () => {
    let log = "";
    const destino = new Writable({
      write(parte, _codificacion, listo) {
        log += String(parte);
        listo();
      },
    });
    const secreto = encodeURIComponent(SECRETO);
    await conApi(
      moduloDeNotas().modulo,
      async (pedir) => {
        for (const pedido of [
          { url: `/notas/${secreto}%00`, payload: bien },
          { url: `/notas/1?q=${secreto}%00`, payload: MAL },
        ]) {
          const respuesta = await pedir({ method: "POST", ...pedido });
          expect(respuesta.status).toBe(422);
          expect(JSON.parse(respuesta.body).instance).toBe("/notas/:id");
          for (const texto of [SECRETO, secreto]) expect(respuesta.body).not.toContain(texto);
        }
      },
      { log: crearLog("trace", destino) },
    );
    expect(log).toContain("texto-no-admitido");
    for (const texto of [SECRETO, secreto]) expect(log).not.toContain(texto);
  });

  it("REQ-PLA-003: no lee ni recorre un archivo que llega como bytes o como flujo", async () => {
    const bytes = Buffer.from("PDF\u0000\u0000 binario");
    const recibidos: Buffer[] = [];
    let leidoAntes: boolean | undefined;
    const binario: FastifyPluginAsync = async (app) => {
      app.addContentTypeParser("application/pdf", { parseAs: "buffer" }, (_pedido, cuerpo, listo) => {
        // Si el control mirara sus claves, leería esta y fallaría.
        const leer = () => expect.fail("se recorrió el archivo");
        listo(null, Object.defineProperty(cuerpo, "espia", { enumerable: true, get: leer }));
      });
      app.addContentTypeParser("application/octet-stream", (_pedido, flujo, listo) => listo(null, flujo));
      app.post(
        "/archivos",
        {
          config: escribir,
          // Los bytes no son JSON: la forma la controla el manejador.
          validatorCompiler: () => () => true,
          schema: { body: { type: "object", additionalProperties: { type: "string" } } },
        },
        async (request) => {
          if (request.body instanceof Readable) {
            leidoAntes = request.body.readableDidRead;
            recibidos.push(Buffer.concat(await request.body.toArray()));
          } else recibidos.push(Buffer.from(request.body as Buffer));
          return {};
        },
      );
    };
    await conApi(binario, async (pedir) => {
      for (const tipo of ["application/pdf", "application/octet-stream"]) {
        const headers = { "content-type": tipo };
        const respuesta = await pedir({ method: "POST", url: "/archivos", headers, payload: bytes });
        expect(respuesta.status, respuesta.body).toBe(200);
      }
    });
    expect(recibidos).toEqual([bytes, bytes]);
    expect(leidoAntes).toBe(false);
  });

  it("REQ-PLA-003: en una ruta con cuerpo grande, el 422 devuelve el lugar del tope en curso", async () => {
    const enCurso = crearContadorEnCurso({ maximo: 1 });
    const enElManejador: number[] = [];
    const grande: FastifyPluginAsync = async (app) => {
      app.post("/grande", { config: escribir, bodyLimit: 16 * 1024 * 1024, schema: { body: nota } }, async () => {
        enElManejador.push(enCurso.enCurso(concesionario.id));
        return {};
      });
    };
    await conApi(
      grande,
      async (pedir) => {
        const texto = `${"A".repeat(4 * 1024 * 1024)}\u0000`;
        for (let i = 0; i < 3; i++) {
          const payload = { linea: "belgrano", texto };
          expect((await pedir({ method: "POST", url: "/grande", payload })).status).toBe(422);
          expect(enCurso.claves()).toBe(0);
        }
        expect((await pedir({ method: "POST", url: "/grande", payload: bien })).status).toBe(200);
        expect(enElManejador).toEqual([1]);
      },
      { topeDeCuerposGrandes: { enCurso } },
    );
  });

  it("REQ-PLA-003: en una línea en modo degradado, el 422 va antes que el 503, como el 400 de la forma", async () => {
    const lineas = [{ linea: "belgrano", motivo: "simulador", detalle: "simulador" }] as const;
    const modoDegradado: ModoDegradado = {
      empresa: concesionario.empresa,
      iniciar: async () => lineas,
      vigentes: async () => lineas,
      invalidar: () => {},
      cerrar: async () => {},
      esperarAuditoria: async () => {},
    };
    const { guardadas, modulo } = moduloDeNotas("/trafico/notas");
    await conApi(
      modulo,
      async (pedir) => {
        const pedido = { method: "POST", url: "/trafico/notas" } as const;
        expect((await pedir({ ...pedido, payload: MAL })).status).toBe(422);
        expect((await pedir({ ...pedido, payload: { linea: "belgrano" } })).status).toBe(400);
        expect((await pedir({ ...pedido, payload: bien })).status).toBe(503);
        expect(guardadas).toEqual([]);
      },
      { modoDegradado },
    );
  });
});
