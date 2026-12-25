// Tope común antes de parsear para toda ruta con cuerpo grande (REQ-PLA-010; T1-319): la regla vive en el mismo gancho
// `preParsing` de T1-317 y alcanza a toda ruta cuyo `bodyLimit` pasa `UMBRAL_DE_CUERPO_GRANDE`, sin tocar los módulos.
// Aplica el tope de tamaño antes de parsear y un tope de pedidos en curso por usuario, uno solo y compartido por todas
// las rutas alcanzadas (las de la constatación incluidas, que además siguen con los topes de T1-317).
//
// La app se arma con `crearApp` como en el arranque, con los plugins de bienes, sucesos y tráfico montados bajo su
// prefijo, contra una base efímera migrada (nunca mocks de la base). El manejador de las rutas que el test elige es un
// doble: un gancho `preValidation` del test (después de leer el cuerpo, con el lugar ya tomado) que espera a que el test
// lo suelte y entonces responde, falla o deja seguir al manejador real; sin `setTimeout` como sincronización. Los casos
// que necesitan que el cuerpo no se lea escuchan en un puerto y escriben el pedido a mano (`inject` lo entrega entero).
import { createHash, randomUUID } from "node:crypto";
import { connect, type Socket } from "node:net";
import type { Almacen, ArchivoGuardado } from "@crm/archivos";
import { crearPluginDeBienes } from "@crm/bienes/http";
import { crearDb, sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import { crearPluginDeSucesos } from "@crm/sucesos/http";
import { crearPluginDeTrafico } from "@crm/trafico/http";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos, montarBajoSuPrefijo } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO } from "./limiteDeSubidasDeLaConstatacion.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";
import {
  alcanzaElTopeDeCuerposGrandes,
  MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO,
  REINTENTAR_CUERPO_GRANDE_EN_CURSO_EN_SEGUNDOS,
  reglaDeCuerposGrandes,
  UMBRAL_DE_CUERPO_GRANDE,
} from "./topeDeCuerposGrandes.ts";
import {
  type ContadorEnCurso,
  crearContadorEnCurso,
  instalarTopesAntesDeParsear,
  PLAZOS_DEL_CUERPO,
  type PlazosDelCuerpo,
  type ReglaAntesDeParsear,
} from "./topesAntesDeParsear.ts";

const CONCESIONARIO = USUARIOS_DE_EJEMPLO.concesionario;
/** Otro usuario de la misma concesionaria, con el mismo alcance. */
const COLEGA: Usuario = { ...CONCESIONARIO, id: "7a2c1a52-6c1e-4d8a-9a0e-0c3a1f0b7c01", nombre: "Colega" };
/** El mismo usuario que el concesionario (mismo id), con un token que solo trae el rol de la CNRT: no escribe (403). */
const SIN_EL_ROL: Usuario = { ...CONCESIONARIO, roles: ["cnrt"] };
/** Un concesionario de otra empresa: los reclamos de la concesionaria le dan 404. */
const OTRA_EMPRESA: Usuario = {
  ...CONCESIONARIO,
  id: "7a2c1a52-6c1e-4d8a-9a0e-0c3a1f0b7c02",
  nombre: "Otra concesionaria",
  empresa: "otra-concesionaria",
};
/** De la concesionaria, con alcance solo sobre la línea Belgrano: una decisión de San Martín le da 404. */
const SOLO_BELGRANO: Usuario = {
  ...CONCESIONARIO,
  id: "7a2c1a52-6c1e-4d8a-9a0e-0c3a1f0b7c03",
  nombre: "Inspección del Belgrano",
  alcance: { empresas: SIN_RESTRICCION, lineas: ["belgrano"], ramales: SIN_RESTRICCION },
};

const FOTOS = "POST /bienes/observaciones";
const EVIDENCIAS = "POST /sucesos/:id/evidencias";
const COMUNICACION_DE_TRAFICO = "POST /trafico/decisiones-de-sistema/:id/comunicaciones";
const CONSTATACION = "POST /bienes/reclamos/:id/constatacion";
const RECLAMOS = "/bienes/reclamos";
const VENTANA_MS = 60_000;

/** Las rutas que alcanza el tope común, con todos los módulos de registro.ts montados (método y ruta). */
const ALCANZADAS = [
  // Ambiente: los documentos y evidencias en base64 (`LIMITE_DEL_CUERPO` de cada archivo de `modulos/ambiente/src/http`).
  "POST /ambiente/acciones-correctivas/:id/implementacion",
  "POST /ambiente/gestion-social/registros",
  "POST /ambiente/incidentes/:id/aviso-a-seguridad",
  "POST /ambiente/incidentes/:id/medidas",
  "POST /ambiente/inspecciones",
  "POST /ambiente/legajos/:id/documentos",
  "POST /ambiente/licencias",
  "POST /ambiente/linea-de-base/pasivos",
  "POST /ambiente/linea-de-base/puntos",
  "POST /ambiente/linea-de-base/versiones/:id/presentacion",
  "POST /ambiente/pasivos-detectados/:id/comunicacion",
  "POST /ambiente/pedidos-de-informacion/:id/documentos",
  "POST /ambiente/remediaciones/:id/cierre",
  "POST /ambiente/residuos/retiros/:id/cierre",
  "POST /ambiente/sgas/versiones",
  "POST /ambiente/sgas/versiones/:id/presentacion",
  // Bienes: las fotos de las observaciones, el acta y las comunicaciones del inventario inicial, y la constatación.
  "POST /bienes/observaciones",
  "POST /bienes/observaciones/:id/fotos",
  "POST /bienes/inventarios-iniciales/:id/acta",
  "POST /bienes/inventarios-iniciales/:id/comunicaciones",
  "POST /bienes/reclamos/:id/constatacion",
  "POST /bienes/reclamos/:id/constatacion/comunicaciones",
  // Red ferroviaria: el PDF del Acta de Toma de Posesión (T1-440).
  "POST /red/actas-de-tdp",
  // Sucesos: las evidencias y los documentos de la investigación.
  "POST /sucesos/:id/evidencias",
  "POST /sucesos/medidas/:id/evidencias",
  // Tráfico: la comunicación a la AC con su constancia.
  "POST /trafico/decisiones-de-sistema/:id/comunicaciones",
].sort();

