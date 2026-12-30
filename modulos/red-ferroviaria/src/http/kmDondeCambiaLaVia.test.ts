// La vía en el km donde pasa de doble a única, o al revés (T1-638; REQ-RED-010; técnico anexo III y 25.3.7.9), por
// `GET /red/ficha` y por el puerto, atendidos con el rol `crm_app`: en cada vía y en cada capa va el menor de los dos segmentos,
// como en `velocidadVigente`. HOY es 2026-06-15; el ramal u2 va del 3,350 al 22,028 y no trae ninguna capa cargada.
import { crearDb, sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { atributosALaFecha } from "../aplicacion/capas.ts";
import { desafectarTramo } from "../aplicacion/desafectacion.ts";
import { crearConsultasDeRed } from "../consultas.ts";
import { crearEntorno, type Entorno, HOY, RAMALES_DE_URQUIZA } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";

let e: Entorno;
beforeEach(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
});
afterEach(() => e?.cerrar());

type Capa = "clase" | "velocidad" | "carga-por-eje";
const cargar = (capa: Capa, via: string, kmDesde: number, kmHasta: number, valor: object, ramal = "u2") =>
  e.escribir(`${CARGA}/segmentos-de-capa`, {
    ...{ ramal, capa, via, kmDesde, kmHasta, valor, vigenteDesde: "2026-01-01", fundamento: "Informe de vía 3" },
  });

type Segmento = { via: string; valor: Record<string, unknown> };
const CAPAS = [
  { capa: "clase", campo: "clase", dato: "actual", valores: ["IV", "III", "II"] },
  { capa: "velocidad", campo: "velocidad", dato: "kmPorHora", valores: [60, 40, 30] },
  { capa: "carga-por-eje", campo: "cargaPorEje", dato: "toneladas", valores: [22, 20, 17] },
] as const;

