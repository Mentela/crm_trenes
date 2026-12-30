import { sql } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { darDeAltaRamal, registrarEje, registrarEstacion, registrarPuntoFijo } from "./escritura.ts";
import { fajaPosgar07, puntoWgs84 } from "./geometria.ts";
import {
  distanciaM,
  type EjeDePrueba,
  type Entorno,
  ejeGeodesico,
  FECHA,
  posicionGeodesica,
  prepararEntorno,
  proyectar,
  type Recta,
  sembrarRamal,
  VIGENTE_DESDE,
} from "./pruebas.test-utils.ts";
import { coordenadaAKm, enTramo, kmACoordenada, tramoEntre } from "./ubicacion.ts";

// Eje de prueba: 26 km de rectas geodésicas con quiebres, como un ramal real entre estaciones.
const RECTAS: Recta[] = [
  { azimut: 0, largoKm: 8 },
  { azimut: 25, largoKm: 6 },
  { azimut: 340, largoKm: 7 },
  { azimut: 60, largoKm: 5 },
];
// Los últimos 1,5 km quedan sin puntos fijos: ahí el km se extrapola con el último intervalo.
const CALIBRADO_HASTA_KM = 24.5;
const KM_INICIAL = 100;

let entorno: Entorno;
const ejes = new Map<string, EjeDePrueba>();

/** Coordenadas de un km de un ramal que tiene eje a la fecha (falla si la consulta devuelve «sin eje»). */
async function coordenadasDe(...argumentos: Parameters<typeof kmACoordenada>) {
  const ubicacion = await kmACoordenada(...argumentos);
  if (ubicacion.sinEje) throw new Error(`El ramal ${ubicacion.ramal} no tiene eje a la fecha`);
  return ubicacion;
}

async function codigoDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    return error instanceof ErrorDeDominio ? `${error.codigo} ${error.estado}` : String(error);
  }
  return "sin-error";
}

beforeAll(async () => {
  entorno = await prepararEntorno();
  const { db } = entorno;
  // Sobre el meridiano central de la faja 5 (60° O) y a 4° de él, donde Gauss-Krüger ya deforma las distancias.
  for (const meridiano of [60, 64]) {
    const eje = await ejeGeodesico(db, { lon: -meridiano, lat: -32 }, RECTAS);
    ejes.set(`prueba-${meridiano}`, eje);
    await sembrarRamal(db, { id: `prueba-${meridiano}`, eje, kmInicial: KM_INICIAL, hastaKm: CALIBRADO_HASTA_KM });
  }
  const descendente = await ejeGeodesico(db, { lon: -61.5, lat: -27 }, RECTAS);
  ejes.set("prueba-descendente", descendente);
  await sembrarRamal(db, { id: "prueba-descendente", eje: descendente, kmInicial: 300, sentido: -1 });

  await db.transaction().execute(async (trx) => {
    for (const [ramal, nombre, km] of [
      ["prueba-60", "Uno", 101],
      ["prueba-60", "Tres", 103],
      ["prueba-60", "Nueve y medio", 109.5],
      ["prueba-60", "Doce", 112],
      ["prueba-64", "Cinco", 105],
    ] as const) {
      await registrarEstacion(trx, { ramal, nombre, km, vigenteDesde: VIGENTE_DESDE });
    }
  });
});

afterAll(async () => {
  await entorno?.cerrar();
});