let base: BaseDePrueba;
let emitir: (usuario: Usuario) => Promise<string>;
let verificar: Awaited<ReturnType<typeof identidadDePrueba>>["verificar"];
const abiertas: FastifyInstance[] = [];
const reloj = relojFijo("2027-01-15T13:00:00Z");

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
    soltarTodas() {
      activa = false;
      for (const soltar of esperando.splice(0)) soltar();
    },
  };
}

/** Qué hace el doble del manejador al soltarlo: responder 202, fallar (500) o dejar seguir al manejador real. */
type Desenlace = "responder" | "fallar" | "seguir";

/** El doble del manejador: retiene cada pedido de las rutas elegidas hasta que el test lo suelta, en orden de llegada. */
function crearDoble() {
  const esperando: { ruta: string; soltar: (desenlace: Desenlace) => void }[] = [];
  const llegadas = crearSenal();
  return {
    atender(ruta: string) {
      const desenlace = new Promise<Desenlace>((soltar) => esperando.push({ ruta, soltar }));
      llegadas.dar();
      return desenlace;
    },
    llegaron: (n: number) => llegadas.llego(n),
    /** Suelta el más antiguo de la ruta (o el más antiguo de todos). */
    soltar(desenlace: Desenlace = "responder", ruta?: string) {
      const indice = ruta === undefined ? 0 : esperando.findIndex((e) => e.ruta === ruta);
      if (indice < 0) throw new Error(`no hay ningún pedido retenido de ${ruta}`);
      const [retenido] = esperando.splice(indice, 1);
      retenido?.soltar(desenlace);
    },
    soltarTodos(desenlace: Desenlace = "responder") {
      for (const retenido of esperando.splice(0)) retenido.soltar(desenlace);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// El doble del almacén (las constancias de la constatación)

const subidas: string[] = [];
let retencionDelAlmacen = crearRetencion();

const almacen: Almacen = {
  prepararBucket: async () => {},
  async subir({ clave, tipo, contenido }): Promise<ArchivoGuardado> {
    await retencionDelAlmacen.pasar();
    subidas.push(clave);
    return {
      clave,
      version: `v${subidas.length}`,
      huella: createHash("sha256").update(contenido).digest("hex"),
      tipo: tipo as ArchivoGuardado["tipo"],
      tamano: contenido.length,
      modoBloqueo: "COMPLIANCE",
      bloqueadoHasta: new Date("2060-01-01T00:00:00Z"),
    };
  },
  leer: async ({ clave }) => {
    throw new Error(`el doble no lee ${clave}`);
  },
  urlFirmada: async ({ clave, version }) => `https://almacen.invalid/${clave}?version=${version}`,
};

// ---------------------------------------------------------------------------------------------------------------------
// La app

async function cargarRed() {
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
  });
  await sql`
    insert into red_ferroviaria.tramos
      (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina, origen_fila, vigente_desde)
    values ('belgrano', 'c3', 0, 100, 'anexo-i', 'belgrano', 30, 1, '2024-01-01')`.execute(base.db);
}

/** La app con bienes, sucesos y tráfico, los contadores inyectados y el doble del manejador en las rutas elegidas. */
async function appCon(
  opciones: {
    /** Contador del tope común (por omisión, uno de 2 para que los tests lo llenen con dos rutas distintas). */
    comun?: ContadorEnCurso | null;
    /** Las rutas cuyo manejador es el doble. */
    dobleEn?: readonly string[];
    /** Plazos para recibir el cuerpo (por omisión, los de la app). */
    plazosDelCuerpo?: PlazosDelCuerpo;
  } = {},
) {
  const comun = opciones.comun === null ? undefined : (opciones.comun ?? crearContadorEnCurso({ maximo: 2 }));
  const deLaConstatacion = crearContadorEnCurso({ maximo: MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO });
  const consultasDeRed = crearConsultasDeRed();
  const app = crearApp({
    db: base.dbApp,
    verificar,
    modulos: [
      montarBajoSuPrefijo(
        { nombre: "bienes", prefijo: "/bienes" },
        crearPluginDeBienes({ db: crearDb(base.poolApp), consultasDeRed, almacen, reloj }),
      ),
      montarBajoSuPrefijo(
        { nombre: "sucesos", prefijo: "/sucesos" },
        crearPluginDeSucesos({
          db: crearDb(base.poolApp),
          concesion: {
            empresa: "concesionaria",
            tomaDePosesion: new Date("2026-03-01T03:00:00Z"),
            finDeConcesion: "2041-03-01",
          },
          consultasDeRed,
          almacen,
        }),
      ),
      montarBajoSuPrefijo(
        { nombre: "trafico", prefijo: "/trafico" },
        crearPluginDeTrafico({ db: crearDb(base.poolApp), almacen, reloj }),
      ),
    ],
    limiteDeSubidasDeLaConstatacion: { pedidos: 100, ventanaMs: VENTANA_MS, reloj, enCurso: deLaConstatacion },
    ...(comun ? { topeDeCuerposGrandes: { enCurso: comun } } : {}),
    ...(opciones.plazosDelCuerpo ? { plazosDelCuerpo: opciones.plazosDelCuerpo } : {}),
  });
  const limites = new Map<string, number>();
  app.addHook("onRoute", (ruta) => {
    if (ruta.bodyLimit !== undefined) limites.set(`${String(ruta.method)} ${ruta.url}`, ruta.bodyLimit);
  });
  /** El `bodyLimit` de la ruta, como lo registró Fastify. */
  const limiteDe = (ruta: string) => {
    const limite = limites.get(ruta);
    if (limite === undefined) throw new Error(`la ruta ${ruta} no declara bodyLimit`);
    return limite;
  };
  // Ganchos del test, registrados después de los de crearApp: corren después de los suyos.
  const doble = crearDoble();
  const dobleEn = new Set(opciones.dobleEn ?? []);
  const pasoElGancho = crearSenal();
  const cortado = crearSenal();
  const retencionDel404 = crearRetencion();
  app.addHook("preParsing", async (_request, _reply, cuerpo) => {
    pasoElGancho.dar();
    return cuerpo;
  });
  app.addHook("preValidation", async (request, reply) => {
    const ruta = `${request.method} ${request.routeOptions.url}`;
    if (!dobleEn.has(ruta)) return;
    const desenlace = await doble.atender(ruta);
    if (desenlace === "fallar") throw new Error("el manejador falló");
    // 202: un estado que ninguna ruta declara, así la respuesta del doble no pasa por el esquema de la ruta.
    if (desenlace === "responder") return reply.code(202).send({ doble: ruta });
  });
  /** Lugares comunes en curso del usuario al correr el `onRequestAbort` del test, que va después del de crearApp. */
  const enCursoAlCortar: number[] = [];
  app.addHook("onRequestAbort", async (request) => {
    if (comun && request.usuario) enCursoAlCortar.push(comun.enCurso(request.usuario.id));
    cortado.dar();
  });
  app.addHook("onSend", async (_request, reply, cuerpo) => {
    if (reply.statusCode === 404) await retencionDel404.pasar();
    return cuerpo;
  });
  abiertas.push(app);
  await app.ready();
  return { app, comun, deLaConstatacion, doble, pasoElGancho, cortado, enCursoAlCortar, retencionDel404, limiteDe };
}

async function escuchar(app: FastifyInstance): Promise<number> {
  await app.listen({ port: 0, host: "127.0.0.1" });
  const direccion = app.server.address();
  if (direccion === null || typeof direccion === "string") throw new Error("sin puerto");
  return direccion.port;
}

async function pedir(app: FastifyInstance, usuario: Usuario | null, url: string, cuerpo: unknown) {
  return app.inject({
    method: "POST",
    url,
    headers: usuario ? { authorization: `Bearer ${await emitir(usuario)}` } : {},
    payload: cuerpo as object,
  });
}

let semilla = 0;
const enBase64 = (texto: string) => Buffer.from(texto).toString("base64");
const pdf = () => ({ tipo: "application/pdf", contenido: enBase64(`%PDF-1.7\n% ${++semilla}\n%%EOF\n`) });

/** Pedidos a cada ruta alcanzada (al doble le alcanza cualquier cuerpo JSON; al manejador real, uno válido). */
const fotos = (app: FastifyInstance, usuario: Usuario | null) =>
  pedir(app, usuario, "/bienes/observaciones", { fotos: [pdf()] });
const evidencia = (app: FastifyInstance, usuario: Usuario | null) =>
  pedir(app, usuario, `/sucesos/${randomUUID()}/evidencias`, { archivo: pdf(), capturadaEn: "2027-01-15T10:00:00Z" });
const comunicacionDeTrafico = (app: FastifyInstance, usuario: Usuario | null, decision = decisionDeSanMartin) =>
  pedir(app, usuario, `/trafico/decisiones-de-sistema/${decision.id}/comunicaciones`, {
    version: decision.version,
    comunicadaEl: "2027-01-10",
    referencia: "NO-2027-00001234-APN-CNRT",
    constancia: pdf(),
  });
const acta = (app: FastifyInstance, usuario: Usuario | null, reclamo: string) =>
  pedir(app, usuario, `${RECLAMOS}/${reclamo}/constatacion`, {
    estadoConstatado: "regular",
    constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
    fechaDeConstatacion: "2027-01-12",
    archivo: pdf(),
  });

async function crear(app: FastifyInstance, usuario: Usuario, url: string, cuerpo: object) {
  const respuesta = await pedir(app, usuario, url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string; version: number };
}

/** Un reclamo nuevo, sin acta, sobre el bien de la empresa del usuario (ruta sin `bodyLimit` propio). */
const reclamoNuevo = async (app: FastifyInstance, usuario: Usuario = CONCESIONARIO) =>
  (
    await crear(app, usuario, RECLAMOS, {
      bienId: usuario.empresa === CONCESIONARIO.empresa ? bienDeLaConcesionaria : bienDeOtraEmpresa,
      fecha: "2027-01-12",
      referencia: "Nota CNRT GI 12/2027",
      descripcion: "Durmientes en mal estado en el andén",
      estadoConstatado: "regular",
    })
  ).id;

let bienDeLaConcesionaria = "";
let bienDeOtraEmpresa = "";
/** Una decisión del sistema de tráfico de San Martín de la concesionaria: fuera del alcance de `SOLO_BELGRANO`. */
let decisionDeSanMartin = { id: "", version: 0 };

// ---------------------------------------------------------------------------------------------------------------------
// Pedidos escritos a mano sobre un socket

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
 * Manda la cabecera de un POST y las partes del cuerpo que se le pasen, sin terminarlo. Devuelve la respuesta (cuando
 * llega entera, sin esperar a que el cuerpo del pedido termine), si la conexión se cerró y el socket.
 */
async function pedidoCrudo(
  puerto: number,
  opciones: { usuario: Usuario; url: string; encabezados: Record<string, string>; partes?: Buffer[] },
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
      const cuerpo = recibido.subarray(fin + 4);
      if (cuerpo.length < Number(encabezados["content-length"] ?? 0)) return;
      socket.off("data", leer);
      resolver({ estado: Number(primera?.split(" ")[1]), encabezados, cuerpo: cuerpo.toString("utf8") });
    };
    socket.on("data", leer);
    socket.on("close", () => rechazar(new Error(`se cerró sin respuesta: ${recibido.toString("latin1")}`)));
  });
  socket.write(
    [
      `POST ${opciones.url} HTTP/1.1`,
      "Host: 127.0.0.1",
      `Authorization: Bearer ${token}`,
      "Content-Type: application/json",
      ...Object.entries(opciones.encabezados).map(([nombre, valor]) => `${nombre}: ${valor}`),
      "",
      "",
    ].join("\r\n"),
  );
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

