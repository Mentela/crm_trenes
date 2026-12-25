// Límite de frecuencia por usuario de las dos rutas que suben el PDF del Acta de Toma de Posesión, la de la red y la de
// bienes (T1-466; REQ-PLA-010; ADR 0015 y 0017). La app se arma como en el arranque (`crearApp` + `componerModulos`) y
// atiende como `crm_app`, contra una base efímera y un S3 reales. Entre la API y el S3 hay un intermediario que cuenta las
// subidas: lo que entra en COMPLIANCE no se borra, así que un pedido rechazado no tiene que llegar. Los PDF son mínimos.
import { randomUUID } from "node:crypto";
import { createServer, request as pedirHttp, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp, type OpcionesApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { type ConfiguracionDeLosModulos, leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { LIMITE_DE_SUBIDAS_DE_LAS_ACTAS, RUTAS_QUE_SUBEN_UN_ACTA } from "./limiteDeSubidasDeLasActas.ts";
import { baseMigrada, congelarBienesEntreDos, identidadDePrueba } from "./pruebas.test-utils.ts";

const EMPRESA = "concesionaria";
const ACTAS = "/red/actas-de-tdp";
const INVENTARIOS_DE_BIENES = "/bienes/inventarios-iniciales";
const CONSTATACION = "/bienes/reclamos/rac_no-existe/constatacion";
const CODIGO = "demasiadas-subidas-de-actas-de-tdp";
/** El día del acta. La app usa el reloj del sistema: tiene que ser un día pasado. */
const FECHA = "2026-06-15";
const VENTANA_MS = 60_000;

const usuario = (id: string): Usuario => ({
  id,
  nombre: id,
  empresa: EMPRESA,
  // Cerrar el informe conjunto de bienes lee la identidad de los ocupantes: pide el rol reservado (Ley 25.326).
  roles: ["concesionario", "datos_reservados"],
  alcance: { empresas: [EMPRESA], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});
const ANA = usuario("u-ana");
const BETO = usuario("u-beto");
/** Lee la red pero no la escribe: la identidad le responde 403. */
const CNRT: Usuario = { ...usuario("u-cnrt"), roles: ["cnrt"] };

const LINEAS = [
  { linea: "belgrano", ramal: "c3", listado: "C3" },
  { linea: "san-martin", ramal: "sm1", listado: "SM1" },
  { linea: "urquiza", ramal: "u1", listado: "U1" },
] as const;
type Linea = (typeof LINEAS)[number]["linea"];

const pdf = () => ({
  tipo: "application/pdf",
  contenido: Buffer.from(`%PDF-1.7\nActa ${randomUUID()}\n%%EOF\n`).toString("base64"),
});
const datosDelActa = (linea: Linea) => ({
  linea,
  fechaDelActa: FECHA,
  referenciaDelActa: `Acta de TdP ${linea} N.º 1`,
});

let base: BaseDePrueba;
let s3: S3DePrueba;
let intermediario: Server;
let configuracion: ConfiguracionDeLosModulos;
let identidad: Awaited<ReturnType<typeof identidadDePrueba>>;
const abiertas: FastifyInstance[] = [];
/** Archivos que la API mandó al almacén (los `PUT` de un objeto). */
let subidas = 0;
/** El inventario inicial congelado de bienes de cada línea, sin su PDF. */
const inventarios: Partial<Record<Linea, string>> = {};

/** Pasa cada pedido al S3 tal cual (la firma cubre el Host, que no cambia) y cuenta las subidas. */
async function levantarIntermediario(destino: string): Promise<Server> {
  const { hostname, port } = new URL(destino);
  const servidor = createServer((pedido, respuesta) => {
    if (pedido.method === "PUT" && (pedido.url ?? "").includes(".pdf")) subidas++;
    const alS3 = pedirHttp(
      { hostname, port, method: pedido.method, path: pedido.url, headers: pedido.headers },
      (delS3) => {
        respuesta.writeHead(delS3.statusCode ?? 502, delS3.headers);
        delS3.pipe(respuesta);
      },
    );
    alS3.on("error", () => respuesta.destroy());
    pedido.pipe(alS3);
  });
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  return servidor;
}

type Limites = Pick<OpcionesApp, "limiteDeSubidasDeLasActas" | "limiteDeSubidasDeLaConstatacion">;

/** La app como la arma el arranque, con los límites que se pasen. */
async function armar(limites: Limites = {}) {
  const app = crearApp({
    db: base.dbApp,
    verificar: identidad.verificar,
    modulos: componerModulos({ pool: base.poolApp, configuracion }),
    ...limites,
  });
  abiertas.push(app);
  await app.ready();
  return app;
}

/** Una app con ese tope de actas y su propio reloj. */
async function armarConTope(pedidos: number) {
  const reloj = relojFijo("2026-12-01T12:00:00Z");
  const app = await armar({ limiteDeSubidasDeLasActas: { pedidos, ventanaMs: VENTANA_MS, reloj } });
  return { app, reloj };
}

async function publicar(app: FastifyInstance, quien: Usuario | null, url: string, cuerpo?: object) {
  return app.inject({
    method: "POST",
    url,
    headers: quien ? { authorization: `Bearer ${await identidad.emisor.tokenDe(quien)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

async function crear(app: FastifyInstance, quien: Usuario, url: string, cuerpo: object) {
  const respuesta = await publicar(app, quien, url, cuerpo);
  expect(respuesta.statusCode, `${url}: ${respuesta.body}`).toBe(201);
  return respuesta.json();
}

const registrarEnLaRed = (app: FastifyInstance, quien: Usuario | null, linea: Linea, mas: object = {}) =>
  publicar(app, quien, ACTAS, { ...datosDelActa(linea), archivo: pdf(), ...mas });
const descartar = (app: FastifyInstance, actaId: string) =>
  crear(app, ANA, `${ACTAS}/${actaId}/descarte`, { motivo: "Se registra de nuevo" });
/** Registra el acta en la red y la descarta: la línea queda como estaba. */
async function registrarYDescartar(app: FastifyInstance, quien: Usuario, linea: Linea) {
  const respuesta = await registrarEnLaRed(app, quien, linea);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  await descartar(app, respuesta.json().actaId);
}

const cargarEnBienes = (app: FastifyInstance, quien: Usuario, linea: Linea, mas: object = {}) =>
  publicar(app, quien, `${INVENTARIOS_DE_BIENES}/${inventarios[linea]}/acta`, {
    archivo: pdf(),
    constancias: ["concesionario", "concedente", "bcyl"].map((parte) => ({
      parte,
      representante: `Firmante del ${parte}`,
      cargo: "Apoderado",
      fecha: FECHA,
    })),
    ...mas,
  });

/** Lo que deja un pedido que llega a un módulo: archivos en el almacén y registros de auditoría. */
async function rastro() {
  const { rows } = await sql<{ n: number }>`select count(*)::int as n from auditoria.registro`.execute(base.db);
  return { subidas, auditoria: rows[0]?.n };
}

type Respuesta = Awaited<ReturnType<typeof publicar>>;
function exigirRechazo(respuesta: Respuesta, reintentar: string) {
  expect(respuesta.statusCode, respuesta.body).toBe(429);
  expect(respuesta.headers["content-type"]).toMatch(/^application\/problem\+json/);
  expect(respuesta.headers["retry-after"]).toBe(reintentar);
  expect(respuesta.json()).toMatchObject({ status: 429, codigo: CODIGO });
}

beforeAll(async () => {
  [base, s3, identidad] = await Promise.all([
    baseMigrada(),
    levantarS3DePrueba(),
    identidadDePrueba({ empresaConcesionaria: EMPRESA }),
  ]);
  intermediario = await levantarIntermediario(s3.endpoint);
  configuracion = leerConfiguracionDeLosModulos({
    CONCESION_EMPRESA: EMPRESA,
    CONCESION_TOMA_DE_POSESION: `${FECHA}T00:00:00-03:00`,
    ARCHIVOS_S3_ENDPOINT: `http://127.0.0.1:${(intermediario.address() as AddressInfo).port}`,
    ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
    ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
    ARCHIVOS_S3_BUCKET: `crm-t1-466-${randomUUID().slice(0, 8)}`,
    ARCHIVOS_RETENCION_DIAS: "1",
    ARCHIVOS_TAMANO_MAXIMO_MB: "2",
  });
  // Paso del despliegue, no del arranque.
  await crearAlmacen(configuracion.archivos).prepararBucket();

  // Las tres líneas, con su red cargada y su inventario inicial de bienes congelado, sin el PDF del acta.
  const app = await armar();
  for (const { linea, ramal, listado } of LINEAS) {
    await crear(app, ANA, "/red/carga-inicial/lineas", { codigo: linea, nombre: linea });
    await crear(app, ANA, "/red/carga-inicial/listados-de-ramales", {
      linea,
      archivo: `${linea}-ramales.csv`,
      contenido:
        "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion\n" +
        `21;1;${listado};Cabecera – Punta;0,000;100,000;100,000;;;en operación\n`,
      vigenteDesde: "2026-01-01",
    });
    const bien = await crear(app, ANA, "/bienes/inventario", {
      clase: "transferido",
      linea,
      tipo: "estacion",
      descripcion: `Estación de ${linea}`,
      ramal,
      km: 20,
    });
    await crear(app, ANA, "/bienes/relevamientos", {
      bienId: bien.id,
      existencia: "verificada",
      estadoFisico: "Regular",
      estadoJuridico: "Dominio del Estado nacional",
      fecha: "2026-05-20",
      responsable: "Inspección de la CNRT",
    });
    await crear(app, ANA, "/bienes/informes-conjuntos", { linea, motivo: "Cierre del informe inicial" });
    inventarios[linea] = await congelarBienesEntreDos(
      (quien, url, cuerpo) => publicar(app, quien, url, cuerpo),
      datosDelActa(linea),
      [ANA, BETO],
    );
  }
}, 120_000);

afterAll(async () => {
  for (const app of abiertas) await app.close();
  intermediario?.closeAllConnections();
  intermediario?.close();
  await Promise.all([base?.cerrar(), s3?.detener()]);
});

describe("límite de frecuencia de los PDF de las actas de toma de posesión, con la aplicación armada (T1-466)", () => {
  // El PDF del acta de bienes se carga una sola vez por inventario: el primer test usa las tres líneas y los demás
  // llegan a esa ruta con pedidos que el módulo rechaza, que cuentan igual.
  it("REQ-PLA-010: en POST /bienes/inventarios-iniciales/:id/acta, el pedido que excede da 429 con Retry-After y no sube nada; otro usuario pasa, y pasada la ventana vuelve a andar", async () => {
    const { app, reloj } = await armarConTope(1);
    const antes = subidas;
    const primera = await cargarEnBienes(app, ANA, "belgrano");
    expect(primera.statusCode, primera.body).toBe(201);
    expect(subidas).toBe(antes + 1);

    reloj.avanzar(20_000);
    const previo = await rastro();
    exigirRechazo(await cargarEnBienes(app, ANA, "san-martin"), "40");
    expect(await rastro()).toEqual(previo);

    const deBeto = await cargarEnBienes(app, BETO, "san-martin");
    expect(deBeto.statusCode, deBeto.body).toBe(201);

    reloj.avanzar(39_000);
    exigirRechazo(await cargarEnBienes(app, ANA, "urquiza"), "1");
    reloj.avanzar(1_000);
    const despues = await cargarEnBienes(app, ANA, "urquiza");
    expect(despues.statusCode, despues.body).toBe(201);
    expect(subidas).toBe(antes + 3);
  });

  it("REQ-PLA-010: en POST /red/actas-de-tdp, registrar y descartar en bucle da 429 con Retry-After y no sube nada; otro usuario pasa, y pasada la ventana vuelve a andar", async () => {
    const { app, reloj } = await armarConTope(2);
    const antes = subidas;
    await registrarYDescartar(app, ANA, "belgrano");
    reloj.avanzar(20_000);
    await registrarYDescartar(app, ANA, "belgrano");
    expect(subidas).toBe(antes + 2);

    const previo = await rastro();
    exigirRechazo(await registrarEnLaRed(app, ANA, "belgrano"), "40");
    // Otra línea es la misma cuenta: es por usuario.
    exigirRechazo(await registrarEnLaRed(app, ANA, "urquiza"), "40");
    expect(await rastro()).toEqual(previo);

    await registrarYDescartar(app, BETO, "belgrano");

    // Al vencer el primero se libera un solo lugar.
    reloj.avanzar(40_000);
    await registrarYDescartar(app, ANA, "belgrano");
    exigirRechazo(await registrarEnLaRed(app, ANA, "belgrano"), "20");
    expect(subidas).toBe(antes + 4);
  });

  it("REQ-PLA-010: las dos rutas suman a la misma cuenta, y un pedido que el módulo rechaza también cuenta", async () => {
    const { app } = await armarConTope(2);
    expect((await registrarEnLaRed(app, ANA, "belgrano", { fechaDelActa: undefined })).statusCode).toBe(422);
    expect((await cargarEnBienes(app, ANA, "belgrano")).statusCode).toBe(409);
    exigirRechazo(await registrarEnLaRed(app, ANA, "belgrano"), "60");
    exigirRechazo(await cargarEnBienes(app, ANA, "belgrano"), "60");
  });

  it("REQ-PLA-010: el pedido que excede se responde sin leer el cuerpo", async () => {
    const { app } = await armarConTope(1);
    await registrarYDescartar(app, ANA, "belgrano");
    await app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = app.server.address() as AddressInfo;
    const autorizacion = `Bearer ${await identidad.emisor.tokenDe(ANA)}`;
    for (const path of [ACTAS, `${INVENTARIOS_DE_BIENES}/${inventarios.belgrano}/acta`]) {
      // Se anuncia un cuerpo y no se manda: si la API lo esperara, no respondería.
      const estado = await new Promise<{ codigo?: number; reintentar?: string }>((listo, fallo) => {
        const pedido = pedirHttp(
          {
            port,
            host: "127.0.0.1",
            method: "POST",
            path,
            headers: { authorization: autorizacion, "content-type": "application/json", "content-length": "1000" },
          },
          (respuesta) => {
            listo({ codigo: respuesta.statusCode, reintentar: respuesta.headers["retry-after"] });
            pedido.destroy();
          },
        );
        pedido.on("error", fallo);
        pedido.flushHeaders();
      });
      expect(estado, path).toEqual({ codigo: 429, reintentar: "60" });
    }
  });

  it("REQ-PLA-010: el 401 y el 403 de la identidad no cuentan", async () => {
    const { app } = await armarConTope(1);
    for (let i = 0; i < 2; i++) {
      expect((await registrarEnLaRed(app, null, "belgrano")).statusCode).toBe(401);
      expect((await registrarEnLaRed(app, CNRT, "belgrano")).statusCode).toBe(403);
    }
    await registrarYDescartar(app, ANA, "belgrano");
  });

  it("REQ-PLA-010: con el límite por omisión, un usuario carga las tres líneas en los dos módulos con un error en cada carga, y el pedido siguiente da 429", async () => {
    const app = await armar();
    const carla = usuario("u-carla");
    for (const { linea } of LINEAS) {
      expect((await registrarEnLaRed(app, carla, linea, { fechaDelActa: undefined })).statusCode).toBe(422);
      await registrarYDescartar(app, carla, linea);
      expect((await cargarEnBienes(app, carla, linea, { constancias: [] })).statusCode).toBe(422);
      // 409 si otro test ya cargó el acta de la línea: también llegó al módulo.
      expect([201, 409]).toContain((await cargarEnBienes(app, carla, linea)).statusCode);
    }
    expect(LIMITE_DE_SUBIDAS_DE_LAS_ACTAS.pedidos).toBe(LINEAS.length * 2 * 2);
    const pasado = await registrarEnLaRed(app, carla, "belgrano");
    expect(pasado.statusCode, pasado.body).toBe(429);
    expect(pasado.json().codigo).toBe(CODIGO);
  });

  it("REQ-PLA-010: la ventana de las actas y la de la constatación son distintas: llenar una no toca la otra", async () => {
    const reloj = relojFijo("2026-12-01T12:00:00Z");
    const unoSolo = { pedidos: 1, ventanaMs: VENTANA_MS, reloj };
    const app = await armar({ limiteDeSubidasDeLasActas: unoSolo, limiteDeSubidasDeLaConstatacion: unoSolo });
    const constatar = () =>
      publicar(app, ANA, CONSTATACION, {
        estadoConstatado: "regular",
        constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
        fechaDeConstatacion: FECHA,
        archivo: pdf(),
      });
    await registrarYDescartar(app, ANA, "belgrano");
    exigirRechazo(await registrarEnLaRed(app, ANA, "belgrano"), "60");
    // La constatación conserva su lugar: llega al módulo, que no encuentra el reclamo.
    expect((await constatar()).statusCode).toBe(404);
    const segunda = await constatar();
    expect(segunda.statusCode).toBe(429);
    expect(segunda.json().codigo).toBe("demasiadas-subidas-de-la-constatacion");
    // Y al revés: con la de la constatación llena, las actas de otra ventana entran.
    reloj.avanzar(VENTANA_MS);
    expect((await constatar()).statusCode).toBe(404);
    expect((await constatar()).statusCode).toBe(429);
    await registrarYDescartar(app, ANA, "belgrano");
  });

  it("REQ-PLA-010: la 429 de la ventana queda en el OpenAPI de las dos rutas de actas y no en las demás", async () => {
    const app = await armar();
    const { paths } = (await app.inject({ method: "GET", url: "/api/openapi.json" })).json() as {
      paths: Record<string, Record<string, { responses?: Record<string, { description?: string }> }>>;
    };
    const conLaVentana = Object.entries(paths).flatMap(([camino, metodos]) =>
      Object.entries(metodos)
        .filter(([, ruta]) => ruta.responses?.["429"]?.description?.includes(CODIGO))
        .map(([metodo]) => `${metodo.toUpperCase()} ${camino.replace(/\{(\w+)\}/g, ":$1")}`),
    );
    expect(conLaVentana.sort()).toEqual([...RUTAS_QUE_SUBEN_UN_ACTA].sort());
    expect([...RUTAS_QUE_SUBEN_UN_ACTA]).toEqual([
      "POST /red/actas-de-tdp",
      "POST /bienes/inventarios-iniciales/:id/acta",
    ]);
  });
});
