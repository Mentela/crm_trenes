// El inventario inicial de bienes contra el Acta de Toma de Posesión de la red, con las rutas que arma la carga (T1-457;
// REQ-BIE-006; contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6): `montaje.ts` le da a bienes la lectura del acta confirmada de la
// red. PostgreSQL y S3 reales, y la aplicación entra como `crm_app`.
//
// La carga no confirma el acta de la red y su montaje no puede (responde 503 sin la lectura de bienes): lo hace una
// persona con la API en marcha sobre la misma base. Acá la representa el plugin real de la red, conectado como en la API.
import path from "node:path";
import { type Almacen, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { leerActaDelInventarioInicial } from "@crm/bienes/consultas";
import { crearDb } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { aProblema, relojFijo } from "@crm/nucleo";
import { crearPluginDeRedFerroviaria } from "@crm/red-ferroviaria/http";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cargarBienes, congelar as congelarLaCarga } from "./bienes.ts";
import { type CargaDeModulo, type Contexto, diaDeHace, fechaCivil, leerContexto, listar, pdf } from "./contexto.ts";
import { type Aplicacion, montarAplicacion, type Pedido, USUARIOS } from "./montaje.ts";
import { cargarRed } from "./red.ts";
import { crearCliente } from "./sucesos.ts";

const REFERENCIA = new Date();
/** La carga y la persona, en el mismo instante: la medianoche argentina no cae en el medio (T1-589). */
const RELOJ = relojFijo(REFERENCIA);
const EMPRESA = "concesionaria";
const TOMA_DE_POSESION = new Date(REFERENCIA.getTime() - 60 * 86_400_000);
const OPCIONES = { referencia: REFERENCIA, tomaDePosesion: TOMA_DE_POSESION, reloj: RELOJ };
const INICIALES = "/bienes/inventarios-iniciales";
const PEDIDOS = "/bienes/pedidos-de-congelamiento";
const ACTA = { fechaDelActa: diaDeHace(REFERENCIA, 25), referenciaDelActa: "Acta de TdP de una persona" };

let base: BaseDePrueba;
let s3: S3DePrueba;
let almacen: Almacen;
let aplicacion: Aplicacion;
let cliente: ReturnType<typeof crearCliente>;
let contexto: Contexto;
let bienes: CargaDeModulo;
const escrituras: Pedido[] = [];
/** Lo que hizo la carga con el acta de la red registrada y sin confirmar. */
const conLaPendiente = { pendientes: [] as string[], escrituras: -1 };

/** Registra el acta de Belgrano en la red, después de una que descarta, y la confirma otra persona tras `mientrasTanto`. */
async function confirmarEnLaRed(acta: typeof ACTA, mientrasTanto: () => Promise<void>) {
  const red = Fastify();
  let quien: Usuario = USUARIOS.concesionario;
  red.decorateRequest("usuario", null);
  red.addHook("onRequest", async (request) => {
    request.usuario = quien;
  });
  red.setErrorHandler((error, request, reply) => {
    const problema = aProblema(error, { instance: request.url });
    reply.status(problema.status).send(problema);
  });
  await red.register(
    crearPluginDeRedFerroviaria({
      db: crearDb(base.poolApp),
      almacen,
      empresaConcesionaria: EMPRESA,
      actaDeBienes: leerActaDelInventarioInicial,
      reloj: RELOJ,
    }),
  );
  try {
    const url = "/red/actas-de-tdp";
    const payload = { linea: "belgrano", ...acta, archivo: pdf("Acta de Toma de Posesión") };
    const errada = await red.inject({
      method: "POST",
      url,
      payload: { ...payload, referenciaDelActa: "Acta mal numerada" },
    });
    expect(errada.statusCode, errada.body).toBe(201);
    const descartada = await red.inject({
      method: "POST",
      url: `${url}/${errada.json().actaId}/descarte`,
      payload: { motivo: "El número no es el del acta" },
    });
    expect(descartada.statusCode, descartada.body).toBeLessThan(300);
    const registrada = await red.inject({ method: "POST", url, payload });
    expect(registrada.statusCode, registrada.body).toBe(201);
    await mientrasTanto();
    quien = { ...USUARIOS.concesionario, id: "otra-persona" };
    const confirmada = await red.inject({
      method: "POST",
      url: `${url}/${registrada.json().actaId}/confirmacion`,
    });
    expect(confirmada.statusCode, confirmada.body).toBe(201);
  } finally {
    await red.close();
  }
}