const PARTE_DE_UNA_EVIDENCIA = Buffer.from(
  '{"capturadaEn":"2027-01-15T10:00:00Z","archivo":{"tipo":"application/pdf","contenido":"',
);

beforeAll(async () => {
  base = await baseMigrada();
  await cargarRed();
  const identidad = await identidadDePrueba();
  verificar = identidad.verificar;
  emitir = (usuario) => identidad.emisor.tokenDe(usuario);
  const { app } = await appCon();
  bienDeLaConcesionaria = (
    await crear(app, CONCESIONARIO, "/bienes/inventario", {
      clase: "transferido",
      linea: "belgrano",
      tipo: "estacion",
      descripcion: "Estación del km 20",
      ramal: "c3",
      km: 20,
      estado: "regular",
    })
  ).id;
  bienDeOtraEmpresa = (
    await crear(app, OTRA_EMPRESA, "/bienes/inventario", {
      clase: "transferido",
      linea: "belgrano",
      tipo: "estacion",
      descripcion: "Estación del km 30",
      ramal: "c3",
      km: 30,
      estado: "regular",
    })
  ).id;
  decisionDeSanMartin = await crear(app, CONCESIONARIO, "/trafico/decisiones-de-sistema", {
    linea: "san-martin",
    firmaDelContrato: "2026-11-02",
    tomaDePosesion: "2027-03-01",
  });
}, 60_000);

