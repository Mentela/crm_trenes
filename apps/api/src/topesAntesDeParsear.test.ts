// Topes de las subidas del PDF de la constatación antes de leer el cuerpo (REQ-BIE-007; T1-317): la cuenta pasa al
// gancho `preParsing` (después de la identidad, antes de leer el cuerpo), con tope de tamaño y tope de pedidos en curso
// por usuario. La app se arma con `crearApp` como en el arranque, con el plugin de bienes montado bajo su prefijo, contra
// una base efímera migrada (nunca mocks de la base) y un doble del almacén que cuenta las subidas y que el test puede
// retener: responde cuando el test lo suelta, sin `setTimeout` como sincronización. Los casos que necesitan que el cuerpo
// no se lea escuchan en un puerto y escriben el pedido a mano (`inject` entrega el cuerpo entero).
import { createHash } from "node:crypto";
import { Agent, request as pedirHttp } from "node:http";
import { connect, type Socket } from "node:net";
import { getDefaultHighWaterMark } from "node:stream";
import type { Almacen, ArchivoGuardado } from "@crm/archivos";
import { crearPluginDeBienes } from "@crm/bienes/http";
import { crearDb, sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { montarBajoSuPrefijo } from "./composicion.ts";
import {
  MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO,
  REINTENTAR_SUBIDA_EN_CURSO_EN_SEGUNDOS,
} from "./limiteDeSubidasDeLaConstatacion.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";
import {
  type ContadorEnCurso,
  crearContadorEnCurso,
  instalarTopesAntesDeParsear,
  type PlazosDelCuerpo,
  topeEnCurso,
} from "./topesAntesDeParsear.ts";

const CONCESIONARIO = USUARIOS_DE_EJEMPLO.concesionario;
/** Otro usuario de la misma concesionaria, con el mismo alcance. */
const COLEGA: Usuario = { ...CONCESIONARIO, id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7b01", nombre: "Colega" };
/** Un concesionario de otra empresa: los reclamos de la concesionaria le dan 404. */
const OTRA_EMPRESA: Usuario = {
  ...CONCESIONARIO,
  id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7b02",
  nombre: "Otra concesionaria",
  empresa: "otra-concesionaria",
};
/** De la concesionaria, con alcance solo sobre el ramal C-3: un reclamo del C-4 está fuera de su alcance (404). */
const SOLO_C3: Usuario = {
  ...CONCESIONARIO,
  id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7b03",
  nombre: "Inspección del C-3",
  alcance: { ...CONCESIONARIO.alcance, ramales: ["c3"] },
};

const VENTANA_MS = 60_000;
/**
 * Cuánto se espera, con la máquina cargada, a preparar la base y a mandar un cuerpo por partes de más de 10 MiB (T1-620). No
 * mide el corte: eso lo dicen el 413 de un cuerpo que no termina nunca y los relojes de la API, que ahí no llegan a vencer.
 */
const PLAZO_CON_CARGA_MS = 240_000;
const RECLAMOS = "/bienes/reclamos";
const CONSTATACION = "POST /bienes/reclamos/:id/constatacion";

let base: BaseDePrueba;
let emitir: (usuario: Usuario) => Promise<string>;
let verificar: Awaited<ReturnType<typeof identidadDePrueba>>["verificar"];
const abiertas: FastifyInstance[] = [];
const reloj = relojFijo("2027-03-12T15:00:00Z");

// ---------------------------------------------------------------------------------------------------------------------
// Señales del test: una promesa que se cumple cuando algo pasó N veces (sin esperas por tiempo)

function crearSenal() {
  let veces = 0;
  let avisos: { n: number; avisar: () => void }[] = [];
  return {
    dar() {
      veces++;
      avisos = avisos.filter((aviso) => {
        if (veces < aviso.n) return true;
        aviso.avisar();
        return false;
      });
    },
    /** Se cumple cuando la señal se dio `n` veces en total. */
    llego(n: number) {
      return new Promise<void>((avisar) => {
        if (veces >= n) avisar();
        else avisos.push({ n, avisar });
      });
    },
  };
}

/** Retiene lo que pasa por `pasar` hasta que el test lo suelta, en orden de llegada. */
function crearRetencion() {
  let activa = false;
  const esperando: (() => void)[] = [];
  const llegadas = crearSenal();
  return {
    activar() {
      activa = true;
    },
    async pasar() {
      if (!activa) return;
      const espera = new Promise<void>((soltar) => esperando.push(soltar));
      llegadas.dar();
      await espera;
    },
    llegaron: (n: number) => llegadas.llego(n),
    soltarUna() {
      esperando.shift()?.();
    },
    soltarTodas() {
      activa = false;
      for (const soltar of esperando.splice(0)) soltar();
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// El doble del almacén

const subidas: string[] = [];
const guardados = new Map<string, { contenido: Uint8Array; huella: string }>();
let retencionDelAlmacen = crearRetencion();
let almacenFalla = false;

const almacen: Almacen = {
  prepararBucket: async () => {},
  async subir({ clave, tipo, contenido }): Promise<ArchivoGuardado> {
    await retencionDelAlmacen.pasar();
    if (almacenFalla) throw new Error("el almacén no responde");
    subidas.push(clave);
    const huella = createHash("sha256").update(contenido).digest("hex");
    const version = `v${subidas.length}`;
    guardados.set(`${clave}@${version}`, { contenido, huella });
    return {
      clave,
      version,
      huella,
      tipo: tipo as ArchivoGuardado["tipo"],
      tamano: contenido.length,
      modoBloqueo: "COMPLIANCE",
      bloqueadoHasta: new Date("2060-01-01T00:00:00Z"),
    };
  },
  async leer({ clave, version }) {
    const guardado = guardados.get(`${clave}@${version}`);
    if (!guardado) throw new Error(`no está ${clave}@${version}`);
    return {
      clave,
      version,
      huella: guardado.huella,
      tipo: "application/pdf",
      tamano: guardado.contenido.length,
      contenido: guardado.contenido,
    };
  },
  urlFirmada: async ({ clave, version }) => `https://almacen.invalid/${clave}?version=${version}`,
};

// ---------------------------------------------------------------------------------------------------------------------
// La app

/** Líneas, ramales y tramos del anexo I donde van los bienes. */
async function cargarRed() {
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
    await darDeAltaRamal(trx, { id: "c4", linea: "belgrano", nombre: "Ramal C-4" });
  });
  await sql`
    insert into red_ferroviaria.tramos
      (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina, origen_fila, vigente_desde)
    values ('belgrano', 'c3', 0, 100, 'anexo-i', 'belgrano', 30, 1, '2024-01-01'),
           ('belgrano', 'c4', 0, 100, 'anexo-i', 'belgrano', 30, 2, '2024-01-01')`.execute(base.db);
}

type AppDePrueba = {
  app: FastifyInstance;
  enCurso: ContadorEnCurso;
  /** `bodyLimit` de la ruta del acta, como lo registró Fastify. */
  limiteDelActa: number;
  /** Se da cada vez que un pedido de la constatación pasó el gancho de los topes (un hook posterior al nuestro). */
  pasoElGancho: ReturnType<typeof crearSenal>;
  /** Se da cada vez que corrió `onRequestAbort` (después del nuestro). */
  cortado: ReturnType<typeof crearSenal>;
  /** Se da cada vez que se cerró la conexión de un pedido de la constatación (después de lo que hace el gancho). */
  conexionCerrada: ReturnType<typeof crearSenal>;
  /** Se da cada vez que corrió `onSend` en un pedido de la constatación (después del nuestro). */
  enviado: ReturnType<typeof crearSenal>;
  /** Retiene la respuesta 404 antes de mandarla, hasta que el test la suelta. */
  retencionDel404: ReturnType<typeof crearRetencion>;
};

/** La app con el plugin de bienes, el doble del almacén y el límite inyectado (ventana y contador en curso). */
async function appCon(limite: {
  pedidos: number;
  ventanaMs: number;
  enCurso?: ContadorEnCurso;
  /** Retiene la verificación del token (el `onRequest` asíncrono de la identidad) hasta que el test la suelta. */
  retencionDeLaIdentidad?: ReturnType<typeof crearRetencion>;
  /** Sin esto, los de la API. */
  plazosDelCuerpo?: PlazosDelCuerpo;
}) {
  const enCurso = limite.enCurso ?? crearContadorEnCurso({ maximo: 1 });
  const bienes = crearPluginDeBienes({
    db: crearDb(base.poolApp),
    consultasDeRed: crearConsultasDeRed(),
    almacen,
    reloj,
  });
  const retencionDeLaIdentidad = limite.retencionDeLaIdentidad;
  const app = crearApp({
    db: base.dbApp,
    verificar: retencionDeLaIdentidad
      ? async (token) => {
          await retencionDeLaIdentidad.pasar();
          return verificar(token);
        }
      : verificar,
    modulos: [montarBajoSuPrefijo({ nombre: "bienes", prefijo: "/bienes" }, bienes)],
    limiteDeSubidasDeLaConstatacion: { pedidos: limite.pedidos, ventanaMs: limite.ventanaMs, reloj, enCurso },
    ...(limite.plazosDelCuerpo ? { plazosDelCuerpo: limite.plazosDelCuerpo } : {}),
  });
  const limites = new Map<string, number>();
  app.addHook("onRoute", (ruta) => {
    if (ruta.bodyLimit !== undefined) limites.set(`${String(ruta.method)} ${ruta.url}`, ruta.bodyLimit);
  });
  // Hooks del test, registrados después de los de crearApp: corren después de los del límite.
  const pasoElGancho = crearSenal();
  const cortado = crearSenal();
  const conexionCerrada = crearSenal();
  const enviado = crearSenal();
  const retencionDel404 = crearRetencion();
  app.addHook("preParsing", async (request, reply, cuerpo) => {
    if (request.routeOptions.url?.includes("/constatacion")) {
      reply.raw.once("close", () => conexionCerrada.dar());
      pasoElGancho.dar();
    }
    return cuerpo;
  });
  app.addHook("onRequestAbort", async (_request) => cortado.dar());
  app.addHook("onSend", async (request, reply, cuerpo) => {
    if (request.routeOptions.url?.includes("/constatacion")) enviado.dar();
    if (reply.statusCode === 404) await retencionDel404.pasar();
    return cuerpo;
  });
  abiertas.push(app);
  await app.ready();
  const limiteDelActa = limites.get(CONSTATACION);
  if (limiteDelActa === undefined) throw new Error("la ruta del acta no declara bodyLimit");
  return {
    app,
    enCurso,
    limiteDelActa,
    pasoElGancho,
    cortado,
    conexionCerrada,
    enviado,
    retencionDel404,
  } satisfies AppDePrueba;
}

async function escuchar(app: FastifyInstance): Promise<number> {
  await app.listen({ port: 0, host: "127.0.0.1" });
  const direccion = app.server.address();
  if (direccion === null || typeof direccion === "string") throw new Error("sin puerto");
  return direccion.port;
}

async function pedir(app: FastifyInstance, usuario: Usuario | null, url: string, cuerpo?: object) {
  return app.inject({
    method: "POST",
    url,
    headers: usuario ? { authorization: `Bearer ${await emitir(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

let actas = 0;
const comoPdf = (texto: string) => ({
  tipo: "application/pdf",
  contenido: Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`).toString("base64"),
});
const acta = () => ({
  estadoConstatado: "regular",
  constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
  fechaDeConstatacion: "2027-03-12",
  archivo: comoPdf(`Acta de constatación N.º ${++actas}`),
});
const comunicacion = () => ({
  medio: "nota_con_cargo",
  destinatarios: ["cnrt"],
  fechaDeEnvio: "2027-03-12",
  constanciaDeEnvio: comoPdf(`Nota con cargo N.º ${++actas}`),
});

const adjuntar = (app: FastifyInstance, usuario: Usuario | null, id: string) =>
  pedir(app, usuario, `${RECLAMOS}/${id}/constatacion`, acta());
const comunicar = (app: FastifyInstance, usuario: Usuario | null, id: string) =>
  pedir(app, usuario, `${RECLAMOS}/${id}/constatacion/comunicaciones`, comunicacion());

/** Bienes de cada ramal y empresa, para los reclamos. */
const bienes: { c3: string; c4: string; otraEmpresa: string } = { c3: "", c4: "", otraEmpresa: "" };

async function crear(app: FastifyInstance, usuario: Usuario, url: string, cuerpo: object) {
  const respuesta = await pedir(app, usuario, url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return (respuesta.json() as { id: string }).id;
}

const bien = (app: FastifyInstance, usuario: Usuario, ramal: string) =>
  crear(app, usuario, "/bienes/inventario", {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: `Estación del km 20 del ${ramal}`,
    ramal,
    km: 20,
    estado: "regular",
  });

/** Un reclamo nuevo, sin acta, sobre el bien (por omisión, del C-3 de la concesionaria). */
const reclamoNuevo = (app: FastifyInstance, bienId = bienes.c3, usuario: Usuario = CONCESIONARIO) =>
  crear(app, usuario, RECLAMOS, {
    bienId,
    fecha: "2027-03-12",
    referencia: "Nota CNRT GI 12/2027",
    descripcion: "Durmientes en mal estado en el andén",
    estadoConstatado: "regular",
  });

// ---------------------------------------------------------------------------------------------------------------------
// Pedidos escritos a mano sobre un socket

/** Espera a que el socket acepte más datos, o a que se cierre (sin dejar oyentes colgados). */
const sinPresion = (socket: Socket) =>
  new Promise<void>((seguir) => {
    const listo = () => {
      socket.off("drain", listo).off("close", listo);
      seguir();
    };
    socket.on("drain", listo).on("close", listo);
  });

type RespuestaCruda = { estado: number; encabezados: Record<string, string>; cuerpo: string };

/**
 * Manda la cabecera de un POST y las partes del cuerpo que se le pasen, sin terminarlo si `terminar` es falso. Devuelve
 * la respuesta (cuando llega entera, sin esperar a que el cuerpo del pedido termine) y si la conexión se cerró.
 */
async function pedidoCrudo(
  puerto: number,
  opciones: {
    usuario: Usuario;
    url: string;
    encabezados: Record<string, string>;
    partes?: Buffer[];
  },
) {
  const token = await emitir(opciones.usuario);
  const socket = connect(puerto, "127.0.0.1");
  socket.on("error", () => {});
  const cerrada = new Promise<void>((avisar) => socket.on("close", () => avisar()));
  const respuesta = new Promise<RespuestaCruda>((resolver, rechazar) => {
    let recibido = Buffer.alloc(0);
    const leer = (parte: Buffer) => {
      recibido = Buffer.concat([recibido, parte]);
      const fin = recibido.indexOf("\r\n\r\n");
      if (fin < 0) return;
      const [primera, ...lineas] = recibido.subarray(0, fin).toString("latin1").split("\r\n");
      const encabezados = Object.fromEntries(
        lineas.map((linea) => {
          const dos = linea.indexOf(":");
          return [linea.slice(0, dos).trim().toLowerCase(), linea.slice(dos + 1).trim()];
        }),
      );
      const largo = Number(encabezados["content-length"] ?? 0);
      const cuerpo = recibido.subarray(fin + 4);
      if (cuerpo.length < largo) return;
      socket.off("data", leer);
      resolver({ estado: Number(primera?.split(" ")[1]), encabezados, cuerpo: cuerpo.toString("utf8") });
    };
    socket.on("data", leer);
    socket.on("close", () => rechazar(new Error(`se cerró sin respuesta: ${recibido.toString("latin1")}`)));
  });
  const cabecera = [
    `POST ${opciones.url} HTTP/1.1`,
    "Host: 127.0.0.1",
    `Authorization: Bearer ${token}`,
    "Content-Type: application/json",
    ...Object.entries(opciones.encabezados).map(([nombre, valor]) => `${nombre}: ${valor}`),
    "",
    "",
  ].join("\r\n");
  socket.write(cabecera);
  const chunked = opciones.encabezados["Transfer-Encoding"] === "chunked";
  for (const parte of opciones.partes ?? []) {
    if (socket.destroyed) break;
    const escrita = chunked
      ? socket.write(Buffer.concat([Buffer.from(`${parte.length.toString(16)}\r\n`), parte, Buffer.from("\r\n")]))
      : socket.write(parte);
    if (!escrita) await sinPresion(socket);
  }
  return { respuesta, cerrada, socket };
}

const PARTE_DE_UN_ACTA = Buffer.from('{"estadoConstatado":"regular","archivo":{"tipo":"application/pdf","contenido":"');

beforeAll(async () => {
  base = await baseMigrada();
  await cargarRed();
  const identidad = await identidadDePrueba();
  verificar = identidad.verificar;
  emitir = (usuario) => identidad.emisor.tokenDe(usuario);
  const { app } = await appCon({ pedidos: 100, ventanaMs: VENTANA_MS });
  bienes.c3 = await bien(app, CONCESIONARIO, "c3");
  bienes.c4 = await bien(app, CONCESIONARIO, "c4");
  bienes.otraEmpresa = await bien(app, OTRA_EMPRESA, "c3");
}, PLAZO_CON_CARGA_MS);

afterAll(async () => {
  retencionDelAlmacen.soltarTodas();
  for (const app of abiertas) await app.close();
  await base?.cerrar();
});

describe("topes de las subidas de la constatación antes de leer el cuerpo (T1-317)", () => {
  it("REQ-BIE-007: el tope corre después de la identidad y antes de leer el cuerpo: con la ventana llena, un pedido cuyo cuerpo por partes no termina recibe 429 y la conexión se cierra", async () => {
    const { app } = await appCon({ pedidos: 1, ventanaMs: VENTANA_MS });
    const id = await reclamoNuevo(app);
    const puerto = await escuchar(app);
    expect((await adjuntar(app, CONCESIONARIO, id)).statusCode).toBe(201);
    const antes = subidas.length;

    // Cuenta por el usuario que dejó la identidad (si el gancho corriera antes de `onRequest`, no habría a quién
    // contar y el pedido esperaría su cuerpo) y responde sin esperar el cuerpo, que nunca termina.
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `${RECLAMOS}/${id}/constatacion/comunicaciones`,
      encabezados: { "Transfer-Encoding": "chunked" },
      partes: [PARTE_DE_UN_ACTA],
    });
    const respuesta = await pedido.respuesta;
    expect(respuesta.estado, respuesta.cuerpo).toBe(429);
    expect(respuesta.encabezados["content-type"]).toMatch(/^application\/problem\+json/);
    expect(respuesta.encabezados.connection).toBe("close");
    expect(respuesta.encabezados["retry-after"]).toBe("60");
    expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ codigo: "demasiadas-subidas-de-la-constatacion" });
    await pedido.cerrada;
    expect(subidas.length).toBe(antes);
  });

  it("REQ-BIE-007: un cuerpo que no pasa el esquema (400) cuenta: con el tope en N, N pedidos inválidos y el siguiente válido da 429", async () => {
    const tope = 2;
    const { app } = await appCon({ pedidos: tope, ventanaMs: VENTANA_MS });
    const id = await reclamoNuevo(app);
    for (let i = 0; i < tope; i++) {
      // Una lista donde va un objeto: el esquema de la ruta lo rechaza antes del manejador.
      const invalido = await pedir(app, CONCESIONARIO, `${RECLAMOS}/${id}/constatacion`, [acta()]);
      expect(invalido.statusCode, invalido.body).toBe(400);
    }
    const valido = await adjuntar(app, CONCESIONARIO, id);
    expect(valido.statusCode, valido.body).toBe(429);
    expect(valido.json()).toMatchObject({ codigo: "demasiadas-subidas-de-la-constatacion" });
  });

  it("REQ-BIE-007: un Content-Length mayor que el bodyLimit de la ruta da 413 sin leer el cuerpo, cierra la conexión y cuenta", async () => {
    const { app, limiteDelActa } = await appCon({ pedidos: 1, ventanaMs: VENTANA_MS });
    const id = await reclamoNuevo(app);
    const puerto = await escuchar(app);
    // Solo la cabecera: el cuerpo anunciado no se manda nunca.
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `${RECLAMOS}/${id}/constatacion`,
      encabezados: { "Content-Length": String(limiteDelActa + 1) },
    });
    const respuesta = await pedido.respuesta;
    expect(respuesta.estado, respuesta.cuerpo).toBe(413);
    expect(respuesta.encabezados["content-type"]).toMatch(/^application\/problem\+json/);
    expect(respuesta.encabezados.connection).toBe("close");
    expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ status: 413, codigo: "http-413" });
    await pedido.cerrada;
    // Contó: el pedido válido siguiente ya no entra en la ventana.
    const valido = await adjuntar(app, CONCESIONARIO, id);
    expect(valido.statusCode, valido.body).toBe(429);
  });

  it("REQ-BIE-007: un cuerpo por partes se corta con 413 apenas pasa el bodyLimit de la ruta, sin esperar a que termine", {
    timeout: PLAZO_CON_CARGA_MS,
  }, async () => {
    const { app, limiteDelActa, enCurso } = await appCon({
      pedidos: 100,
      ventanaMs: VENTANA_MS,
      // Vencen después que el test: si algo cierra la conexión, es el corte por tamaño y no el minuto sin datos.
      plazosDelCuerpo: { sinDatosMs: 2 * PLAZO_CON_CARGA_MS, totalMs: 2 * PLAZO_CON_CARGA_MS },
    });
    const id = await reclamoNuevo(app);
    const puerto = await escuchar(app);
    const mib = Buffer.alloc(1024 * 1024, "A");
    const partes = [PARTE_DE_UN_ACTA, ...Array.from({ length: Math.ceil(limiteDelActa / mib.length) + 1 }, () => mib)];
    // El cuerpo pasa el límite y no termina nunca (no se manda la parte final de largo 0).
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `${RECLAMOS}/${id}/constatacion`,
      encabezados: { "Transfer-Encoding": "chunked" },
      partes,
    });
    const respuesta = await pedido.respuesta;
    expect(respuesta.estado, respuesta.cuerpo).toBe(413);
    expect(respuesta.encabezados.connection).toBe("close");
    await pedido.cerrada;
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(0);
  });

  it("REQ-BIE-007: con el almacén retenido, el pedido que pasa el tope en curso da 429 demasiadas-subidas-en-curso con Retry-After, sin subir ni tocar la base; al soltar uno, el siguiente pasa; otro usuario no se ve afectado", async () => {
    retencionDelAlmacen = crearRetencion();
    retencionDelAlmacen.activar();
    const { app, enCurso } = await appCon({ pedidos: 100, ventanaMs: VENTANA_MS });
    const [uno, dos, tres] = [await reclamoNuevo(app), await reclamoNuevo(app), await reclamoNuevo(app)];

    const primero = adjuntar(app, CONCESIONARIO, uno);
    await retencionDelAlmacen.llegaron(1);
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(1);

    // Por cualquiera de las dos rutas: 429 sin llegar al almacén.
    const antes = subidas.length;
    for (const pasado of [await adjuntar(app, CONCESIONARIO, dos), await comunicar(app, CONCESIONARIO, uno)]) {
      expect(pasado.statusCode, pasado.body).toBe(429);
      expect(pasado.headers["content-type"]).toMatch(/^application\/problem\+json/);
      expect(pasado.json()).toMatchObject({ status: 429, codigo: "demasiadas-subidas-en-curso" });
      expect(pasado.headers["retry-after"]).toBe(String(REINTENTAR_SUBIDA_EN_CURSO_EN_SEGUNDOS));
    }

    // El colega tiene su propio lugar: llega al almacén.
    const delColega = adjuntar(app, COLEGA, dos);
    await retencionDelAlmacen.llegaron(2);
    expect(enCurso.enCurso(COLEGA.id)).toBe(1);

    // Al soltar el primero, el siguiente del usuario pasa.
    retencionDelAlmacen.soltarUna();
    expect((await primero).statusCode).toBe(201);
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(0);
    const siguiente = adjuntar(app, CONCESIONARIO, tres);
    await retencionDelAlmacen.llegaron(3);
    retencionDelAlmacen.soltarTodas();
    expect((await siguiente).statusCode).toBe(201);
    expect((await delColega).statusCode).toBe(201);
    // Subieron el primero, el del colega y el siguiente; los dos rechazados, no.
    expect(subidas.length).toBe(antes + 3);
    expect(enCurso.claves()).toBe(0);
  });

  it("REQ-BIE-007: sin contador inyectado, la app aplica MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO, compartido por las dos rutas", async () => {
    retencionDelAlmacen = crearRetencion();
    retencionDelAlmacen.activar();
    const bienesApp = crearPluginDeBienes({
      db: crearDb(base.poolApp),
      consultasDeRed: crearConsultasDeRed(),
      almacen,
      reloj,
    });
    const app = crearApp({
      db: base.dbApp,
      verificar,
      modulos: [montarBajoSuPrefijo({ nombre: "bienes", prefijo: "/bienes" }, bienesApp)],
      limiteDeSubidasDeLaConstatacion: { pedidos: 100, ventanaMs: VENTANA_MS, reloj },
    });
    abiertas.push(app);
    await app.ready();
    const ids: string[] = [];
    for (let i = 0; i <= MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO; i++) ids.push(await reclamoNuevo(app));
    const enCurso = ids.slice(0, -1).map((id, i) => (i % 2 ? comunicar : adjuntar)(app, CONCESIONARIO, id));
    await retencionDelAlmacen.llegaron(MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO);
    const pasado = await comunicar(app, CONCESIONARIO, ids.at(-1) as string);
    expect(pasado.statusCode, pasado.body).toBe(429);
    expect(pasado.json()).toMatchObject({ codigo: "demasiadas-subidas-en-curso" });
    retencionDelAlmacen.soltarTodas();
    for (const respuesta of await Promise.all(enCurso)) expect(respuesta.statusCode, respuesta.body).toBe(201);
  });

  it("REQ-BIE-007: un pedido cortado por el cliente y uno que termina con error del manejador liberan su lugar, y uno que termina bien no lo libera dos veces", async () => {
    const { app, enCurso, pasoElGancho, cortado } = await appCon({ pedidos: 100, ventanaMs: VENTANA_MS });
    const [uno, dos, tres] = [await reclamoNuevo(app), await reclamoNuevo(app), await reclamoNuevo(app)];
    const puerto = await escuchar(app);

    // Cortado por el cliente mientras manda el cuerpo (`onRequestAbort`).
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `${RECLAMOS}/${uno}/constatacion`,
      encabezados: { "Transfer-Encoding": "chunked" },
      partes: [PARTE_DE_UN_ACTA],
    });
    pedido.respuesta.catch(() => {});
    await pasoElGancho.llego(1);
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(1);
    pedido.socket.destroy();
    await cortado.llego(1);
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(0);

    // Error del manejador: el almacén falla (502 del módulo).
    almacenFalla = true;
    try {
      const fallido = await adjuntar(app, CONCESIONARIO, uno);
      expect(fallido.statusCode, fallido.body).toBe(502);
    } finally {
      almacenFalla = false;
    }
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(0);

    // Termina bien: libera una sola vez. Si lo liberara dos veces, el contador quedaría por debajo de 0 y el segundo
    // pedido en curso pasaría.
    expect((await adjuntar(app, CONCESIONARIO, dos)).statusCode).toBe(201);
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(0);
    retencionDelAlmacen = crearRetencion();
    retencionDelAlmacen.activar();
    const retenido = adjuntar(app, CONCESIONARIO, tres);
    await retencionDelAlmacen.llegaron(1);
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(1);
    expect((await comunicar(app, CONCESIONARIO, dos)).statusCode).toBe(429);
    retencionDelAlmacen.soltarTodas();
    expect((await retenido).statusCode).toBe(201);
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(0);
    expect(enCurso.claves()).toBe(0);
  });

  it("REQ-BIE-007: un pedido que el cliente corta con el cuerpo ya entero y el manejador corriendo conserva su lugar hasta que el manejador termina", async () => {
    retencionDelAlmacen = crearRetencion();
    retencionDelAlmacen.activar();
    const { app, enCurso, conexionCerrada, enviado } = await appCon({ pedidos: 100, ventanaMs: VENTANA_MS });
    const [uno, dos] = [await reclamoNuevo(app), await reclamoNuevo(app)];
    const puerto = await escuchar(app);
    const cuerpo = Buffer.from(JSON.stringify(acta()));
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `${RECLAMOS}/${uno}/constatacion`,
      encabezados: { "Content-Length": String(cuerpo.length) },
      partes: [cuerpo],
    });
    pedido.respuesta.catch(() => {});
    await retencionDelAlmacen.llegaron(1);
    pedido.socket.destroy();
    await conexionCerrada.llego(1);
    // Fastify no llama a onRequestAbort (el pedido llegó entero) y el manejador sigue con el reclamo tomado: cortar no
    // saltea el tope.
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(1);
    const mientras = await adjuntar(app, CONCESIONARIO, dos);
    expect(mientras.statusCode, mientras.body).toBe(429);
    expect(mientras.json()).toMatchObject({ codigo: "demasiadas-subidas-en-curso" });
    // El 429 de recién ya pasó por onSend: el próximo es el del pedido cortado.
    retencionDelAlmacen.soltarTodas();
    // Cuando el manejador responde (a una conexión ya cerrada), el lugar se libera.
    await enviado.llego(2);
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(0);
    expect((await adjuntar(app, CONCESIONARIO, dos)).statusCode).toBe(201);
  });

  it("REQ-BIE-007: un pedido que el cliente corta mientras la identidad verifica el token no deja tomado un lugar en curso", async () => {
    // El contador real, con una señal cada vez que el gancho toma un lugar.
    const real = crearContadorEnCurso({ maximo: 1 });
    const tomas = crearSenal();
    const enCurso: ContadorEnCurso = {
      maximo: real.maximo,
      tomar(clave) {
        const lugar = real.tomar(clave);
        tomas.dar();
        return lugar;
      },
      enCurso: real.enCurso,
      claves: real.claves,
    };
    const retencionDeLaIdentidad = crearRetencion();
    const { app } = await appCon({ pedidos: 100, ventanaMs: VENTANA_MS, enCurso, retencionDeLaIdentidad });
    const id = await reclamoNuevo(app);
    const puerto = await escuchar(app);
    const conexionesCerradas = crearSenal();
    app.server.on("connection", (conexion: Socket) => conexion.once("close", () => conexionesCerradas.dar()));

    // El cliente manda la cabecera y corta mientras el `onRequest` de la identidad sigue verificando el token.
    retencionDeLaIdentidad.activar();
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `${RECLAMOS}/${id}/constatacion`,
      encabezados: { "Content-Length": "1000" },
    });
    pedido.respuesta.catch(() => {});
    await retencionDeLaIdentidad.llegaron(1);
    pedido.socket.destroy();
    await conexionesCerradas.llego(1);
    // La identidad termina con la conexión ya cerrada: el gancho de los topes corre igual (Fastify solo mira si ya se
    // respondió), pero no puede dejar el lugar tomado: el cuerpo de una conexión cerrada nunca llega.
    retencionDeLaIdentidad.soltarTodas();
    await tomas.llego(1);
    expect(enCurso.enCurso(CONCESIONARIO.id)).toBe(0);
    expect(enCurso.claves()).toBe(0);
    const siguiente = await adjuntar(app, CONCESIONARIO, id);
    expect(siguiente.statusCode, siguiente.body).toBe(201);
  });

  it("REQ-BIE-007: el 401 y el 403 de la identidad no cuentan para ninguno de los dos topes", async () => {
    const { app, enCurso } = await appCon({ pedidos: 1, ventanaMs: VENTANA_MS });
    const id = await reclamoNuevo(app);
    retencionDelAlmacen = crearRetencion();
    retencionDelAlmacen.activar();
    // El cnrt tiene un pedido suyo en curso... que la identidad rechaza: no toma lugar.
    for (let i = 0; i < 3; i++) {
      expect((await adjuntar(app, null, id)).statusCode).toBe(401);
      expect((await adjuntar(app, USUARIOS_DE_EJEMPLO.cnrt, id)).statusCode).toBe(403);
      expect((await comunicar(app, USUARIOS_DE_EJEMPLO.cnrt, id)).statusCode).toBe(403);
    }
    expect(enCurso.claves()).toBe(0);
    // El concesionario conserva su lugar en curso y su único pedido de la ventana.
    const propio = adjuntar(app, CONCESIONARIO, id);
    await retencionDelAlmacen.llegaron(1);
    // Con su tope en curso lleno, el cnrt sigue recibiendo 403, no 429.
    expect((await adjuntar(app, USUARIOS_DE_EJEMPLO.cnrt, id)).statusCode).toBe(403);
    retencionDelAlmacen.soltarTodas();
    const respuesta = await propio;
    expect(respuesta.statusCode, respuesta.body).toBe(201);
  });

  it("REQ-BIE-007: el 404 de un reclamo de otra empresa o fuera del alcance, que resuelve la aplicación, cuenta para la ventana", async () => {
    const { app } = await appCon({ pedidos: 2, ventanaMs: VENTANA_MS });
    const deOtraEmpresa = await reclamoNuevo(app, bienes.otraEmpresa, OTRA_EMPRESA);
    const delC4 = await reclamoNuevo(app, bienes.c4);
    const propio = await reclamoNuevo(app, bienes.c3);
    const antes = subidas.length;

    const ajeno = await adjuntar(app, SOLO_C3, deOtraEmpresa);
    expect(ajeno.statusCode, ajeno.body).toBe(404);
    const fueraDeAlcance = await comunicar(app, SOLO_C3, delC4);
    expect(fueraDeAlcance.statusCode, fueraDeAlcance.body).toBe(404);
    const enElPropio = await adjuntar(app, SOLO_C3, propio);
    expect(enElPropio.statusCode, enElPropio.body).toBe(429);
    expect(enElPropio.json()).toMatchObject({ codigo: "demasiadas-subidas-de-la-constatacion" });
    expect(subidas.length).toBe(antes);
  });

  it("REQ-BIE-007: un 404 en curso ocupa su lugar del tope en curso y lo libera al responder", async () => {
    const { app, enCurso, retencionDel404 } = await appCon({ pedidos: 100, ventanaMs: VENTANA_MS });
    const delC4 = await reclamoNuevo(app, bienes.c4);
    const propio = await reclamoNuevo(app, bienes.c3);
    retencionDel404.activar();

    const fueraDeAlcance = adjuntar(app, SOLO_C3, delC4);
    await retencionDel404.llegaron(1);
    expect(enCurso.enCurso(SOLO_C3.id)).toBe(1);
    const mientras = await adjuntar(app, SOLO_C3, propio);
    expect(mientras.statusCode, mientras.body).toBe(429);
    expect(mientras.json()).toMatchObject({ codigo: "demasiadas-subidas-en-curso" });

    retencionDel404.soltarTodas();
    expect((await fueraDeAlcance).statusCode).toBe(404);
    expect(enCurso.enCurso(SOLO_C3.id)).toBe(0);
    const despues = await adjuntar(app, SOLO_C3, propio);
    expect(despues.statusCode, despues.body).toBe(201);
  });
});

