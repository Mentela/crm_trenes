// Un pedido con km que se armó antes de correr un tramo del ramal responde 409 y no guarda nada (T1-560; REQ-RED-003,
// REQ-RED-010 y REQ-RED-033; técnico 24.1.3), por la ruta y con `crm_app`. Si se guardara, esos días quedarían con la clase
// de otra vía y el acta los congelaría (contrato 5.4.2 y 9.6.7). HOY es 2026-06-15. A lee y manda; B corre el tramo.
// También el que se armó con los km de una fecha en que el ramal tenía otras progresivas que las del día en que se toman.

import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { candadoDelActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { cambiarProgresivas } from "../aplicacion/progresivas.ts";
import { estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";
import {
  ACTO,
  CARGA,
  type Capa,
  CORRIGE,
  crearEntornoDeNumeraciones,
  type EntornoDeNumeraciones,
  motivo,
  PARTE,
  PROGRESIVAS,
  pasosDel422,
  SEGMENTOS,
} from "./entornoDeNumeraciones.test-utils.ts";

const INVERSION = "2026-05-01";
const VISPERA = "2026-04-30";
const mal = { caso: "mal-cargado" };
const UNO = [[0, 10]] as const;
const DOS = [
  [0, 10],
  [10, 20],
] as const;

/** Las demás escrituras con km de un ramal: qué manda A, sin la numeración, con un km que vale antes y después. */
const LAS_DEMAS: Record<string, { url: string; cuerpo: (r: string) => Promise<object> }> = {
  "cargar-segmento": {
    url: SEGMENTOS,
    cuerpo: async (r) => e.alta(r, "velocidad", [0, 7], { vigenteDesde: HOY }),
  },
  responsable: {
    url: `${CARGA}/responsables`,
    cuerpo: async (ramal) => ({
      ...{ ramal, kmDesde: 0, kmHasta: 7, funcion: "mantenimiento", empresa: "vias-del-litoral", vigenteDesde: HOY },
      ...{ tipo: "subcontratista", acto: "Contrato 4/2026", actoFecha: "2026-01-01", fundamento: "Subcontratación" },
      autorizacion: { acto: "Resolución del Concedente 9/2025", fecha: "2025-12-01" },
    }),
  },
  estacion: {
    url: "/red/correcciones/km-de-estaciones",
    cuerpo: async (r) => {
      const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
        linea: "urquiza",
        estaciones: [estacion(`Parada ${r}`, 3, r)],
      });
      return { estacionId: estaciones[0].estacionId, km: 4, vigenteDesde: HOY, motivo };
    },
  },
  paso: {
    url: "/red/correcciones/datos-de-pasos-a-nivel",
    cuerpo: async (ramal) => ({ pasoANivelId: await idDe("pasos_a_nivel", ramal), ...mal, km: 4, motivo }),
  },
  obra: {
    url: "/red/correcciones/datos-de-obras-de-arte",
    cuerpo: async (ramal) => ({ obraDeArteId: await idDe("obras_de_arte", ramal), ...mal, km: 4, motivo }),
  },
  progresivas: {
    url: PROGRESIVAS,
    cuerpo: async (r) => ({
      ...{ tramoId: await tramoDe(r), kmDesde: 1, kmHasta: 11, acto: "Nota AC 9/2026", actoFecha: HOY },
      motivo,
    }),
  },
};

/** Los ramales de un tramo de los casos leídos a otra fecha. */
const SOLOS = [
  ...["segmentos", "ficha"].flatMap((r) => [`corrige-${r}`, `parte-${r}`]),
  ...["cambio-antes", "tramo-leido", "futuro", "cerrada"],
  ...["cargar-segmento", "responsable", "estacion", "paso", "obra"].map((r) => `${r}-antes`),
];