afterAll(async () => {
  retencionDelAlmacen.soltarTodas();
  for (const app of abiertas) await app.close();
  await base?.cerrar();
});

describe("tope común de cuerpos grandes antes de parsear (T1-319)", () => {
  it("REQ-PLA-010: en las evidencias de sucesos, un Content-Length mayor que su bodyLimit da 413 sin leer el cuerpo y la conexión se cierra", async () => {
    const { app, comun, limiteDe } = await appCon();
    const puerto = await escuchar(app);
    const limite = limiteDe(EVIDENCIAS);
    // Solo la cabecera: el cuerpo anunciado no se manda nunca.
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `/sucesos/${randomUUID()}/evidencias`,
      encabezados: { "Content-Length": String(limite + 1) },
    });
    const respuesta = await pedido.respuesta;
    expect(respuesta.estado, respuesta.cuerpo).toBe(413);
    expect(respuesta.encabezados["content-type"]).toMatch(/^application\/problem\+json/);
    expect(respuesta.encabezados.connection).toBe("close");
    expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ status: 413, codigo: "http-413" });
    await pedido.cerrada;
    expect(comun?.claves()).toBe(0);
  });

  it("REQ-PLA-010: en las evidencias de sucesos, un cuerpo por partes que pasa el bodyLimit se corta con 413 sin juntarlo entero", async () => {
    const { app, comun, limiteDe } = await appCon();
    const puerto = await escuchar(app);
    const limite = limiteDe(EVIDENCIAS);
    const mib = Buffer.alloc(1024 * 1024, "A");
    const partes = [PARTE_DE_UNA_EVIDENCIA, ...Array.from({ length: Math.ceil(limite / mib.length) + 1 }, () => mib)];
    // El cuerpo pasa el límite y no termina nunca (no se manda la parte final de largo 0).
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `/sucesos/${randomUUID()}/evidencias`,
      encabezados: { "Transfer-Encoding": "chunked" },
      partes,
    });
    const respuesta = await pedido.respuesta;
    expect(respuesta.estado, respuesta.cuerpo).toBe(413);
    expect(respuesta.encabezados.connection).toBe("close");
    await pedido.cerrada;
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(0);
  });

  it("REQ-PLA-010: con el manejador retenido, el pedido que pasa el tope en curso da 429 demasiados-cuerpos-grandes-en-curso con Retry-After aunque los pedidos en curso sean de rutas distintas; al liberar uno, el siguiente pasa; otro usuario no se ve afectado", async () => {
    const { app, comun, doble } = await appCon({ dobleEn: [FOTOS, EVIDENCIAS, COMUNICACION_DE_TRAFICO] });
    // Una foto de bienes y una evidencia de sucesos llenan el tope común (2) del usuario.
    const deFotos = fotos(app, CONCESIONARIO);
    const deEvidencias = evidencia(app, CONCESIONARIO);
    await doble.llegaron(2);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);

    // Por una tercera ruta (de tráfico) o por las mismas: 429 sin llegar al manejador.
    for (const pasado of [
      await comunicacionDeTrafico(app, CONCESIONARIO),
      await fotos(app, CONCESIONARIO),
      await evidencia(app, CONCESIONARIO),
    ]) {
      expect(pasado.statusCode, pasado.body).toBe(429);
      expect(pasado.headers["content-type"]).toMatch(/^application\/problem\+json/);
      expect(pasado.json()).toMatchObject({ status: 429, codigo: "demasiados-cuerpos-grandes-en-curso" });
      expect(pasado.headers["retry-after"]).toBe(String(REINTENTAR_CUERPO_GRANDE_EN_CURSO_EN_SEGUNDOS));
    }

    // El colega tiene su propio tope: llega al manejador.
    const delColega = comunicacionDeTrafico(app, COLEGA);
    await doble.llegaron(3);
    expect(comun?.enCurso(COLEGA.id)).toBe(1);

    // Al soltar la foto, el siguiente del usuario pasa.
    doble.soltar("responder", FOTOS);
    expect((await deFotos).statusCode).toBe(202);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(1);
    const siguiente = comunicacionDeTrafico(app, CONCESIONARIO);
    await doble.llegaron(4);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);
    doble.soltarTodos();
    for (const respuesta of await Promise.all([deEvidencias, delColega, siguiente])) {
      expect(respuesta.statusCode, respuesta.body).toBe(202);
    }
    expect(comun?.claves()).toBe(0);
  });

  it("REQ-PLA-010: sin contador inyectado, la app aplica MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO, compartido por las rutas de los módulos", async () => {
    const { app, doble } = await appCon({ comun: null, dobleEn: [FOTOS, EVIDENCIAS] });
    const enCurso = Array.from({ length: MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO }, (_, i) =>
      (i % 2 ? evidencia : fotos)(app, CONCESIONARIO),
    );
    await doble.llegaron(MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO);
    const pasado = await evidencia(app, CONCESIONARIO);
    expect(pasado.statusCode, pasado.body).toBe(429);
    expect(pasado.json()).toMatchObject({ codigo: "demasiados-cuerpos-grandes-en-curso" });
    doble.soltarTodos();
    for (const respuesta of await Promise.all(enCurso)) expect(respuesta.statusCode, respuesta.body).toBe(202);
  });

  it("REQ-PLA-010: un pedido cortado por el cliente y uno que termina con error del manejador liberan su lugar, y uno que termina bien no lo libera dos veces", async () => {
    const { app, comun, doble, pasoElGancho, cortado } = await appCon({ dobleEn: [FOTOS, EVIDENCIAS] });
    const puerto = await escuchar(app);

    // Cortado por el cliente mientras manda el cuerpo (`onRequestAbort`).
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `/sucesos/${randomUUID()}/evidencias`,
      encabezados: { "Transfer-Encoding": "chunked" },
      partes: [PARTE_DE_UNA_EVIDENCIA],
    });
    pedido.respuesta.catch(() => {});
    await pasoElGancho.llego(1);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(1);
    pedido.socket.destroy();
    await cortado.llego(1);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(0);

    // Error del manejador.
    const fallido = fotos(app, CONCESIONARIO);
    await doble.llegaron(1);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(1);
    doble.soltar("fallar");
    expect((await fallido).statusCode).toBe(500);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(0);

    // Termina bien: libera una sola vez. Si lo liberara dos veces, con el tope en 2 pasarían tres a la vez.
    const bien = evidencia(app, CONCESIONARIO);
    await doble.llegaron(2);
    doble.soltar("responder");
    expect((await bien).statusCode).toBe(202);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(0);
    const uno = fotos(app, CONCESIONARIO);
    const dos = evidencia(app, CONCESIONARIO);
    await doble.llegaron(4);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);
    expect((await fotos(app, CONCESIONARIO)).statusCode).toBe(429);
    doble.soltarTodos();
    for (const respuesta of await Promise.all([uno, dos])) expect(respuesta.statusCode).toBe(202);
    expect(comun?.claves()).toBe(0);
  });

  it("REQ-PLA-010: un pedido cortado por el cliente a mitad del cuerpo libera su lugar en onRequestAbort, antes de que el pedido termine por otro camino", async () => {
    const { app, comun, pasoElGancho, cortado, enCursoAlCortar } = await appCon({ dobleEn: [EVIDENCIAS] });
    const puerto = await escuchar(app);
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `/sucesos/${randomUUID()}/evidencias`,
      encabezados: { "Transfer-Encoding": "chunked" },
      partes: [PARTE_DE_UNA_EVIDENCIA],
    });
    pedido.respuesta.catch(() => {});
    await pasoElGancho.llego(1);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(1);
    pedido.socket.destroy();
    await cortado.llego(1);
    // El `onRequestAbort` del test corre después del de crearApp: el lugar ya tiene que estar libre en ese momento.
    expect(enCursoAlCortar).toEqual([0]);
    expect(comun?.claves()).toBe(0);
  });

  it("REQ-PLA-010: dos subidas que dejan de mandar el cuerpo a mitad, sin cerrar la conexión, liberan su lugar al vencer el plazo sin datos y el servidor cierra la conexión; después el usuario vuelve a subir", async () => {
    const { app, comun, doble, pasoElGancho } = await appCon({
      dobleEn: [FOTOS],
      plazosDelCuerpo: { sinDatosMs: 200, totalMs: 60_000 },
    });
    const puerto = await escuchar(app);
    // Dos subidas colgadas (el celular perdió la señal): ni el resto del cuerpo, ni FIN, ni RST.
    const colgadas = [];
    for (let i = 1; i <= 2; i++) {
      const pedido = await pedidoCrudo(puerto, {
        usuario: CONCESIONARIO,
        url: `/sucesos/${randomUUID()}/evidencias`,
        encabezados: { "Transfer-Encoding": "chunked" },
        partes: [PARTE_DE_UNA_EVIDENCIA],
      });
      pedido.respuesta.catch(() => {});
      colgadas.push(pedido);
      await pasoElGancho.llego(i);
    }
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);
    expect((await fotos(app, CONCESIONARIO)).statusCode).toBe(429);

    // Al vencer el plazo, el servidor cierra las dos conexiones y los lugares quedan libres.
    await Promise.all(colgadas.map((pedido) => pedido.cerrada));
    expect(comun?.claves()).toBe(0);
    const siguiente = fotos(app, CONCESIONARIO);
    await doble.llegaron(1);
    doble.soltarTodos();
    expect((await siguiente).statusCode).toBe(202);
    expect(comun?.claves()).toBe(0);
  });

  it("REQ-PLA-010: una subida que gotea el cuerpo sin terminarlo libera su lugar al vencer el plazo total de recepción, aunque nunca pase el plazo sin datos", async () => {
    const { app, comun, pasoElGancho } = await appCon({ plazosDelCuerpo: { sinDatosMs: 60_000, totalMs: 300 } });
    const puerto = await escuchar(app);
    const pedido = await pedidoCrudo(puerto, {
      usuario: CONCESIONARIO,
      url: `/sucesos/${randomUUID()}/evidencias`,
      encabezados: { "Transfer-Encoding": "chunked" },
      partes: [PARTE_DE_UNA_EVIDENCIA],
    });
    pedido.respuesta.catch(() => {});
    await pasoElGancho.llego(1);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(1);
    // Un byte por parte, cada poco, mientras la conexión siga abierta: el plazo sin datos no vence nunca.
    let gotas = 0;
    const goteo = setInterval(() => {
      if (pedido.socket.destroyed) return;
      gotas++;
      pedido.socket.write("1\r\nA\r\n");
    }, 20);
    try {
      await pedido.cerrada;
    } finally {
      clearInterval(goteo);
    }
    expect(gotas).toBeGreaterThan(0);
    expect(comun?.claves()).toBe(0);
  });

  it("REQ-PLA-010: los plazos por omisión para recibir el cuerpo son finitos y el total no es menor que el plazo sin datos", () => {
    expect(PLAZOS_DEL_CUERPO.sinDatosMs).toBeGreaterThan(0);
    expect(Number.isFinite(PLAZOS_DEL_CUERPO.totalMs)).toBe(true);
    expect(PLAZOS_DEL_CUERPO.totalMs).toBeGreaterThanOrEqual(PLAZOS_DEL_CUERPO.sinDatosMs);
  });

  it("REQ-PLA-010: en rutas de otros módulos, el 401 y el 403 de la identidad no toman lugar en el tope en curso, y una ruta sin bodyLimit propio no pasa por el tope", async () => {
    const { app, comun, doble } = await appCon({ dobleEn: [FOTOS, EVIDENCIAS] });
    for (let i = 0; i < 3; i++) {
      for (const pedidoA of [fotos, evidencia, comunicacionDeTrafico]) {
        expect((await pedidoA(app, null)).statusCode).toBe(401);
        expect((await pedidoA(app, SIN_EL_ROL)).statusCode).toBe(403);
      }
    }
    expect(comun?.claves()).toBe(0);

    // Con el tope del usuario lleno, un pedido suyo con un token sin el rol sigue dando 403, no 429.
    const deFotos = fotos(app, CONCESIONARIO);
    const deEvidencias = evidencia(app, CONCESIONARIO);
    await doble.llegaron(2);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);
    for (const pedidoA of [fotos, evidencia, comunicacionDeTrafico]) {
      expect((await pedidoA(app, SIN_EL_ROL)).statusCode).toBe(403);
      expect((await pedidoA(app, null)).statusCode).toBe(401);
    }
    // Una ruta sin bodyLimit propio (el alta del reclamo) no pasa por el tope: responde aunque esté lleno.
    expect(await reclamoNuevo(app)).toEqual(expect.any(String));
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);
    doble.soltarTodos();
    for (const respuesta of await Promise.all([deFotos, deEvidencias])) expect(respuesta.statusCode).toBe(202);
    expect(comun?.claves()).toBe(0);
  });

  it("REQ-PLA-010: el 404 de la comunicación de tráfico sobre una decisión fuera del alcance del usuario toma lugar en el tope común mientras dura y lo libera al responder", async () => {
    const { app, comun, retencionDel404, doble } = await appCon({
      comun: crearContadorEnCurso({ maximo: 1 }),
      dobleEn: [EVIDENCIAS],
    });
    retencionDel404.activar();
    const fueraDeAlcance = comunicacionDeTrafico(app, SOLO_BELGRANO);
    await retencionDel404.llegaron(1);
    expect(comun?.enCurso(SOLO_BELGRANO.id)).toBe(1);
    const mientras = await evidencia(app, SOLO_BELGRANO);
    expect(mientras.statusCode, mientras.body).toBe(429);
    expect(mientras.json()).toMatchObject({ codigo: "demasiados-cuerpos-grandes-en-curso" });

    retencionDel404.soltarTodas();
    const respuesta = await fueraDeAlcance;
    expect(respuesta.statusCode, respuesta.body).toBe(404);
    expect(comun?.enCurso(SOLO_BELGRANO.id)).toBe(0);
    const despues = evidencia(app, SOLO_BELGRANO);
    await doble.llegaron(1);
    doble.soltarTodos();
    expect((await despues).statusCode).toBe(202);
  });
});