describe("contrato de los topes antes de parsear", () => {
  it("REQ-BIE-007: el OpenAPI de las dos rutas documenta la 413 y la 429 con sus dos códigos, y las demás rutas no", async () => {
    const { app } = await appCon({ pedidos: 100, ventanaMs: VENTANA_MS });
    const contrato = (await app.inject({ method: "GET", url: "/api/openapi.json" })).json();
    for (const camino of ["/bienes/reclamos/{id}/constatacion", "/bienes/reclamos/{id}/constatacion/comunicaciones"]) {
      const respuestas = contrato.paths[camino].post.responses;
      expect(Object.keys(respuestas["413"].content), camino).toEqual(["application/problem+json"]);
      expect(respuestas["429"].description).toContain("demasiadas-subidas-de-la-constatacion");
      expect(respuestas["429"].description).toContain("demasiadas-subidas-en-curso");
      expect(respuestas["429"].headers["Retry-After"]).toBeDefined();
    }
    expect(contrato.paths["/bienes/reclamos/{id}/constatacion/confirmacion"].post.responses["413"]).toBeUndefined();
  });
});

describe("contador de pedidos en curso", () => {
  it("REQ-BIE-007: cuenta por clave hasta el máximo, cada lugar se libera una sola vez y una clave sin lugares no queda en memoria", () => {
    const contador = crearContadorEnCurso({ maximo: 2 });
    const a = contador.tomar("a");
    const b = contador.tomar("a");
    expect(a).toEqual({ liberar: expect.any(Function) });
    expect(b).toEqual({ liberar: expect.any(Function) });
    expect(contador.tomar("a")).toBeNull();
    expect(contador.tomar("otra")).toEqual({ liberar: expect.any(Function) });
    a?.liberar();
    a?.liberar();
    expect(contador.enCurso("a")).toBe(1);
    expect(contador.tomar("a")).toEqual({ liberar: expect.any(Function) });
    expect(contador.tomar("a")).toBeNull();
    expect(() => crearContadorEnCurso({ maximo: 0 })).toThrow();
    const solo = crearContadorEnCurso({ maximo: 1 });
    solo.tomar("x")?.liberar();
    expect(solo.claves()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// El reloj de recepción del cuerpo al responder (T1-340)

describe("el reloj de recepción del cuerpo al responder sin leerlo (T1-340)", () => {
  /** Plazos cortos: vencen bien antes de que el test mande el pedido siguiente por la misma conexión. */
  const PLAZOS = { sinDatosMs: 100, totalMs: 200 };
  /** Más que los plazos: el momento en que, sin el arreglo, el reloj ya habría cerrado la conexión. */
  const PASADO_EL_PLAZO_MS = 3 * PLAZOS.totalMs;
  /** Cota para que una conexión colgada se cierre: holgada respecto de los plazos y muy por debajo del keep-alive. */
  const COTA_DE_CIERRE_MS = 5_000;
  /**
   * Un cuerpo que llega entero (el parser HTTP de Node lo termina) pero no entra en los búferes del flujo vigilado, que
   * nadie lee porque la API responde 415 sin parsear: así el flujo nunca termina y solo el arreglo evita que el reloj
   * corte la conexión. Más chico, el flujo termina solo y el reloj se apaga como antes; mucho más grande, Node deja de
   * leer el socket y el cuerpo no llega entero (es el caso del cuerpo incompleto).
   */
  const CUERPO_ENTERO_SIN_LEER = Buffer.alloc(Math.floor(2.5 * getDefaultHighWaterMark(false)), 97);

  /** Una app mínima con el gancho de los topes, un usuario fijo, un tope en curso y el log de `warn` capturado. */
  async function appDelReloj() {
    const logs: string[] = [];
    const app = Fastify({ logger: { level: "warn", stream: { write: (linea: string) => logs.push(linea) } } });
    abiertas.push(app);
    app.decorateRequest("usuario", null);
    app.addHook("onRequest", async (request) => {
      request.usuario = CONCESIONARIO;
    });
    const enCurso = crearContadorEnCurso({ maximo: 5 });
    instalarTopesAntesDeParsear(
      app,
      [
        {
          nombre: "con cuerpo",
          alcanza: (ruta) => ruta.metodo === "POST",
          topes: [
            topeEnCurso(enCurso, {
              error: () => new ErrorDeDominio({ codigo: "en-curso", titulo: "En curso", estado: 429 }),
              reintentarEnSegundos: 1,
            }),
          ],
        },
      ],
      { plazosDelCuerpo: PLAZOS },
    );
    // Solo JSON (y texto): un `application/octet-stream` da 415 sin leer el cuerpo.
    app.post("/x", { bodyLimit: 4 * 1024 * 1024 }, async () => ({ llego: true }));
    app.get("/y", async () => ({ ok: true }));
    const puerto = await escuchar(app);
    const vencio = () => logs.filter((linea) => linea.includes("venció el plazo para recibir el cuerpo")).length;
    return { app, puerto, enCurso, vencio };
  }

  type Respuesta = { estado: number; socket: Socket; reusado: boolean };

  /** Un pedido por el agente (con keep-alive y un solo socket), que se resuelve con la respuesta entera. */
  const pedirConAgente = (
    agente: Agent,
    puerto: number,
    pedido: { metodo: string; ruta: string; cuerpo?: Buffer; tipo?: string },
  ) =>
    new Promise<Respuesta>((resolver, rechazar) => {
      const req = pedirHttp(
        {
          host: "127.0.0.1",
          port: puerto,
          method: pedido.metodo,
          path: pedido.ruta,
          agent: agente,
          headers: pedido.cuerpo
            ? { "content-type": pedido.tipo ?? "application/json", "content-length": String(pedido.cuerpo.length) }
            : {},
        },
        (res) => {
          res.resume();
          res.on("end", () =>
            resolver({ estado: res.statusCode ?? 0, socket: req.socket as Socket, reusado: req.reusedSocket }),
          );
        },
      );
      req.on("error", rechazar);
      req.end(pedido.cuerpo);
    });

  const esperar = (ms: number) => new Promise<void>((seguir) => setTimeout(seguir, ms));

  /** Se cumple con `true` si la conexión se cierra antes de la cota, o con `false` si sigue abierta. */
  const cerradaAntesDe = (cerrada: Promise<void>, ms: number) =>
    Promise.race([cerrada.then(() => true), esperar(ms).then(() => false)]);

  it("REQ-PLA-010: un 415 con el cuerpo completo sin leer desarma el reloj: pasado el plazo, el pedido siguiente por la misma conexión keep-alive termina bien", async () => {
    const { puerto, enCurso, vencio } = await appDelReloj();
    const agente = new Agent({ keepAlive: true, maxSockets: 1 });
    try {
      const primero = await pedirConAgente(agente, puerto, {
        metodo: "POST",
        ruta: "/x",
        cuerpo: CUERPO_ENTERO_SIN_LEER,
        tipo: "application/octet-stream",
      });
      expect(primero.estado).toBe(415);
      expect(enCurso.claves()).toBe(0);
      await esperar(PASADO_EL_PLAZO_MS);
      const segundo = await pedirConAgente(agente, puerto, { metodo: "GET", ruta: "/y" });
      expect(segundo.estado).toBe(200);
      expect(segundo.reusado).toBe(true);
      expect(segundo.socket).toBe(primero.socket);
      expect(vencio()).toBe(0);
    } finally {
      agente.destroy();
    }
  });

  it("REQ-PLA-010: un 415 con el cuerpo a medio mandar no deja la conexión abierta sin plazo: el reloj la cierra al vencer", async () => {
    const { puerto, enCurso, vencio } = await appDelReloj();
    const socket = connect(puerto, "127.0.0.1");
    socket.on("error", () => {});
    const cerrada = new Promise<void>((avisar) => socket.on("close", () => avisar()));
    const respuesta = new Promise<string>((resolver) => {
      let recibido = "";
      socket.on("data", (parte: Buffer) => {
        recibido += parte.toString("latin1");
        if (recibido.includes("\r\n\r\n")) resolver(recibido);
      });
    });
    socket.write(
      [
        "POST /x HTTP/1.1",
        "Host: 127.0.0.1",
        "Content-Type: application/octet-stream",
        "Content-Length: 1000",
        "",
        "0123456789",
      ].join("\r\n"),
    );
    expect((await respuesta).split("\r\n")[0]).toBe("HTTP/1.1 415 Unsupported Media Type");
    expect(enCurso.claves()).toBe(0);
    expect(await cerradaAntesDe(cerrada, COTA_DE_CIERRE_MS)).toBe(true);
    expect(vencio()).toBe(1);
  });

  it("REQ-PLA-010: un cuerpo que deja de llegar sin respuesta sigue cortándose al vencer el plazo, y libera su lugar", async () => {
    const { puerto, enCurso, vencio } = await appDelReloj();
    const socket = connect(puerto, "127.0.0.1");
    socket.on("error", () => {});
    const cerrada = new Promise<void>((avisar) => socket.on("close", () => avisar()));
    socket.write(
      [
        "POST /x HTTP/1.1",
        "Host: 127.0.0.1",
        "Content-Type: application/json",
        "Content-Length: 1000",
        "",
        '{"a":',
      ].join("\r\n"),
    );
    expect(await cerradaAntesDe(cerrada, COTA_DE_CIERRE_MS)).toBe(true);
    expect(enCurso.claves()).toBe(0);
    expect(vencio()).toBe(1);
  });
});