let e: EntornoDeNumeraciones;
beforeAll(async () => {
  e = await crearEntornoDeNumeraciones({
    ...Object.fromEntries(
      [
        "ejemplo",
        "partir",
        "sin-km",
        "cambio",
        "sacado",
        "aparte",
        "lecturas",
        ...SOLOS,
        ...Object.keys(LAS_DEMAS),
      ].map((r) => [r, UNO]),
    ),
    ...Object.fromEntries(["corrige", "parte"].flatMap((r) => [1, 2].map((i) => [`${r}-${i}`, UNO]))),
    ...Object.fromEntries(["otro-tramo", "dos-fechas", "desordenados"].map((r) => [r, DOS])),
    ...Object.fromEntries(
      ["pasos", "pasos-leidos"].map((r) => [
        r,
        [
          [10, 20],
          [20, 30],
        ],
      ]),
    ),
  });
  await e.escribir(
    `${CARGA}/pasos-a-nivel`,
    importacion(
      "urquiza",
      "pan.csv",
      "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3\n" +
        "40;1;paso;3,000;Ruta 14;Entre Ríos;Vehicular;Público;;;;\n" +
        "40;2;paso-antes;3,000;Ruta 14;Entre Ríos;Vehicular;Público;;;;\n",
    ),
  );
  await e.escribir(
    `${CARGA}/obras-de-arte`,
    importacion(
      "urquiza",
      "oda.csv",
      "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones\n" +
        "30;1;obra;3,000;Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;\n" +
        "30;2;obra-antes;3,000;Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;\n",
    ),
  );
});
afterAll(() => e?.cerrar());

const uno = async (consulta: string, ramal: string): Promise<string> =>
  (await e.base.pool.query<{ id: string }>(consulta, [ramal])).rows[0]?.id as string;
const idDe = (tabla: "pasos_a_nivel" | "obras_de_arte", ramal: string) =>
  uno(`select id::text as id from red_ferroviaria.${tabla} where ramal = $1`, ramal);
const tramoDe = (ramal: string) =>
  uno("select tramo_id::text as id from red_ferroviaria.tramos where ramal = $1 limit 1", ramal);

/** Lo que tiene quien leyó el ramal ese día: la versión de la capa, si pide una, y la numeración de los km. */
async function leido(ramal: string, capa?: Capa, dia: string = HOY) {
  const { numeracion, segmentos } = await e.leer(`/red/segmentos-de-capa?ramal=${ramal}&fecha=${dia}`);
  const s = (segmentos as { capa: string; versionId: string }[]).find((x) => x.capa === capa);
  return { numeracion, ...(s && { versionId: s.versionId }) };
}
/** Lo mismo, de quien toma los km de la ficha, que no dice la versión: esa sale de los segmentos. */
async function enLaFicha(ramal: string, dia: string) {
  const { numeracion, clase } = await e.leer(`/red/ficha?ramal=${ramal}&km=5&fecha=${dia}&distanciaKm=1`);
  return { leido: { ...(await leido(ramal, "clase", dia)), numeracion }, km: [clase[0].kmDesde, clase[0].kmHasta] };
}
/** La fecha a la que el 409 dice que hay que leer. */
const aLeer = (detail: string): string => detail.match(/`fecha=(\d{4}-\d\d-\d\d)`/)?.[1] ?? detail;
/** Lo guardado de un ramal, también lo que ya no vale. */
const guardado = async (ramal: string) => {
  const filas = async (tabla: string) =>
    (
      await e.base.pool.query(`select to_jsonb(x) as x from red_ferroviaria.${tabla} x where ramal = $1 order by id`, [
        ramal,
      ])
    ).rows;
  const cambios = (await e.base.pool.query("select count(*)::int as n from red_ferroviaria.cambios")).rows;
  return [
    await filas("segmentos_de_capa"),
    await filas("tramos"),
    await filas("responsables"),
    cambios,
    await e.asentados(),
  ];
};
async function rechazaPorVieja(ramal: string, url: string, cuerpo: object) {
  const antes = await guardado(ramal);
  const problema = await e.rechazar(409, url, cuerpo);
  expect(problema.type ?? "", JSON.stringify(problema)).toContain("numeracion-concurrente");
  expect(problema.errores[0].campo).toBe("numeracion");
  expect(await guardado(ramal)).toEqual(antes);
  return problema;
}
const invertir = (ramal: string) => e.correr(ramal, 0, [10, 0], INVERSION);
const kmDe = async (ramal: string, capa: Capa, dia: string) =>
  (await e.dice(ramal, capa, dia)).map(([desde, hasta]) => [desde, hasta]);