describe("kmACoordenada y coordenadaAKm", () => {
  it.each([["prueba-60"], ["prueba-64"]])(
    "REQ-PLA-007: una ubicación por ramal y km va a coordenadas y vuelve con error < 10 m (%s)",
    async (ramal) => {
      const { db } = entorno;
      const eje = ejes.get(ramal) as EjeDePrueba;
      let peorPosicionM = 0;
      let peorVueltaM = 0;
      // Recorre todo el eje, también la parte sin puntos fijos (extrapolada) cerca del final.
      for (let d = 0; d <= 25.6; d += 0.737) {
        const km = KM_INICIAL + d;
        const ubicacion = await coordenadasDe(db, { ramal, km, fecha: FECHA });
        const esperada = await posicionGeodesica(db, eje, d);
        peorPosicionM = Math.max(peorPosicionM, await distanciaM(db, ubicacion.wgs84, esperada));

        const vuelta = await coordenadaAKm(db, { ramal, coordenada: { wgs84: ubicacion.wgs84 }, fecha: FECHA });
        peorVueltaM = Math.max(peorVueltaM, Math.abs(vuelta.km - km) * 1000);
        expect(vuelta.desvioM).toBeLessThan(0.01);
      }
      expect(peorPosicionM).toBeLessThan(10);
      expect(peorVueltaM).toBeLessThan(10);
    },
  );

  it("REQ-PLA-007: con progresivas que decrecen a lo largo del eje (anexo III)", async () => {
    const { db } = entorno;
    const eje = ejes.get("prueba-descendente") as EjeDePrueba;
    for (const d of [0.2, 7.9, 8.3, 13.25, 20, 25.8]) {
      const ubicacion = await coordenadasDe(db, { ramal: "prueba-descendente", km: 300 - d, fecha: FECHA });
      expect(await distanciaM(db, ubicacion.wgs84, await posicionGeodesica(db, eje, d))).toBeLessThan(10);
      const vuelta = await coordenadaAKm(db, {
        ramal: "prueba-descendente",
        coordenada: { wgs84: ubicacion.wgs84 },
        fecha: FECHA,
      });
      expect(Math.abs(vuelta.km - (300 - d)) * 1000).toBeLessThan(10);
    }
  });

  it("REQ-PLA-007: expresa la ubicación en POSGAR 07 (Gauss-Krüger faja 5, EPSG 5347)", async () => {
    const { db } = entorno;
    // A 8 km del inicio, sobre la recta que sigue el meridiano 60° O: el meridiano central de la faja 5.
    const ubicacion = await coordenadasDe(db, { ramal: "prueba-60", km: 108, fecha: FECHA });
    expect(ubicacion.posgar07.epsg).toBe(5347);
    expect(ubicacion.posgar07.faja).toBe(5);
    expect(ubicacion.posgar07.x).toBeCloseTo(5_500_000, 0);

    const { rows } = await sql<{ x: number; y: number }>`
      select public.st_x(p) as x, public.st_y(p) as y
        from (select public.st_transform(
                public.st_setsrid(public.st_makepoint(${ubicacion.wgs84.lon}, ${ubicacion.wgs84.lat}), 4326), 5347) as p)
             as transformado`.execute(db);
    expect(Math.abs(ubicacion.posgar07.x - (rows[0]?.x ?? 0))).toBeLessThan(0.01);
    expect(Math.abs(ubicacion.posgar07.y - (rows[0]?.y ?? 0))).toBeLessThan(0.01);
  });

  it("REQ-RED-024: la salida en POSGAR 07 usa la faja que corresponde a la longitud del punto e informa su EPSG", async () => {
    const { db } = entorno;
    // prueba-64 arranca en 64° O: la faja 4 (meridiano central 63° O), no la 5.
    const ubicacion = await coordenadasDe(db, { ramal: "prueba-64", km: 103, fecha: FECHA });
    expect(ubicacion.posgar07).toMatchObject({ faja: 4, epsg: 5346 });
    const { rows } = await sql<{ x: number; y: number; faja: number }>`
      select public.st_x(p) as x, public.st_y(p) as y, red.faja_posgar07(${ubicacion.wgs84.lon}::float8) as faja
        from (select public.st_transform(
                public.st_setsrid(public.st_makepoint(${ubicacion.wgs84.lon}, ${ubicacion.wgs84.lat}), 4326), 5346) as p)
             as transformado`.execute(db);
    expect(Math.abs(ubicacion.posgar07.x - (rows[0]?.x ?? 0))).toBeLessThan(0.01);
    expect(Math.abs(ubicacion.posgar07.y - (rows[0]?.y ?? 0))).toBeLessThan(0.01);
    expect(rows[0]?.faja).toBe(4);
    // WGS 84 sigue disponible, y el punto del eje proyectado también sale en su faja.
    expect(ubicacion.wgs84.lon).toBeCloseTo(-64, 1);
    const vuelta = await coordenadaAKm(db, {
      ramal: "prueba-64",
      coordenada: { wgs84: ubicacion.wgs84 },
      fecha: FECHA,
    });
    expect(vuelta.enEje.posgar07).toMatchObject({ faja: 4, epsg: 5346 });
  });

  it("REQ-RED-024: la función de la base elige la misma faja que la del paquete, también en los límites", async () => {
    const { db } = entorno;
    const longitudes = [-75, -70.5, -70.500001, -67.5, -64.5, -61.5, -61.500001, -58.5, -55.5, -50];
    const { rows } = await sql<{ faja: number }>`
      select red.faja_posgar07(lon) as faja from unnest(${longitudes}::float8[]) with ordinality as l(lon, orden)
       order by orden`.execute(db);
    expect(rows.map((r) => r.faja)).toEqual(longitudes.map(fajaPosgar07));
  });

  it("REQ-PLA-007: acepta una coordenada en POSGAR 07 y devuelve el km y el punto del eje", async () => {
    const { db } = entorno;
    const ubicacion = await coordenadasDe(db, { ramal: "prueba-64", km: 117.3, fecha: FECHA });
    const vuelta = await coordenadaAKm(db, {
      ramal: "prueba-64",
      coordenada: { posgar07: ubicacion.posgar07 },
      fecha: FECHA,
    });

    expect(Math.abs(vuelta.km - 117.3) * 1000).toBeLessThan(10);
    expect(Math.abs(vuelta.enEje.posgar07.x - ubicacion.posgar07.x)).toBeLessThan(0.01);
    expect(Math.abs(vuelta.enEje.posgar07.y - ubicacion.posgar07.y)).toBeLessThan(0.01);
    expect(await distanciaM(db, vuelta.enEje.wgs84, ubicacion.wgs84)).toBeLessThan(0.01);
  });

  it("REQ-PLA-007: una coordenada fuera del eje da el km del punto más cercano y el desvío", async () => {
    const { db } = entorno;
    const enEje = await posicionGeodesica(db, ejes.get("prueba-60") as EjeDePrueba, 4);
    const alCostado = await proyectar(db, enEje, 30, 90);

    const resultado = await coordenadaAKm(db, { ramal: "prueba-60", coordenada: { wgs84: alCostado }, fecha: FECHA });
    expect(resultado.desvioM).toBeGreaterThan(29.5);
    expect(resultado.desvioM).toBeLessThan(30.5);
    expect(Math.abs(resultado.km - 104) * 1000).toBeLessThan(10);
    expect(await distanciaM(db, resultado.enEje.wgs84, enEje)).toBeLessThan(10);
  });

  it("un ramal inexistente es no encontrado; uno sin dos puntos fijos, sin calibrar", async () => {
    const { db } = entorno;
    expect(await codigoDe(kmACoordenada(db, { ramal: "no-existe", km: 10, fecha: FECHA }))).toBe("no-encontrado 404");
    expect(
      await codigoDe(
        coordenadaAKm(db, { ramal: "no-existe", coordenada: { wgs84: { lon: -60, lat: -32 } }, fecha: FECHA }),
      ),
    ).toBe("no-encontrado 404");
    expect(await codigoDe(tramoEntre(db, { ramal: "no-existe", kmDesde: 1, kmHasta: 2, fecha: FECHA }))).toBe(
      "no-encontrado 404",
    );

    await db.transaction().execute(async (trx) => {
      await darDeAltaRamal(trx, { id: "sin-calibrar", linea: "prueba", nombre: "Sin calibrar" });
      await registrarEje(trx, {
        ramal: "sin-calibrar",
        vertices: [
          [-60, -30],
          [-60, -29.9],
        ],
        vigenteDesde: VIGENTE_DESDE,
      });
      await registrarPuntoFijo(trx, {
        ramal: "sin-calibrar",
        km: 0,
        ubicacion: { wgs84: { lon: -60, lat: -30 } },
        vigenteDesde: VIGENTE_DESDE,
      });
    });
    expect(await codigoDe(kmACoordenada(db, { ramal: "sin-calibrar", km: 1, fecha: FECHA }))).toBe(
      "ramal-sin-calibrar 422",
    );
    expect(
      await codigoDe(
        coordenadaAKm(db, { ramal: "sin-calibrar", coordenada: { wgs84: { lon: -60, lat: -29.95 } }, fecha: FECHA }),
      ),
    ).toBe("ramal-sin-calibrar 422");
  });

  it("un punto fijo de un ramal inexistente falla como clave foránea", async () => {
    const { db } = entorno;
    const insertar = db
      .insertInto("red.puntos_fijos")
      .values({
        ramal: "no-existe",
        km: "0",
        ubicacion: puntoWgs84({ lon: -60, lat: -30 }),
        vigente_desde: VIGENTE_DESDE,
      })
      .execute();
    await expect(insertar).rejects.toMatchObject({ code: "23503", message: "El ramal no-existe no existe" });
  });

  it("rechaza un km que cae fuera del eje del ramal", async () => {
    const { db } = entorno;
    expect(await codigoDe(kmACoordenada(db, { ramal: "prueba-60", km: 99.9, fecha: FECHA }))).toBe(
      "km-fuera-del-ramal 422",
    );
    expect(await codigoDe(kmACoordenada(db, { ramal: "prueba-60", km: 126.5, fecha: FECHA }))).toBe(
      "km-fuera-del-ramal 422",
    );
    expect(await codigoDe(tramoEntre(db, { ramal: "prueba-60", kmDesde: 120, kmHasta: 130, fecha: FECHA }))).toBe(
      "km-fuera-del-ramal 422",
    );
  });

  it("rechaza entradas inválidas antes de consultar la base", async () => {
    const { db } = entorno;
    expect(await codigoDe(kmACoordenada(db, { ramal: "prueba-60", km: Number.NaN, fecha: FECHA }))).toBe(
      "ubicacion-invalida 400",
    );
    expect(await codigoDe(kmACoordenada(db, { ramal: "", km: 101, fecha: FECHA }))).toBe("ubicacion-invalida 400");
    expect(
      await codigoDe(
        coordenadaAKm(db, { ramal: "prueba-60", coordenada: { wgs84: { lon: -60, lat: -95 } }, fecha: FECHA }),
      ),
    ).toBe("ubicacion-invalida 400");
    expect(
      await codigoDe(
        coordenadaAKm(db, { ramal: "prueba-60", coordenada: { wgs84: { lon: 181, lat: -32 } }, fecha: FECHA }),
      ),
    ).toBe("ubicacion-invalida 400");
    expect(
      await codigoDe(
        coordenadaAKm(db, {
          ramal: "prueba-60",
          coordenada: { posgar07: { x: Number.POSITIVE_INFINITY, y: 6_000_000 } },
          fecha: FECHA,
        }),
      ),
    ).toBe("ubicacion-invalida 400");
    expect(await codigoDe(tramoEntre(db, { ramal: "prueba-60", kmDesde: 105, kmHasta: 105, fecha: FECHA }))).toBe(
      "ubicacion-invalida 400",
    );
  });

  it("REQ-PLA-007: si cambia el eje del ramal, los puntos fijos se recalibran solos", async () => {
    const { db } = entorno;
    const corto = await ejeGeodesico(db, { lon: -60.5, lat: -33 }, [{ azimut: 0, largoKm: 5 }]);
    await sembrarRamal(db, { id: "prueba-extendido", eje: corto, kmInicial: 0, cadaKm: 5 });
    expect(await codigoDe(kmACoordenada(db, { ramal: "prueba-extendido", km: 7, fecha: FECHA }))).toBe(
      "km-fuera-del-ramal 422",
    );

    // Se prolonga el eje 5 km más hacia el norte (una versión nueva del eje): el km 5 ya no está al final.
    const largo = await ejeGeodesico(db, { lon: -60.5, lat: -33 }, [{ azimut: 0, largoKm: 10 }]);
    const nuevo = await db
      .transaction()
      .execute((trx) =>
        registrarEje(trx, { ramal: "prueba-extendido", vertices: largo.vertices, vigenteDesde: "2026-03-01" }),
      );

    const fijos = await db
      .selectFrom("red.calibracion as c")
      .innerJoin("red.puntos_fijos as p", "p.id", "c.punto_fijo")
      .select(["p.km", "c.fraccion"])
      .where("c.eje", "=", nuevo.id)
      .orderBy("p.km")
      .execute();
    expect(fijos.map((f) => f.fraccion)).toEqual([expect.closeTo(0, 9), expect.closeTo(0.5, 3)]);
    const km5 = await coordenadasDe(db, { ramal: "prueba-extendido", km: 5, fecha: FECHA });
    expect(await distanciaM(db, km5.wgs84, await posicionGeodesica(db, largo, 5))).toBeLessThan(10);
    const km7 = await coordenadasDe(db, { ramal: "prueba-extendido", km: 7, fecha: FECHA });
    expect(await distanciaM(db, km7.wgs84, await posicionGeodesica(db, largo, 7))).toBeLessThan(10);
  });
});