describe("la constatación bajo las dos reglas (T1-317 y T1-319)", () => {
  it("REQ-PLA-010: con el tope común lleno por fotos de bienes y evidencias de sucesos, la constatación da 429 del tope común y no queda tomado el lugar de T1-317", async () => {
    const { app, comun, deLaConstatacion, doble } = await appCon({ dobleEn: [FOTOS, EVIDENCIAS] });
    const reclamo = await reclamoNuevo(app);
    const deFotos = fotos(app, CONCESIONARIO);
    const deEvidencias = evidencia(app, CONCESIONARIO);
    await doble.llegaron(2);
    const antes = subidas.length;

    const pasado = await acta(app, CONCESIONARIO, reclamo);
    expect(pasado.statusCode, pasado.body).toBe(429);
    expect(pasado.json()).toMatchObject({ codigo: "demasiados-cuerpos-grandes-en-curso" });
    expect(pasado.headers["retry-after"]).toBe(String(REINTENTAR_CUERPO_GRANDE_EN_CURSO_EN_SEGUNDOS));
    expect(deLaConstatacion.enCurso(CONCESIONARIO.id)).toBe(0);
    expect(deLaConstatacion.claves()).toBe(0);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);
    expect(subidas.length).toBe(antes);

    doble.soltarTodos();
    for (const respuesta of await Promise.all([deFotos, deEvidencias])) expect(respuesta.statusCode).toBe(202);
    // La ventana tampoco quedó contada: con el tope común libre, el acta pasa.
    const despues = await acta(app, CONCESIONARIO, reclamo);
    expect(despues.statusCode, despues.body).toBe(201);
  });

  it("REQ-PLA-010: una subida de la constatación en curso ocupa un lugar del tope común, que se libera una sola vez junto con el de T1-317", async () => {
    retencionDelAlmacen = crearRetencion();
    retencionDelAlmacen.activar();
    const { app, comun, deLaConstatacion, doble } = await appCon({ dobleEn: [FOTOS, EVIDENCIAS] });
    const [uno, dos] = [await reclamoNuevo(app), await reclamoNuevo(app)];

    const enCurso = acta(app, CONCESIONARIO, uno);
    await retencionDelAlmacen.llegaron(1);
    expect(deLaConstatacion.enCurso(CONCESIONARIO.id)).toBe(1);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(1);
    // Queda un lugar común: una foto entra y la evidencia siguiente ya no.
    const deFotos = fotos(app, CONCESIONARIO);
    await doble.llegaron(1);
    const pasado = await evidencia(app, CONCESIONARIO);
    expect(pasado.statusCode, pasado.body).toBe(429);
    expect(pasado.json()).toMatchObject({ codigo: "demasiados-cuerpos-grandes-en-curso" });

    retencionDelAlmacen.soltarTodas();
    expect((await enCurso).statusCode).toBe(201);
    expect(deLaConstatacion.enCurso(CONCESIONARIO.id)).toBe(0);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(1);
    doble.soltarTodos();
    expect((await deFotos).statusCode).toBe(202);
    expect(comun?.claves()).toBe(0);
    expect(deLaConstatacion.claves()).toBe(0);

    // Liberados una sola vez: con dos en curso de nuevo (el acta y una evidencia), el tercero da 429.
    retencionDelAlmacen = crearRetencion();
    retencionDelAlmacen.activar();
    const otraActa = acta(app, CONCESIONARIO, dos);
    await retencionDelAlmacen.llegaron(1);
    const deEvidencias = evidencia(app, CONCESIONARIO);
    await doble.llegaron(2);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);
    expect((await fotos(app, CONCESIONARIO)).statusCode).toBe(429);
    retencionDelAlmacen.soltarTodas();
    doble.soltarTodos();
    expect((await otraActa).statusCode).toBe(201);
    expect((await deEvidencias).statusCode).toBe(202);
    expect(comun?.claves()).toBe(0);
  });

  it("REQ-PLA-010: con el tope en curso de T1-317 y el común llenos a la vez, la constatación da 429 demasiadas-subidas-en-curso (T1-317 se comprueba primero) y no toma lugar en ninguno", async () => {
    retencionDelAlmacen = crearRetencion();
    retencionDelAlmacen.activar();
    const { app, comun, deLaConstatacion, doble } = await appCon({ dobleEn: [FOTOS] });
    const [uno, dos] = [await reclamoNuevo(app), await reclamoNuevo(app)];
    // Un acta en curso llena el tope de T1-317 (1) y ocupa uno común; una foto llena el común (2).
    const enCurso = acta(app, CONCESIONARIO, uno);
    await retencionDelAlmacen.llegaron(1);
    const deFotos = fotos(app, CONCESIONARIO);
    await doble.llegaron(1);
    expect(deLaConstatacion.enCurso(CONCESIONARIO.id)).toBe(MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);

    const pasado = await acta(app, CONCESIONARIO, dos);
    expect(pasado.statusCode, pasado.body).toBe(429);
    expect(pasado.json()).toMatchObject({ codigo: "demasiadas-subidas-en-curso" });
    expect(deLaConstatacion.enCurso(CONCESIONARIO.id)).toBe(MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(2);

    retencionDelAlmacen.soltarTodas();
    doble.soltarTodos();
    expect((await enCurso).statusCode).toBe(201);
    expect((await deFotos).statusCode).toBe(202);
    expect(comun?.claves()).toBe(0);
    expect(deLaConstatacion.claves()).toBe(0);
  });

  it("REQ-PLA-010: el 404 de un reclamo de otra empresa cuenta igual en el tope en curso y responde lo mismo que un reclamo que no existe", async () => {
    const { app, comun, deLaConstatacion, retencionDel404 } = await appCon({
      comun: crearContadorEnCurso({ maximo: 1 }),
      dobleEn: [EVIDENCIAS],
    });
    const deOtraEmpresa = await reclamoNuevo(app, OTRA_EMPRESA);
    retencionDel404.activar();

    const ajeno = acta(app, CONCESIONARIO, deOtraEmpresa);
    await retencionDel404.llegaron(1);
    expect(comun?.enCurso(CONCESIONARIO.id)).toBe(1);
    expect(deLaConstatacion.enCurso(CONCESIONARIO.id)).toBe(1);
    // Mientras dura, ocupa el tope común como cualquier pedido: otra ruta del usuario da 429.
    const mientras = await evidencia(app, CONCESIONARIO);
    expect(mientras.statusCode, mientras.body).toBe(429);
    expect(mientras.json()).toMatchObject({ codigo: "demasiados-cuerpos-grandes-en-curso" });
    retencionDel404.soltarTodas();
    const respuestaAjena = await ajeno;
    expect(comun?.claves()).toBe(0);
    expect(deLaConstatacion.claves()).toBe(0);

    // Un reclamo que no existe: la misma respuesta, salvo el id, el instance y el traceId.
    const inexistente = randomUUID();
    const respuestaInexistente = await acta(app, CONCESIONARIO, inexistente);
    const sinElId = (respuesta: typeof respuestaAjena, id: string) => {
      const { instance: _instance, traceId: _traceId, ...resto } = respuesta.json();
      return {
        estado: respuesta.statusCode,
        tipo: respuesta.headers["content-type"],
        cuerpo: JSON.parse(JSON.stringify(resto).replaceAll(id, "<id>")),
      };
    };
    expect(respuestaAjena.statusCode, respuestaAjena.body).toBe(404);
    expect(sinElId(respuestaAjena, deOtraEmpresa)).toEqual(sinElId(respuestaInexistente, inexistente));
  });
});

