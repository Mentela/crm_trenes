// Un paso a nivel corregido o completado no queda igual a otro ningún día (T1-492; REQ-RED-004), por HTTP y con el rol
// `crm_app`. Si el día del Acta de TdP cayera en uno en que hay dos iguales, se congelarían los dos (contrato 5.4.2 y
// 9.6.7). HOY es 2026-06-15 y los pasos rigen desde el 2026-01-01, salvo el que se carga en abril.
import { sql } from "@crm/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { candadoDeImportacion } from "../aplicacion/cargaInicial.ts";
import { pasosANivelALaFecha } from "../aplicacion/pasosANivel.ts";
import { crearEntorno, type Entorno, HOY, importacion, RAMALES_DE_URQUIZA, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const DATOS = "/red/correcciones/datos-de-pasos-a-nivel";
const COMPLETAR = "/red/correcciones/datos-sin-dato-de-pasos-a-nivel";
const motivo = "Relevamiento de campo, planilla 12";

const CABECERA = "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3";
/** Cada paso con un nombre propio para buscarlo; los que se llaman igual están en otro km. */
const PASOS: Record<string, [km: string, denominacion: string, tipo?: string]> = {
  primerDiaA: ["240,000", "Calle Uno"],
  primerDiaB: ["241,000", "Calle Uno"],
  otroPasaA: ["250,000", "Calle Dos"],
  otroPasaB: ["251,000", "Calle Dos"],
  otroSeLlamaA: ["260,000", "Calle Tres"],
  otroSeLlamaB: ["261,000", "Calle Tres Bis"],
  propioA: ["270,000", "Calle Cuatro"],
  propioB: ["271,000", "Calle Cuatro Bis"],
  tardeA: ["280,000", "Calle Cinco"],
  hoyA: ["290,000", "Calle Seis"],
  hoyB: ["291,000", "Calle Seis"],
  turnosA: ["300,000", "Calle Siete"],
  turnosB: ["301,000", "Calle Siete"],
  sinNombre: ["310,000", ""],
  mismoKm: ["310,000", "Calle Ocho"],
  sinNombreAbril: ["320,000", ""],
  pasaEnAbril: ["321,000", "Calle Nueve"],
  gemeloA: ["330,000", ""],
  gemeloB: ["330,000", "S/D"],
  sinTipo: ["340,000", "Calle Diez", ""],
  mismoKmA: ["350,000", "Calle Once"],
  mismoKmB: ["350,000", "Calle Doce"],
  viejoA: ["360,000", "Calle Trece"],
  viejoB: ["361,000", "Calle Trece"],
};
const listado = (archivo: string, filas: [string, string, string?][], desde = 1) =>
  importacion(
    "urquiza",
    archivo,
    [
      CABECERA,
      ...filas.map(
        ([km, nombre, tipo = "Vehicular"], i) => `40;${desde + i};UC;${km};${nombre};Entre Ríos;${tipo};Público;;;;`,
      ),
      "",
    ].join("\n"),
  );

let e: Entorno;
const ids: Record<string, string> = {};
const id = (nombre: string) => {
  const encontrado = ids[nombre];
  if (!encontrado) throw new Error(`no hay un paso «${nombre}»`);
  return encontrado;
};
const pasos = (fecha: string) => pasosANivelALaFecha(e.base.db, { fecha, ramal: "uc" });
const leer = async (nombre: string, fecha: string) => (await pasos(fecha)).find((p) => p.pasoANivelId === id(nombre));
const corregir = (nombre: string, datos: object) => e.escribir(DATOS, { pasoANivelId: id(nombre), motivo, ...datos });
const completar = (nombre: string, datos: object) =>
  e.escribir(COMPLETAR, { pasoANivelId: id(nombre), motivo, ...datos });

/** El pedido responde 409, dice con cuál paso y desde qué día, y no deja nada guardado. */
async function repetido(ruta: string, nombre: string, datos: object, otro: string, desde: string) {
  const historia = async () => [
    await e.asentados(),
    ...(
      await e.base.pool.query(
        `select (select count(*)::int from red_ferroviaria.correcciones_de_pasos_a_nivel) as correcciones,
                (select count(*)::int from red_ferroviaria.datos_fijos_completados_de_pasos) as completados,
                (select count(*)::int from red_ferroviaria.cambios) as cambios`,
      )
    ).rows,
    await leer(nombre, "2026-01-01"),
    await leer(nombre, HOY),
  ];
  const antes = await historia();
  const r = await e.rechazar(409, ruta, { pasoANivelId: id(nombre), motivo, ...datos });
  expect(r.detail).toBe(`Desde el ${desde} el paso a nivel ${id(otro)} ya está en ese km con ese nombre`);
  expect(await historia()).toEqual(antes);
}

beforeAll(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  await e.escribir(`${CARGA}/ramales`, { id: "uc", linea: "urquiza", nombre: "Ramal UC" });
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
  await e.escribir(`${CARGA}/pasos-a-nivel`, listado("urquiza-pan.csv", Object.values(PASOS)));
  const cargados = await pasos(HOY);
  Object.keys(PASOS).forEach((nombre, i) => {
    ids[nombre] = cargados.find((p) => p.origen.fila === i + 1)?.pasoANivelId as string;
  });
});
afterAll(() => e?.cerrar());