describe("quien leyó antes de correr el tramo", () => {
  it("REQ-RED-010: un segmento que cubre el tramo entero conserva su versión al invertirlo, y corregirlo con los km de antes da 409", async () => {
    await e.escribir(SEGMENTOS, e.alta("ejemplo", "clase", [0, 10]));
    const A = await leido("ejemplo", "clase");
    await invertir("ejemplo");
    // Lo que no alcanza para notarlo: la versión que leyó A sigue valiendo.
    expect(await leido("ejemplo", "clase")).toMatchObject({ versionId: A.versionId });
    const pedido = { ...mal, kmHasta: 7, motivo, ...ACTO };
    await rechazaPorVieja("ejemplo", CORRIGE, { ...A, ...pedido });
    // Tampoco se adivina si no la manda.
    const { detail } = await rechazaPorVieja("ejemplo", CORRIGE, { ...A, numeracion: undefined, ...pedido });
    expect(detail).toContain("no dice con qué progresivas");

    // Lo que A quería es del 0 al 7 de antes: leído de nuevo, del 3 al 10.
    await e.escribir(CORRIGE, { ...(await leido("ejemplo", "clase")), ...mal, kmDesde: 3, motivo, ...ACTO });
    expect(await kmDe("ejemplo", "clase", VISPERA)).toEqual([[0, 7]]);
    expect(await kmDe("ejemplo", "clase", INVERSION)).toEqual([[3, 10]]);
    await e.sinNadaSuelto("ejemplo");
  });

  it("REQ-RED-010: un «cambio» también", async () => {
    await e.escribir(SEGMENTOS, e.alta("cambio", "velocidad", [0, 10]));
    const A = await leido("cambio", "velocidad");
    await invertir("cambio");
    const pedido = { caso: "cambio", vigenteDesde: "2026-06-01", kmHasta: 7, motivo };
    await rechazaPorVieja("cambio", CORRIGE, { ...A, ...pedido });
    await e.escribir(CORRIGE, { ...(await leido("cambio", "velocidad")), ...pedido, kmHasta: 10, kmDesde: 3 });
    expect(await kmDe("cambio", "velocidad", HOY)).toEqual([[3, 10]]);
  });

  it("REQ-RED-009: partir con el km de antes da 409, y con el de hoy se guarda", async () => {
    await e.escribir(SEGMENTOS, e.alta("partir", "clase", [0, 10]));
    const A = await leido("partir", "clase");
    await invertir("partir");
    await rechazaPorVieja("partir", PARTE, { ...A, km: 7, motivo });
    await rechazaPorVieja("partir", PARTE, { ...A, numeracion: undefined, km: 7, motivo });
    await e.escribir(PARTE, { ...(await leido("partir", "clase")), km: 3, motivo });
    expect(await kmDe("partir", "clase", VISPERA)).toEqual([
      [0, 7],
      [7, 10],
    ]);
    expect(await kmDe("partir", "clase", HOY)).toEqual([
      [0, 3],
      [3, 10],
    ]);
  });

  it("REQ-RED-010: aunque se haya corrido otro tramo del ramal y el segmento no se haya tocado", async () => {
    const r = "otro-tramo";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [2, 10]));
    const A = await leido(r, "velocidad");
    await e.correr(r, 10, [20, 10], INVERSION);
    expect(await leido(r, "velocidad")).toMatchObject({ versionId: A.versionId });
    // El 12 de antes es el 18 de hoy.
    const pedido = { caso: "cambio", vigenteDesde: HOY, kmHasta: 12, motivo, ...ACTO };
    await rechazaPorVieja(r, CORRIGE, { ...A, ...pedido });
  });

  it.each(Object.entries(LAS_DEMAS))(
    "REQ-RED-003: %s, armado antes de invertir el tramo, da 409, y leído de nuevo se guarda",
    async (r, { url, cuerpo }) => {
      const pedido = await cuerpo(r);
      const A = await leido(r);
      await invertir(r);
      await rechazaPorVieja(r, url, { ...pedido, ...A });
      await rechazaPorVieja(r, url, { ...pedido, numeracion: undefined });
      // Leer ahora la víspera tampoco sirve: son los km de antes.
      await rechazaPorVieja(r, url, { ...pedido, ...(await leido(r, undefined, VISPERA)) });
      await e.escribir(url, { ...pedido, ...(await leido(r)) });
    },
  );

  it("REQ-RED-010: lo que no trae km no pide la numeración", async () => {
    await e.escribir(SEGMENTOS, e.alta("sin-km", "velocidad", [0, 10]));
    const { versionId } = await leido("sin-km", "velocidad");
    await invertir("sin-km");
    await e.escribir(CORRIGE, { versionId, ...mal, valor: { kmPorHora: 25 }, motivo });
    expect(await e.dice("sin-km", "velocidad", HOY, "kmPorHora")).toEqual([[0, 10, 25]]);
  });

  it("REQ-RED-003: sacar un tramo que se había corrido también cambia la numeración", async () => {
    await invertir("sacado");
    const A = await leido("sacado");
    const tramoId = await tramoDe("sacado");
    await e.escribir(`${CARGA}/bajas-de-tramos`, { tramoId, motivo, descartarCambios: true });
    const { rows } = await e.base.pool.query(
      "select origen_pagina as pagina, origen_fila as fila from red_ferroviaria.tramos where ramal = $1 limit 1",
      ["sacado"],
    );
    await e.escribir(`${CARGA}/incorporaciones-de-filas`, { linea: "urquiza", ...rows[0], motivo });
    const alta = e.alta("sacado", "velocidad", [0, 7]);
    await rechazaPorVieja("sacado", SEGMENTOS, { ...alta, ...A });
    await e.escribir(SEGMENTOS, { ...alta, ...(await leido("sacado")) });
  });

  it("REQ-RED-003: correr un tramo de un ramal no toca la numeración de otro", async () => {
    const A = await leido("aparte");
    await invertir("lecturas");
    expect(await leido("aparte")).toEqual(A);
    expect(A).toEqual({ numeracion: "0" });
    await e.escribir(SEGMENTOS, { ...e.alta("aparte", "velocidad", [0, 7]), ...A });
    // Las lecturas de una misma fecha dicen la misma, y la de antes del corrimiento, otra.
    const { numeracion } = await leido("lecturas");
    const { numeracion: deAntes } = await leido("lecturas", undefined, VISPERA);
    expect(new Set(["0", numeracion, deAntes]).size).toBe(3);
    expect(await leido("lecturas", undefined, INVERSION)).toEqual({ numeracion });
    expect(await leido("lecturas", undefined, "2026-01-01")).toEqual({ numeracion: deAntes });
    const { versiones } = await e.leer(`/red/tramos/${await tramoDe("lecturas")}`);
    expect(versiones.map((v: { numeracion: string }) => v.numeracion)).toEqual([deAntes, numeracion]);
    for (const [dia, suya] of [
      [HOY, numeracion],
      [VISPERA, deAntes],
    ]) {
      expect((await e.leer(`/red/ficha?ramal=lecturas&km=3&fecha=${dia}&distanciaKm=1`)).numeracion).toBe(suya);
    }
    expect((await e.leer(`/red/ficha?ramal=aparte&km=3&fecha=${HOY}&distanciaKm=1`)).numeracion).toBe("0");
  });
});