beforeAll(async () => {
  [base, s3] = await Promise.all([crearBaseDePrueba(), levantarS3DePrueba()]);
  await base.migrar(path.resolve(import.meta.dirname, "../../.."));
  const configuracion = configuracionDesdeEntorno({
    ARCHIVOS_S3_ENDPOINT: s3.endpoint,
    ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
    ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
    ARCHIVOS_S3_BUCKET: "crm-pruebas-acta-de-la-red",
    ARCHIVOS_RETENCION_DIAS: "1",
  });
  almacen = crearAlmacen(configuracion);
  await almacen.prepararBucket();
  aplicacion = await montarAplicacion({
    pool: base.poolApp,
    almacen,
    tamanoMaximoDeArchivo: configuracion.tamanoMaximo,
    concesion: { empresa: EMPRESA, tomaDePosesion: TOMA_DE_POSESION, finDeConcesion: "2077-02-28" },
    reloj: RELOJ,
  });
  cliente = crearCliente((pedido) => {
    if (pedido.metodo !== "GET") escrituras.push(pedido);
    return aplicacion.pedir(pedido);
  });
  // La red de la carga, el acta de una persona y recién después los bienes: como una carga que se cortó en el medio.
  await cargarRed(cliente, REFERENCIA, RELOJ);
  await confirmarEnLaRed(ACTA, async () => {
    const hechas = escrituras.length;
    const conLaRed = await leerContexto(cliente, OPCIONES);
    await congelarLaCarga(cliente, conLaRed, conLaPendiente.pendientes);
    conLaPendiente.escrituras = escrituras.length - hechas;
  });
  await cargarRed(cliente, REFERENCIA, RELOJ);
  contexto = await leerContexto(cliente, OPCIONES);
  bienes = await cargarBienes(cliente, contexto);
});

afterAll(async () => {
  await aplicacion?.cerrar();
  await base?.cerrar();
  await s3?.detener();
});

/** Lo congelado, y todo lo auditado y lo publicado: un rechazo no suma nada. */
async function rastros() {
  const { rows } = await base.pool.query(
    `select (select count(*)::int from bienes.inventarios_iniciales) as inventarios,
            (select count(*)::int from auditoria.registro) as auditoria,
            (select count(*)::int from eventos.outbox) as eventos`,
  );
  return rows[0];
}

const pedirCongelar = (acta: typeof ACTA) =>
  aplicacion.pedir({
    usuario: "concesionario",
    metodo: "POST",
    url: PEDIDOS,
    cuerpo: { linea: "belgrano", ...acta },
  });

// Congelar con la inventada dejaría esa acta sin poder confirmarse nunca: la red exige la misma que bienes.
it("con el acta de la red registrada y sin confirmar, la carga tampoco cierra el informe ni congela", () => {
  expect(conLaPendiente).toEqual({
    pendientes: [expect.stringMatching(/informe conjunto e inventario inicial: .*sin confirmar/)],
    escrituras: 0,
  });
});

