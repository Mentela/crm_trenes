// Límite de frecuencia por usuario de las dos rutas que suben el PDF de la constatación del reclamo (REQ-BIE-007;
// T1-310). La app se arma con `crearApp` como en el arranque, con el plugin de bienes montado bajo su prefijo, contra una
// base efímera migrada (crm_app; nunca mocks de la base) y un doble del almacén que cuenta las subidas: lo que entra en
// COMPLIANCE no se borra (ADR 0015 y 0017), así que un pedido rechazado por el tope no tiene que llegar al almacén ni a
// la base.
import { createHash } from "node:crypto";
import type { Almacen, ArchivoGuardado } from "@crm/archivos";
import { crearPluginDeBienes } from "@crm/bienes/http";
import { crearDb, sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { montarBajoSuPrefijo } from "./composicion.ts";
import {
  crearCuentaPorUsuario,
  LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION,
  RUTAS_QUE_SUBEN_LA_CONSTATACION,
} from "./limiteDeSubidasDeLaConstatacion.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const CONCESIONARIO = USUARIOS_DE_EJEMPLO.concesionario;
/** Otro usuario de la misma concesionaria, con el mismo alcance. */
const COLEGA: Usuario = { ...CONCESIONARIO, id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a99", nombre: "Colega" };

const VENTANA_MS = 60_000;
const TOPE = 3;
const RECLAMOS = "/bienes/reclamos";

let base: BaseDePrueba;
let emitir: (usuario: Usuario) => Promise<string>;
let verificar: Awaited<ReturnType<typeof identidadDePrueba>>["verificar"];
const abiertas: FastifyInstance[] = [];
/** El reloj del módulo y del límite: «hoy» es el día de las actas. */
const reloj = relojFijo("2027-03-12T15:00:00Z");

/** Las claves que recibió `subir`, en orden. */
const subidas: string[] = [];
const guardados = new Map<string, { contenido: Uint8Array; huella: string }>();

const almacen: Almacen = {
  prepararBucket: async () => {},
  async subir({ clave, tipo, contenido }): Promise<ArchivoGuardado> {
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
    return { clave, version, huella: guardado.huella, tipo: "application/pdf", ...tamanoYContenido(guardado) };
  },
  urlFirmada: async ({ clave, version }) => `https://almacen.invalid/${clave}?version=${version}`,
};
const tamanoYContenido = ({ contenido }: { contenido: Uint8Array }) => ({ tamano: contenido.length, contenido });

/** Línea, ramal y tramo del anexo I donde va el bien, como los guarda la red. */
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

/** La app con el plugin de bienes, el doble del almacén y, si se pasa, el límite inyectado. */
async function appCon(limite?: { pedidos: number; ventanaMs: number }) {
  const bienes = crearPluginDeBienes({
    db: crearDb(base.poolApp),
    consultasDeRed: crearConsultasDeRed(),
    almacen,
    reloj,
  });
  const app = crearApp({
    db: base.dbApp,
    verificar,
    modulos: [montarBajoSuPrefijo({ nombre: "bienes", prefijo: "/bienes" }, bienes)],
    ...(limite ? { limiteDeSubidasDeLaConstatacion: { ...limite, reloj } } : {}),
  });
  abiertas.push(app);
  await app.ready();
  return app;
}

async function pedir(app: FastifyInstance, usuario: Usuario | null, url: string, cuerpo?: object) {
  return app.inject({
    method: "POST",
    url,
    headers: usuario ? { authorization: `Bearer ${await emitir(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

async function crear(app: FastifyInstance, url: string, cuerpo: object) {
  const respuesta = await pedir(app, CONCESIONARIO, url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string };
}

let actas = 0;
const comoPdf = (texto: string) => ({
  tipo: "application/pdf",
  contenido: Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`).toString("base64"),
});
/** El acta de constatación, con un PDF distinto cada vez (la huella no se repite entre reclamos). */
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

let bienId: string;
/** Un reclamo nuevo, sin acta, cargado por el concesionario. */
async function reclamoNuevo(app: FastifyInstance) {
  return (
    await crear(app, RECLAMOS, {
      bienId,
      fecha: "2027-03-12",
      referencia: "Nota CNRT GI 12/2027",
      descripcion: "Durmientes en mal estado en el andén",
      estadoConstatado: "regular",
    })
  ).id;
}

/** Lo que dejaría en la base un pedido que llega al módulo: auditoría, actas y comunicaciones. */
async function huellaDeLaBase() {
  const contar = async (tabla: string) => {
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from ${sql.table(tabla)}`.execute(base.db);
    return rows[0]?.n;
  };
  return {
    auditoria: await contar("auditoria.registro"),
    actas: await contar("bienes.constataciones_de_reclamo"),
    comunicaciones: await contar("bienes.comunicaciones_de_constatacion"),
  };
}

beforeAll(async () => {
  base = await baseMigrada();
  await cargarRed();
  const identidad = await identidadDePrueba();
  verificar = identidad.verificar;
  emitir = (usuario) => identidad.emisor.tokenDe(usuario);
  const app = await appCon();
  bienId = (
    await crear(app, "/bienes/inventario", {
      clase: "transferido",
      linea: "belgrano",
      tipo: "estacion",
      descripcion: "Estación del km 20",
      ramal: "c3",
      km: 20,
      estado: "regular",
    })
  ).id;
}, 60_000);

afterAll(async () => {
  for (const app of abiertas) await app.close();
  await base?.cerrar();
});

describe("límite de frecuencia de las subidas del PDF de la constatación (T1-310)", () => {
  it("REQ-BIE-007: la constante cita el motivo y cubre las dos rutas con el prefijo de bienes", () => {
    expect(LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION.pedidos).toBeGreaterThan(0);
    expect(LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION.ventanaMs).toBeGreaterThan(0);
    expect([...RUTAS_QUE_SUBEN_LA_CONSTATACION]).toEqual([
      "POST /bienes/reclamos/:id/constatacion",
      "POST /bienes/reclamos/:id/constatacion/comunicaciones",
    ]);
  });

  it("REQ-BIE-007: por debajo y en el tope pasa, sumando las dos rutas; el siguiente da 429 problem+json con Retry-After, sin subir al almacén ni tocar la base", async () => {
    const app = await appCon({ pedidos: TOPE, ventanaMs: VENTANA_MS });
    const primero = await reclamoNuevo(app);
    const segundo = await reclamoNuevo(app);
    const antesDeSubir = subidas.length;

    // Por debajo del tope: el acta y su comunicación (las dos rutas suman a la misma cuenta).
    expect((await adjuntar(app, CONCESIONARIO, primero)).statusCode).toBe(201);
    reloj.avanzar(10_000);
    expect((await comunicar(app, CONCESIONARIO, primero)).statusCode).toBe(201);
    // En el tope: pasa.
    reloj.avanzar(10_000);
    const enElTope = await adjuntar(app, CONCESIONARIO, segundo);
    expect(enElTope.statusCode, enElTope.body).toBe(201);
    expect(subidas.length - antesDeSubir).toBe(3);

    // El siguiente, por cualquiera de las dos rutas: 429 sin llegar al módulo.
    const antes = { subidas: subidas.length, base: await huellaDeLaBase() };
    for (const pasado of [await comunicar(app, CONCESIONARIO, segundo), await adjuntar(app, CONCESIONARIO, primero)]) {
      expect(pasado.statusCode, pasado.body).toBe(429);
      expect(pasado.headers["content-type"]).toMatch(/^application\/problem\+json/);
      expect(pasado.json()).toMatchObject({
        status: 429,
        codigo: "demasiadas-subidas-de-la-constatacion",
        instance: expect.stringMatching(/^\/bienes\/reclamos\/rac_[^/]+\/constatacion/),
      });
      // La ventana del primer pedido se libera 40 s después (pasaron 20 s de los 60).
      expect(pasado.headers["retry-after"]).toBe("40");
    }
    expect(subidas.length).toBe(antes.subidas);
    expect(await huellaDeLaBase()).toEqual(antes.base);
  });

  it("REQ-BIE-007: otro usuario no se ve afectado por el tope de un colega, y con el reloj la ventana vencida vuelve a admitir", async () => {
    const app = await appCon({ pedidos: 1, ventanaMs: VENTANA_MS });
    const [uno, dos, tres] = [await reclamoNuevo(app), await reclamoNuevo(app), await reclamoNuevo(app)];
    expect((await adjuntar(app, CONCESIONARIO, uno)).statusCode).toBe(201);
    expect((await adjuntar(app, CONCESIONARIO, dos)).statusCode).toBe(429);
    // El colega tiene su propia cuenta.
    const colega = await adjuntar(app, COLEGA, dos);
    expect(colega.statusCode, colega.body).toBe(201);
    // Un segundo antes de que venza la ventana, todavía no; al vencer, vuelve a admitir.
    reloj.avanzar(VENTANA_MS - 1_000);
    const casi = await adjuntar(app, CONCESIONARIO, tres);
    expect(casi.statusCode).toBe(429);
    expect(casi.headers["retry-after"]).toBe("1");
    reloj.avanzar(1_000);
    const despues = await adjuntar(app, CONCESIONARIO, tres);
    expect(despues.statusCode, despues.body).toBe(201);
  });

  it("REQ-BIE-007: un pedido sin credenciales da 401 y no cuenta, ni un 403 de quien no puede escribir reclamos", async () => {
    const app = await appCon({ pedidos: 1, ventanaMs: VENTANA_MS });
    const id = await reclamoNuevo(app);
    for (let i = 0; i < 3; i++) {
      const sinToken = await adjuntar(app, null, id);
      expect(sinToken.statusCode).toBe(401);
      const cnrt = await adjuntar(app, USUARIOS_DE_EJEMPLO.cnrt, id);
      expect(cnrt.statusCode).toBe(403);
    }
    // El cnrt sigue recibiendo 403 (no 429) y el concesionario conserva su único pedido de la ventana.
    expect((await comunicar(app, USUARIOS_DE_EJEMPLO.cnrt, id)).statusCode).toBe(403);
    const propio = await adjuntar(app, CONCESIONARIO, id);
    expect(propio.statusCode, propio.body).toBe(201);
  });

  it("REQ-BIE-007: las otras rutas del reclamo no cuentan para el tope", async () => {
    const app = await appCon({ pedidos: 1, ventanaMs: VENTANA_MS });
    const id = await reclamoNuevo(app);
    await reclamoNuevo(app);
    const lectura = await app.inject({
      method: "GET",
      url: `${RECLAMOS}/${id}`,
      headers: { authorization: `Bearer ${await emitir(CONCESIONARIO)}` },
    });
    expect(lectura.statusCode).toBe(200);
    expect((await adjuntar(app, CONCESIONARIO, id)).statusCode).toBe(201);
  });

  it("REQ-BIE-007: sin límite inyectado, la app aplica el de la constante", async () => {
    const app = await appCon();
    const ids: string[] = [];
    for (let i = 0; i <= LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION.pedidos; i++) ids.push(await reclamoNuevo(app));
    const estados: number[] = [];
    // Un usuario nuevo para esta app: la cuenta es de la app, no compartida con las anteriores.
    const nuevo: Usuario = { ...CONCESIONARIO, id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a98" };
    for (const id of ids) estados.push((await adjuntar(app, nuevo, id)).statusCode);
    expect(estados.slice(0, -1).every((estado) => estado === 201)).toBe(true);
    expect(estados.at(-1)).toBe(429);
  });

  it("REQ-BIE-007: la 429 queda documentada en el OpenAPI de las dos rutas, con Retry-After", async () => {
    const app = await appCon();
    const contrato = (await app.inject({ method: "GET", url: "/api/openapi.json" })).json();
    for (const camino of ["/bienes/reclamos/{id}/constatacion", "/bienes/reclamos/{id}/constatacion/comunicaciones"]) {
      const respuesta = contrato.paths[camino].post.responses["429"];
      expect(respuesta, camino).toMatchObject({ headers: { "Retry-After": expect.any(Object) } });
      expect(Object.keys(respuesta.content)).toEqual(["application/problem+json"]);
    }
    // Las demás rutas no la declaran.
    expect(contrato.paths["/bienes/reclamos/{id}/constatacion/confirmacion"].post.responses["429"]).toBeUndefined();
  });
});

describe("cuenta por usuario en memoria", () => {
  it("REQ-BIE-007: tiene cota: las entradas vencidas se descartan y no crece con usuarios inactivos", () => {
    const relojDeLaCuenta = relojFijo("2027-03-12T15:00:00Z");
    const cuenta = crearCuentaPorUsuario({ pedidos: 2, ventanaMs: VENTANA_MS, reloj: relojDeLaCuenta });
    for (let i = 0; i < 100; i++) expect(cuenta.tomar(`u-${i}`)).toEqual({ admitido: true });
    expect(cuenta.usuarios()).toBe(100);
    relojDeLaCuenta.avanzar(VENTANA_MS);
    expect(cuenta.tomar("otro")).toEqual({ admitido: true });
    expect(cuenta.usuarios()).toBe(1);
    expect(cuenta.tomar("otro")).toEqual({ admitido: true });
    expect(cuenta.tomar("otro")).toEqual({ admitido: false, reintentarEnSegundos: 60 });
  });
});