describe("POST /red/correcciones/datos-de-pasos-a-nivel", () => {
  it("REQ-RED-004: repetido desde el primer día que se corrige, 409", async () => {
    await repetido(DATOS, "primerDiaA", { caso: "mal-cargado", km: 241 }, "primerDiaB", "2026-01-01");
    await repetido(
      DATOS,
      "primerDiaA",
      { caso: "cambio", km: 241, vigenteDesde: "2026-03-01" },
      "primerDiaB",
      "2026-03-01",
    );
  });

  it("REQ-RED-004: repetido solo en días del medio porque el otro pasó por ese km o ese nombre, 409", async () => {
    // El otro está en abril en el km 252.
    await corregir("otroPasaB", { caso: "cambio", km: 252, vigenteDesde: "2026-04-01" });
    await corregir("otroPasaB", { caso: "cambio", km: 253, vigenteDesde: "2026-05-01" });
    const alKm = { km: 252 };
    await repetido(DATOS, "otroPasaA", { ...alKm, caso: "mal-cargado" }, "otroPasaB", "2026-04-01");
    await repetido(
      DATOS,
      "otroPasaA",
      { ...alKm, caso: "cambio", vigenteDesde: "2026-03-01" },
      "otroPasaB",
      "2026-04-01",
    );
    // El otro se llama en abril como el que se corrige. Cada caso tiene su propio día: si lo compartieran, el de uno
    // taparía que falta el del otro.
    await corregir("otroSeLlamaB", { caso: "cambio", denominacion: "CALLE TRES", vigenteDesde: "2026-04-10" });
    await corregir("otroSeLlamaB", { caso: "cambio", denominacion: "Calle Tres Bis", vigenteDesde: "2026-05-01" });
    await repetido(DATOS, "otroSeLlamaA", { caso: "mal-cargado", km: 261 }, "otroSeLlamaB", "2026-04-10");
  });

  it("REQ-RED-004: repetido solo en días del medio por un cambio del propio, 409", async () => {
    // El que se corrige se llama en abril como el otro.
    await corregir("propioA", { caso: "cambio", denominacion: "Calle Cuatro Bis", vigenteDesde: "2026-04-11" });
    await corregir("propioA", { caso: "cambio", denominacion: "Calle Cuatro", vigenteDesde: "2026-05-01" });
    await repetido(DATOS, "propioA", { caso: "mal-cargado", km: 271 }, "propioB", "2026-04-11");
  });

  it("REQ-RED-004: repetido solo en días del medio con un paso que se cargó después, 409", async () => {
    const tardio = listado("urquiza-pan-abril.csv", [["281,000", "Calle Cinco"]], 101);
    await e.escribir(`${CARGA}/pasos-a-nivel`, { ...tardio, vigenteDesde: "2026-04-12" });
    ids.tardeB = (await pasos(HOY)).find((p) => p.origen.fila === 101)?.pasoANivelId as string;
    await corregir("tardeB", { caso: "cambio", km: 282, vigenteDesde: "2026-05-01" });
    await repetido(DATOS, "tardeA", { caso: "mal-cargado", km: 281 }, "tardeB", "2026-04-12");
  });

  it("REQ-RED-004: repetido recién desde hoy, 409", async () => {
    await corregir("hoyB", { caso: "cambio", km: 292, vigenteDesde: HOY });
    await repetido(DATOS, "hoyA", { caso: "mal-cargado", km: 292 }, "hoyB", HOY);
  });

  it("REQ-RED-004: corregir solo la denominación con la del que está en el mismo km, 409", async () => {
    await repetido(DATOS, "mismoKmA", { caso: "mal-cargado", denominacion: "CALLE DOCE" }, "mismoKmB", "2026-01-01");
  });

  it("REQ-RED-004: un período viejo se corrige aunque hoy ya haya dos iguales, porque hoy no está entre sus días", async () => {
    await corregir("viejoA", { caso: "cambio", km: 362, vigenteDesde: "2026-03-01" });
    await corregir("viejoB", { caso: "cambio", km: 363, vigenteDesde: "2026-06-01" });
    // Por las rutas no se puede dejar dos iguales: se imita lo que pudo quedar guardado antes de esta regla.
    await e.base.pool.query(
      `insert into red_ferroviaria.correcciones_de_pasos_a_nivel
              (paso_a_nivel_id, campo, caso, anterior, valor, vigente_desde, cambio_id)
       select paso_a_nivel_id, campo, caso, valor, valor_de_a, '2026-06-10', cambio_id
         from red_ferroviaria.correcciones_de_pasos_a_nivel
        cross join (select valor as valor_de_a from red_ferroviaria.correcciones_de_pasos_a_nivel
                     where paso_a_nivel_id = $2::bigint) as de_a
        where paso_a_nivel_id = $1::bigint`,
      [id("viejoB"), id("viejoA")],
    );
    expect([(await leer("viejoA", HOY))?.km, (await leer("viejoB", HOY))?.km]).toEqual([362, 362]);
    await corregir("viejoA", { caso: "mal-cargado", km: 359, enFecha: "2026-02-01" });
    expect([(await leer("viejoA", "2026-02-01"))?.km, (await leer("viejoA", HOY))?.km]).toEqual([359, 362]);
  });

  it("REQ-RED-004: dos pasos que estuvieron en el mismo km en días distintos se aceptan", async () => {
    await corregir("turnosB", { caso: "cambio", km: 302, vigenteDesde: "2026-05-01" });
    await corregir("turnosA", { caso: "cambio", km: 301, vigenteDesde: "2026-05-01" });
    const kms = async (fecha: string) => [(await leer("turnosA", fecha))?.km, (await leer("turnosB", fecha))?.km];
    expect([await kms("2026-04-30"), await kms("2026-05-01")]).toEqual([
      [300, 301],
      [301, 302],
    ]);
  });
});