for (const { capa, campo, dato, valores } of CAPAS) {
  const [mayor, media, menor] = valores;
  type Valor = (typeof valores)[number];
  const poner = (via: string, kmDesde: number, kmHasta: number, valor: Valor, ramal?: string) =>
    cargar(capa, via, kmDesde, kmHasta, { [dato]: valor }, ramal);
  const resumen = (segmentos: unknown) =>
    segmentos === "sin dato" ? segmentos : (segmentos as Segmento[]).map((s) => [s.via, s.valor[dato]]);

  /** Lo que dicen de ese km la ficha, `tramo` y `atributosALaFecha`: los tres tienen que decir lo mismo. */
  async function enElKm(km: number, fecha = HOY, ramal = "u2") {
    const db = crearDb(e.base.poolApp);
    const lugar = { ramal, km, fecha };
    const deLaFicha = resumen((await e.leer(`/red/ficha?ramal=${ramal}&km=${km}&fecha=${fecha}`))[campo]);
    const deTramo = await crearConsultasDeRed().tramo(db, lugar);
    if (deTramo.dentro) expect(resumen(deTramo[campo]), "tramo").toEqual(deLaFicha);
    const { atributos } = await atributosALaFecha(db, lugar);
    expect(resumen(atributos[capa]), "atributosALaFecha").toEqual(deLaFicha);
    return deLaFicha;
  }
  const enCadaVia = (ascendente: Valor, descendente: Valor) => [
    ["ascendente", ascendente],
    ["descendente", descendente],
  ];

  describe(`${capa} en el km donde cambia la vía`, () => {
    it(`REQ-RED-010: ${capa}: de doble a única va un solo valor, el menor, sea el que termina o el que empieza`, async () => {
      for (const via of ["ascendente", "descendente"]) await poner(via, 5, 10, mayor);
      await poner("unica", 10, 15, menor);
      expect(await enElKm(9.999)).toEqual(enCadaVia(mayor, mayor));
      expect(await enElKm(10)).toEqual([["unica", menor]]);
      for (const via of ["ascendente", "descendente"]) await poner(via, 16, 18, menor);
      await poner("unica", 18, 20, mayor);
      expect(await enElKm(18)).toEqual(enCadaVia(menor, menor));
      expect(await enElKm(18.001)).toEqual([["unica", mayor]]);
    });

    it(`REQ-RED-010: ${capa}: de única a doble va el menor en cada vía, sea el que termina o el que empieza`, async () => {
      await poner("unica", 5, 10, menor);
      await poner("ascendente", 10, 15, mayor);
      await poner("descendente", 10, 15, media);
      expect(await enElKm(10)).toEqual([["unica", menor]]);
      expect(await enElKm(10.001)).toEqual(enCadaVia(mayor, media));
      await poner("unica", 16, 18, mayor);
      await poner("ascendente", 18, 20, media);
      await poner("descendente", 18, 20, menor);
      expect(await enElKm(18)).toEqual(enCadaVia(media, menor));
    });

    it(`REQ-RED-010: ${capa}: si el menor es de la única en una vía y de la doble en la otra, cada una sale con el suyo`, async () => {
      await poner("unica", 5, 10, media);
      await poner("ascendente", 10, 15, mayor);
      await poner("descendente", 10, 15, menor);
      // Con «única» en la primera, quien busca la descendente podía tomar el valor mayor.
      expect(await enElKm(10)).toEqual(enCadaVia(media, menor));
    });

    it(`REQ-RED-010: ${capa}: si uno de los dos lados no tiene dato, va el que tiene`, async () => {
      await poner("ascendente", 5, 10, menor);
      await poner("unica", 10, 15, mayor);
      expect(await enElKm(10)).toEqual(enCadaVia(menor, mayor));
      expect(await enElKm(5)).toEqual([["ascendente", menor]]);
      expect(await enElKm(15)).toEqual([["unica", mayor]]);
      expect(await enElKm(15.001)).toBe("sin dato");
    });

    it(`REQ-RED-010: ${capa}: con vía doble en los dos lados siguen saliendo las dos vías, cada una con su menor`, async () => {
      await poner("ascendente", 5, 10, mayor);
      await poner("descendente", 5, 10, menor);
      await poner("ascendente", 10, 15, media);
      await poner("descendente", 10, 15, mayor);
      expect(await enElKm(7)).toEqual(enCadaVia(mayor, menor));
      expect(await enElKm(10)).toEqual(enCadaVia(media, menor));
    });

    it(`REQ-RED-010: ${capa}: pidiendo una vía contesta lo mismo que sin pedirla`, async () => {
      await poner("unica", 5, 10, media);
      await poner("ascendente", 10, 15, mayor);
      await poner("descendente", 10, 15, menor);
      const db = crearDb(e.base.poolApp);
      for (const km of [7, 10, 12]) {
        const lugar = { ramal: "u2", km, fecha: HOY };
        const todas = (await atributosALaFecha(db, lugar)).atributos[capa] as unknown as Segmento[];
        for (const via of ["ascendente", "descendente"] as const) {
          const suya = (await atributosALaFecha(db, { ...lugar, via })).atributos[capa];
          expect(suya, `${via}, km ${km}`).toEqual(todas.filter((s) => s.via === via || s.via === "unica"));
          expect(suya).toHaveLength(1);
        }
      }
      const enLa = async (via: "ascendente" | "descendente") =>
        resumen((await atributosALaFecha(db, { ramal: "u2", km: 10, fecha: HOY, via })).atributos[capa]);
      expect([await enLa("ascendente"), await enLa("descendente")]).toEqual([
        [["ascendente", media]],
        [["descendente", menor]],
      ]);
    });

    it(`REQ-RED-010: ${capa}: donde termina la concesión, solo cuenta el tramo que sigue siendo de ella`, async () => {
      const { rows } = await sql<{ id: string }>`
        select tramo_id::text as id from red_ferroviaria.tramos
         where ramal = 'uc' and least(km_desde, km_hasta) = 582.4`.execute(e.base.db);
      await poner("unica", 500, 582.4, media, "uc");
      await poner("unica", 582.4, 598, menor, "uc");
      const acto = { vigenteDesde: "2026-06-10", acto: "Ley 1", actoFecha: "2026-06-01", fundamento: "Baja" };
      const reloj = relojFijo(`${HOY}T15:00:00Z`);
      await desafectarTramo(e.base.db, { tramoId: rows[0]?.id as string, ...acto }, { actor: "usuario:vyo-1" }, reloj);
      expect(await enElKm(582.4, "2026-06-09", "uc")).toEqual([["unica", menor]]);
      expect(await enElKm(582.4, HOY, "uc")).toEqual([["unica", media]]);
    });
  });
}

it("REQ-RED-010: la ficha, tramo y velocidadVigente dicen lo mismo en ese km, con los km del segmento del que sale", async () => {
  await cargar("velocidad", "unica", 5, 10, { kmPorHora: 40 });
  await cargar("velocidad", "ascendente", 10, 15, { kmPorHora: 60 });
  await cargar("velocidad", "descendente", 10, 15, { kmPorHora: 30 });
  const db = crearDb(e.base.poolApp);
  const lugar = { ramal: "u2", km: 10, fecha: HOY };
  const ficha = await e.leer(`/red/ficha?ramal=u2&km=10&fecha=${HOY}`);
  expect(ficha.velocidad).toMatchObject([
    { via: "ascendente", kmDesde: 5, kmHasta: 10, valor: { kmPorHora: 40 } },
    { via: "descendente", kmDesde: 10, kmHasta: 15, valor: { kmPorHora: 30 } },
  ]);
  const { permanentes } = await crearConsultasDeRed().velocidadVigente(db, lugar);
  type Suyo = Segmento & { segmentoId: string };
  expect(
    permanentes.map(({ via, velocidad }) => [via, velocidad !== "sin dato" && [velocidad.segmentoId, velocidad.valor]]),
  ).toEqual(ficha.velocidad.map((s: Suyo) => [s.via, [s.segmentoId, s.valor]]));
});