describe("quien leyó los km de antes después de correr el tramo", () => {
  const LECTURAS = {
    segmentos: async (r: string, dia: string) => ({
      leido: await leido(r, "clase", dia),
      km: (await kmDe(r, "clase", dia))[0],
    }),
    ficha: (r: string, dia: string) => enLaFicha(r, dia),
  };

  it.each(["segmentos", "ficha"] as const)(
    "REQ-RED-010: %s: con los km de la víspera, corregir lo mal cargado y partir dan 409, y con los de la fecha que dice se guardan",
    async (que) => {
      const [corrige, parte] = [`corrige-${que}`, `parte-${que}`];
      for (const r of [corrige, parte]) {
        await e.escribir(SEGMENTOS, e.alta(r, "clase", [0, 10]));
        await invertir(r);
      }
      const antes = await LECTURAS[que](corrige, VISPERA);
      const hoy = await LECTURAS[que](corrige, HOY);
      // La misma versión, con los mismos extremos: solo la numeración dice que son otros km.
      expect(antes.km).toEqual([0, 10]);
      expect(hoy).toEqual({ km: antes.km, leido: { ...antes.leido, numeracion: hoy.leido.numeracion } });
      expect(antes.leido.numeracion).not.toBe(hoy.leido.numeracion);

      const { detail } = await rechazaPorVieja(corrige, CORRIGE, {
        ...antes.leido,
        ...mal,
        kmHasta: 7,
        motivo,
        ...ACTO,
      });
      expect(aLeer(detail)).toBe(HOY);
      expect(detail).toContain("se leyeron a una fecha en que");
      const deNuevo = await LECTURAS[que](corrige, aLeer(detail));
      await e.escribir(CORRIGE, { ...deNuevo.leido, ...mal, kmDesde: 3, motivo, ...ACTO });
      expect(await kmDe(corrige, "clase", VISPERA)).toEqual([[0, 7]]);
      expect(await kmDe(corrige, "clase", HOY)).toEqual([[3, 10]]);

      const alPartir = await LECTURAS[que](parte, VISPERA);
      const problema = await rechazaPorVieja(parte, PARTE, { ...alPartir.leido, km: 7, motivo });
      expect(aLeer(problema.detail)).toBe(HOY);
      await e.escribir(PARTE, { ...(await LECTURAS[que](parte, HOY)).leido, km: 3, motivo });
      expect(await kmDe(parte, "clase", VISPERA)).toEqual([
        [0, 7],
        [7, 10],
      ]);
    },
  );

  it("REQ-RED-010: los km de la víspera sirven para un «cambio» desde ese día, y los de hoy no", async () => {
    const r = "cambio-antes";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [0, 10]));
    await invertir(r);
    const pedido = { caso: "cambio", vigenteDesde: VISPERA, kmHasta: 7, motivo };
    const { detail } = await rechazaPorVieja(r, CORRIGE, { ...(await leido(r, "velocidad")), ...pedido });
    expect(aLeer(detail)).toBe(VISPERA);
    await e.escribir(CORRIGE, { ...(await leido(r, "velocidad", VISPERA)), ...pedido });
    expect(await kmDe(r, "velocidad", "2026-04-29")).toEqual([[0, 10]]);
    expect(await kmDe(r, "velocidad", VISPERA)).toEqual([[0, 7]]);
    expect(await kmDe(r, "velocidad", HOY)).toEqual([[3, 10]]);
  });

  it.each(["cargar-segmento", "responsable", "estacion", "paso", "obra"])(
    "REQ-RED-003: %s desde la víspera pide los km de la víspera, y no los de hoy",
    async (que) => {
      const r = `${que}-antes`;
      const { url, cuerpo } = LAS_DEMAS[que] as (typeof LAS_DEMAS)[string];
      const { caso, ...suyo } = (await cuerpo(r)) as { caso?: string };
      // Un responsable no cruza el corrimiento: desde ese día sería otra vía (T1-422).
      const hasta = que === "responsable" && { vigenteHasta: INVERSION };
      const pedido = { ...suyo, ...(caso && { caso: "cambio" }), vigenteDesde: VISPERA, ...hasta };
      await invertir(r);
      const { detail } = await rechazaPorVieja(r, url, { ...pedido, ...(await leido(r)) });
      expect(aLeer(detail)).toBe(VISPERA);
      await e.escribir(url, { ...pedido, ...(await leido(r, undefined, VISPERA)) });
    },
  );

  it("REQ-RED-003: cada versión de un tramo dice la numeración de sus km, y corregirlo pide la de la última", async () => {
    const r = "tramo-leido";
    await invertir(r);
    const tramoId = await tramoDe(r);
    const { versiones } = await e.leer(`/red/tramos/${tramoId}`);
    const [vieja, ultima] = versiones as { numeracion: string }[];
    const pedido = { tramoId, kmDesde: 11, kmHasta: 1, acto: "Nota AC 9/2026", actoFecha: HOY, motivo };
    await rechazaPorVieja(r, PROGRESIVAS, { ...pedido, numeracion: vieja?.numeracion });
    await e.escribir(PROGRESIVAS, { ...pedido, numeracion: ultima?.numeracion });
  });

  it("REQ-RED-003: con dos corrimientos de fechas distintas, los km son los de la fecha en que se toman", async () => {
    const r = "dos-fechas";
    await e.correr(r, 0, [10, 0], "2026-03-01");
    await e.correr(r, 10, [20, 10], INVERSION);
    const dias = ["2026-02-28", "2026-04-15", HOY];
    const leidos = await Promise.all(dias.map((dia) => leido(r, undefined, dia)));
    expect(new Set(leidos.map((l) => l.numeracion)).size).toBe(3);
    for (const [i, vigenteDesde] of dias.entries()) {
      const alta = e.alta(r, "velocidad", [i * 2, i * 2 + 1], { vigenteDesde });
      for (const otra of leidos.filter((_, x) => x !== i)) await rechazaPorVieja(r, SEGMENTOS, { ...alta, ...otra });
      await e.escribir(SEGMENTOS, { ...alta, ...leidos[i] });
    }
  });

  it("REQ-RED-003: uno registrado después con fecha anterior deja viejo lo leído a cualquier fecha", async () => {
    const r = "desordenados";
    await e.correr(r, 10, [20, 10], INVERSION);
    const dias = ["2026-02-28", "2026-04-15", HOY];
    const leidos = await Promise.all(dias.map((dia) => leido(r, undefined, dia)));
    await e.correr(r, 0, [10, 0], "2026-03-01");
    for (const [i, vigenteDesde] of dias.entries()) {
      const alta = e.alta(r, "velocidad", [i * 2, i * 2 + 1], { vigenteDesde });
      for (const vieja of leidos) await rechazaPorVieja(r, SEGMENTOS, { ...alta, ...vieja });
      await e.escribir(SEGMENTOS, { ...alta, ...(await leido(r, undefined, vigenteDesde)) });
    }
  });

  it("REQ-RED-003: un corrimiento que todavía no rige deja viejo lo leído antes, y lo que se lee hoy sirve", async () => {
    // Por la ruta no se puede: ninguna corrección admite una fecha futura. El caso de uso sí.
    const r = "futuro";
    const EMPIEZA = "2026-07-01";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [0, 10]));
    const A = await leido(r, "velocidad");
    const tramoId = await tramoDe(r);
    const cambio = { tramoId, kmDesde: 100, kmHasta: 110, acto: "Nota AC 9/2026", actoFecha: HOY };
    await cambiarProgresivas(
      e.base.db,
      { ...cambio, vigenteDesde: EMPIEZA },
      { actor: "u" },
      relojFijo(`${HOY}T15:00:00Z`),
    );
    const pedido = { ...mal, kmHasta: 7, motivo };
    const B = await leido(r, "velocidad");
    await rechazaPorVieja(r, CORRIGE, { ...B, ...pedido, numeracion: A.numeracion });
    const { numeracion } = await leido(r, undefined, EMPIEZA);
    expect(numeracion).not.toBe(B.numeracion);
    await rechazaPorVieja(r, CORRIGE, { ...B, ...pedido, numeracion });
    await e.escribir(CORRIGE, { ...B, ...pedido });
    expect(await kmDe(r, "velocidad", HOY)).toEqual([[0, 7]]);
    // La versión que empieza con el corrimiento se corrige con los km de su comienzo.
    const C = await leido(r, "velocidad", EMPIEZA);
    const { detail } = await rechazaPorVieja(r, CORRIGE, { ...C, ...pedido, kmHasta: 106, numeracion: B.numeracion });
    expect(aLeer(detail)).toBe(EMPIEZA);
  });

  it("REQ-RED-010: con un tramo corrido y otro no, corregir en el que no se corrió pide los km de hoy y se guarda igual", async () => {
    const r = "otro-tramo";
    const [antes, hoy] = [await leido(r, "velocidad", VISPERA), await leido(r, "velocidad")];
    const pedido = { ...mal, kmDesde: 3, motivo };
    await rechazaPorVieja(r, CORRIGE, { ...antes, ...pedido });
    await e.escribir(CORRIGE, { ...hoy, ...pedido });
    expect(await kmDe(r, "velocidad", HOY)).toEqual([[3, 10]]);
  });

  it("REQ-RED-010: una versión que ya terminó se corrige con los km de sus últimos días, y no con los de hoy ni los del principio", async () => {
    const r = "cerrada";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [0, 10]));
    await e.correr(r, 0, [10, 0], "2026-03-01");
    const corta = { caso: "cambio", vigenteDesde: "2026-04-01", valor: { kmPorHora: 25 }, kmHasta: 6, motivo };
    await e.escribir(CORRIGE, { ...(await leido(r, "velocidad", "2026-04-01")), ...corta });
    await e.correr(r, 0, [0, 10], INVERSION);
    const pedido = { ...mal, kmHasta: 9, motivo };
    const suya = await leido(r, "velocidad", "2026-03-31");
    for (const dia of ["2026-02-01", HOY]) {
      const { numeracion } = await leido(r, undefined, dia);
      const { detail } = await rechazaPorVieja(r, CORRIGE, { ...suya, ...pedido, numeracion });
      expect(await leido(r, "velocidad", aLeer(detail))).toEqual(suya);
    }
    await e.escribir(CORRIGE, { ...suya, ...pedido });
    expect(await kmDe(r, "velocidad", "2026-02-28")).toEqual([[1, 10]]);
    expect(await kmDe(r, "velocidad", "2026-03-31")).toEqual([[0, 9]]);
  });

  it("REQ-RED-010: los pasos de un 422 se pueden mandar uno tras otro, leyendo cada uno a su fecha o a la que dice el 409", async () => {
    const r = "pasos-leidos";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [20, 30]));
    await e.correr(r, 20, [30, 20], "2026-04-05");
    const leer = async (dia: string) => ({ ...(await leido(r, "velocidad", dia)), motivo, ...ACTO });
    const corta = { caso: "cambio", vigenteDesde: "2026-05-10", kmDesde: 10 };
    await e.escribir(CORRIGE, { ...(await leer("2026-05-10")), ...corta });
    await e.correr(r, 20, [20, 30], "2026-05-20");
    const pedido = { ...mal, kmHasta: 28 };
    const { errores } = await e.rechazar(422, CORRIGE, { ...(await leer("2026-05-05")), ...pedido });

    let releidos = 0;
    for (const paso of pasosDel422(errores[0].mensaje)) {
      const { dia, ...suyo } = paso ?? { dia: "2026-05-05", ...pedido };
      const conFecha = { ...suyo, ...(paso?.caso === "cambio" && { vigenteDesde: dia }) };
      const r1 = await e.pedir("POST", USUARIOS.concesionario, CORRIGE, { ...(await leer(dia)), ...conFecha });
      if (r1.statusCode === 201) continue;
      expect(r1.json().type).toContain("numeracion-concurrente");
      releidos += 1;
      await e.escribir(CORRIGE, { ...(await leer(aLeer(r1.json().detail))), ...conFecha });
    }
    // El de la versión que rige desde el 10-05, mal cargada: se toma con los km de hoy, y el tramo se corrió el 20-05.
    expect(releidos).toBe(1);
    expect(await kmDe(r, "velocidad", "2026-05-05")).toEqual([[20, 28]]);
    expect(await kmDe(r, "velocidad", HOY)).toEqual([[10, 30]]);
  });
});

