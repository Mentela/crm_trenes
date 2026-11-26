import { sql } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lineaWgs84, puntoWgs84 } from "./geometria.ts";
import {
  distanciaM,
  type EjeDePrueba,
  type Entorno,
  ejeGeodesico,
  posicionGeodesica,
  prepararEntorno,
  proyectar,
  type Recta,
  sembrarRamal,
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

  await db
    .insertInto("red.estaciones")
    .values([
      { ramal: "prueba-60", nombre: "Uno", km: "101.000" },
      { ramal: "prueba-60", nombre: "Tres", km: "103.000" },
      { ramal: "prueba-60", nombre: "Nueve y medio", km: "109.500" },
      { ramal: "prueba-60", nombre: "Doce", km: "112.000" },
      { ramal: "prueba-64", nombre: "Cinco", km: "105.000" },
    ])
    .execute();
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
        const ubicacion = await kmACoordenada(db, ramal, km);
        const esperada = await posicionGeodesica(db, eje, d);
        peorPosicionM = Math.max(peorPosicionM, await distanciaM(db, ubicacion.wgs84, esperada));

        const vuelta = await coordenadaAKm(db, ramal, { wgs84: ubicacion.wgs84 });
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
      const ubicacion = await kmACoordenada(db, "prueba-descendente", 300 - d);
      expect(await distanciaM(db, ubicacion.wgs84, await posicionGeodesica(db, eje, d))).toBeLessThan(10);
      const vuelta = await coordenadaAKm(db, "prueba-descendente", { wgs84: ubicacion.wgs84 });
      expect(Math.abs(vuelta.km - (300 - d)) * 1000).toBeLessThan(10);
    }
  });

  it("REQ-PLA-007: expresa la ubicación en POSGAR 07 (Gauss-Krüger faja 5, EPSG 5347)", async () => {
    const { db } = entorno;
    // A 8 km del inicio, sobre la recta que sigue el meridiano 60° O: el meridiano central de la faja 5.
    const ubicacion = await kmACoordenada(db, "prueba-60", 108);
    expect(ubicacion.posgar07.epsg).toBe(5347);
    expect(ubicacion.posgar07.x).toBeCloseTo(5_500_000, 0);

    const { rows } = await sql<{ x: number; y: number }>`
      select public.st_x(p) as x, public.st_y(p) as y
        from (select public.st_transform(
                public.st_setsrid(public.st_makepoint(${ubicacion.wgs84.lon}, ${ubicacion.wgs84.lat}), 4326), 5347) as p)
             as transformado`.execute(db);
    expect(Math.abs(ubicacion.posgar07.x - (rows[0]?.x ?? 0))).toBeLessThan(0.01);
    expect(Math.abs(ubicacion.posgar07.y - (rows[0]?.y ?? 0))).toBeLessThan(0.01);
  });

  it("REQ-PLA-007: acepta una coordenada en POSGAR 07 y devuelve el km y el punto del eje", async () => {
    const { db } = entorno;
    const ubicacion = await kmACoordenada(db, "prueba-64", 117.3);
    const vuelta = await coordenadaAKm(db, "prueba-64", { posgar07: ubicacion.posgar07 });

    expect(Math.abs(vuelta.km - 117.3) * 1000).toBeLessThan(10);
    expect(Math.abs(vuelta.enEje.posgar07.x - ubicacion.posgar07.x)).toBeLessThan(0.01);
    expect(Math.abs(vuelta.enEje.posgar07.y - ubicacion.posgar07.y)).toBeLessThan(0.01);
    expect(await distanciaM(db, vuelta.enEje.wgs84, ubicacion.wgs84)).toBeLessThan(0.01);
  });

  it("REQ-PLA-007: una coordenada fuera del eje da el km del punto más cercano y el desvío", async () => {
    const { db } = entorno;
    const enEje = await posicionGeodesica(db, ejes.get("prueba-60") as EjeDePrueba, 4);
    const alCostado = await proyectar(db, enEje, 30, 90);

    const resultado = await coordenadaAKm(db, "prueba-60", { wgs84: alCostado });
    expect(resultado.desvioM).toBeGreaterThan(29.5);
    expect(resultado.desvioM).toBeLessThan(30.5);
    expect(Math.abs(resultado.km - 104) * 1000).toBeLessThan(10);
    expect(await distanciaM(db, resultado.enEje.wgs84, enEje)).toBeLessThan(10);
  });

  it("un ramal inexistente es no encontrado; uno sin dos puntos fijos, sin calibrar", async () => {
    const { db } = entorno;
    expect(await codigoDe(kmACoordenada(db, "no-existe", 10))).toBe("no-encontrado 404");
    expect(await codigoDe(coordenadaAKm(db, "no-existe", { wgs84: { lon: -60, lat: -32 } }))).toBe("no-encontrado 404");
    expect(await codigoDe(tramoEntre(db, "no-existe", 1, 2))).toBe("no-encontrado 404");

    await db
      .insertInto("red.ramales")
      .values({
        id: "sin-calibrar",
        linea: "prueba",
        nombre: "Sin calibrar",
        eje: lineaWgs84([
          [-60, -30],
          [-60, -29.9],
        ]),
      })
      .execute();
    await db
      .insertInto("red.puntos_fijos")
      .values({ ramal: "sin-calibrar", km: "0", ubicacion: puntoWgs84({ lon: -60, lat: -30 }) })
      .execute();
    expect(await codigoDe(kmACoordenada(db, "sin-calibrar", 1))).toBe("ramal-sin-calibrar 422");
    expect(await codigoDe(coordenadaAKm(db, "sin-calibrar", { wgs84: { lon: -60, lat: -29.95 } }))).toBe(
      "ramal-sin-calibrar 422",
    );
  });

  it("un punto fijo de un ramal inexistente falla como clave foránea", async () => {
    const { db } = entorno;
    const insertar = db
      .insertInto("red.puntos_fijos")
      .values({ ramal: "no-existe", km: "0", ubicacion: puntoWgs84({ lon: -60, lat: -30 }) })
      .execute();
    await expect(insertar).rejects.toMatchObject({ code: "23503", message: "El ramal no-existe no existe" });
  });

  it("rechaza un km que cae fuera del eje del ramal", async () => {
    const { db } = entorno;
    expect(await codigoDe(kmACoordenada(db, "prueba-60", 99.9))).toBe("km-fuera-del-ramal 422");
    expect(await codigoDe(kmACoordenada(db, "prueba-60", 126.5))).toBe("km-fuera-del-ramal 422");
    expect(await codigoDe(tramoEntre(db, "prueba-60", 120, 130))).toBe("km-fuera-del-ramal 422");
  });

  it("rechaza entradas inválidas antes de consultar la base", async () => {
    const { db } = entorno;
    expect(await codigoDe(kmACoordenada(db, "prueba-60", Number.NaN))).toBe("ubicacion-invalida 400");
    expect(await codigoDe(kmACoordenada(db, "", 101))).toBe("ubicacion-invalida 400");
    expect(await codigoDe(coordenadaAKm(db, "prueba-60", { wgs84: { lon: -60, lat: -95 } }))).toBe(
      "ubicacion-invalida 400",
    );
    expect(await codigoDe(coordenadaAKm(db, "prueba-60", { wgs84: { lon: 181, lat: -32 } }))).toBe(
      "ubicacion-invalida 400",
    );
    expect(
      await codigoDe(coordenadaAKm(db, "prueba-60", { posgar07: { x: Number.POSITIVE_INFINITY, y: 6_000_000 } })),
    ).toBe("ubicacion-invalida 400");
    expect(await codigoDe(tramoEntre(db, "prueba-60", 105, 105))).toBe("ubicacion-invalida 400");
  });

  it("REQ-PLA-007: si cambia el eje del ramal, los puntos fijos se recalibran solos", async () => {
    const { db } = entorno;
    const corto = await ejeGeodesico(db, { lon: -60.5, lat: -33 }, [{ azimut: 0, largoKm: 5 }]);
    await sembrarRamal(db, { id: "prueba-extendido", eje: corto, kmInicial: 0, cadaKm: 5 });
    expect(await codigoDe(kmACoordenada(db, "prueba-extendido", 7))).toBe("km-fuera-del-ramal 422");

    // Se prolonga el eje 5 km más hacia el norte: el km 5 ya no está al final de la geometría.
    const largo = await ejeGeodesico(db, { lon: -60.5, lat: -33 }, [{ azimut: 0, largoKm: 10 }]);
    await db
      .updateTable("red.ramales")
      .set({ eje: lineaWgs84(largo.vertices) })
      .where("id", "=", "prueba-extendido")
      .execute();

    const fijos = await db
      .selectFrom("red.puntos_fijos")
      .select(["km", "fraccion"])
      .where("ramal", "=", "prueba-extendido")
      .orderBy("km")
      .execute();
    expect(fijos.map((f) => f.fraccion)).toEqual([expect.closeTo(0, 9), expect.closeTo(0.5, 3)]);
    const km5 = await kmACoordenada(db, "prueba-extendido", 5);
    expect(await distanciaM(db, km5.wgs84, await posicionGeodesica(db, largo, 5))).toBeLessThan(10);
    const km7 = await kmACoordenada(db, "prueba-extendido", 7);
    expect(await distanciaM(db, km7.wgs84, await posicionGeodesica(db, largo, 7))).toBeLessThan(10);
  });
});

