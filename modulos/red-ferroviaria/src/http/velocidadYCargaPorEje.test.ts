// La velocidad máxima y la carga por eje de cada segmento, con el RTV que las decide (T2-01; REQ-RED-010; técnico 25.3.7.9 y
// 26.5.2; anexo IV 5.2), por las rutas y atendido con el rol `crm_app`. HOY es 2026-06-15. El ramal uc trae del anexo III
// 30 km/h y 20 t del 231 al 350, y 15 km/h y 17 t del 350 al 500.
import { sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cambiarClaseDeVia } from "../aplicacion/capas.ts";
import { desafectarTramo } from "../aplicacion/desafectacion.ts";
import { candadoDelActaDeTdP, inventarioDeInicio, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { guardarPrecaucion } from "../aplicacion/precauciones.ts";
import { cambiarProgresivas } from "../aplicacion/progresivas.ts";
import { asignarResponsable, darDeBajaResponsable } from "../aplicacion/responsables.ts";
import { crearConsultasDeRed } from "../consultas.ts";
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

const eventosDe = async (tipo: string) => {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${`red-ferroviaria.${tipo}`} order by seq`.execute(e.base.db);
  return rows.map((r) => r.datos);
};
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

/** Lo que tiene asignado `via-litoral`, la empresa del subcontratista de u2 (REQ-RED-006). */
const asignar = (mas: object = {}) =>
  e.escribir(`${CARGA}/responsables`, {
    ...{ ramal: "u2", kmDesde: 3.35, kmHasta: 22.028, funcion: "mantenimiento", empresa: "via-litoral" },
    ...{ tipo: "subcontratista", acto: "Subcontrato 4/2026", actoFecha: "2025-12-20", vigenteDesde: DESDE },
    ...{ autorizacion: { acto: "Nota AC 9/2025", fecha: "2025-12-20" }, fundamento: "Subcontrato del ramal" },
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
      expect(await deQuien("2026-04-30")).toEqual([{ ...RTV, fundamento: "Informe de vía 3" }]);
      expect(await deQuien(HOY)).toEqual([{ ...OTRO_RTV, fundamento: motivo }]);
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

for (const { capa, dato, campo } of CAPAS) {
  describe(`la ${capa} en el km donde cambia la cantidad de vías`, () => {
    const [mayor, media, menor] = capa === "velocidad" ? [60, 40, 30] : [22, 20, 17];
    type Permanente = Record<string, { valor: object } | string>;
    async function enElKm(km: number) {
      const { permanentes } = await crearConsultasDeRed().velocidadVigente(e.base.db, {
        ...{ ramal: "u2", fecha: HOY, km },
      });
      return (permanentes as unknown as (Permanente & { via: string })[]).map((p) => {
        const suya = p[campo];
        return [p.via, typeof suya === "object" ? suya.valor : suya];
      });
    }
    const cargar = (via: string, kmDesde: number, kmHasta: number, valor: number) =>
      e.escribir(ALTA, alta(capa, { [dato]: valor }, { via, kmDesde, kmHasta }));

    const enCadaVia = (ascendente: number, descendente: number) => [
      ["ascendente", { [dato]: ascendente }],
      ["descendente", { [dato]: descendente }],
    ];
    const enUnica = (valor: number) => [["unica", { [dato]: valor }]];

    it("REQ-RED-010: de doble a única, en el km que comparten va el menor, sea el que empieza o el que termina", async () => {
      for (const via of ["ascendente", "descendente"]) await cargar(via, 5, 10, mayor);
      await cargar("unica", 10, 15, menor);
      await cargar("ascendente", 15, 18, mayor);
      await cargar("descendente", 15, 18, media);
      expect(await enElKm(9.999)).toEqual(enCadaVia(mayor, mayor));
      expect(await enElKm(10)).toEqual(enUnica(menor));
      expect(await enElKm(14.999)).toEqual(enUnica(menor));
      // El que empieza es mayor en las dos vías: va el que termina.
      expect(await enElKm(15)).toEqual(enUnica(menor));
      expect(await enElKm(15.001)).toEqual(enCadaVia(mayor, media));
      // Donde no empieza nada vale el que termina, en cada vía.
      expect(await enElKm(18)).toEqual(enCadaVia(mayor, media));
    });

    it("REQ-RED-010: el menor se toma en cada vía por separado, y si un lado no tiene dato va el que tiene", async () => {
      await cargar("unica", 5, 10, media);
      await cargar("ascendente", 10, 15, mayor);
      await cargar("descendente", 10, 15, menor);
      expect(await enElKm(10)).toEqual(enCadaVia(media, menor));
      expect(await enElKm(5)).toEqual(enUnica(media));
      await cargar("ascendente", 15, 18, media);
      expect(await enElKm(15)).toEqual(enCadaVia(media, menor));
      // Por tramo sigue saliendo lo de cada pedazo.
      const { segmentos } = await prestaciones("u2", 5, 15);
      const valores = segmentos.map((x: Record<string, { valor: object }>) => [x.via, x[campo]?.valor]);
      expect(valores).toEqual([...enUnica(media), ...enCadaVia(mayor, menor)]);
    });

    it("REQ-RED-010: donde termina la concesión, solo cuenta el tramo que sigue siendo de ella", async () => {
      const ramal = "uc";
      const { rows } = await sql<{ id: string }>`
        select tramo_id::text as id from red_ferroviaria.tramos
         where ramal = 'uc' and least(km_desde, km_hasta) = 582.4`.execute(e.base.db);
      await e.escribir(ALTA, alta(capa, { [dato]: media }, { ramal, kmDesde: 500, kmHasta: 582.4 }));
      await e.escribir(ALTA, alta(capa, { [dato]: menor }, { ramal, kmDesde: 582.4, kmHasta: 598 }));
      const enElLimite = async (fecha: string) => {
        const { permanentes } = await crearConsultasDeRed().velocidadVigente(e.base.db, { ramal, fecha, km: 582.4 });
        return permanentes.map((p) => (p as unknown as Record<string, { valor: object }>)[campo]?.valor);
      };
      await desafectarTramo(
        e.base.db,
        {
          tramoId: rows[0]?.id as string,
          vigenteDesde: "2026-06-10",
          acto: "Ley 1",
          actoFecha: "2026-06-01",
          fundamento: "Baja",
        },
        { actor: "usuario:vyo-1" },
        relojFijo(`${HOY}T15:00:00Z`),
      );
      expect(await enElLimite("2026-06-09")).toEqual([{ [dato]: menor }]);
      expect(await enElLimite(HOY)).toEqual([{ [dato]: media }]);
    });
  });
}

describe("el RTV es una persona (Ley 25.326, arts. 4, 9 y 10)", () => {
  it("REQ-RED-010: su fundamento no va en ningún evento, que pierde la regla de quién lo ve; dice que lo hay", async () => {
    const texto = (n: number) => `Informe reservado ${n}`;
    const cargado = await e.escribir(ALTA, alta("velocidad", { kmPorHora: 30 }, { fundamento: texto(1) }));
    const [registrado] = await eventosDe("segmento-de-capa-registrado");
    expect(registrado).toMatchObject({
      segmentoId: cargado.segmentoId,
      cambio: { fundamento: "[reservado]", retroactivo: true },
      respaldos: [{ fundamento: "[reservado]" }],
    });
    const baja = { versionId: cargado.versionId, caso: "mal-cargado", valor: { kmPorHora: 25 }, motivo: texto(2) };
    // Quien corrige recibe su motivo; el evento no.
    expect((await e.escribir(CORRIGE, baja)).motivo).toBe(texto(2));
    expect(await eventosDe("segmento-de-capa-corregido")).toMatchObject([{ motivo: "[reservado]" }]);
    const inicio = { importacionId, inicioAnterior: DESDE, inicio: "2026-02-01", motivo: texto(3), ...autorizacion };
    expect((await e.escribir(INICIO, inicio)).motivo).toBe(texto(3));
    expect(await eventosDe("inicio-de-importacion-corregido")).toMatchObject([{ motivo: "[reservado]" }]);
    // La clase de esos km quedó respaldada por el mismo motivo, y su cambio publica la versión de antes y la de después.
    const { segmentos } = await e.leer(`/red/segmentos-de-capa?ramal=uc&fecha=${HOY}&capa=clase`);
    const cambio = {
      segmentoId: segmentos[0].segmentoId,
      actual: "I" as const,
      vigenteDesde: MAYO,
      fundamento: "Relevamiento 5",
    };
    await cambiarClaseDeVia(e.base.db, cambio, { actor: "usuario:vyo-1" }, relojFijo(`${HOY}T15:00:00Z`));
    expect(await eventosDe("clase-de-via-cambiada")).toMatchObject([
      { anterior: { cambio: { fundamento: "[reservado]" } }, nueva: { cambio: { fundamento: "Relevamiento 5" } } },
    ]);
    const { rows } = await sql<{ todos: string }>`
      select jsonb_agg(to_jsonb(o))::text as todos from eventos.outbox o`.execute(e.base.db);
    expect(rows[0]?.todos).not.toContain("Informe reservado");
  });

  it("REQ-RED-033: lo que no decide un RTV sigue publicando su fundamento y su motivo", async () => {
    const clase = await e.escribir(ALTA, alta("clase", { actual: "II" }));
    await e.escribir(CORRIGE, { versionId: clase.versionId, caso: "mal-cargado", valor: { actual: "III" }, motivo });
    expect(await eventosDe("segmento-de-capa-registrado")).toMatchObject([
      { cambio: { fundamento: "Informe de vía 3" }, respaldos: [{ fundamento: "Informe de vía 3" }] },
    ]);
    expect(await eventosDe("segmento-de-capa-corregido")).toMatchObject([{ motivo }]);
  });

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
    // El registro dice que lo hay y en qué fila está, en el alta y en la corrección.
    const [suAlta, correccion] = await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${cargado.segmentoId}`);
    for (const registro of [suAlta, correccion]) {
      expect(registro?.despues).toMatchObject({
        rtv: { nombre: "[reservado]", cargo: "[reservado]" },
        textosGuardados: [{ campo: "rtv.nombre" }, { campo: "rtv.cargo" }],
      });
    }
  });

  it("REQ-RED-010: las precauciones salen aparte, y su contacto, que es una persona, solo para el concesionario", async () => {
    const contacto = "Capataz Raúl Reservado";
    const datos = {
      ...{ renglonId: "ren_1", boletin: "BV 9/2026", linea: "urquiza", ramal: "uc", kmDesde: 245, kmHasta: 246 },
      ...{ tipo: "A", velocidad: 12, cargaPorEje: 17, contacto, rigeDesde: "2026-06-01T08:00:00-03:00" },
    };
    const evento = { id: "evt_1", tipo: "boletines.restriccion.incluida", version: 1, ocurrido: new Date(), datos };
    await e.base.db.transaction().execute((trx) => guardarPrecaucion(trx, { ...evento, reservados: ["contacto"] }));
    const suya = await prestaciones("uc", 240, 250);
    expect(suya.segmentos).toMatchObject([{ velocidad: { valor: { kmPorHora: 30 } } }]);
    expect(suya.precauciones).toMatchObject([{ renglonId: "ren_1", velocidad: 12, rigeHasta: null, contacto }]);
    const ajena = await prestaciones("uc", 240, 250, HOY, USUARIOS.cnrt);
    expect(ajena.precauciones).toMatchObject([{ renglonId: "ren_1", velocidad: 12, cargaPorEje: 17 }]);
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
    await asignar();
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

  describe("el subcontratista escribe donde mantiene, y no donde solo opera (contrato 21.1.1)", () => {
    const quien = USUARIOS.subcontratistaDeU2;
    /** Ni carga ni corrige, aunque los km ya tengan un valor del concesionario. */
    async function noEscribe(km: object = {}) {
      const { versionId } = await e.escribir(ALTA, velocidad(km));
      const antes = await e.asentados();
      const delMismoRamal = { kmDesde: 15, kmHasta: 20 };
      const alta403 = await e.rechazar(403, ALTA, velocidad(delMismoRamal), quien);
      const baja = { versionId, caso: "mal-cargado", valor: { kmPorHora: 25 }, motivo };
      const corrige403 = await e.rechazar(403, CORRIGE, baja, quien);
      const inexistente = await e.rechazar(403, CORRIGE, { ...baja, versionId: "999999" }, quien);
      expect([alta403.detail, corrige403.detail]).toEqual([inexistente.detail, inexistente.detail]);
      expect(await e.asentados()).toEqual(antes);
    }

    it("REQ-RED-010: con solo la circulación del ramal no la carga ni la corrige (403)", async () => {
      await asignar({ funcion: "circulacion" });
      await noEscribe();
    });

    it("REQ-RED-010: con el mantenimiento vencido, o de otra empresa, no la carga ni la corrige (403)", async () => {
      await asignar({ vigenteHasta: "2026-06-01" });
      await asignar({ vigenteDesde: "2026-06-01", empresa: "otra-via" });
      await asignar({ funcion: "circulacion" });
      await noEscribe();
    });

    it("REQ-RED-010: si mantiene solo parte de los km, tampoco: ni los de antes de corregir ni los de después (403)", async () => {
      await asignar({ kmHasta: 12 });
      await noEscribe({ kmDesde: 10, kmHasta: 13 });
      const suyo = await e.escribir(ALTA, velocidad({ kmDesde: 5, kmHasta: 9 }), quien);
      const antes = await e.asentados();
      const ajeno = await versionEn("velocidad", 10, "u2");
      // Dejarlo en los km que mantiene también cambia los que no.
      await e.rechazar(403, CORRIGE, { versionId: ajeno, caso: "mal-cargado", kmHasta: 12, motivo }, quien);
      const carga = (mas: object) => alta("carga-por-eje", { toneladas: 20 }, mas);
      await e.rechazar(403, ALTA, carga({ kmDesde: 11, kmHasta: 12.001 }), quien);
      expect(await e.asentados()).toEqual(antes);
      const peso = await e.escribir(ALTA, carga({ kmDesde: 5, kmHasta: 12 }), quien);
      // Extenderlo a km que no mantiene, con el acto y sin él.
      const extiende = { versionId: peso.versionId, caso: "mal-cargado", kmHasta: 14, motivo };
      const seCargo = await e.asentados();
      await e.rechazar(403, CORRIGE, extiende, quien);
      await e.rechazar(403, CORRIGE, { ...extiende, ...autorizacion }, quien);
      expect(await e.asentados()).toEqual(seCargo);
      await e.escribir(CORRIGE, { versionId: suyo.versionId, caso: "mal-cargado", kmHasta: 8, motivo }, quien);
    });

    it("REQ-RED-010: si deja de mantener parte de los km mientras su pedido espera el candado de la línea, no escribe (403)", async () => {
      await asignar();
      const { versionId } = await e.escribir(ALTA, velocidad(), quien);
      const { rows } = await sql<{ id: string }>`
        select id::text as id from red_ferroviaria.responsables where empresa = 'via-litoral'`.execute(e.base.db);
      const esperan = `select 1 from pg_locks where locktype = 'advisory' and not granted
        and database = (select oid from pg_database where datname = current_database())`;
      const { pedidos } = await e.base.db.transaction().execute(async (trx) => {
        await candadoDelActaDeTdP("urquiza").execute(trx);
        const pedidos = [
          e.pedir("POST", quien, ALTA, velocidad({ kmDesde: 15, kmHasta: 20 })),
          e.pedir("POST", quien, CORRIGE, { versionId, caso: "mal-cargado", kmHasta: 9, motivo }),
        ];
        await expect.poll(async () => (await e.base.pool.query(esperan)).rowCount, { timeout: 10_000 }).toBe(2);
        await darDeBajaResponsable(
          trx,
          {
            ...{ responsableId: rows[0]?.id as string, vigenteDesde: "2026-06-01", acto: "Acta 1" },
            ...{ actoFecha: "2026-05-30", fundamento: "Fin del contrato" },
          },
          { actor: "usuario:vyo-1" },
          relojFijo(`${HOY}T15:00:00Z`),
        );
        // Sigue con los km con que quedaría el segmento, y ya no con los que tiene.
        await asignarResponsable(
          trx,
          {
            ...{ ramal: "u2", kmDesde: 3.35, kmHasta: 9, funcion: "mantenimiento", empresa: "via-litoral" },
            ...{ tipo: "subcontratista", acto: "Subcontrato 5/2026", actoFecha: "2026-05-30" },
            ...{ vigenteDesde: "2026-06-01", fundamento: "Menos km" },
            autorizacion: { acto: "Nota AC 3/2026", fecha: "2026-05-30" },
          },
          { actor: "usuario:vyo-1" },
          relojFijo(`${HOY}T15:00:00Z`),
        );
        return { pedidos };
      });
      expect((await Promise.all(pedidos)).map((r) => r.statusCode)).toEqual([403, 403]);
    });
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

describe("quién decidió el valor de cada km (técnico 25.3.7.9; anexo IV 5.2)", () => {
  type Fila = { via: string; kmDesde: number; kmHasta: number; velocidad: { rtv: { nombre: string } | null } | null };
  const quienes = async (fecha = HOY, kmDesde = 4, kmHasta = 20) =>
    (await prestaciones("u2", kmDesde, kmHasta, fecha)).segmentos.map((s: Fila) => [
      ...[s.via, s.kmDesde, s.kmHasta],
      s.velocidad && (s.velocidad.rtv?.nombre ?? "sin decisión"),
    ]);
  const [NORMA, OSCAR] = [RTV.nombre, OTRO_RTV.nombre];
  const corregido = (versionId: string, que: object) =>
    e.escribir(CORRIGE, { versionId, caso: "mal-cargado", motivo, rtv: OTRO_RTV, ...autorizacion, ...que });
  const ultima = (r: { versiones: { versionId: string }[] }) => r.versiones.at(-1)?.versionId as string;

  it("REQ-RED-010: en los km que se agregan, quien decidió extenderlo; en los que ya lo tenían, quien lo puso", async () => {
    const cargado = await e.escribir(ALTA, alta("velocidad", { kmPorHora: 30 }));
    await corregido(cargado.versionId, { kmHasta: 12 });
    expect(await quienes()).toEqual([
      ["unica", 4, 5, null],
      ["unica", 5, 10, NORMA],
      ["unica", 10, 12, OSCAR],
      ["unica", 12, 20, null],
    ]);
    // El puerto dice lo mismo con el id, y en el km 10 vale el que empieza ahí.
    const consultas = crearConsultasDeRed();
    const lugar = { ramal: "u2", fecha: HOY };
    const { segmentos } = await consultas.velocidadesDeTramo(e.base.db, { ...lugar, kmDesde: 5, kmHasta: 12 });
    const ids = segmentos.map((s) => (s.velocidad === "sin dato" ? null : s.velocidad.decisionDelRtvId));
    expect(ids).toEqual([expect.stringMatching(/^rtv_/), expect.stringMatching(/^rtv_/)]);
    expect(ids[0]).not.toBe(ids[1]);
    const enElKm = async (km: number) => {
      const { permanentes } = await consultas.velocidadVigente(e.base.db, { ...lugar, km });
      expect(permanentes).toHaveLength(1);
      expect(permanentes).toMatchObject([{ velocidad: { kmDesde: 5, kmHasta: 12, valor: { kmPorHora: 30 } } }]);
      const { velocidad } = permanentes[0] as { velocidad: { decisionDelRtvId: string } };
      return velocidad.decisionDelRtvId;
    };
    expect([await enElKm(5), await enElKm(9.999), await enElKm(10), await enElKm(12)]).toEqual([
      ...[ids[0], ids[0], ids[1], ids[1]],
    ]);
  });

  it("REQ-RED-010: extender lo que vino del anexo III, que no tiene decisión, no le inventa una a esos km", async () => {
    await corregido(await versionEn("velocidad", 350), { kmHasta: 520 });
    const { segmentos } = await prestaciones("uc", 490, 520);
    expect(segmentos).toMatchObject([
      { kmDesde: 490, kmHasta: 500, velocidad: { tieneDecisionDelRtv: false, rtv: null } },
      { kmDesde: 500, kmHasta: 520, velocidad: { tieneDecisionDelRtv: true, rtv: OTRO_RTV } },
    ]);
  });

  it("REQ-RED-010: en la vía y en los días que se agregan, quien los agregó", async () => {
    const cargado = await e.escribir(
      ALTA,
      alta("velocidad", { kmPorHora: 30 }, { via: "ascendente", vigenteDesde: "2026-03-01" }),
    );
    const deUnica = await corregido(cargado.versionId, { via: "unica" });
    expect(await quienes(HOY, 5, 10)).toEqual([
      ["ascendente", 5, 10, NORMA],
      ["descendente", 5, 10, OSCAR],
    ]);
    await corregido(ultima(deUnica), { inicio: DESDE });
    expect(await quienes("2026-02-28", 5, 10)).toEqual([["unica", 5, 10, OSCAR]]);
    expect(await quienes("2026-03-01", 5, 10)).toEqual([
      ["ascendente", 5, 10, NORMA],
      ["descendente", 5, 10, OSCAR],
    ]);
  });

  it("REQ-RED-010: desde un día, y con el valor cambiado después, cada uno decide lo suyo", async () => {
    const cargado = await e.escribir(ALTA, alta("velocidad", { kmPorHora: 30 }));
    const extendido = await corregido(cargado.versionId, { caso: "cambio", vigenteDesde: MAYO, kmHasta: 12 });
    expect(await quienes("2026-04-30", 5, 12)).toEqual([
      ["unica", 5, 10, NORMA],
      ["unica", 10, 12, null],
    ]);
    expect(await quienes(MAYO, 5, 12)).toEqual([
      ["unica", 5, 10, NORMA],
      ["unica", 10, 12, OSCAR],
    ]);
    // Achicarlo no se lo atribuye a nadie más, y quien cambia el valor lo decide en todo el segmento.
    const achicado = await corregido(ultima(extendido), { kmHasta: 11, rtv: RTV });
    expect(await quienes(HOY, 5, 11)).toEqual([
      ["unica", 5, 10, NORMA],
      ["unica", 10, 11, OSCAR],
    ]);
    await corregido(ultima(achicado), { valor: { kmPorHora: 20 }, rtv: { ...RTV, nombre: "Ing. Tercera Reservada" } });
    // Son dos filas porque el 10 a 11 no tenía velocidad antes de mayo: lo decide la misma persona, desde otro día.
    expect(await quienes(HOY, 5, 11)).toEqual([
      ["unica", 5, 10, "Ing. Tercera Reservada"],
      ["unica", 10, 11, "Ing. Tercera Reservada"],
    ]);
  });

  it("REQ-RED-003: si después se corre el tramo, cada uno sigue en la misma vía con los km nuevos", async () => {
    const cargado = await e.escribir(ALTA, alta("velocidad", { kmPorHora: 30 }));
    await corregido(cargado.versionId, { kmHasta: 12 });
    const { rows } = await sql<{ id: string }>`
      select tramo_id::text as id from red_ferroviaria.tramos where ramal = 'u2'`.execute(e.base.db);
    await cambiarProgresivas(
      e.base.db,
      {
        ...{ tramoId: rows[0]?.id as string, kmDesde: 4.35, kmHasta: 23.028, vigenteDesde: "2026-06-10" },
        ...{ acto: "Resolución AC 9/2026", actoFecha: "2026-06-10", fundamento: "Nueva medición" },
      },
      { actor: "usuario:vyo-1" },
      relojFijo(`${HOY}T15:00:00Z`),
    );
    expect(await quienes("2026-06-09", 5, 12)).toEqual([
      ["unica", 5, 10, NORMA],
      ["unica", 10, 12, OSCAR],
    ]);
    expect(await quienes(HOY, 6, 13)).toEqual([
      ["unica", 6, 11, NORMA],
      ["unica", 11, 13, OSCAR],
    ]);
  });
});

describe("desde qué día rige el valor con esa decisión (REQ-RED-033)", () => {
  type Fila = {
    via: string;
    kmDesde: number;
    kmHasta: number;
  } & Record<string, { vigenteDesde: string } | null>;
  const [ENERO, MARZO] = [DESDE, "2026-03-01"];
  const ultima = (r: { versiones: { versionId: string }[] }) => r.versiones.at(-1)?.versionId as string;

  for (const { capa, dato, campo, valor } of CAPAS) {
    const fechas = async (kmDesde: number, kmHasta: number, fecha = HOY) =>
      (await prestaciones("u2", kmDesde, kmHasta, fecha)).segmentos.map((s: Fila) => [
        ...[s.via, s.kmDesde, s.kmHasta, s[campo]?.vigenteDesde],
      ]);

    it(`REQ-RED-010: ${capa}: corregir solo un km no cambia la fecha de los que ya la tenían`, async () => {
      const cargado = await e.escribir(ALTA, alta(capa, { [dato]: valor }));
      const cambio = { caso: "cambio", vigenteDesde: MAYO, motivo, ...autorizacion };
      const extendido = await e.escribir(CORRIGE, { versionId: cargado.versionId, ...cambio, kmHasta: 12 });
      expect(await fechas(5, 12)).toEqual([
        ["unica", 5, 10, ENERO],
        ["unica", 10, 12, MAYO],
      ]);
      // Un km se corrige en las dos versiones a la vez: es una sola decisión, con un cambio por versión.
      const hasta = { versionId: ultima(extendido), caso: "cambio", vigenteDesde: "2026-06-01", motivo };
      const acortado = await e.escribir(CORRIGE, { ...hasta, kmHasta: 11 });
      expect(await fechas(5, 11)).toEqual([
        ["unica", 5, 10, ENERO],
        ["unica", 10, 11, MAYO],
      ]);
      // Otro valor, o el mismo que vuelve después de otro, empieza de nuevo.
      const baja = { caso: "cambio", vigenteDesde: "2026-06-05", motivo, valor: { [dato]: valor - 5 } };
      const bajado = await e.escribir(CORRIGE, { versionId: ultima(acortado), ...baja });
      expect(await fechas(5, 11)).toEqual([["unica", 5, 11, "2026-06-05"]]);
      const vuelve = { ...cambio, vigenteDesde: "2026-06-10", valor: { [dato]: valor } };
      await e.escribir(CORRIGE, { versionId: ultima(bajado), ...vuelve });
      expect(await fechas(5, 11)).toEqual([["unica", 5, 11, "2026-06-10"]]);
      expect(await fechas(5, 11, "2026-06-04")).toEqual([
        ["unica", 5, 10, ENERO],
        ["unica", 10, 11, MAYO],
      ]);
      const enElKm = await crearConsultasDeRed().velocidadVigente(e.base.db, {
        ...{ ramal: "u2", km: 9, fecha: "2026-06-04" },
      });
      expect(enElKm.permanentes).toMatchObject([{ [campo]: { vigenteDesde: ENERO } }]);
    });

    it(`REQ-RED-003: ${capa}: correr el tramo no cambia la fecha, aunque el segmento tenga otros km`, async () => {
      const cargado = await e.escribir(ALTA, alta(capa, { [dato]: valor }));
      const { rows } = await sql<{ id: string }>`
        select tramo_id::text as id from red_ferroviaria.tramos where ramal = 'u2'`.execute(e.base.db);
      await cambiarProgresivas(
        e.base.db,
        {
          ...{ tramoId: rows[0]?.id as string, kmDesde: 4.35, kmHasta: 23.028, vigenteDesde: "2026-06-10" },
          ...{ acto: "Resolución AC 9/2026", actoFecha: "2026-06-10", fundamento: "Nueva medición" },
        },
        { actor: "usuario:vyo-1" },
        relojFijo(`${HOY}T15:00:00Z`),
      );
      expect(await fechas(6, 11)).toEqual([["unica", 6, 11, ENERO]]);
      expect(await fechas(5, 10, "2026-06-09")).toEqual([["unica", 5, 10, ENERO]]);
      // Después, una corrección que toca las versiones de las dos numeraciones es una sola decisión.
      const { segmentos } = await e.leer(`/red/segmentos-de-capa?ramal=u2&fecha=${HOY}&capa=${capa}`);
      expect(segmentos[0]).toMatchObject({ segmentoId: cargado.segmentoId, vigenteDesde: "2026-06-10" });
      const baja = { caso: "mal-cargado", valor: { [dato]: valor - 5 }, motivo };
      await e.escribir(CORRIGE, { versionId: segmentos[0].versionId, ...baja });
      expect(await fechas(6, 11)).toEqual([["unica", 6, 11, ENERO]]);
    });

    it(`REQ-RED-010: ${capa}: en la vía y en los días que agregó una corrección, desde que rige la suya`, async () => {
      const unaVia = alta(capa, { [dato]: valor }, { via: "ascendente", vigenteDesde: MARZO });
      const cargado = await e.escribir(ALTA, unaVia);
      const enLasDos = { versionId: cargado.versionId, caso: "cambio", vigenteDesde: MAYO, via: "unica" };
      const deUnica = await e.escribir(CORRIGE, { ...enLasDos, motivo, ...autorizacion });
      expect(await fechas(5, 10)).toEqual([
        ["ascendente", 5, 10, MARZO],
        ["descendente", 5, 10, MAYO],
      ]);
      const antes = { versionId: ultima(deUnica), caso: "mal-cargado", inicio: ENERO, motivo, ...autorizacion };
      await e.escribir(CORRIGE, antes);
      // De enero a marzo lo decidió quien corrió el inicio; desde marzo, quien lo cargó.
      expect(await fechas(5, 10, "2026-02-28")).toEqual([
        ["ascendente", 5, 10, ENERO],
        ...[["descendente", 5, 10, undefined]],
      ]);
      expect(await fechas(5, 10)).toEqual([
        ["ascendente", 5, 10, MARZO],
        ["descendente", 5, 10, MAYO],
      ]);
    });
  }
});

describe("quién decidió, si el corrimiento se registra después (técnico 24.1.3 y 25.3.7.9)", () => {
  it("REQ-RED-003: la decisión de una corrección sigue a su vía aunque el tramo figure corrido desde antes", async () => {
    const cargado = await e.escribir(ALTA, alta("velocidad", { kmPorHora: 30 }));
    const cambio = { versionId: cargado.versionId, caso: "cambio", vigenteDesde: "2026-06-12", kmHasta: 12, motivo };
    await e.escribir(CORRIGE, { ...cambio, rtv: OTRO_RTV, ...autorizacion });
    const { rows } = await sql<{ id: string }>`
      select tramo_id::text as id from red_ferroviaria.tramos where ramal = 'u2'`.execute(e.base.db);
    // El 15 se registra que desde el 10 el tramo tiene un km más.
    await cambiarProgresivas(
      e.base.db,
      {
        ...{ tramoId: rows[0]?.id as string, kmDesde: 4.35, kmHasta: 23.028, vigenteDesde: "2026-06-10" },
        ...{ acto: "Resolución AC 9/2026", actoFecha: "2026-06-10", fundamento: "Nueva medición" },
      },
      { actor: "usuario:vyo-1" },
      relojFijo(`${HOY}T15:00:00Z`),
    );
    const { segmentos } = await prestaciones("u2", 6, 13);
    const quienes = segmentos.map((s: { kmDesde: number; kmHasta: number; velocidad: { rtv: { nombre: string } } }) => [
      ...[s.kmDesde, s.kmHasta, s.velocidad.rtv.nombre],
    ]);
    expect(quienes).toEqual([
      [6, 11, RTV.nombre],
      [11, 13, OTRO_RTV.nombre],
    ]);
  });
});

describe("quién ve al RTV por HTTP (técnico 26.5.1, 26.5.2 y 27.13.1.3; Ley 25.326, arts. 5 inc. 2 b y 11 inc. 3 b)", () => {
  // Interpretación: validar con el asesor.
  const DEL_CONCESIONARIO = "Informe de vía 3 del concesionario";
  const DEL_SUBCONTRATISTA = "Informe de vía 8 del subcontratista";
  /** El 5 a 10 lo decidió el concesionario; el 10 a 15, el subcontratista del ramal. */
  beforeEach(async () => {
    await asignar();
    await e.escribir(ALTA, alta("velocidad", { kmPorHora: 30 }, { fundamento: DEL_CONCESIONARIO }));
    await e.escribir(
      ALTA,
      alta("velocidad", { kmPorHora: 25 }, { kmDesde: 10, kmHasta: 15, fundamento: DEL_SUBCONTRATISTA, rtv: OTRO_RTV }),
      USUARIOS.subcontratistaDeU2,
    );
  });
  const lee = async (quien: Quien) => {
    const { segmentos } = await prestaciones("u2", 5, 15, HOY, quien);
    return segmentos.map((s: { velocidad: object }) => s.velocidad);
  };
  /** El mismo fundamento, en la lectura de los segmentos con su cambio y sus respaldos. */
  const enLosSegmentos = async (quien: Quien) => {
    const { segmentos } = await e.leer(`/red/segmentos-de-capa?ramal=u2&fecha=${HOY}&capa=velocidad`, quien);
    return segmentos.map((s: { cambio: { fundamento: string }; respaldos: { fundamento: string }[] }) => [
      ...new Set([s.cambio.fundamento, ...s.respaldos.map((r) => r.fundamento)]),
    ]);
  };
  const comun = { vigenteDesde: DESDE, tieneDecisionDelRtv: true };

  it("REQ-RED-010: el concesionario ve el nombre, el cargo y el fundamento", async () => {
    expect(await lee(USUARIOS.concesionario)).toMatchObject([
      { ...comun, valor: { kmPorHora: 30 }, rtv: { ...RTV, fundamento: DEL_CONCESIONARIO } },
      { ...comun, valor: { kmPorHora: 25 }, rtv: { ...OTRO_RTV, fundamento: DEL_SUBCONTRATISTA } },
    ]);
    expect(await enLosSegmentos(USUARIOS.concesionario)).toEqual([[DEL_CONCESIONARIO], [DEL_SUBCONTRATISTA]]);
  });

  it("REQ-RED-010: la CNRT ve el nombre y el cargo, y que hay un fundamento sin su texto, con la consulta auditada", async () => {
    const visto = await lee(USUARIOS.cnrt);
    expect(visto.map((v: { rtv: object }) => v.rtv)).toEqual([
      { ...RTV, tieneFundamento: true },
      { ...OTRO_RTV, tieneFundamento: true },
    ]);
    expect(await enLosSegmentos(USUARIOS.cnrt)).toEqual([["[reservado]"], ["[reservado]"]]);
    expect(JSON.stringify(visto)).not.toContain("Informe de vía");
    expect(e.consultasAuditadas).toMatchObject([
      { motivo: "consulta-cnrt", ruta: "/red/prestaciones", usuario: { id: USUARIOS.cnrt.id } },
      { motivo: "consulta-cnrt", ruta: "/red/segmentos-de-capa", usuario: { id: USUARIOS.cnrt.id } },
    ]);
  });

  it("REQ-RED-010: el subcontratista que mantiene todo el segmento ve lo que cargó su empresa, y de lo demás solo que hay decisión", async () => {
    const [ajena, propia] = await lee(USUARIOS.subcontratistaDeU2);
    expect(propia).toMatchObject({ ...comun, rtv: { ...OTRO_RTV, fundamento: DEL_SUBCONTRATISTA } });
    expect(ajena).toMatchObject({ ...comun, valor: { kmPorHora: 30 } });
    expect(ajena).not.toHaveProperty("rtv");
    expect(await enLosSegmentos(USUARIOS.subcontratistaDeU2)).toEqual([["[reservado]"], [DEL_SUBCONTRATISTA]]);
  });

  it("REQ-RED-010: el subcontratista que dejó de mantener parte del segmento ya no lo ve", async () => {
    const { rows } = await sql<{ id: string }>`
      select id::text as id from red_ferroviaria.responsables where empresa = 'via-litoral'`.execute(e.base.db);
    await darDeBajaResponsable(
      e.base.db,
      {
        responsableId: rows[0]?.id as string,
        vigenteDesde: "2026-06-01",
        acto: "Acta 1",
        actoFecha: "2026-05-30",
        fundamento: "Fin del contrato",
      },
      { actor: "usuario:vyo-1" },
      relojFijo(`${HOY}T15:00:00Z`),
    );
    await asignar({ kmHasta: 14, vigenteDesde: "2026-06-01" });
    for (const v of await lee(USUARIOS.subcontratistaDeU2)) expect(v).not.toHaveProperty("rtv");
    expect(await enLosSegmentos(USUARIOS.subcontratistaDeU2)).toEqual([["[reservado]"], ["[reservado]"]]);
  });

  it("REQ-RED-010: si después se corre el tramo, lo que mantiene se mira con los km de hoy y no con los de antes", async () => {
    const { rows } = await sql<{ responsable: string; tramo: string }>`
      select (select id::text from red_ferroviaria.responsables where empresa = 'via-litoral') as responsable,
             (select tramo_id::text from red_ferroviaria.tramos where ramal = 'u2') as tramo`.execute(e.base.db);
    const [actor, reloj] = [{ actor: "usuario:vyo-1" }, relojFijo(`${HOY}T15:00:00Z`)] as const;
    const acto = { vigenteDesde: "2026-06-10", acto: "Acta 1", actoFecha: "2026-06-10", fundamento: "Nueva medición" };
    await darDeBajaResponsable(e.base.db, { responsableId: rows[0]?.responsable as string, ...acto }, actor, reloj);
    const progresivas = { tramoId: rows[0]?.tramo as string, kmDesde: 4.35, kmHasta: 23.028 };
    await cambiarProgresivas(e.base.db, { ...progresivas, ...acto }, actor, reloj);
    // El segmento que cargó iba del 10 al 15, y hoy va del 11 al 16: lo que mantiene.
    await asignar({ kmDesde: 11, kmHasta: 16, vigenteDesde: "2026-06-10" });
    const { segmentos } = await prestaciones("u2", 6, 16, HOY, USUARIOS.subcontratistaDeU2);
    expect(segmentos).toMatchObject([
      { kmDesde: 6, kmHasta: 11, velocidad: comun },
      { kmDesde: 11, kmHasta: 16, velocidad: { ...comun, rtv: { ...OTRO_RTV, fundamento: DEL_SUBCONTRATISTA } } },
    ]);
    expect(segmentos[0].velocidad).not.toHaveProperty("rtv");
    // El fundamento con que se corrió el tramo no es de un RTV: respalda los km nuevos y se ve.
    expect(await enLosSegmentos(USUARIOS.subcontratistaDeU2)).toEqual([
      ["Nueva medición", "[reservado]"],
      ["Nueva medición", DEL_SUBCONTRATISTA],
    ]);
  });

  it("REQ-RED-010: un operador y los demás ven el valor, su fecha y que hay una decisión, sin quién ni por qué", async () => {
    for (const quien of [USUARIOS.operador, USUARIOS.subcontratista, USUARIOS.otraEmpresa]) {
      const visto = await lee(quien);
      expect(visto, quien.id).toMatchObject([
        { ...comun, valor: { kmPorHora: 30 } },
        { ...comun, valor: { kmPorHora: 25 } },
      ]);
      expect(JSON.stringify(visto), quien.id).not.toMatch(/"rtv"|Reservad|Guardado|undamento|Informe/);
      expect(await enLosSegmentos(quien), quien.id).toEqual([["[reservado]"], ["[reservado]"]]);
    }
  });

  it("REQ-RED-010: el motivo con que se corrige el inicio de una importación tampoco sale en las demás capas de esos km", async () => {
    const delRtv = "Informe reservado del inicio";
    const pedido = { importacionId, inicioAnterior: DESDE, inicio: "2026-02-01", motivo: delRtv, ...autorizacion };
    await e.escribir(INICIO, pedido);
    // Sin `capa`: las cuatro que trae el anexo III, en los mismos km.
    const leeTodas = async (quien: Quien) =>
      (await e.leer(`/red/segmentos-de-capa?ramal=uc&fecha=${HOY}`, quien)).segmentos as {
        capa: string;
        cambio: { fundamento: string; acto: string };
        respaldos: { campos: string[]; fundamento: string }[];
      }[];
    const paraElConcesionario = await leeTodas(USUARIOS.concesionario);
    expect(paraElConcesionario.map((s) => [s.capa, s.cambio.fundamento]).sort()).toEqual(
      ["carga-por-eje", "clase", "intervencion", "velocidad"].flatMap((capa) => [
        [capa, delRtv],
        [capa, delRtv],
      ]),
    );
    for (const quien of [USUARIOS.cnrt, USUARIOS.operador, USUARIOS.otraEmpresa]) {
      const vistas = await leeTodas(quien);
      expect(vistas, quien.id).toHaveLength(8);
      expect(JSON.stringify(vistas), quien.id).not.toContain(delRtv);
      for (const [i, s] of vistas.entries()) {
        // Se tapa solo ese texto: el acto y lo que respalda el listado se ven igual.
        expect(s.cambio, quien.id).toMatchObject({ fundamento: "[reservado]", acto: autorizacion.acto });
        const antes = paraElConcesionario[i]?.respaldos ?? [];
        expect(s.respaldos).toEqual(
          antes.map((r) => (r.fundamento === delRtv ? { ...r, fundamento: "[reservado]" } : r)),
        );
        expect(
          s.respaldos.some((r) => r.fundamento.includes("anexo III")),
          s.capa,
        ).toBe(true);
      }
    }
  });

  it("REQ-RED-010: lo que responde una corrección tampoco le da al subcontratista el fundamento de otra empresa", async () => {
    const versionId = await versionEn("velocidad", 5, "u2");
    const baja = {
      versionId,
      caso: "cambio",
      vigenteDesde: MAYO,
      valor: { kmPorHora: 20 },
      motivo: DEL_SUBCONTRATISTA,
    };
    const { versiones } = await e.escribir(CORRIGE, baja, USUARIOS.subcontratistaDeU2);
    expect(JSON.stringify(versiones)).toContain(DEL_SUBCONTRATISTA);
    expect(JSON.stringify(versiones)).not.toContain(DEL_CONCESIONARIO);
  });
});

describe("la importación del anexo III no decide una velocidad ni una carga por eje (técnico 25.3.7.9)", () => {
  for (const { capa, dato, valor } of CAPAS) {
    it(`REQ-RED-010: ${capa}: dar de baja el segmento y reimportar un valor menor se observa y va por segmento con su RTV`, async () => {
      const { segmentoId } = await e.escribir(ALTA, alta(capa, { [dato]: valor }));
      await e.escribir(`${CARGA}/bajas-de-segmentos-de-capa`, { segmentoId, motivo });
      const importar = async (fila: number, v: number) => {
        const celdas = capa === "velocidad" ? `;${v}` : `${v};`;
        const encabezado = ANEXO_III.contenido.split("\n")[0];
        const contenido = [encabezado, `529;${fila};U2;Otra;;5,000;10,000;5,000;${celdas};;;`, ""].join("\n");
        return e.escribir(`${CARGA}/anexo-iii`, { ...ANEXO_III, archivo: `u2-${fila}.csv`, contenido });
      };
      const menor = await importar(1, valor - 5);
      expect(menor.nuevos).toBe(0);
      expect(menor.informe.entradas).toContainEqual(
        expect.objectContaining({ estado: "rechazada", detalle: expect.stringMatching(/por segmento, con su RTV$/) }),
      );
      // El mismo valor no cambia nada, y por segmento entra con su RTV.
      expect((await importar(2, valor)).nuevos).toBe(1);
      await e.escribir(ALTA, alta(capa, { [dato]: valor - 5 }, { kmDesde: 10, kmHasta: 12 }));
    });
  }
});