it("REQ-RED-010: los pasos que indica un 422 se mandan uno tras otro con la numeración leída una sola vez", async () => {
  const r = "pasos";
  await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [20, 30]));
  await e.correr(r, 20, [30, 20], "2026-01-05");
  const { numeracion } = await leido(r);
  const comun = { numeracion, motivo, ...ACTO };
  const version = (dia: string) => e.versionDel(r, "velocidad", dia);
  await e.escribir(CORRIGE, {
    ...{ versionId: await version(HOY), caso: "cambio", vigenteDesde: "2026-05-10", kmDesde: 10 },
    ...comun,
  });
  const pedido = { ...mal, kmHasta: 28, ...comun };
  const { errores } = await e.rechazar(422, CORRIGE, { versionId: await version("2026-05-05"), ...pedido });
  const pasos = pasosDel422(errores[0].mensaje);
  expect(pasos.length).toBeGreaterThan(1);
  for (const paso of pasos) {
    const { dia, ...suyo } = paso ?? { dia: "2026-05-05", ...pedido };
    await e.escribir(CORRIGE, {
      ...{ ...comun, ...suyo, versionId: await version(dia) },
      ...(paso?.caso === "cambio" && { vigenteDesde: dia }),
    });
  }
  expect(await leido(r)).toEqual({ numeracion });
  expect(await kmDe(r, "velocidad", "2026-05-05")).toEqual([[20, 28]]);
  expect(await kmDe(r, "velocidad", HOY)).toEqual([[10, 30]]);
});

