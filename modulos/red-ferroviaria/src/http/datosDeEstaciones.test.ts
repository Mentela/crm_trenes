// Corregir el tipo, los límites de patio, la posición y el km de una estación (T1-420; REQ-RED-012 y REQ-RED-033), por la
// ruta y con `crm_app`. Reglamento operativo art. 14; contrato 5.4.2 y 7.2.10.2. HOY es 2026-06-15 y todo rige desde el
// 2026-01-01. Cada caso usa su ramal de Urquiza, con un tramo del km 0 al 10; los del Acta de TdP, su propia línea.
import { type Almacen, huellaSha256 } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { candadoDelActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { estacionesCercanas, puntosALaFecha } from "../aplicacion/puntos.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const DATOS = "/red/correcciones/datos-de-estaciones";
const KM = "/red/correcciones/km-de-estaciones";
const PROGRESIVAS = "/red/correcciones/progresivas";
const ACTAS = "/red/actas-de-tdp";
const DESDE = "2026-01-01";
const DIA = "2026-05-01";
const VISPERA = "2026-04-30";
/** Lo que alguien puede escribir de más en un texto libre: no sale en ningún evento. */
const PERSONA = "Juana Pérez";
const motivo = `Lo avisó ${PERSONA}`;

const RAMALES: Record<string, string[]> = {
  urquiza: [
    ...["u2", "tipo", "limites", "ambos", "dos-veces", "borrar", "cruzadas", "sin-posicion", "eje", "baja", "permisos"],
    ...[
      "corre",
      "corre-dos",
      "corre-alla",
      "invierte",
      "invierte-tarde",
      "a-la-vez",
      "a-la-vez-km",
      "borde",
      "km-solo",
    ],
    ...["evento", "sin-atributos", "importa", "rechazos", "antes"],
    ...["mismo-dia", "primer-dia", "patio-despues", "km-de-hoy"],
    ...Array.from({ length: 12 }, (_, i) => `combina-${i}`),
    ...["km-igual", "sacada", "sacada-del-anexo", "fin-6", "fin-10", "fin-estacion", "fin-8"],
  ],
  belgrano: ["b1"],
  "san-martin": ["s1"],
};
/** Los que tienen dos tramos seguidos, del km 10 al 20 y del 20 al 30. */
const CON_DOS_TRAMOS = [
  ...["sigue-abajo", "sigue-arriba", "sigue-justo", "sale-abajo", "sale-arriba", "otra-punta"],
  // Con límites de la concesión.
  ...["dos-extremos", "fin-lejos", "fin-en-la-punta", "fin-despues"],
];

/** Con 100 m sin tramo entre los dos: del km 10 al 19,9 y del 20 al 30. */
const CON_HUECO = "con-hueco";

const guardados = new Map<string, { huella: string; tamano: number }>();
const almacen = {
  prepararBucket: async () => {},
  subir: async ({ clave, contenido }: { clave: string; contenido: Uint8Array }) => {
    const guardado = { huella: huellaSha256(contenido), tamano: contenido.length };
    guardados.set(clave, guardado);
    return { clave, version: "1", ...guardado, retenidoHasta: new Date() };
  },
  leer: async ({ clave }: { clave: string }) => guardados.get(clave),
} as unknown as Almacen;

let e: Entorno;
const tramos = new Map<string, string>();

beforeAll(async () => {
  e = await crearEntorno({ almacen, actaDeBienes: async () => null });
  for (const [linea, ramales] of Object.entries(RAMALES)) {
    await e.escribir(`${CARGA}/lineas`, { codigo: linea, nombre: linea });
    const contenido = [
      "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
      ...ramales.map((ramal, i) => `21;${i + 1};${ramal};A – B;0,000;10,000;10,000;;;en operación`),
      ...(linea === "urquiza"
        ? [
            `23;1;${CON_HUECO};A – B;10,000;19,900;9,900;;;en operación`,
            `23;2;${CON_HUECO};C – D;20,000;30,000;10,000;;;en operación`,
          ]
        : []),
      ...(linea === "urquiza" ? CON_DOS_TRAMOS : []).flatMap((ramal, i) => [
        `22;${2 * i + 1};${ramal};A – B;10,000;20,000;10,000;;;en operación`,
        `22;${2 * i + 2};${ramal};B – C;20,000;30,000;10,000;;;en operación`,
      ]),
      "",
    ].join("\n");
    await e.escribir(`${CARGA}/listados-de-ramales`, importacion(linea, `${linea}.csv`, contenido));
  }
  const { rows } = await e.base.pool.query(
    "select ramal, tramo_id::text as id, km_desde::float8 as desde from red_ferroviaria.tramos",
  );
  for (const t of rows) tramos.set(t.desde === 0 ? t.ramal : `${t.ramal}/${t.desde}`, t.id);
});
afterAll(() => e?.cerrar());

const cargar = async (ramal: string, km: number, mas: object = {}, linea = "urquiza"): Promise<string> =>
  (await e.escribir(`${CARGA}/estaciones`, { linea, estaciones: [estacion(`Parada ${km}`, km, ramal, mas)] }))
    .estaciones[0].estacionId;
const patio = (kmInicio: number, kmFin: number) => ({ tipo: "patio", limitesDePatio: { kmInicio, kmFin } });
const mal = (estacionId: string, mas: object) => ({ estacionId, caso: "mal-cargado", motivo, ...mas });
const cambio = (estacionId: string, mas: object, vigenteDesde = DIA) => ({
  ...{ estacionId, caso: "cambio", vigenteDesde, motivo },
  ...mas,
});
const posicion = (latitud: string, longitud: string) => ({ posicion: { latitud, longitud } });
const punto = async (estacionId: string, fecha: string) => {
  const suyo = (await puntosALaFecha(e.base.db, { fecha })).find((p) => p.estacionId === estacionId);
  if (!suyo) throw new Error(`La estación ${estacionId} no rige el ${fecha}`);
  return suyo;
};
/** Tipo, límites y km de la estación ese día. */
const dice = async (estacionId: string, fecha: string) => {
  const { tipo, limitesDePatio: l, km } = await punto(estacionId, fecha);
  return [tipo, l && [l.kmInicio, l.kmFin], km];
};
const enGrados = async (estacionId: string, fecha: string) => {
  const { coordenadas: c } = await punto(estacionId, fecha);
  return c && [c.latitud, c.longitud];
};
/** Lo que se cargó y todo lo registrado: no cambia con un pedido rechazado. */
const foto = async () => {
  const { rows } = await sql`
    select (select count(*) from red_ferroviaria.cambios) as cambios,
           (select count(*) from red_ferroviaria.correcciones_de_puntos) as puntos,
           (select count(*) from red_ferroviaria.correcciones_de_posiciones) as posiciones,
           (select count(*) from red.km_de_estaciones) as km`.execute(e.base.db);
  return { ...(rows[0] as object), ...(await e.asentados()) };
};
async function rechazar(estado: number, cuerpo: object, codigo: string, quien?: Usuario, url = DATOS) {
  const antes = await foto();
  const r = await e.rechazar(estado, url, cuerpo, quien);
  expect(r.codigo, JSON.stringify(r)).toBe(codigo);
  expect(await foto()).toEqual(antes);
  return r;
}
const correr = (ramal: string, kmDesde: number, kmHasta: number, actoFecha = DIA) => ({
  ...{ tramoId: tramos.get(ramal), kmDesde, kmHasta, acto: "Nota AC 8/2026", actoFecha, motivo },
});
/** Retiene el candado de la línea hasta que los pedidos lo esperan, en orden, y lo suelta. */
async function enOrden(pedidos: [url: string, cuerpo: object][]) {
  const { respuestas } = await e.base.db.transaction().execute(async (trx) => {
    await candadoDelActaDeTdP("urquiza").execute(trx);
    const enCurso: ReturnType<Entorno["pedir"]>[] = [];
    for (const [url, cuerpo] of pedidos) {
      enCurso.push(e.pedir("POST", USUARIOS.concesionario, url, cuerpo));
      const esperan = async () =>
        (
          await e.base.pool.query(
            `select 1 from pg_locks where locktype = 'advisory' and not granted
                and database = (select oid from pg_database where datname = current_database())`,
          )
        ).rowCount;
      await expect.poll(esperan, { timeout: 10_000 }).toBe(enCurso.length);
    }
    return { respuestas: enCurso };
  });
  return Promise.all(respuestas);
}

describe("el tipo y los límites de patio", () => {
  it("REQ-RED-012: mal cargado vale desde el principio, no pisa lo cargado y queda quién, cuándo, por qué y qué decía", async () => {
    const id = await cargar("tipo", 3);
    const cargado = async () =>
      (
        await e.base.pool.query(
          "select to_jsonb(p) as p from red_ferroviaria.puntos_de_la_red p where estacion_id = $1",
          [id],
        )
      ).rows;
    const antes = await cargado();
    const r = await e.escribir(DATOS, mal(id, patio(2, 4)));
    expect(r).toEqual({
      ...{ estacionId: id, linea: "urquiza", ramal: "tipo", caso: "mal-cargado", motivo },
      corregidos: [
        { campo: "tipo", anterior: "estacion", valor: "patio", vigenteDesde: DESDE, vigenteHasta: null },
        {
          ...{ campo: "limitesDePatio", anterior: null, valor: { kmInicio: 2, kmFin: 4 } },
          ...{ vigenteDesde: DESDE, vigenteHasta: null },
        },
      ],
    });
    for (const fecha of [DESDE, HOY]) expect(await dice(id, fecha), fecha).toEqual(["patio", [2, 4], 3]);
    expect(await cargado()).toEqual(antes);
    const asiento = (await e.auditoriaDe(`red.estacion/${id}`)).at(-1);
    expect(asiento).toMatchObject({
      ...{ actor: "usuario:u-concesionario", accion: "corregir-datos-de-estacion" },
      antes: { tipo: "estacion", limitesDePatio: null },
      despues: { motivo, corregidos: r.corregidos },
    });
    const { rows } = await e.base.pool.query(
      "select autor, fundamento, registrado_en is not null as cuando from red_ferroviaria.cambios where recurso = $1",
      [`estacion/${id}`],
    );
    expect(rows).toEqual([{ autor: "usuario:u-concesionario", fundamento: motivo, cuando: true }]);
  });

  it("REQ-RED-033: con «cambio» la víspera se sigue leyendo lo que regía; al dejar de ser patio se van los límites", async () => {
    const id = await cargar("limites", 3, patio(2, 4));
    await e.escribir(DATOS, cambio(id, { limitesDePatio: { kmInicio: 1, kmFin: 5 } }));
    await e.escribir(DATOS, cambio(id, { tipo: "apeadero" }, "2026-06-01"));
    expect(await dice(id, VISPERA)).toEqual(["patio", [2, 4], 3]);
    expect(await dice(id, "2026-05-31")).toEqual(["patio", [1, 5], 3]);
    expect(await dice(id, "2026-06-01")).toEqual(["apeadero", null, 3]);
    // El filtro por tipo es el del día.
    const patios = async (fecha: string) =>
      (await puntosALaFecha(e.base.db, { fecha, ramal: "limites", tipo: "patio" })).length;
    expect([await patios(VISPERA), await patios(HOY)]).toEqual([1, 0]);
    // Lo del medio estaba mal: se corrige solo ese tramo del tiempo.
    const r = await e.escribir(DATOS, mal(id, { enFecha: "2026-05-15", limitesDePatio: { kmInicio: 1, kmFin: 6 } }));
    expect(r.corregidos[0]).toMatchObject({ vigenteDesde: DIA, vigenteHasta: "2026-06-01" });
    expect(await dice(id, VISPERA)).toEqual(["patio", [2, 4], 3]);
    expect(await dice(id, DIA)).toEqual(["patio", [1, 6], 3]);
    expect(await dice(id, HOY)).toEqual(["apeadero", null, 3]);
  });

  it("REQ-RED-012: el km queda entre los límites; si se mueven los dos van juntos, y por separado se rechazan", async () => {
    const id = await cargar("ambos", 3, patio(2, 4));
    const lejos = { limitesDePatio: { kmInicio: 6, kmFin: 8 } };
    const solo = await rechazar(422, cambio(id, lejos), "punto-invalido");
    expect(solo.detail).toContain("El km del patio queda entre sus límites");
    const soloKm = await rechazar(422, cambio(id, { km: 7 }), "punto-invalido");
    expect(soloKm.errores[0].campo).toBe("km");
    const porLaOtra = { estacionId: id, km: 7, vigenteDesde: DIA, motivo };
    expect((await rechazar(422, porLaOtra, "punto-invalido", undefined, KM)).detail).toContain(DATOS);
    const r = await e.escribir(DATOS, cambio(id, { ...lejos, km: 7 }));
    expect(r.corregidos.map((c: { campo: string }) => c.campo)).toEqual(["limitesDePatio", "km"]);
    expect(await dice(id, VISPERA)).toEqual(["patio", [2, 4], 3]);
    expect(await dice(id, DIA)).toEqual(["patio", [6, 8], 7]);
    // Mal cargado desde el principio, el km viejo queda afuera: dice qué día.
    await e.escribir(DATOS, cambio(id, { tipo: "estacion" }, "2026-06-01"));
    const vieja = await rechazar(
      422,
      mal(id, { enFecha: DESDE, limitesDePatio: { kmInicio: 5, kmFin: 9 } }),
      "punto-invalido",
    );
    expect(vieja.detail).toContain(DESDE);
  });

  it("REQ-RED-012: un patio que ya se corrigió controla el km con los límites corregidos, no con los cargados", async () => {
    const id = await cargar("km-solo", 3, patio(2, 4));
    await e.escribir(DATOS, mal(id, { limitesDePatio: { kmInicio: 2, kmFin: 8 } }));
    await e.escribir(KM, { estacionId: id, km: 7, vigenteDesde: DIA, motivo });
    expect(await dice(id, HOY)).toEqual(["patio", [2, 8], 7]);
  });

  it("REQ-RED-012: rechaza lo que no cumple el art. 14, lo que ya dice eso y los datos que no van", async () => {
    const id = await cargar("rechazos", 3);
    const pide = (estado: number, codigo: string, mas: object) => rechazar(estado, mal(id, mas), codigo);
    await pide(422, "punto-invalido", { tipo: "patio" });
    await pide(422, "punto-invalido", { limitesDePatio: { kmInicio: 2, kmFin: 4 } });
    await pide(422, "punto-invalido", patio(2, 2));
    await pide(422, "punto-invalido", { tipo: "puerto", limitesDePatio: { kmInicio: 2, kmFin: 4 } });
    await pide(422, "punto-invalido", { km: 4 });
    await pide(422, "punto-invalido", {});
    await pide(409, "conflicto", { tipo: "estacion" });
    await pide(422, "motivo-obligatorio", { tipo: "puerto", motivo: " " });
    await pide(400, "validacion", { tipo: "playa" });
    await pide(400, "validacion", { limitesDePatio: { kmInicio: 2 } });
    for (const mas of [
      { tipo: "puerto", vigenteDesde: DIA },
      cambio(id, { tipo: "puerto", vigenteDesde: undefined }),
    ]) {
      expect((await e.pedir("POST", USUARIOS.concesionario, DATOS, mal(id, mas))).statusCode).toBe(422);
    }
    await rechazar(422, cambio(id, { tipo: "puerto" }, "2026-06-16"), "cambio-invalido");
    // Desde el mismo día en que empieza lo equivocado es «mal-cargado».
    expect(
      (await e.pedir("POST", USUARIOS.concesionario, DATOS, cambio(id, { tipo: "puerto" }, DESDE))).statusCode,
    ).toBe(422);
    expect((await e.pedir("DELETE", USUARIOS.concesionario, DATOS)).statusCode).toBe(404);
  });

  it("REQ-RED-007: los límites y el km no pasan al otro lado de un límite de la concesión", async () => {
    const id = await cargar("borde", 9, patio(8, 10));
    await e.escribir(`${CARGA}/limites`, {
      ...{ ramal: "borde", km: 10, tipo: "fin-de-concesion", fuente: "Circular 5, C62", vigenteDesde: DESDE },
    });
    await rechazar(422, cambio(id, { limitesDePatio: { kmInicio: 8, kmFin: 11 } }), "cambio-de-extension");
    await rechazar(422, cambio(id, { km: 11, limitesDePatio: { kmInicio: 8, kmFin: 10 } }), "cambio-de-extension");
    await e.escribir(DATOS, cambio(id, { limitesDePatio: { kmInicio: 8.5, kmFin: 9.5 } }));
  });

  // Un patio ocupa lo que hay entre sus límites: se mira cuánto de eso queda de cada lado del fin de la concesión (km 10).
  const finDeConcesion = (ramal: string, km: number) =>
    e.escribir(`${CARGA}/limites`, {
      ...{ ramal, km, tipo: "fin-de-concesion", fuente: "Circular 5, C62", vigenteDesde: DESDE },
    });
  const alReves = ([inicio, fin]: readonly [number, number]) => [fin, inicio] as const;
  it.each([
    { ramal: "fin-6", km: 7, antes: [6, 10.2], pasa: [6, 50], entra: [2, 10.1] },
    { ramal: "fin-10", km: 11, antes: [10.5, 12], pasa: [2, 12], entra: [10.8, 12.3] },
    { ramal: "fin-estacion", km: 12.5, antes: null, pasa: [2, 13], entra: [12, 13] },
    { ramal: "fin-8", km: 9, antes: [8, 9.8], pasa: [8, 50], entra: [7, 10] },
  ] as const)("REQ-RED-007: un patio no ocupa más de un lado del límite de la concesión ($ramal)", async (caso) => {
    const { ramal, km, antes, pasa, entra } = caso;
    await finDeConcesion(ramal, 10);
    for (const orden of [(l: readonly [number, number]) => l, alReves]) {
      const nombre = `Patio ${orden === alReves ? "al revés" : "derecho"}`;
      const id = await cargar(ramal, km, { nombre, ...(antes ? patio(...orden(antes)) : {}) });
      for (const pide of [mal, cambio]) {
        await rechazar(422, pide(id, patio(...orden(pasa))), "cambio-de-extension");
        await rechazar(422, pide(id, patio(...alReves(pasa))), "cambio-de-extension");
      }
      await e.escribir(DATOS, cambio(id, patio(...orden(entra))));
    }
  });

  it("REQ-RED-007: con los dos extremos de la concesión, un patio crece entre ellos y no hacia afuera de ninguno", async () => {
    // La concesión va del km 10 al 30.
    await finDeConcesion("dos-extremos", 10);
    await finDeConcesion("dos-extremos", 30);
    const pasa = (id: string, a: number, b: number) => rechazar(422, cambio(id, patio(a, b)), "cambio-de-extension");
    const adentro = await cargar("dos-extremos", 15, patio(14, 16));
    await pasa(adentro, 9, 16);
    await pasa(adentro, 14, 31);
    await e.escribir(DATOS, cambio(adentro, patio(10, 30)));
    const sobreElPrimero = await cargar("dos-extremos", 11, patio(9.8, 12));
    await pasa(sobreElPrimero, 2, 12);
    await pasa(sobreElPrimero, 9.8, 31);
    await e.escribir(DATOS, cambio(sobreElPrimero, patio(9.9, 20)));
    const sobreElSegundo = await cargar("dos-extremos", 29, patio(28, 30.2));
    await pasa(sobreElSegundo, 28, 50);
    await e.escribir(DATOS, cambio(sobreElSegundo, patio(15, 30.2)));
    // Una estación justo en el extremo es de la concesión.
    const enElExtremo = await cargar("dos-extremos", 10);
    await pasa(enElExtremo, 9, 10);
    await e.escribir(DATOS, cambio(enElExtremo, patio(10, 11)));
  });

  it("REQ-RED-012: una dada de baja, 404 si fue por mal cargada; sin atributos en el módulo, 422", async () => {
    const id = await cargar("baja", 3);
    await e.escribir(DATOS, mal(id, { tipo: "apeadero" }));
    await e.escribir(`${CARGA}/bajas-de-estaciones`, { estacionId: id, motivo });
    // La baja guarda lo que la estación decía, ya corregido.
    const { rows: bajas } = await e.base.pool.query(
      "select antes from auditoria.registro where antes->>'nombre' = 'Parada 3' and antes ? 'fuente' order by secuencia desc limit 1",
    );
    expect(bajas[0].antes.tipo).toBe("apeadero");
    await rechazar(404, mal(id, { tipo: "puerto" }), "no-encontrado");
    const { rows } = await e.base.pool.query(
      `with n as (insert into red.estaciones (ramal, nombre) values ('sin-atributos', 'Suelta') returning id, ramal)
       insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde) select id, ramal, 3, $1 from n
       returning estacion::text as id`,
      [DESDE],
    );
    await rechazar(422, mal(rows[0].id, { tipo: "puerto" }), "punto-invalido");
  });
});

describe("mover el km y los límites de un patio desde un día en que ya se corrigió algo", () => {
  const entre = (kmInicio: number, kmFin: number) => ({ limitesDePatio: { kmInicio, kmFin } });
  const LOS_DOS = { km: 7, ...entre(6, 8) };
  const responde = async (cuerpo: object) => {
    const r = await e.pedir("POST", USUARIOS.concesionario, DATOS, cuerpo);
    expect([201, 422], r.body).toContain(r.statusCode);
    return { listo: r.statusCode === 201, dice: String(r.json().detail) };
  };
  /** El pedido que nombra el error: el caso y la fecha, con lo que se quería dejar. */
  const elQueDice = (id: string, mensaje: string, pedido: object, quiere: { km?: number }) => {
    if (mensaje.includes("va sin el km")) return { ...pedido, km: undefined };
    const juntos = /con «cambio» desde el (\d{4}-\d\d-\d\d)/.exec(mensaje)?.[1];
    if (juntos) return cambio(id, quiere, juntos);
    const enFecha = /«mal-cargado» y `enFecha` (\d{4}-\d\d-\d\d)/.exec(mensaje)?.[1];
    if (!enFecha) throw new Error(`El error no dice qué mandar: ${mensaje}`);
    const { km: _km, ...soloLosLimites } = quiere;
    return mal(id, { enFecha, ...soloLosLimites });
  };

  it("REQ-RED-012: corregidos los límites un día, el km y los límites se mueven juntos desde ese mismo día", async () => {
    const id = await cargar("mismo-dia", 3, patio(2, 4));
    await e.escribir(DATOS, cambio(id, entre(2, 5)));
    const filas = async () =>
      (
        await e.base.pool.query(
          "select to_jsonb(c) as c from red_ferroviaria.correcciones_de_puntos c where estacion_id = $1 order by id",
          [id],
        )
      ).rows;
    const antes = await filas();
    const r = await e.escribir(DATOS, cambio(id, LOS_DOS));
    expect(r.corregidos).toEqual([
      {
        ...{ campo: "limitesDePatio", anterior: { kmInicio: 2, kmFin: 5 }, valor: { kmInicio: 6, kmFin: 8 } },
        ...{ vigenteDesde: DIA, vigenteHasta: null },
      },
      { campo: "km", anterior: 3, valor: 7, vigenteDesde: DIA, vigenteHasta: null },
    ]);
    expect(await dice(id, VISPERA)).toEqual(["patio", [2, 4], 3]);
    expect(await dice(id, DIA)).toEqual(["patio", [6, 8], 7]);
    // Es otra fila: la que había sigue como estaba.
    expect((await filas()).slice(0, 1)).toEqual(antes);
    expect(await filas()).toHaveLength(2);
  });

  it("REQ-RED-012: el primer día de la estación el km no se reescribe, y el error dice la primera fecha que sirve", async () => {
    const id = await cargar("primer-dia", 3, patio(2, 4));
    const r = await rechazar(422, cambio(id, LOS_DOS, DESDE), "cambio-invalido");
    expect(r.errores).toEqual([{ campo: "vigenteDesde", mensaje: expect.stringContaining(`empieza el ${DESDE}`) }]);
    expect(r.detail).toContain("«cambio» desde el 2026-01-02");
    await e.escribir(DATOS, cambio(id, LOS_DOS, "2026-01-02"));
    expect([await dice(id, DESDE), await dice(id, "2026-01-02")]).toEqual([
      ["patio", [2, 4], 3],
      ["patio", [6, 8], 7],
    ]);
  });

  it("REQ-RED-012: si un patio posterior dejaría el km afuera, el error manda a la fecha de ese, que sirve", async () => {
    const id = await cargar("patio-despues", 3, patio(2, 4));
    await e.escribir(DATOS, cambio(id, entre(2, 5), "2026-06-01"));
    for (const [pedido, codigo] of [
      [cambio(id, LOS_DOS), "punto-invalido"],
      [cambio(id, { km: 7 }), "punto-invalido"],
      [cambio(id, LOS_DOS, DESDE), "cambio-invalido"],
      [mal(id, LOS_DOS), "punto-invalido"],
    ] as const) {
      expect((await rechazar(422, pedido, codigo)).detail).toContain("«cambio» desde el 2026-06-01");
    }
    const porLaOtra = { estacionId: id, km: 7, vigenteDesde: DIA, motivo };
    const otra = await rechazar(422, porLaOtra, "punto-invalido", undefined, KM);
    expect(otra.detail).toContain("«cambio» desde el 2026-06-01");
    await e.escribir(DATOS, cambio(id, LOS_DOS, "2026-06-01"));
    expect(await dice(id, "2026-05-31")).toEqual(["patio", [2, 4], 3]);
  });

  it("REQ-RED-012: si el km empezó hoy, el error dice que el otro se manda mañana", async () => {
    const id = await cargar("km-de-hoy", 3, patio(2, 4));
    await e.escribir(DATOS, cambio(id, { km: 3.5 }, HOY));
    const r = await rechazar(422, cambio(id, LOS_DOS, HOY), "cambio-invalido");
    expect(r.detail).toContain("«cambio» desde el 2026-06-16 (todavía no llegó: se manda ese día)");
  });

  it("REQ-RED-012: mandar el km que ya rige no cambia nada: desde el inicio de lo equivocado es «mal-cargado»", async () => {
    const id = await cargar("km-igual", 3);
    const solo = await rechazar(422, cambio(id, { tipo: "puerto" }, DESDE), "cambio-invalido");
    const conElKm = await rechazar(422, cambio(id, { tipo: "puerto", km: 3 }, DESDE), "cambio-invalido");
    expect(conElKm.detail).toBe(solo.detail);
    expect(conElKm.detail).toContain("sin el km");
    const malCargado = await rechazar(422, mal(id, { tipo: "puerto", km: 3 }), "punto-invalido");
    expect(malCargado.detail).toContain("va sin el km");
    await e.escribir(DATOS, mal(id, { tipo: "puerto", enFecha: DESDE }));
    expect(await dice(id, DESDE)).toEqual(["puerto", null, 3]);
    // Otro día sí es un cambio, y el km igual no molesta.
    const r = await e.escribir(DATOS, cambio(id, { tipo: "apeadero", km: 3 }));
    expect(r.corregidos.map((c: { campo: string }) => c.campo)).toEqual(["tipo"]);
  });

  // El tipo y los límites, y el km, empiezan antes de la fecha del pedido (nunca se corrigieron), ese día o después.
  const DESPUES = "2026-06-01";
  const INICIOS = [DESDE, DIA, DESPUES];
  // La víspera, para que los límites empiecen el primer día en que se puede mover el km.
  const casos = INICIOS.flatMap((limites) => [...INICIOS, VISPERA].map((km) => ({ limites, km }))).map((c, i) => ({
    ...c,
    i,
  }));
  it.each(casos)(
    "REQ-RED-012: con los límites desde $limites y el km desde $km, cada error manda a un pedido que se acepta",
    async ({ limites, km, i }) => {
      const aLosDosLados = { km: 3.2, ...entre(1, 5) };
      // Qué se manda y cómo se quería dejar el patio. Cada pedido va sobre su propia estación.
      const pedidos = [
        [{ km: 7 }, LOS_DOS],
        [entre(6, 8), LOS_DOS],
        [LOS_DOS, LOS_DOS],
        [entre(1, 5), aLosDosLados],
        [aLosDosLados, aLosDosLados],
        // El km que ya rige: el cargado y el corregido.
        [
          { km: 3, ...entre(1, 5) },
          { km: 3, ...entre(1, 5) },
        ],
        [
          { km: 3.5, ...entre(1, 5) },
          { km: 3.5, ...entre(1, 5) },
        ],
        [
          { km: 3, tipo: "puerto" },
          { km: 3, tipo: "puerto" },
        ],
      ] as const;
      let [n, rechazados] = [0, 0];
      for (const [datos, quiere] of pedidos) {
        for (const pedir of [mal, cambio, (id: string, d: object) => mal(id, { ...d, enFecha: DIA })]) {
          const nombre = `Patio ${n++}`;
          const id = await cargar(`combina-${i}`, 3, { ...patio(2, 4), nombre });
          if (limites !== DESDE) await e.escribir(DATOS, cambio(id, entre(2, 5), limites));
          if (km !== DESDE) await e.escribir(DATOS, cambio(id, { km: 3.5 }, km));
          const r = await responde(pedir(id, datos));
          if (r.listo) continue;
          rechazados += 1;
          const siguiente = elQueDice(id, r.dice, pedir(id, datos), quiere);
          const despues = await responde(siguiente);
          expect(
            despues.listo,
            `${JSON.stringify(datos)}: ${r.dice} → ${JSON.stringify(siguiente)}: ${despues.dice}`,
          ).toBe(true);
        }
      }
      expect(rechazados).toBeGreaterThan(0);
    },
  );
});

describe("la posición", () => {
  const A = [`31°23'30"S`, `58°01'12"O`] as const;
  const B = [`30°57'00"S`, `58°47'00"O`] as const;
  const EN_A = [-31.391667, -58.02];
  const EN_B = [-30.95, -58.783333];
  const anexo2 = (pagina: number, ramal: string, filas: [string, readonly [string, string]][]) =>
    importacion(
      "urquiza",
      `${ramal}-anexo2.csv`,
      [
        "pagina;fila;nombre;ramal;latitud;longitud",
        ...filas.map(([n, [la, lo]], i) => `${pagina};${i + 1};${n};${ramal};${la};${lo}`),
        "",
      ].join("\n"),
    );

  it("REQ-RED-012: dos estaciones cargadas con los nombres cruzados quedan cada una con su posición", async () => {
    const [una, otra] = [await cargar("cruzadas", 3), await cargar("cruzadas", 7)];
    await e.escribir(
      `${CARGA}/coordenadas-de-estaciones`,
      anexo2(55, "cruzadas", [
        ["Parada 3", A],
        ["Parada 7", B],
      ]),
    );
    expect([await enGrados(una, HOY), await enGrados(otra, HOY)]).toEqual([EN_A, EN_B]);
    const r = await e.escribir(DATOS, mal(una, posicion(...B)));
    await e.escribir(DATOS, mal(otra, posicion(...A)));
    expect(r.corregidos).toEqual([
      {
        campo: "posicion",
        anterior: { latitud: EN_A[0], longitud: EN_A[1] },
        valor: { latitud: EN_B[0], longitud: EN_B[1] },
        ...{ vigenteDesde: DESDE, vigenteHasta: null },
      },
    ]);
    for (const fecha of [DESDE, HOY]) {
      expect([await enGrados(una, fecha), await enGrados(otra, fecha)], fecha).toEqual([EN_B, EN_A]);
    }
    expect((await punto(una, HOY)).coordenadas).toMatchObject({ latitudOriginal: B[0], origen: null });
    const [cerca] = await estacionesCercanas(e.base.db, { ramal: "cruzadas", km: 3, fecha: HOY, distanciaKm: 1 });
    expect(cerca?.coordenadas).toMatchObject({ latitud: EN_B[0], longitud: EN_B[1] });
    await rechazar(409, mal(una, posicion(...B)), "conflicto");
    await rechazar(422, mal(una, posicion("treinta", B[1])), "punto-invalido");
  });

  it("REQ-RED-033: con «cambio» la víspera sigue la anterior; mal cargada se puede sacar, y con «cambio» no", async () => {
    const id = await cargar("sin-posicion", 3);
    await e.escribir(DATOS, mal(id, posicion(...A)));
    await e.escribir(DATOS, cambio(id, posicion(...B)));
    expect([await enGrados(id, VISPERA), await enGrados(id, DIA)]).toEqual([EN_A, EN_B]);
    await rechazar(422, cambio(id, { posicion: null }, "2026-06-01"), "punto-invalido");
    await e.escribir(DATOS, mal(id, { posicion: null }));
    expect([await enGrados(id, VISPERA), await enGrados(id, DIA)]).toEqual([EN_A, null]);
  });

  it("REQ-RED-024: la calibración del eje mide con la posición corregida, a cada fecha", async () => {
    const id = await cargar("eje", 5);
    await e.escribir(`${CARGA}/ejes`, {
      ...{ ramal: "eje", kmInicial: 0, kmFinal: 10, vigenteDesde: DESDE, fundamento: "Relevamiento propio" },
      ...{
        vertices: [
          [-58, -31],
          [-58, -31.09],
        ],
        fuente: "Relevamiento",
      },
    });
    await e.escribir(DATOS, mal(id, posicion(`31°02'42"S`, `58°00'00"O`)));
    await e.escribir(DATOS, cambio(id, posicion(`31°04'12"S`, `58°00'00"O`)));
    // A la víspera está sobre el eje; desde el cambio, a casi 2,8 km de donde lo pone su km.
    const lejos = async (fecha: string) =>
      (await e.leer(`/red/relevar/calibracion?fecha=${fecha}&umbralM=500&ramal=eje`)).paraCalibrar.length;
    expect([await lejos(VISPERA), await lejos(HOY)]).toEqual([0, 1]);
  });

  it("REQ-RED-012: importar después el anexo 2 no le agrega otra posición a la que ya se corrigió", async () => {
    const id = await cargar("importa", 3);
    await e.escribir(DATOS, cambio(id, posicion(...B)));
    const { nuevos, informe } = await e.escribir(
      `${CARGA}/coordenadas-de-estaciones`,
      anexo2(56, "importa", [["Parada 3", A]]),
    );
    expect(nuevos).toBe(0);
    expect(JSON.stringify(informe)).toContain("ya tiene posición, de una corrección");
    expect([await enGrados(id, VISPERA), await enGrados(id, HOY)]).toEqual([null, EN_B]);
  });

  it("REQ-RED-012: a la que se le sacó la posición el anexo 2 no le pone otra, y el informe dice dónde se carga", async () => {
    for (const [i, ramal] of ["sacada", "sacada-del-anexo"].entries()) {
      const id = await cargar(ramal, 3);
      const url = `${CARGA}/coordenadas-de-estaciones`;
      if (i === 0) await e.escribir(DATOS, mal(id, posicion(...A)));
      else await e.escribir(url, anexo2(57, ramal, [["Parada 3", A]]));
      await e.escribir(DATOS, mal(id, { posicion: null }));
      const { nuevos, informe } = await e.escribir(url, anexo2(58 + i, ramal, [["Parada 3", B]]));
      expect(nuevos).toBe(0);
      expect(informe.entradas).toEqual([expect.objectContaining({ estado: "rechazada", motivo: "duplicado" })]);
      expect(informe.entradas[0].detalle).toContain("se sacó con una corrección");
      expect(informe.entradas[0].detalle).toContain(DATOS);
      expect(informe.entradas[0].detalle).not.toContain("ya tiene posición");
      // Lo que dice sirve.
      await e.escribir(DATOS, mal(id, posicion(...B)));
      expect(await enGrados(id, HOY)).toEqual(EN_B);
    }
  });
});

describe("quién escribe", () => {
  it("REQ-RED-012: solo el concesionario, con su alcance; lo ajeno y lo que no existe responden lo mismo", async () => {
    const id = await cargar("permisos", 3);
    const cuerpo = mal(id, { tipo: "puerto" });
    for (const quien of [
      "cnrt",
      "operador",
      "subcontratista",
      "otraEmpresa",
      "soloBelgrano",
      "soloU2",
      "sinRol",
    ] as const) {
      const r = await e.pedir("POST", USUARIOS[quien], DATOS, cuerpo);
      expect(r.statusCode, quien).toBe(403);
    }
    await e.rechazar(401, DATOS, cuerpo, null);
    const sinId = async (estacionId: string) => {
      const r = await e.rechazar(403, DATOS, mal(estacionId, { tipo: "puerto" }), USUARIOS.soloU2);
      return JSON.stringify(r).replaceAll(estacionId, "N");
    };
    expect(await sinId(id)).toBe(await sinId("99999999"));
    await rechazar(404, mal("99999999", { tipo: "puerto" }), "no-encontrado");
    const suya = await cargar("u2", 3);
    await e.escribir(DATOS, mal(suya, { tipo: "puerto" }), USUARIOS.soloU2);
  });

  it("REQ-RED-012: el evento lleva lo corregido y no el motivo; con el km, también el suyo", async () => {
    const id = await cargar("evento", 3, patio(2, 4));
    const { motivo: _motivo, ...datos } = await e.escribir(
      DATOS,
      cambio(id, { km: 6, limitesDePatio: { kmInicio: 5, kmFin: 7 } }),
    );
    expect(await e.ultimoEvento()).toEqual({ tipo: "red-ferroviaria.datos-de-estacion-corregidos", datos });
    const { rows } = await e.base.pool.query(
      "select tipo, datos from eventos.outbox where datos->>'estacionId' = $1 order by seq",
      [id],
    );
    expect(rows.map((f) => f.tipo).slice(-2)).toEqual([
      "red-ferroviaria.km-de-estacion-corregido",
      "red-ferroviaria.datos-de-estacion-corregidos",
    ]);
    expect(JSON.stringify(rows)).not.toContain(PERSONA);
  });
});

describe("dos pedidos a la vez", () => {
  it("REQ-RED-033: sobre la misma estación, el segundo ve lo que dejó el primero", async () => {
    const id = await cargar("a-la-vez", 3);
    const [primero, segundo] = await enOrden([
      [DATOS, mal(id, { tipo: "puerto" })],
      [DATOS, mal(id, { tipo: "apeadero" })],
    ]);
    expect([primero?.statusCode, segundo?.statusCode]).toEqual([201, 201]);
    expect(segundo?.json().corregidos[0]).toMatchObject({ anterior: "puerto", valor: "apeadero" });
    expect(await dice(id, DESDE)).toEqual(["apeadero", null, 3]);
    const iguales = await enOrden([
      [DATOS, mal(id, { tipo: "estacion" })],
      [DATOS, mal(id, { tipo: "estacion" })],
    ]);
    expect(iguales.map((r) => r.statusCode)).toEqual([201, 409]);
  });

  it("REQ-RED-012: mover el km y achicar los límites a la vez no deja un patio con el km afuera", async () => {
    const id = await cargar("a-la-vez-km", 3, patio(2, 8));
    const [primero, segundo] = await enOrden([
      [KM, { estacionId: id, km: 7, vigenteDesde: DIA, motivo }],
      [DATOS, mal(id, { limitesDePatio: { kmInicio: 2, kmFin: 4 } })],
    ]);
    expect([primero?.statusCode, segundo?.statusCode]).toEqual([201, 422]);
    expect(await dice(id, HOY)).toEqual(["patio", [2, 8], 7]);
  });
});

describe("correr un tramo con un patio encima", () => {
  it("REQ-RED-003: frena si el patio queda afuera; el km y los límites van juntos y después corre", async () => {
    const id = await cargar("corre", 3, patio(2, 4));
    const frena = await rechazar(409, correr("corre", 20, 30), "tramo-con-elementos-encima", undefined, PROGRESIVAS);
    expect(frena.errores).toEqual([expect.objectContaining({ campo: `estaciones/${id}` })]);
    expect(frena.detail).toContain(DATOS);
    await e.escribir(DATOS, cambio(id, { km: 23, limitesDePatio: { kmInicio: 22, kmFin: 24 } }));
    await e.escribir(PROGRESIVAS, correr("corre", 20, 30));
    expect(await dice(id, VISPERA)).toEqual(["patio", [2, 4], 3]);
    expect(await dice(id, DIA)).toEqual(["patio", [22, 24], 23]);
  });

  it("REQ-RED-003: frena también si solo un límite queda afuera, y desde el día en que se corrigió", async () => {
    const id = await cargar("corre-dos", 7, patio(1, 8));
    const frena = await rechazar(409, correr("corre-dos", 5, 15), "tramo-con-elementos-encima", undefined, PROGRESIVAS);
    expect(frena.errores).toEqual([
      { campo: `estaciones/${id}`, mensaje: expect.stringContaining("los límites del patio") },
    ]);
    await e.escribir(DATOS, cambio(id, { limitesDePatio: { kmInicio: 6, kmFin: 8 } }));
    await e.escribir(PROGRESIVAS, correr("corre-dos", 5, 15));
    // El patio que recién lo es más tarde también frena.
    const otro = await cargar("corre-alla", 7);
    await e.escribir(DATOS, cambio(otro, patio(1, 8), "2026-06-01"));
    const despues = await rechazar(
      409,
      correr("corre-alla", 5, 15),
      "tramo-con-elementos-encima",
      undefined,
      PROGRESIVAS,
    );
    expect(despues.errores[0].mensaje).toContain("2026-06-01");
  });

  // Técnico 24.1.3; reglamento operativo art. 14: un patio sobre la unión de dos tramos que se corren 5 km, uno por vez y
  // empezando por el del lado hacia el que van.
  const HACIA_ARRIBA = [
    [20, 25, 35],
    [10, 15, 25],
  ] as const;
  const HACIA_ABAJO = [
    [10, 5, 15],
    [20, 15, 25],
  ] as const;
  it.each([
    { ramal: "sigue-arriba", km: 19, orden: HACIA_ARRIBA, corre: 5, frena: false },
    { ramal: "sigue-justo", km: 20, orden: HACIA_ARRIBA, corre: 5, frena: false },
    { ramal: "sigue-abajo", km: 21, orden: HACIA_ABAJO, corre: -5, frena: false },
    { ramal: "sale-arriba", km: 21, orden: HACIA_ARRIBA, corre: 5, frena: true },
    { ramal: "sale-abajo", km: 19, orden: HACIA_ABAJO, corre: -5, frena: true },
  ])("REQ-RED-003: un patio sobre la unión de dos tramos no traba correr los dos ($ramal)", async (caso) => {
    const { ramal, km, orden, corre, frena } = caso;
    const id = await cargar(ramal, km, patio(18, 22));
    const corregir = () => e.escribir(DATOS, cambio(id, { km: km + corre, ...patio(18 + corre, 22 + corre) }));
    const [primero, segundo] = orden.map(([tramo, desde, hasta]) => correr(`${ramal}/${tramo}`, desde, hasta));
    if (frena) {
      // El km sale con el primer tramo: se corrige lo que dice el error, desde el mismo día, y se sigue.
      const r = await rechazar(409, primero as object, "tramo-con-elementos-encima", undefined, PROGRESIVAS);
      expect(r.errores).toEqual([{ campo: `estaciones/${id}`, mensaje: expect.stringContaining("la estación") }]);
      await corregir();
    }
    await e.escribir(PROGRESIVAS, primero as object);
    await e.escribir(PROGRESIVAS, segundo as object);
    if (!frena) await corregir();
    expect(await dice(id, VISPERA)).toEqual(["patio", [18, 22], km]);
    expect(await dice(id, DIA)).toEqual(["patio", [18 + corre, 22 + corre], km + corre]);
  });

  it("REQ-RED-003: un patio que cruza un hueco entre dos tramos se corrige con límites provisorios y se corren los dos", async () => {
    const id = await cargar(CON_HUECO, 21, patio(18, 22));
    const segundo = correr(`${CON_HUECO}/20`, 25, 35);
    const frena = async (que: string) => {
      const r = await rechazar(409, segundo, "tramo-con-elementos-encima", undefined, PROGRESIVAS);
      expect(r.errores).toEqual([{ campo: `estaciones/${id}`, mensaje: expect.stringContaining(que) }]);
    };
    await frena("la estación");
    const limites = (kmInicio: number, kmFin: number) => ({ limitesDePatio: { kmInicio, kmFin } });
    await e.escribir(DATOS, cambio(id, { km: 26, ...limites(23, 27) }));
    // Los tramos no se tocan: el límite 23 queda afuera hasta que se corra el otro, y sigue frenando.
    await frena("los límites del patio");
    await e.escribir(DATOS, mal(id, { enFecha: DIA, ...limites(25, 27) }));
    await e.escribir(PROGRESIVAS, segundo);
    await e.escribir(PROGRESIVAS, correr(`${CON_HUECO}/10`, 15, 24.9));
    await e.escribir(DATOS, mal(id, { enFecha: DIA, ...limites(23, 27) }));
    expect(await dice(id, VISPERA)).toEqual(["patio", [18, 22], 21]);
    expect(await dice(id, DIA)).toEqual(["patio", [23, 27], 26]);
  });

  it("REQ-RED-003: con otro tramo al lado, un límite que sale por la punta que no es la unión sigue frenando", async () => {
    const delSegundo = await cargar("otra-punta", 29, patio(21, 30));
    const delPrimero = await cargar("otra-punta", 17, patio(11, 18));
    const frena = async (cuerpo: object, id: string) => {
      const r = await rechazar(409, cuerpo, "tramo-con-elementos-encima", undefined, PROGRESIVAS);
      const mensaje = expect.stringContaining("los límites del patio");
      expect(r.errores).toEqual([{ campo: `estaciones/${id}`, mensaje }]);
    };
    // Corrido e invertido, la unión (km 20) pasa a ser el km 35, y el límite 21 queda afuera por el km 25.
    await frena(correr("otra-punta/20", 35, 25), delSegundo);
    // Corrido el segundo, el primero ya no tiene otro pegado: nada explica que el límite 11 quede afuera.
    await e.escribir(PROGRESIVAS, correr("otra-punta/20", 25, 35));
    await frena(correr("otra-punta/10", 15, 25), delPrimero);
  });

  // Contrato 6.2.1: lo que el patio ocupa fuera de la concesión no crece, y eso no traba correr el tramo.
  it("REQ-RED-007: un patio a caballo del fin de la concesión se corrige antes o después de correr los tramos", async () => {
    for (const [ramal, km, inicio, frena] of [
      ["fin-en-la-punta", 29, 28, true],
      ["fin-despues", 23, 22, false],
    ] as const) {
      const limite = { ramal, km: 30, tipo: "fin-de-concesion", fuente: "Circular 5, C62", vigenteDesde: DESDE };
      await e.escribir(`${CARGA}/limites`, limite);
      const id = await cargar(ramal, km, patio(inicio, 31));
      const corregir = () => e.escribir(DATOS, cambio(id, { km: km - 5, ...patio(inicio - 5, 26) }));
      await e.escribir(PROGRESIVAS, correr(`${ramal}/10`, 5, 15));
      const segundo = correr(`${ramal}/20`, 15, 25);
      if (frena) {
        await rechazar(409, segundo, "tramo-con-elementos-encima", undefined, PROGRESIVAS);
        await corregir();
        // El límite 26 pasa la punta nueva del tramo, como en un hueco: uno provisorio, se corre y va el definitivo.
        await rechazar(409, segundo, "tramo-con-elementos-encima", undefined, PROGRESIVAS);
        const limites = (kmFin: number) => ({ enFecha: DIA, limitesDePatio: { kmInicio: 23, kmFin } });
        await e.escribir(DATOS, mal(id, limites(25)));
        await e.escribir(PROGRESIVAS, segundo);
        await e.escribir(DATOS, mal(id, limites(26)));
      } else {
        await e.escribir(PROGRESIVAS, segundo);
        await corregir();
      }
      expect(await dice(id, DIA)).toEqual(["patio", [inicio - 5, 26], km - 5]);
    }
  });

  it("REQ-RED-007: si correr el tramo acerca el patio al fin de la concesión, afuera sigue ocupando lo mismo", async () => {
    // El límite está 5 km después del último tramo; el patio lo pasa por 500 m.
    const limite = { ramal: "fin-lejos", km: 35, tipo: "fin-de-concesion", fuente: "Circular 5, C62" };
    await e.escribir(`${CARGA}/limites`, { ...limite, vigenteDesde: DESDE });
    const id = await cargar("fin-lejos", 22, patio(21, 35.5));
    const tramo = correr("fin-lejos/20", 25, 35);
    await rechazar(409, tramo, "tramo-con-elementos-encima", undefined, PROGRESIVAS);
    await rechazar(422, cambio(id, { km: 27, ...patio(26, 40.5) }), "cambio-de-extension");
    await e.escribir(DATOS, cambio(id, { km: 27, ...patio(26, 35.5) }));
    await e.escribir(PROGRESIVAS, tramo);
    expect(await dice(id, DIA)).toEqual(["patio", [26, 35.5], 27]);
  });

  it("REQ-RED-003: en un tramo que se invierte, el límite de inicio pasa a ser el mayor", async () => {
    const id = await cargar("invierte", 3, patio(2, 4));
    await e.escribir(PROGRESIVAS, correr("invierte", 10, 0));
    // Los km del pedido son los de después de invertir, y se leen con esas progresivas.
    const invertido = cambio(id, { km: 7, limitesDePatio: { kmInicio: 8, kmFin: 6 } });
    await rechazar(409, { ...invertido, numeracion: undefined }, "numeracion-concurrente");
    await e.escribir(DATOS, invertido);
    expect(await dice(id, VISPERA)).toEqual(["patio", [2, 4], 3]);
    expect(await dice(id, DIA)).toEqual(["patio", [8, 6], 7]);
  });

  it("REQ-RED-003: los km leídos antes de correr el tramo dan 409 sin guardar nada, aunque se crucen los pedidos", async () => {
    const id = await cargar("invierte-tarde", 3, patio(2, 4));
    const [corrido, tarde] = await enOrden([
      [PROGRESIVAS, correr("invierte-tarde", 10, 0)],
      [DATOS, cambio(id, { limitesDePatio: { kmInicio: 1, kmFin: 5 }, numeracion: "0" })],
    ]);
    expect([corrido?.statusCode, tarde?.statusCode]).toEqual([201, 409]);
    expect(tarde?.json().codigo).toBe("numeracion-concurrente");
    expect(await dice(id, HOY)).toEqual(["patio", [2, 4], 3]);
    // Solo el tipo o la posición no llevan km: no la piden.
    await e.escribir(DATOS, cambio(id, { tipo: "puerto" }));
  });
});

describe("el Acta de Toma de Posesión", () => {
  const registrar = (linea: string): Promise<{ actaId: string }> =>
    e.escribir(ACTAS, {
      ...{ linea, fechaDelActa: HOY, referenciaDelActa: `Acta de TdP ${linea} N.º 1` },
      archivo: { tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7\nActa\n%%EOF\n").toString("base64") },
    });

  it("REQ-RED-022: con una pendiente, corregir vale, y confirmarla después da 409 `red-cambiada`", async () => {
    const id = await cargar("b1", 3, {}, "belgrano");
    for (const mas of [{ tipo: "puerto" }, { tipo: "apeadero" }, posicion(`31°23'30"S`, `58°01'12"O`)]) {
      const { actaId } = await registrar("belgrano");
      await e.escribir(DATOS, mal(id, mas));
      const r = await e.rechazar(409, `${ACTAS}/${actaId}/confirmacion`, {}, USUARIOS.otroConcesionario);
      expect(r.codigo).toBe("red-cambiada");
      await e.escribir(`${ACTAS}/${actaId}/descarte`, { motivo: "Se registra de nuevo" });
    }
    const { actaId } = await registrar("belgrano");
    await e.escribir(`${ACTAS}/${actaId}/confirmacion`, {}, USUARIOS.otroConcesionario);
  });

  it("REQ-RED-022: con el acta confirmada se corrige y el inventario congelado no cambia", async () => {
    const id = await cargar("s1", 3, patio(2, 4), "san-martin");
    const { actaId } = await registrar("san-martin");
    await e.escribir(`${ACTAS}/${actaId}/confirmacion`, {}, USUARIOS.otroConcesionario);
    const congelado = async () => {
      const { rows } = await e.base.pool.query(
        `select to_jsonb(i) as inventario from red_ferroviaria.inventarios_de_inicio i where linea = 'san-martin'`,
      );
      return rows;
    };
    const antes = await congelado();
    expect(antes).toHaveLength(1);
    expect(await dice(id, HOY)).toEqual(["patio", [2, 4], 3]);
    await e.escribir(
      DATOS,
      mal(id, { limitesDePatio: { kmInicio: 1, kmFin: 5 }, ...posicion(`31°23'30"S`, `58°01'12"O`) }),
    );
    await e.escribir(DATOS, cambio(id, { tipo: "estacion", km: 6 }));
    expect(await dice(id, HOY)).toEqual(["estacion", null, 6]);
    expect(await congelado()).toEqual(antes);
    // El inventario lleva la estación como regía el día del acta (T1-611), y sigue diciendo eso después de corregirla.
    expect(antes[0].inventario.contenido.estaciones).toEqual([
      expect.objectContaining({
        ...{ estacionId: id, nombre: "Parada 3", km: 3, tipo: "patio", correcciones: [] },
        ...{ limitesDePatio: { kmInicio: 2, kmFin: 4 }, posicion: { sinDato: true, texto: "" } },
      }),
    ]);
    const { rows } = await e.base.pool.query(
      `select p.tipo, p.patio_km_inicio::float8 as inicio, p.patio_km_fin::float8 as fin,
              c.tipo_anterior, c.patio_km_inicio_anterior::float8 as inicio_anterior,
              c.patio_km_fin_anterior::float8 as fin_anterior
         from red_ferroviaria.puntos_de_la_red p join red_ferroviaria.correcciones_de_puntos c using (estacion_id)
        where estacion_id = $1 and c.caso = 'mal-cargado'`,
      [id],
    );
    const decia = { tipo: "patio", inicio: 2, fin: 4 };
    expect(rows).toEqual([{ ...decia, tipo_anterior: "patio", inicio_anterior: 2, fin_anterior: 4 }]);
  });
});