describe("el tope común dentro del gancho", () => {
  it("REQ-PLA-010: si un tope que va después del común rechaza el pedido, el común devuelve el lugar que había tomado", async () => {
    const comun = crearContadorEnCurso({ maximo: 2 });
    const enCursoAlRechazar: number[] = [];
    const rechazaDespues: ReglaAntesDeParsear = {
      nombre: "rechaza después",
      alcanza: () => true,
      topes: [
        {
          admitir(clave) {
            enCursoAlRechazar.push(comun.enCurso(clave));
            return {
              admitido: false,
              error: new ErrorDeDominio({ codigo: "rechazo-posterior", titulo: "Rechazo posterior", estado: 429 }),
              reintentarEnSegundos: 1,
            };
          },
        },
      ],
    };
    const app = Fastify();
    abiertas.push(app);
    app.decorateRequest("usuario", null);
    app.addHook("onRequest", async (request) => {
      request.usuario = CONCESIONARIO;
    });
    app.setErrorHandler((error, _request, reply) => {
      reply.code(429).send({ codigo: error instanceof ErrorDeDominio ? error.codigo : "otro" });
    });
    instalarTopesAntesDeParsear(app, [reglaDeCuerposGrandes({ enCurso: comun }), rechazaDespues]);
    app.post("/x", { bodyLimit: UMBRAL_DE_CUERPO_GRANDE + 1 }, async () => ({ llego: true }));
    await app.ready();

    for (let i = 0; i < 3; i++) {
      const respuesta = await app.inject({ method: "POST", url: "/x", payload: { a: i } });
      expect(respuesta.json()).toEqual({ codigo: "rechazo-posterior" });
      expect(comun.claves()).toBe(0);
    }
    // El común sí había tomado su lugar antes de que el tope posterior rechazara.
    expect(enCursoAlRechazar).toEqual([1, 1, 1]);
  });
});