describe("POST /red/correcciones/datos-sin-dato-de-pasos-a-nivel", () => {
  it("REQ-RED-004: completar la denominación con la del que está en el mismo km, 409; con otra, entra", async () => {
    await repetido(COMPLETAR, "sinNombre", { denominacion: "CALLE OCHO" }, "mismoKm", "2026-01-01");
    await completar("sinNombre", { denominacion: "Calle Ocho Bis" });
    expect((await leer("sinNombre", "2026-01-01"))?.denominacion).toBe("Calle Ocho Bis");
  });

  it("REQ-RED-004: completar la denominación con la del que pasó por ese km solo unos días del medio, 409", async () => {
    await corregir("pasaEnAbril", { caso: "cambio", km: 320, vigenteDesde: "2026-04-01" });
    await corregir("pasaEnAbril", { caso: "cambio", km: 321, vigenteDesde: "2026-05-01" });
    await repetido(COMPLETAR, "sinNombreAbril", { denominacion: "Calle Nueve" }, "pasaEnAbril", "2026-04-01");
  });

  it("REQ-RED-013: completar otro dato no mira la denominación", async () => {
    await completar("sinTipo", { tipo: "vehicular" });
    expect((await leer("sinTipo", HOY))?.tipo).toBe("vehicular");
  });

  it("REQ-RED-004: dos completados a la vez esperan el candado de importación de la línea y entra uno solo", async () => {
    // Los que esperan un candado: todos y los que esperan el que tiene la conexión `pid`.
    const enEspera = async (pid: number) => {
      const { rows } = await e.base.pool.query<{ todos: number; deEste: number }>(
        `select count(*)::int as todos, count(*) filter (where $1 = any(pg_blocking_pids(l.pid)))::int as "deEste"
           from pg_locks l join pg_database d on d.oid = l.database
          where d.datname = current_database() and l.locktype = 'advisory' and not l.granted`,
        [pid],
      );
      return rows[0];
    };
    // Con el candado de la línea tomado por otra conexión, los dos llegan a estar a la vez en su propia transacción.
    const { enCurso } = await e.base.db.transaction().execute(async (trx) => {
      await candadoDeImportacion("urquiza").execute(trx);
      const pedidos = ["gemeloA", "gemeloB"].map((nombre) =>
        e.pedir("POST", USUARIOS.concesionario, COMPLETAR, {
          pasoANivelId: id(nombre),
          denominacion: "Calle Gemela",
          motivo,
        }),
      );
      const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
      // El que llegó primero espera a esta conexión; el otro, el candado del acta que ya tiene el primero.
      await expect.poll(() => enEspera(rows[0]?.pid ?? 0), { timeout: 5000 }).toEqual({ todos: 2, deEste: 1 });
      return { enCurso: pedidos };
    });
    const respuestas = await Promise.all(enCurso);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const gemelos = (await pasos(HOY)).filter((p) => p.denominacion === "Calle Gemela");
    expect(gemelos).toHaveLength(1);
  });
});