describe("los dos pedidos a la vez, en los dos órdenes", () => {
  const esperando = async () =>
    (
      await e.base.pool.query<{ n: number }>(
        `select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database
          where d.datname = current_database() and l.locktype = 'advisory' and not l.granted`,
      )
    ).rows[0]?.n;
  /** Retiene el candado de la línea hasta que los dos lo esperan, cada uno en su transacción: pasan en el orden en que llegan. */
  async function enOrden(pedidos: [string, object][]) {
    const enCurso = await e.base.db.transaction().execute(async (trx) => {
      await candadoDelActaDeTdP("urquiza").execute(trx);
      const respuestas = [];
      for (const [i, [url, cuerpo]] of pedidos.entries()) {
        respuestas.push(e.pedir("POST", USUARIOS.concesionario, url, cuerpo));
        await expect.poll(esperando, { timeout: 5000 }).toBe(i + 1);
      }
      return { respuestas };
    });
    return (await Promise.all(enCurso.respuestas)).map((r) => [r.statusCode, r.json().type ?? null]);
  }

  it.each([
    { que: "corrige", url: CORRIGE, pide: { ...mal, kmHasta: 7, ...ACTO }, antes: [[0, 7]], hoy: [[3, 10]] },
    {
      ...{ que: "parte", url: PARTE, pide: { km: 7 } },
      antes: [
        [0, 7],
        [7, 10],
      ],
      hoy: [
        [0, 3],
        [3, 10],
      ],
    },
  ])(
    "REQ-RED-010: $que: si llega antes, se guarda y se corre con el tramo; si llega después, 409",
    async ({ que, url, pide, antes, hoy }) => {
      const armar = async (r: string) => {
        await e.escribir(SEGMENTOS, e.alta(r, "clase", [0, 10]));
        const { numeracion } = await leido(r);
        const inversion = { tramoId: await tramoDe(r), kmDesde: 10, kmHasta: 0, acto: "Nota AC 8/2026" };
        return {
          corre: [PROGRESIVAS, { ...inversion, actoFecha: INVERSION, motivo, numeracion }] as [string, object],
          escribe: [url, { ...(await leido(r, "clase")), ...pide, motivo }] as [string, object],
        };
      };
      const [primero, segundo] = [await armar(`${que}-1`), await armar(`${que}-2`)];

      expect((await enOrden([primero.escribe, primero.corre])).map(([estado]) => estado)).toEqual([201, 201]);
      expect(await kmDe(`${que}-1`, "clase", VISPERA)).toEqual(antes);
      expect(await kmDe(`${que}-1`, "clase", HOY)).toEqual(hoy);

      const [corrido, tarde] = await enOrden([segundo.corre, segundo.escribe]);
      expect(corrido?.[0]).toBe(201);
      expect(tarde).toEqual([409, expect.stringContaining("numeracion-concurrente")]);
      expect(await kmDe(`${que}-2`, "clase", VISPERA)).toEqual([[0, 10]]);
      expect(await kmDe(`${que}-2`, "clase", HOY)).toEqual([[0, 10]]);
    },
  );
});