describe("qué rutas alcanza el tope común", () => {
  let completa: FastifyInstance;
  const rutas: { metodo: string; url: string; bodyLimit: number | undefined }[] = [];

  beforeAll(async () => {
    completa = crearApp({
      db: base.db,
      verificar,
      modulos: componerModulos({ pool: base.pool, configuracion: leerConfiguracionDeLosModulos({}) }),
    });
    completa.addHook("onRoute", (ruta) => {
      for (const metodo of [ruta.method].flat()) rutas.push({ metodo, url: ruta.url, bodyLimit: ruta.bodyLimit });
    });
    abiertas.push(completa);
    await completa.ready();
  });

  it("REQ-PLA-010: con todos los módulos montados, el tope común alcanza exactamente la lista esperada, y una ruta sin bodyLimit propio no", () => {
    // El umbral es el bodyLimit de omisión de la app: una ruta sin bodyLimit propio no lo pasa.
    expect(UMBRAL_DE_CUERPO_GRANDE).toBe(completa.initialConfig.bodyLimit);
    const alcanzadas = rutas
      .filter((ruta) =>
        alcanzaElTopeDeCuerposGrandes({
          metodo: ruta.metodo,
          url: ruta.url,
          bodyLimit: ruta.bodyLimit ?? (completa.initialConfig.bodyLimit as number),
        }),
      )
      .map((ruta) => `${ruta.metodo} ${ruta.url}`)
      .sort();
    expect(alcanzadas).toEqual(ALCANZADAS);
    // El acta de la red admite un cuerpo como el del acta de bienes: los dos llevan un PDF del mismo tamaño máximo.
    const limiteDe = (ruta: string) => rutas.find((r) => `${r.metodo} ${r.url}` === ruta)?.bodyLimit;
    expect(limiteDe("POST /red/actas-de-tdp")).toBeDefined();
    expect(limiteDe("POST /red/actas-de-tdp")).toBe(limiteDe("POST /bienes/inventarios-iniciales/:id/acta"));
    // Un bodyLimit propio apenas mayor que el de omisión ya la alcanza; uno igual, no.
    expect(alcanzaElTopeDeCuerposGrandes({ metodo: "POST", url: "/x", bodyLimit: UMBRAL_DE_CUERPO_GRANDE + 1 })).toBe(
      true,
    );
    expect(alcanzaElTopeDeCuerposGrandes({ metodo: "POST", url: "/x", bodyLimit: UMBRAL_DE_CUERPO_GRANDE })).toBe(
      false,
    );
  });

  it("REQ-PLA-010: el máximo común no es menor que el máximo en curso de la constatación (T1-317)", () => {
    expect(MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO).toBeGreaterThanOrEqual(
      MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO,
    );
  });

  it("REQ-PLA-010: el OpenAPI de cada ruta alcanzada documenta la 413 y la 429 del tope común, la constatación también los de T1-317, y una ruta sin bodyLimit propio no", async () => {
    const contrato = (await completa.inject({ method: "GET", url: "/api/openapi.json" })).json();
    const camino = (ruta: string) => ruta.split(" ")[1]?.replace(/:(\w+)/g, "{$1}") as string;
    for (const ruta of ALCANZADAS) {
      const respuestas = contrato.paths[camino(ruta)].post.responses;
      expect(Object.keys(respuestas["413"].content), ruta).toEqual(["application/problem+json"]);
      expect(respuestas["429"].description, ruta).toContain("demasiados-cuerpos-grandes-en-curso");
      expect(respuestas["429"].headers["Retry-After"], ruta).toBeDefined();
    }
    const deLaConstatacion = contrato.paths[camino(CONSTATACION)].post.responses["429"].description;
    expect(deLaConstatacion).toContain("demasiadas-subidas-de-la-constatacion");
    expect(deLaConstatacion).toContain("demasiadas-subidas-en-curso");
    const deLasFotos = contrato.paths["/bienes/observaciones"].post.responses["429"].description;
    expect(deLasFotos).not.toContain("demasiadas-subidas-de-la-constatacion");
    expect(contrato.paths["/bienes/reclamos"].post.responses["413"]).toBeUndefined();
    expect(contrato.paths["/bienes/reclamos"].post.responses["429"]).toBeUndefined();
  });
});