describe("tramoEntre y enTramo", () => {
  it("REQ-PLA-007: el tramo entre dos km trae su geometría, su longitud y sus estaciones en orden", async () => {
    const { db } = entorno;
    const eje = ejes.get("prueba-60") as EjeDePrueba;
    const tramo = await tramoEntre(db, "prueba-60", 102, 110);

    expect(tramo).toMatchObject({ ramal: "prueba-60", kmDesde: 102, kmHasta: 110 });
    expect(tramo.geometria.type).toBe("LineString");
    const [lon0, lat0] = tramo.geometria.coordinates[0] ?? [0, 0];
    const [lonN, latN] = tramo.geometria.coordinates.at(-1) ?? [0, 0];
    expect(await distanciaM(db, { lon: lon0, lat: lat0 }, await posicionGeodesica(db, eje, 2))).toBeLessThan(10);
    expect(await distanciaM(db, { lon: lonN, lat: latN }, await posicionGeodesica(db, eje, 10))).toBeLessThan(10);
    // Incluye el quiebre del km 108: la geometría sigue al eje, no es una recta entre los extremos.
    expect(tramo.geometria.coordinates.length).toBe(3);
    expect(Math.abs(tramo.longitudM - 8000)).toBeLessThan(10);
    expect(tramo.estaciones.map((e) => [e.nombre, e.km])).toEqual([
      ["Tres", 103],
      ["Nueve y medio", 109.5],
    ]);
  });

  it("REQ-PLA-007: el tramo pedido al revés va en ese sentido", async () => {
    const { db } = entorno;
    const eje = ejes.get("prueba-60") as EjeDePrueba;
    const tramo = await tramoEntre(db, "prueba-60", 112, 100.5);

    const [lon0, lat0] = tramo.geometria.coordinates[0] ?? [0, 0];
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
      insert into red.estaciones (ramal, nombre, km)
        select 'prueba-carga', 'Estación ' || i, 100 + (i % 2600) / 100.0 from generate_series(1, 5000) as i;
      analyze prueba.elementos;
      analyze red.estaciones;`.execute(db);
    let esperados = 0;
    for (let i = 1; i <= 5000; i++) {
      const km = 100 + (i % 2600) / 100;
      if (i % 5 !== 0 && km >= 105 && km <= 115) esperados++;
    }

    const consultar = async () => {
      const tramo = await tramoEntre(db, "prueba-carga", 105, 115);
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
        .selectFrom("red.estaciones")
        .select((eb) => eb.fn.countAll<string>().as("cantidad"))
        .where(enTramo({ ramal: "prueba-60", kmDesde, kmHasta }))
        .executeTakeFirstOrThrow();
    expect((await contar(103, 109.5)).cantidad).toBe("2");
    expect((await contar(109.5, 103)).cantidad).toBe("2");
    expect(() => enTramo({ ramal: "prueba-60", kmDesde: Number.NaN, kmHasta: 1 })).toThrow(ErrorDeDominio);
  });
});
