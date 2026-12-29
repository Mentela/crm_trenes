// Un pedido con km que se armó antes de correr un tramo del ramal responde 409 y no guarda nada (T1-560; REQ-RED-003,
// REQ-RED-010 y REQ-RED-033; técnico 24.1.3), por la ruta y con `crm_app`. Si se guardara, esos días quedarían con la clase
// de otra vía y el acta los congelaría (contrato 5.4.2 y 9.6.7). HOY es 2026-06-15. A lee y manda; B corre el tramo.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { candadoDelActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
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

let e: EntornoDeNumeraciones;
beforeAll(async () => {
  e = await crearEntornoDeNumeraciones({
    ...Object.fromEntries(
      ["ejemplo", "partir", "sin-km", "cambio", "sacado", "aparte", "lecturas", ...Object.keys(LAS_DEMAS)].map((r) => [
        r,
        UNO,
      ]),
    ),
    ...Object.fromEntries(["corrige", "parte"].flatMap((r) => [1, 2].map((i) => [`${r}-${i}`, UNO]))),
    "otro-tramo": DOS,
    pasos: [
      [10, 20],
      [20, 30],
    ],
  });
  await e.escribir(
    `${CARGA}/pasos-a-nivel`,
    importacion(
      "urquiza",
      "pan.csv",
      "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3\n" +
        "40;1;paso;3,000;Ruta 14;Entre Ríos;Vehicular;Público;;;;\n",
    ),
  );
  await e.escribir(
    `${CARGA}/obras-de-arte`,
    importacion(
      "urquiza",
      "oda.csv",
      "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones\n" +
        "30;1;obra;3,000;Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;\n",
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
    // Las tres lecturas dicen la misma, a cualquier fecha.
    const { numeracion } = await leido("lecturas");
    expect(Number(numeracion)).toBeGreaterThan(0);
    expect(await leido("lecturas", undefined, VISPERA)).toEqual({ numeracion });
    expect((await e.leer(`/red/tramos/${await tramoDe("lecturas")}`)).numeracion).toBe(numeracion);
    expect((await e.leer(`/red/ficha?ramal=lecturas&km=3&fecha=${HOY}&distanciaKm=1`)).numeracion).toBe(numeracion);
    expect((await e.leer(`/red/ficha?ramal=aparte&km=3&fecha=${HOY}&distanciaKm=1`)).numeracion).toBe("0");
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
