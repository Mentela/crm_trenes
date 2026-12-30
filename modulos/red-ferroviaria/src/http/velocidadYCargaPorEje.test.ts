// La velocidad máxima y la carga por eje de cada segmento, con el RTV que las decide (T2-01; REQ-RED-010; técnico 25.3.7.9 y
// 26.5.2; anexo IV 5.2), por las rutas y atendido con el rol `crm_app`. HOY es 2026-06-15. El ramal uc trae del anexo III
// 30 km/h y 20 t del 231 al 350, y 15 km/h y 17 t del 350 al 500.
import { sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { inventarioDeInicio, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { guardarPrecaucion } from "../aplicacion/precauciones.ts";
import {
  crearEntorno,
  type Entorno,
  HOY,
  importacion,
  RAMALES_DE_URQUIZA,
  RTV,
  USUARIOS,
} from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const ALTA = `${CARGA}/segmentos-de-capa`;
const CORRIGE = "/red/correcciones/segmentos-de-capa";
const INICIO = "/red/correcciones/inicio-de-importaciones";
const DESDE = "2026-01-01";
const MAYO = "2026-05-01";
const motivo = "Renovación de durmientes, informe 8";
const autorizacion = { acto: "Resolución AC 4/2026", actoFecha: "2026-01-01" };
const OTRO_RTV = { nombre: "Ing. Oscar Guardado", cargo: "Responsable Técnico de Vía suplente" };

const ANEXO_III = importacion(
  "urquiza",
  "urquiza-anexo3.csv",
  [
    "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
    "528;1;UC;Concordia – Federal;;231,000;350,000;119,000;20;30;II;ML;III",
    "528;2;UC;Federal – Garupá;;350,000;500,000;150,000;17;15;I;Renovación;IV",
    "",
  ].join("\n"),
);

let e: Entorno;
let importacionId: string;
beforeEach(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
  ({ importacionId } = await e.escribir(`${CARGA}/anexo-iii`, ANEXO_III));
});
afterEach(() => e?.cerrar());

type Quien = (typeof USUARIOS)[keyof typeof USUARIOS];
const prestaciones = async (ramal: string, kmDesde: number, kmHasta: number, fecha = HOY, quien?: Quien) =>
  e.leer(`/red/prestaciones?fecha=${fecha}&ramal=${ramal}&kmDesde=${kmDesde}&kmHasta=${kmHasta}`, quien);
const versionEn = async (capa: string, kmDesde: number, ramal = "uc") => {
  const { segmentos } = await e.leer(`/red/segmentos-de-capa?ramal=${ramal}&fecha=${HOY}&capa=${capa}`);
  return segmentos.find((s: { kmDesde: number }) => s.kmDesde === kmDesde)?.versionId as string;
};
const alta = (capa: string, valor: object, mas: object = {}) => ({
  ramal: "u2",
  capa,
  kmDesde: 5,
  kmHasta: 10,
  valor,
  vigenteDesde: DESDE,
  fundamento: "Informe de vía 3",
  ...mas,
});

const CAPAS = [
  { capa: "velocidad", dato: "kmPorHora", campo: "velocidad", valor: 30 },
  { capa: "carga-por-eje", dato: "toneladas", campo: "cargaPorEje", valor: 20 },
] as const;

for (const { capa, dato, campo, valor } of CAPAS) {
  describe(`una suba de ${capa}`, () => {
    /** Con el RTV y sin la autorización: 422 por el acto, y nada queda. Con ella, entra. */
    async function pideLaAutorizacion(ruta: string, cuerpo: object) {
      const antes = await e.asentados();
      const { errores } = await e.rechazar(422, ruta, { ...cuerpo, rtv: RTV });
      expect(errores).toMatchObject([{ campo: "acto" }]);
      expect(await e.asentados()).toEqual(antes);
      return e.escribir(ruta, { ...cuerpo, rtv: RTV, ...autorizacion });
    }

    it("REQ-RED-010: por /red/correcciones, como cambio desde un día, se rechaza sin la autorización registrada", async () => {
      const versionId = await versionEn(capa, 231);
      const pedido = { versionId, caso: "cambio", vigenteDesde: MAYO, valor: { [dato]: valor + 5 }, motivo };
      await pideLaAutorizacion(CORRIGE, pedido);
      const [antes, despues] = [await prestaciones("uc", 240, 250, "2026-04-30"), await prestaciones("uc", 240, 250)];
      // A una fecha pasada, lo que regía ese día; desde el cambio, el valor nuevo con su fecha.
      expect(antes.segmentos).toMatchObject([{ [campo]: { valor: { [dato]: valor }, rtv: null } }]);
      expect(despues.segmentos).toMatchObject([
        { kmDesde: 240, kmHasta: 250, [campo]: { valor: { [dato]: valor + 5 }, vigenteDesde: MAYO, rtv: RTV } },
      ]);
    });

    it("REQ-RED-010: por /red/correcciones, declarándola «mal-cargado», se rechaza sin la autorización registrada", async () => {
      const versionId = await versionEn(capa, 231);
      await pideLaAutorizacion(CORRIGE, { versionId, caso: "mal-cargado", valor: { [dato]: valor + 5 }, motivo });
      expect((await prestaciones("uc", 240, 250, DESDE)).segmentos).toMatchObject([
        { [campo]: { valor: { [dato]: valor + 5 }, vigenteDesde: DESDE, rtv: RTV } },
      ]);
    });

    it("REQ-RED-010: por la carga inicial, dando de baja el segmento y cargando otro, se rechaza sin la autorización", async () => {
      const cargado = await e.escribir(ALTA, alta(capa, { [dato]: valor }));
      await e.escribir(`${CARGA}/bajas-de-segmentos-de-capa`, { segmentoId: cargado.segmentoId, motivo });
      await pideLaAutorizacion(ALTA, alta(capa, { [dato]: valor + 5 }));
    });
  });

  describe(`el RTV que decide la ${capa}`, () => {
    it("REQ-RED-010: sin RTV, o con uno sin nombre o sin cargo, no se carga ni se corrige, tampoco a la baja", async () => {
      const versionId = await versionEn(capa, 231);
      const baja = { versionId, caso: "mal-cargado", valor: { [dato]: valor - 5 }, motivo };
      const antes = await e.asentados();
      for (const [ruta, cuerpo] of [
        [ALTA, alta(capa, { [dato]: valor })],
        [CORRIGE, baja],
        [CORRIGE, { versionId, caso: "mal-cargado", kmHasta: 340, motivo }],
        [INICIO, { importacionId, inicioAnterior: DESDE, inicio: "2026-02-01", motivo }],
      ] as [string, object][]) {
        const sin = await e.rechazar(422, ruta, { ...cuerpo, rtv: undefined });
        expect(sin.errores, ruta).toMatchObject([{ campo: "rtv" }]);
        const vacio = await e.rechazar(422, ruta, { ...cuerpo, rtv: { nombre: " ", cargo: " " } });
        expect(vacio.errores, ruta).toMatchObject([{ campo: "rtv/nombre" }, { campo: "rtv/cargo" }]);
        const conDocumento = { nombre: "Norma Reservada, DNI 20.333.444", cargo: "RTV" };
        expect((await e.rechazar(422, ruta, { ...cuerpo, rtv: conDocumento })).errores).toMatchObject([
          { campo: "rtv/nombre" },
        ]);
      }
      // Desde hoy: a un alta con fecha pasada el fundamento ya se lo pide la regla de los cambios retroactivos.
      const sinFundamento = alta(
        capa,
        { [dato]: valor },
        { fundamento: undefined, vigenteDesde: HOY, ...autorizacion, actoFecha: HOY },
      );
      expect((await e.rechazar(422, ALTA, sinFundamento)).errores).toMatchObject([{ campo: "fundamento" }]);
      expect(await e.asentados()).toEqual(antes);
    });

    it("REQ-RED-010: cada cambio guarda el suyo; al correr un km, el valor conserva a quien lo decidió", async () => {
      const cargado = await e.escribir(ALTA, alta(capa, { [dato]: valor }));
      const bajado = await e.escribir(CORRIGE, {
        versionId: cargado.versionId,
        caso: "cambio",
        vigenteDesde: MAYO,
        valor: { [dato]: valor - 5 },
        motivo,
        rtv: OTRO_RTV,
      });
      const acortado = { versionId: bajado.versiones.at(-1).versionId, caso: "mal-cargado", kmHasta: 9, motivo };
      await e.escribir(CORRIGE, acortado);
      const deQuien = async (fecha: string) =>
        (await prestaciones("u2", 6, 7, fecha)).segmentos.map((s: Record<string, { rtv: object }>) => s[campo]?.rtv);
      expect(await deQuien("2026-04-30")).toEqual([RTV]);
      expect(await deQuien(HOY)).toEqual([OTRO_RTV]);
      const { rows } = await sql<{ nombre: string; fundamento: string }>`
        select d.nombre, c.fundamento from red_ferroviaria.decisiones_del_rtv d
          join red_ferroviaria.cambios c on c.id = d.cambio_id order by d.cambio_id`.execute(e.base.db);
      expect(rows).toEqual([
        { nombre: RTV.nombre, fundamento: "Informe de vía 3" },
        { nombre: OTRO_RTV.nombre, fundamento: motivo },
        // Correr el km corrige las dos versiones, con un cambio por cada una.
        { nombre: RTV.nombre, fundamento: motivo },
        { nombre: RTV.nombre, fundamento: motivo },
      ]);
    });
  });
}

describe("el RTV es una persona (Ley 25.326, arts. 4, 9 y 10)", () => {
  it("REQ-RED-010: su nombre y su cargo se guardan, y no van en ningún evento, ni en el log, ni en claro en la auditoría", async () => {
    const cargado = await e.escribir(ALTA, alta("velocidad", { kmPorHora: 30 }));
    const corregido = await e.escribir(CORRIGE, {
      ...{ versionId: cargado.versionId, caso: "mal-cargado", valor: { kmPorHora: 25 }, motivo, rtv: OTRO_RTV },
    });
    await e.escribir(INICIO, { importacionId, inicioAnterior: DESDE, inicio: "2026-02-01", motivo, ...autorizacion });
    await e.rechazar(409, ALTA, alta("velocidad", { kmPorHora: 10 }));
    const { rows } = await sql<{ eventos: string; auditoria: string }>`
      select (select jsonb_agg(to_jsonb(o))::text from eventos.outbox o) as eventos,
             (select jsonb_agg(to_jsonb(r))::text from auditoria.registro r) as auditoria`.execute(e.base.db);
    const todo = { ...rows[0], log: e.log.join(""), respuesta: JSON.stringify([cargado, corregido]) };
    expect(e.log.length).toBeGreaterThan(0);
    for (const [donde, texto] of Object.entries(todo)) {
      for (const dato of [RTV, OTRO_RTV].flatMap((r) => Object.values(r))) expect(texto, donde).not.toContain(dato);
    }
    // El registro dice que lo hay y en qué fila está.
    const [, correccion] = await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${cargado.segmentoId}`);
    expect(correccion?.despues).toMatchObject({
      rtv: { nombre: "[reservado]", cargo: "[reservado]" },
      textosGuardados: [{ campo: "rtv.nombre" }, { campo: "rtv.cargo" }],
    });
  });

  it("REQ-RED-010: solo el concesionario lee quién es; los demás ven el valor y su fecha", async () => {
    await e.escribir(ALTA, alta("velocidad", { kmPorHora: 30 }));
    expect((await prestaciones("u2", 6, 7)).segmentos[0].velocidad.rtv).toEqual(RTV);
    for (const quien of [USUARIOS.cnrt, USUARIOS.operador, USUARIOS.subcontratistaDeU2, USUARIOS.otraEmpresa]) {
      const { segmentos } = await prestaciones("u2", 6, 7, HOY, quien);
      expect(segmentos).toMatchObject([{ velocidad: { valor: { kmPorHora: 30 }, vigenteDesde: DESDE } }]);
      expect(JSON.stringify(segmentos), quien.id).not.toMatch(/rtv|Norma/i);
    }
  });

  it("REQ-RED-010: las precauciones salen aparte, y su contacto, que es una persona, solo para el concesionario", async () => {
    const contacto = "Capataz Raúl Reservado";
    const datos = {
      ...{ renglonId: "ren_1", boletin: "BV 9/2026", linea: "urquiza", ramal: "uc", kmDesde: 245, kmHasta: 246 },
      ...{ tipo: "A", velocidad: 12, contacto, rigeDesde: "2026-06-01T08:00:00-03:00" },
    };
    const evento = { id: "evt_1", tipo: "boletines.restriccion.incluida", version: 1, ocurrido: new Date(), datos };
    await e.base.db.transaction().execute((trx) => guardarPrecaucion(trx, { ...evento, reservados: ["contacto"] }));
    const suya = await prestaciones("uc", 240, 250);
    expect(suya.segmentos).toMatchObject([{ velocidad: { valor: { kmPorHora: 30 } } }]);
    expect(suya.precauciones).toMatchObject([{ renglonId: "ren_1", velocidad: 12, rigeHasta: null, contacto }]);
    const ajena = await prestaciones("uc", 240, 250, HOY, USUARIOS.cnrt);
    expect(ajena.precauciones).toMatchObject([{ renglonId: "ren_1", velocidad: 12 }]);
    expect(JSON.stringify(ajena)).not.toMatch(/contacto|Reservado/);
  });

  it("REQ-RED-022: el RTV no entra en lo que congela el Acta de TdP, que no cambia de forma", async () => {
    await e.escribir(ALTA, alta("velocidad", { kmPorHora: 30 }));
    await registrarActaDeTdP(
      e.base.db,
      { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP Urquiza" },
      { actor: "usuario:legales" },
      relojFijo(`${HOY}T15:00:00Z`),
    );
    const inventario = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    const congelado = JSON.stringify(inventario);
    expect(congelado).toContain('"kmPorHora":30');
    expect(congelado).not.toMatch(/rtv|Norma|decision/i);
  });
});

describe("quién la decide (contrato 21.1.1; REQ-ACC-030)", () => {
  const velocidad = (mas: object = {}) => alta("velocidad", { kmPorHora: 30 }, mas);

  it("REQ-RED-010: el subcontratista carga y corrige la de su ramal, y ninguna otra capa ni otro ramal (403)", async () => {
    const quien = USUARIOS.subcontratistaDeU2;
    const cargado = await e.escribir(ALTA, velocidad(), quien);
    await e.escribir(ALTA, alta("carga-por-eje", { toneladas: 20 }), quien);
    const baja = { versionId: cargado.versionId, caso: "mal-cargado", valor: { kmPorHora: 25 }, motivo };
    await e.escribir(CORRIGE, baja, quien);
    const clase = await e.escribir(ALTA, alta("clase", { actual: "II" }));

    const antes = await e.asentados();
    const ajena = { caso: "mal-cargado", valor: { kmPorHora: 25 }, motivo };
    for (const [ruta, cuerpo] of [
      [ALTA, velocidad({ ramal: "uc", kmDesde: 510, kmHasta: 520 })],
      [ALTA, velocidad({ ramal: "no-existe" })],
      [ALTA, alta("clase", { actual: "II" }, { kmDesde: 11, kmHasta: 12 })],
      [CORRIGE, { ...ajena, versionId: await versionEn("velocidad", 231) }],
      [CORRIGE, { ...ajena, versionId: "999999" }],
      [CORRIGE, { versionId: clase.versionId, caso: "mal-cargado", valor: { actual: "III" }, motivo }],
      [INICIO, { importacionId, inicioAnterior: DESDE, inicio: "2026-02-01", motivo }],
      [`${CARGA}/lineas`, { codigo: "belgrano", nombre: "Belgrano" }],
    ] as [string, object][]) {
      await e.rechazar(403, ruta, cuerpo, quien);
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-010: un operador con la línea en su alcance, u otra empresa, no la cargan ni la corrigen (403)", async () => {
    const versionId = await versionEn("velocidad", 231);
    const baja = { versionId, caso: "mal-cargado", valor: { kmPorHora: 25 }, motivo };
    const antes = await e.asentados();
    const { operadorDeUrquiza, operador, otraEmpresa, cnrt, subcontratista } = USUARIOS;
    // El subcontratista sin una lista de ramales no dice cuáles administra: no entra a ninguno.
    for (const quien of [operadorDeUrquiza, operador, otraEmpresa, cnrt, subcontratista]) {
      await e.rechazar(403, ALTA, velocidad(), quien);
      await e.rechazar(403, CORRIGE, baja, quien);
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-010: las lecturas llevan el alcance: un ramal ajeno responde 404, como uno que no existe", async () => {
    const pedir = (ramal: string, quien: Quien) =>
      e.pedir("GET", quien, `/red/prestaciones?fecha=${HOY}&ramal=${ramal}&kmDesde=240&kmHasta=250`);
    for (const quien of [USUARIOS.subcontratistaDeU2, USUARIOS.soloBelgrano]) {
      expect((await pedir("uc", quien)).statusCode).toBe(404);
    }
    expect((await pedir("no-existe", USUARIOS.concesionario)).statusCode).toBe(404);
    expect((await pedir("uc", USUARIOS.sinRol)).statusCode).toBe(403);
    expect((await e.pedir("GET", null, `/red/prestaciones?fecha=${HOY}&ramal=uc&kmDesde=1&kmHasta=2`)).statusCode).toBe(
      401,
    );
    for (const mala of ["fecha=2026-02-30&kmDesde=1&kmHasta=2", `fecha=${HOY}&kmDesde=1`]) {
      const r = await e.pedir("GET", USUARIOS.concesionario, `/red/prestaciones?ramal=uc&${mala}`);
      expect(r.statusCode, r.body).toBe(400);
    }
  });
});