describe("tramoEntre y enTramo", () => {
  it("REQ-PLA-007: el tramo entre dos km trae su geometría, su longitud y sus estaciones en orden", async () => {
    const { db } = entorno;
    const eje = ejes.get("prueba-60") as EjeDePrueba;
    const tramo = await tramoEntre(db, { ramal: "prueba-60", kmDesde: 102, kmHasta: 110, fecha: FECHA });

    expect(tramo).toMatchObject({ ramal: "prueba-60", kmDesde: 102, kmHasta: 110 });
    expect(tramo.geometria?.type).toBe("LineString");
    const [lon0, lat0] = tramo.geometria?.coordinates[0] ?? [0, 0];
    const [lonN, latN] = tramo.geometria?.coordinates.at(-1) ?? [0, 0];
    expect(await distanciaM(db, { lon: lon0, lat: lat0 }, await posicionGeodesica(db, eje, 2))).toBeLessThan(10);
    expect(await distanciaM(db, { lon: lonN, lat: latN }, await posicionGeodesica(db, eje, 10))).toBeLessThan(10);
    // Incluye el quiebre del km 108: la geometría sigue al eje, no es una recta entre los extremos.
    expect(tramo.geometria?.coordinates.length).toBe(3);
    expect(Math.abs(tramo.longitudM - 8000)).toBeLessThan(10);
    expect(tramo.estaciones.map((e) => [e.nombre, e.km])).toEqual([
      ["Tres", 103],
      ["Nueve y medio", 109.5],
    ]);
  });

  it("REQ-PLA-007: el tramo pedido al revés va en ese sentido", async () => {
    const { db } = entorno;
    const eje = ejes.get("prueba-60") as EjeDePrueba;
    const tramo = await tramoEntre(db, { ramal: "prueba-60", kmDesde: 112, kmHasta: 100.5, fecha: FECHA });

    const [lon0, lat0] = tramo.geometria?.coordinates[0] ?? [0, 0];
    expect(await distanciaM(db, { lon: lon0, lat: lat0 }, await posicionGeodesica(db, eje, 12))).toBeLessThan(10);
    expect(Math.abs(tramo.longitudM - 11_500)).toBeLessThan(10);
    expect(tramo.estaciones.map((e) => e.nombre)).toEqual(["Doce", "Nueve y medio", "Tres", "Uno"]);
  });

  it("REQ-PLA-007: los elementos de un tramo entre dos km se consultan en < 300 ms con 5.000 sembrados", async () => {
    const { db } = entorno;
    await sembrarRamal(db, { id: "prueba-carga", eje: ejes.get("prueba-60") as EjeDePrueba, kmInicial: 100 });
    await sql`
      create schema prueba;
      create table prueba.elementos (id bigint generated always as identity primary key, ramal text not null, km numeric(9, 3) not null);
      create index elementos_por_km on prueba.elementos (ramal, km);
      insert into prueba.elementos (ramal, km)
        select case when i % 5 = 0 then 'prueba-64' else 'prueba-carga' end, 100 + (i % 2600) / 100.0
          from generate_series(1, 5000) as i;
      insert into red.estaciones (ramal, nombre)
        select 'prueba-carga', 'Estación ' || i from generate_series(1, 5000) as i;
      insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde)
        select id, ramal, 100 + (substring(nombre from 10)::int % 2600) / 100.0, date '2020-01-01'
          from red.estaciones where ramal = 'prueba-carga';
      analyze prueba.elementos;
      analyze red.estaciones;
      analyze red.versiones_de_km_de_estaciones;`.execute(db);
    let esperados = 0;
    for (let i = 1; i <= 5000; i++) {
      const km = 100 + (i % 2600) / 100;
      if (i % 5 !== 0 && km >= 105 && km <= 115) esperados++;
    }

    const consultar = async () => {
      const tramo = await tramoEntre(db, { ramal: "prueba-carga", kmDesde: 105, kmHasta: 115, fecha: FECHA });
      const elementos = await db
        .selectFrom("prueba.elementos as e")
        .select(["e.id", "e.km"])
        .where(enTramo(tramo, { ramal: "e.ramal", km: "e.km" }))
        .orderBy("e.km")
        .execute();
      return { tramo, elementos };
    };
    await consultar(); // conexión y planes en caliente
    let peorMs = 0;
    let resultado = await consultar();
    for (let vuelta = 0; vuelta < 5; vuelta++) {
      const inicio = performance.now();
      resultado = await consultar();
      peorMs = Math.max(peorMs, performance.now() - inicio);
    }

    expect(resultado.elementos.length).toBe(esperados);
    expect(resultado.tramo.estaciones.length).toBeGreaterThan(1000);
    expect(peorMs).toBeLessThan(300);
  });

  it("REQ-PLA-007: enTramo filtra por ramal y km aunque el tramo venga al revés", async () => {
    const { db } = entorno;
    const contar = (kmDesde: number, kmHasta: number) =>
      db
        .selectFrom("red.km_de_estaciones")
        .select((eb) => eb.fn.countAll<string>().as("cantidad"))
        .where(enTramo({ ramal: "prueba-60", kmDesde, kmHasta }))
        .executeTakeFirstOrThrow();
    expect((await contar(103, 109.5)).cantidad).toBe("2");
    expect((await contar(109.5, 103)).cantidad).toBe("2");
    expect(() => enTramo({ ramal: "prueba-60", kmDesde: Number.NaN, kmHasta: 1 })).toThrow(ErrorDeDominio);
  });
});
