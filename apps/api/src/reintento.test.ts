// `Retry-After` desde el manejador común (T1-642; REQ-PLA-003; RFC 9110, 10.2.3): todo `ErrorDeDominio` que dice cuánto
// esperar lo lleva, sea del módulo que sea. Por ruta, con la app de `crearApp` atendida con crm_app y la cabeza de la
// auditoría tomada de verdad desde otra conexión: el tope es el de `auditar()` (T1-640), sin simularlo.
import { createHash } from "node:crypto";
import { crearPluginDeAcceso } from "@crm/acceso/http";
import type { Almacen, ArchivoGuardado } from "@crm/archivos";
import { crearPluginDeBienes } from "@crm/bienes/http";
import { crearDb, sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { montarBajoSuPrefijo } from "./composicion.ts";
import { crearLog } from "./log.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const CONCESIONARIO = USUARIOS_DE_EJEMPLO.concesionario;
const CNRT = USUARIOS_DE_EJEMPLO.cnrt;
const OPERADORES = "/acceso/operadores";
/** El tope de `auditar()`, 2 s, en los segundos del encabezado: escrito, para que se note si alguien lo cambia. */
const ESPERA_DE_LA_AUDITORIA = "2";

let base: BaseDePrueba;
let app: FastifyInstance;
let emitir: (usuario: Usuario) => Promise<string>;
let escrito = "";
const reloj = relojFijo("2027-03-12T15:00:00Z");
/** Las dependencias de bienes: cada test elige cuánto espera el candado; sin valor, la espera por omisión. */
let deBienes: Parameters<typeof crearPluginDeBienes>[0];

const almacen: Almacen = {
  prepararBucket: async () => {},
  subir: async ({ clave, tipo, contenido }): Promise<ArchivoGuardado> => ({
    clave,
    version: "v1",
    huella: createHash("sha256").update(contenido).digest("hex"),
    tipo: tipo as ArchivoGuardado["tipo"],
    tamano: contenido.length,
    modoBloqueo: "COMPLIANCE",
    bloqueadoHasta: new Date("2060-01-01T00:00:00Z"),
  }),
  leer: async () => {
    throw new Error("estos tests no leen archivos");
  },
  urlFirmada: async ({ clave }) => `https://almacen.invalid/${clave}`,
};

const publica = { config: { permiso: "publico" as const } };
const rechazo = () =>
  new ErrorDeDominio({ codigo: "de-ejemplo", titulo: "Rechazo de ejemplo", estado: 503, detalle: "Volvé después" });
/** Lo que trae el error en `reintentarEnSegundos`; `undefined` es la propiedad puesta y vacía. */
const VALORES: Record<string, unknown> = {
  tres: 3,
  cero: 0,
  negativo: -2,
  "con-decimales": 1.5,
  "no-es-un-numero": Number.NaN,
  infinito: Number.POSITIVE_INFINITY,
  enorme: 1e21,
  texto: "5",
  nulo: null,
  vacio: undefined,
};
const deEjemplo: FastifyPluginAsync = async (instancia) => {
  instancia.get<{ Params: { valor: string } }>("/ejemplo/con-valor/:valor", publica, async (request) => {
    throw Object.assign(rechazo(), { reintentarEnSegundos: VALORES[request.params.valor] });
  });
  instancia.get("/ejemplo/sin-valor", publica, async () => {
    throw rechazo();
  });
  instancia.get("/ejemplo/ya-puesto", publica, async (_, reply) => {
    reply.header("Retry-After", "7");
    throw Object.assign(rechazo(), { reintentarEnSegundos: 3 });
  });
  instancia.get("/ejemplo/no-controlado", publica, async () => {
    throw Object.assign(new Error("se rompió"), { reintentarEnSegundos: 3 });
  });
};

const pedir = async (usuario: Usuario, method: "GET" | "POST", url: string, payload?: object) =>
  app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await emitir(usuario)}` },
    ...(payload ? { payload } : {}),
  });

/** Otra conexión toma la cabeza de la auditoría durante todo el pedido. */
async function conLaAuditoriaOcupada<R>(hacer: () => Promise<R>): Promise<R> {
  const otra = await base.pool.connect();
  try {
    await otra.query("begin");
    await otra.query("select secuencia from auditoria.tomar_cabeza()");
    return await hacer();
  } finally {
    await otra.query("rollback");
    otra.release();
  }
}

const contar = async (tabla: string) =>
  (await sql<{ n: number }>`select count(*)::int as n from ${sql.table(tabla)}`.execute(base.db)).rows[0]?.n;

const operador = (operadorEmpresaId: string) => ({
  operadorEmpresaId,
  razonSocial: "Cargas del Norte SA",
  linea: "belgrano",
  inscripcion: { numero: "RNOF-1", inscriptoEl: "2026-05-10", constancia: "Disposición 1" },
  vinculacion: { vinculado: false, vigenteDesde: "2026-05-10", fundamento: "Declaración jurada" },
});

let bienId: string;
async function crear(url: string, cuerpo: object): Promise<string> {
  const respuesta = await pedir(CONCESIONARIO, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json().id;
}
const reclamoNuevo = () =>
  crear("/bienes/reclamos", {
    bienId,
    fecha: "2027-03-12",
    referencia: "Nota CNRT GI 12/2027",
    descripcion: "Durmientes en mal estado en el andén",
    estadoConstatado: "regular",
  });
let actas = 0;
const adjuntar = (id: string) =>
  pedir(CONCESIONARIO, "POST", `/bienes/reclamos/${id}/constatacion`, {
    estadoConstatado: "regular",
    constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
    fechaDeConstatacion: "2027-03-12",
    archivo: {
      tipo: "application/pdf",
      contenido: Buffer.from(`%PDF-1.7\nActa N.º ${++actas}\n%%EOF\n`).toString("base64"),
    },
  });

beforeAll(async () => {
  base = await baseMigrada();
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
  });
  await sql`
    insert into red_ferroviaria.tramos
      (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina, origen_fila, vigente_desde)
    values ('belgrano', 'c3', 0, 100, 'anexo-i', 'belgrano', 30, 1, '2024-01-01')`.execute(base.db);
  const { emisor, verificar } = await identidadDePrueba();
  emitir = (usuario) => emisor.tokenDe(usuario);
  deBienes = { db: crearDb(base.poolApp), consultasDeRed: crearConsultasDeRed(), almacen, reloj };
  app = crearApp({
    db: base.dbApp,
    verificar,
    log: crearLog("trace", {
      write: (texto: string) => {
        escrito += texto;
      },
    }),
    modulos: [
      montarBajoSuPrefijo(
        { nombre: "acceso", prefijo: "/acceso" },
        crearPluginDeAcceso({
          db: crearDb(base.poolApp),
          concesion: {
            empresa: CONCESIONARIO.empresa,
            tomaDePosesion: new Date("2026-03-01T00:00:00-03:00"),
            finDeConcesion: "2056-03-01",
          },
        }),
      ),
      montarBajoSuPrefijo({ nombre: "bienes", prefijo: "/bienes" }, crearPluginDeBienes(deBienes)),
      deEjemplo,
    ],
  });
  await app.ready();
  bienId = await crear("/bienes/inventario", {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: "c3",
    km: 20,
    estado: "regular",
  });
}, 60_000);
afterEach(() => {
  deBienes.plazosDeLasCargas = undefined;
  escrito = "";
});
afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

describe("con la auditoría ocupada de verdad", () => {
  it("REQ-PLA-003: el alta de un operador de acceso da 503 `auditoria-ocupada` con Retry-After, sin guardar nada, y reintentada se guarda", async () => {
    const antes = await contar("auditoria.registro");
    const respuesta = await conLaAuditoriaOcupada(() =>
      pedir(CONCESIONARIO, "POST", OPERADORES, operador("cargas-norte")),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(503);
    expect(respuesta.headers["retry-after"]).toBe(ESPERA_DE_LA_AUDITORIA);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    // El cuerpo es el de siempre: cuánto esperar va en el encabezado y en el texto, no en un campo nuevo.
    expect(respuesta.json()).toEqual({
      type: "https://crm-ferroviario.ar/problemas/auditoria-ocupada",
      title: "La auditoría está ocupada",
      status: 503,
      detail: expect.stringContaining("Volvé a intentarlo en 2 s."),
      codigo: "auditoria-ocupada",
      instance: OPERADORES,
      traceId: respuesta.headers["x-trace-id"],
    });
    expect(await contar("acceso.operadores")).toBe(0);
    expect(await contar("auditoria.registro")).toBe(antes);

    const reintentada = await pedir(CONCESIONARIO, "POST", OPERADORES, operador("cargas-norte"));
    expect(reintentada.statusCode, reintentada.body).toBe(201);
    expect(reintentada.headers).not.toHaveProperty("retry-after");
  });

  // Técnico 10.2: cada consulta de la CNRT queda auditada, y si no se puede auditar no se contesta. La audita la API antes
  // de llegar al módulo.
  it("REQ-PLA-003: una consulta de la CNRT que no se puede auditar también lo lleva", async () => {
    const respuesta = await conLaAuditoriaOcupada(() => pedir(CNRT, "GET", OPERADORES));
    expect(respuesta.statusCode, respuesta.body).toBe(503);
    expect(respuesta.json().codigo).toBe("auditoria-ocupada");
    expect(respuesta.headers["retry-after"]).toBe(ESPERA_DE_LA_AUDITORIA);
  });

  it("REQ-BIE-007: la constatación del reclamo, con su espera por omisión, lo lleva", async () => {
    const id = await reclamoNuevo();
    const respuesta = await conLaAuditoriaOcupada(() => adjuntar(id));
    expect(respuesta.statusCode, respuesta.body).toBe(503);
    expect(respuesta.json().codigo).toBe("auditoria-ocupada");
    expect(respuesta.headers["retry-after"]).toBe(ESPERA_DE_LA_AUDITORIA);
    // Con la auditoría libre, el reintento la guarda.
    expect((await adjuntar(id)).statusCode).toBe(201);
  });

  it("REQ-BIE-007: con una espera menor que el tope, la constatación sigue con el valor que pone su ruta, una sola vez", async () => {
    const id = await reclamoNuevo();
    deBienes.plazosDeLasCargas = { esperaDelCandadoMs: 900 };
    const respuesta = await conLaAuditoriaOcupada(() => adjuntar(id));
    expect(respuesta.statusCode, respuesta.body).toBe(503);
    expect(respuesta.json().codigo).toBe("auditoria-ocupada");
    expect(respuesta.headers["retry-after"]).toBe("1");
  });
});

describe("qué errores lo llevan", () => {
  it("REQ-PLA-003: un ErrorDeDominio con un entero mayor que cero", async () => {
    const respuesta = await app.inject({ url: "/ejemplo/con-valor/tres" });
    expect(respuesta.statusCode).toBe(503);
    expect(respuesta.headers["retry-after"]).toBe("3");
  });

  it("REQ-PLA-003: si la ruta ya lo puso, sale uno solo y con el valor de la ruta", async () => {
    const url = await app.listen({ port: 0, host: "127.0.0.1" });
    const respuesta = await fetch(`${url}/ejemplo/ya-puesto`);
    await respuesta.text();
    expect(respuesta.status).toBe(503);
    // `fetch` une los repetidos con una coma: así se vería si salieran dos.
    expect(respuesta.headers.get("retry-after")).toBe("7");
  });

  it.each(Object.keys(VALORES).filter((valor) => valor !== "tres"))(
    "REQ-PLA-003: con un valor %s sale sin el encabezado",
    async (valor) => {
      const respuesta = await app.inject({ url: `/ejemplo/con-valor/${valor}` });
      expect(respuesta.statusCode).toBe(503);
      expect(respuesta.json().codigo).toBe("de-ejemplo");
      expect(respuesta.headers).not.toHaveProperty("retry-after");
    },
  );

  it("REQ-PLA-003: sin ese dato, tampoco", async () => {
    const respuesta = await app.inject({ url: "/ejemplo/sin-valor" });
    expect(respuesta.statusCode).toBe(503);
    expect(respuesta.headers).not.toHaveProperty("retry-after");
  });

  it("REQ-PLA-003: un error que no es ErrorDeDominio sigue dando 500 y no lo lleva, aunque traiga el dato", async () => {
    const respuesta = await app.inject({ url: "/ejemplo/no-controlado" });
    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.json().codigo).toBe("error-interno");
    expect(respuesta.headers).not.toHaveProperty("retry-after");
  });

  it("REQ-PLA-003: el cuerpo y el log son los mismos con el dato y sin él", async () => {
    const lineas = () =>
      escrito
        .split("\n")
        .filter(Boolean)
        .map((linea) => JSON.parse(linea) as Record<string, unknown>)
        .filter((linea) => linea.msg === "solicitud rechazada");
    const con = await app.inject({ url: "/ejemplo/con-valor/tres" });
    const sin = await app.inject({ url: "/ejemplo/sin-valor" });
    for (const [respuesta, instance] of [
      [con, "/ejemplo/con-valor/tres"],
      [sin, "/ejemplo/sin-valor"],
    ] as const) {
      expect(respuesta.json()).toEqual({
        type: "https://crm-ferroviario.ar/problemas/de-ejemplo",
        title: "Rechazo de ejemplo",
        status: 503,
        detail: "Volvé después",
        codigo: "de-ejemplo",
        instance,
        traceId: respuesta.headers["x-trace-id"],
      });
    }
    const [delCon, delSin] = lineas();
    expect(delCon).toMatchObject({ level: 40, codigo: "de-ejemplo", status: 503 });
    expect(Object.keys(delCon ?? {})).toEqual(Object.keys(delSin ?? {}));
    expect(lineas()).toHaveLength(2);
  });
});

describe("el OpenAPI", () => {
  type Respuesta = { description: string; headers?: Record<string, { description?: string; schema?: object }> };
  type Operacion = { security?: unknown; responses: Record<string, Respuesta> };

  it("REQ-PLA-003: toda ruta con permiso documenta el 503 `auditoria-ocupada` con Retry-After, sin perder el que ya declaraba", async () => {
    const { paths } = (await app.inject({ url: "/api/openapi.json" })).json() as {
      paths: Record<string, Record<string, Operacion>>;
    };
    const operaciones = Object.entries(paths).flatMap(([ruta, metodos]) =>
      Object.entries(metodos).map(([metodo, operacion]) => ({ ruta: `${metodo} ${ruta}`, operacion })),
    );
    const conPermiso = operaciones.filter(({ operacion }) => operacion.security);
    expect(conPermiso.length).toBeGreaterThan(50);
    for (const { ruta, operacion } of conPermiso) {
      const respuesta = operacion.responses["503"];
      expect(respuesta?.description ?? "sin documentar", ruta).toContain("auditoria-ocupada");
      expect(respuesta?.headers?.["Retry-After"], ruta).toMatchObject({ schema: { type: "integer", minimum: 1 } });
    }
    for (const { ruta, operacion } of operaciones.filter(({ operacion }) => !operacion.security)) {
      expect(operacion.responses["503"]?.headers, ruta).toBeUndefined();
    }
    // La ruta que ya tenía un 503 por otra causa la sigue diciendo.
    const conFotos = paths["/bienes/observaciones"]?.post?.responses["503"]?.description;
    expect(conFotos).toContain("almacen-no-configurado");
    expect(conFotos).toContain("auditoria-ocupada");
  });
});