describe("con el acta de la red de Belgrano confirmada por una persona", () => {
  it("la carga termina, no cierra el informe ni congela con su acta inventada, y dice por qué", async () => {
    expect(bienes.pendientes).toEqual([expect.stringContaining("la red de Belgrano ya tiene su acta confirmada")]);
    expect(
      escrituras.filter((p) => /informes-conjuntos|inventarios-iniciales|pedidos-de-congelamiento/.test(p.url)),
    ).toEqual([]);
    // Lo demás se carga igual.
    expect(bienes.cuenta).toMatchObject({ "observación con foto": 9, "reclamo acta_confirmada": 1 });
  });

  it("REQ-BIE-006: con otra fecha u otra referencia pedir congelar da 409 y no guarda nada; con la misma, lo confirma otra persona y congela", async () => {
    const informe = await aplicacion.pedir({
      usuario: "lector-datos-reservados",
      metodo: "POST",
      url: "/bienes/informes-conjuntos",
      cuerpo: { linea: "belgrano", motivo: "Cierre del informe inicial" },
    });
    expect(informe.estado, JSON.stringify(informe.cuerpo)).toBe(201);

    const antes = await rastros();
    expect(antes.inventarios).toBe(0);
    for (const otra of [
      { ...ACTA, fechaDelActa: diaDeHace(REFERENCIA, 24) },
      { ...ACTA, referenciaDelActa: "DATO DE PRUEBA: acta inventada" },
    ]) {
      const { estado, cuerpo } = await pedirCongelar(otra);
      expect(estado, JSON.stringify(cuerpo)).toBe(409);
      expect(cuerpo).toMatchObject({ codigo: "acta-distinta-de-la-de-la-red" });
      expect((cuerpo as { detail: string }).detail).toContain(`«${ACTA.referenciaDelActa}» del ${ACTA.fechaDelActa}`);
      expect(await rastros()).toEqual(antes);
    }

    const { estado, cuerpo } = await pedirCongelar(ACTA);
    expect(estado, JSON.stringify(cuerpo)).toBe(201);
    expect((await rastros()).inventarios).toBe(0);
    const confirmado = await aplicacion.pedir({
      usuario: "jefe-via-belgrano",
      metodo: "POST",
      url: `${PEDIDOS}/${(cuerpo as { id: string }).id}/confirmacion`,
    });
    expect(confirmado.estado, JSON.stringify(confirmado.cuerpo)).toBe(200);
    expect((await rastros()).inventarios).toBe(1);
  });

  // Lo pidieron y lo confirmaron los mismos dos usuarios que usa la carga: el autor solo no alcanza para saber de quién es.
  it("repetir la carga no le sube un acta inventada a lo que congeló la persona, ni lo comunica", async () => {
    escrituras.length = 0;
    const { pendientes } = await cargarBienes(cliente, contexto);
    expect(pendientes).toEqual([expect.stringContaining("el inventario o su acta los cargó una persona")]);
    expect(escrituras.filter((p) => p.url.startsWith(INICIALES) || p.url.startsWith(PEDIDOS))).toEqual([]);
  });
});

describe("un listado se lee entero, con el parámetro de su módulo (T1-477)", () => {
  it.each([
    { ruta: "/bienes/inventario?linea=belgrano", lista: "bienes", porPagina: 7 },
    { ruta: "/red/actas-de-tdp?linea=belgrano", lista: "actas", porPagina: 1 },
    { ruta: "/red/importaciones", lista: "importaciones", porPagina: 5 },
    { ruta: `/red/tramos?fecha=${fechaCivil(REFERENCIA)}`, lista: "tramos", porPagina: 4 },
  ])("$ruta, de a $porPagina", async ({ ruta, lista, porPagina }) => {
    const entera = await cliente.leer<Record<string, unknown[]>>(
      "concesionario",
      `${ruta}${ruta.includes("?") ? "&" : "?"}limite=200`,
    );
    const pedidas: string[] = [];
    const deAPocos = crearCliente((pedido) => {
      pedidas.push(pedido.url);
      // Con el parámetro del otro módulo, la ruta lo ignora y contesta siempre la primera página.
      if (pedidas.length > 50) throw new Error("no avanza de página");
      return aplicacion.pedir({ ...pedido, url: pedido.url.replace("limite=200", `limite=${porPagina}`) });
    });
    expect(await listar(deAPocos, ruta, lista)).toEqual(entera[lista]);
    expect(pedidas.length).toBe(Math.ceil((entera[lista]?.length ?? 0) / porPagina));
    expect(pedidas.length).toBeGreaterThan(1);
  });
});
