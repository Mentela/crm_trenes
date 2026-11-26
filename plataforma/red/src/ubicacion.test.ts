import { type Kysely, migrar, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  coordenadaAKm,
  type EsquemaRed,
  fuenteDeMigracionesRed,
  kmACoordenada,
  lineaWgs84,
  puntoWgs84,
  tramoEntre,
} from "./index.ts";

let base: BaseDePrueba<EsquemaRed>;
let db: Kysely<EsquemaRed>;

/**
 * Puntos fijos de un ramal recto hacia el sur desde `inicio`: uno cada `cada` metros hasta `hasta` metros,
 * con km = kmInicial + distancia geodésica × `escala`. Una escala distinta de 1 simula progresivas históricas
 * que no coinciden con el largo real de la vía.
 */
async function puntosFijosAlSur(
  ramal: string,
  inicio: [number, number],
  opciones: { kmInicial: number; hasta: number; cada: number; escala?: number },
) {
  const { kmInicial, hasta, cada, escala = 1 } = opciones;
  await sql`
    insert into red.puntos_fijos (ramal, km, ubicacion)
    select ${ramal}, ${kmInicial} + d / 1000.0 / ${escala}::float8,
           ST_Project(ST_SetSRID(ST_MakePoint(${inicio[0]}, ${inicio[1]}), 4326)::geography, d, pi())::geometry
    from generate_series(0, ${hasta}::int, ${cada}::int) d`.execute(db);
}

/** Distancia geodésica en metros entre un punto y el que está `metros` al sur de `inicio`. */
async function errorContraGeodesica(punto: { lng: number; lat: number }, inicio: [number, number], metros: number) {
  const { rows } = await sql<{ m: number }>`
    select ST_Distance(
      ST_SetSRID(ST_MakePoint(${punto.lng}, ${punto.lat}), 4326)::geography,
      ST_Project(ST_SetSRID(ST_MakePoint(${inicio[0]}, ${inicio[1]}), 4326)::geography, ${metros}::float8, pi())
    ) as m`.execute(db);
  return rows[0]?.m ?? Number.NaN;
}

async function codigoDe(trabajo: Promise<unknown>) {
  try {
    await trabajo;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return `${error.estado} ${error.codigo}`;
    throw error;
  }
  return "sin error";
}

const INICIO_PR: [number, number] = [-60, -30];
const INICIO_PO: [number, number] = [-64, -27];
const INICIO_PH: [number, number] = [-61, -31];
const INICIO_PD: [number, number] = [-63, -28];

beforeAll(async () => {
  base = await crearBaseDePrueba<EsquemaRed>();
  db = base.db;
  await migrar(base.pool, [fuenteDeMigracionesRed]);
  await db.insertInto("red.lineas").values({ codigo: "prueba", nombre: "Línea de prueba" }).execute();
  await db
    .insertInto("red.ramales")
    .values([
      // Sobre el meridiano central de la faja 5 (60° O) y después un quiebre hacia el sudoeste.
      {
        id: "PR",
        linea: "prueba",
        nombre: "Ramal sobre el meridiano central",
        eje: lineaWgs84([INICIO_PR, [-60, -30.25], [-60, -30.5], [-60.3, -30.8]]),
      },
      // A 4° del meridiano central: Gauss-Krüger estira ~1,8 m por km y los puntos fijos lo absorben.
      {
        id: "PO",
        linea: "prueba",
        nombre: "Ramal al oeste",
        eje: lineaWgs84([INICIO_PO, [-64, -27.1], [-64, -27.25]]),
      },
      { id: "PH", linea: "prueba", nombre: "Progresivas históricas", eje: lineaWgs84([INICIO_PH, [-61, -31.2]]) },
      { id: "PD", linea: "prueba", nombre: "Progresivas descendentes", eje: lineaWgs84([INICIO_PD, [-63, -28.2]]) },
      {
        id: "SC",
        linea: "prueba",
        nombre: "Sin calibrar",
        eje: lineaWgs84([
          [-62, -31],
          [-62, -31.1],
        ]),
      },
      {
        id: "PX",
        linea: "prueba",
        nombre: "Eje que se corrige",
        eje: lineaWgs84([
          [-62, -30],
          [-62, -30.1],
        ]),
      },
    ])
    .execute();
  // Técnico 25.2.14.2: puntos fijos referidos a POSGAR 07. En PR uno cada 5 km; en PO, cada 500 m.
  await puntosFijosAlSur("PR", INICIO_PR, { kmInicial: 100, hasta: 50_000, cada: 5_000 });
  await puntosFijosAlSur("PO", INICIO_PO, { kmInicial: 0, hasta: 25_000, cada: 500 });
  // Las progresivas de PH van 2 % cortas: el km 10 está a 10,2 km del km 0.
  await puntosFijosAlSur("PH", INICIO_PH, { kmInicial: 0, hasta: 20_400, cada: 10_200, escala: 1.02 });
  // Progresivas descendentes (técnico anexo III, ramal F1): el km baja de 50 a 30 en el sentido del eje.
  await puntosFijosAlSur("PD", INICIO_PD, { kmInicial: 50, hasta: 20_000, cada: 5_000, escala: -1 });
  await puntosFijosAlSur("SC", [-62, -31], { kmInicial: 0, hasta: 0, cada: 1 });
  await puntosFijosAlSur("PX", [-62, -30], { kmInicial: 0, hasta: 10_000, cada: 5_000 });
  await db
    .insertInto("red.estaciones")
    .values([
      { ramal: "PR", nombre: "Estación A", km: 105.5 },
      { ramal: "PR", nombre: "Estación B", km: 118.25 },
      { ramal: "PR", nombre: "Estación C", km: 131 },
      { ramal: "PR", nombre: "Estación D", km: 140 },
    ])
    .execute();
});

afterAll(async () => {
  await base?.cerrar();
});

describe("km → coordenada", () => {
  it("REQ-PLA-007: ubica un km del eje de prueba a menos de 10 m de su posición geodésica", async () => {
    for (const km of [100, 102.5, 117.345, 133.333, 150]) {
      const ubicacion = await kmACoordenada(db, "PR", km);
      expect(ubicacion.ramal).toBe("PR");
      expect(ubicacion.km).toBe(km);
      expect(await errorContraGeodesica(ubicacion.wgs84, INICIO_PR, (km - 100) * 1000)).toBeLessThan(10);
    }
    for (const km of [0, 0.25, 7.777, 24.5]) {
      const ubicacion = await kmACoordenada(db, "PO", km);
      expect(await errorContraGeodesica(ubicacion.wgs84, INICIO_PO, km * 1000)).toBeLessThan(10);
    }
  });

  it("REQ-PLA-007: el km manda sobre el largo de la geometría: se ubica según las progresivas de los puntos fijos", async () => {
    // Progresivas 2 % cortas: el km 5 está a 5,1 km del km 0 sobre la vía.
    const ubicacion = await kmACoordenada(db, "PH", 5);
    expect(await errorContraGeodesica(ubicacion.wgs84, INICIO_PH, 5_100)).toBeLessThan(10);
  });

  it("REQ-PLA-007: expresa la ubicación en POSGAR 07 (Gauss-Krüger faja 5, EPSG 5347)", async () => {
    const { posgar07 } = await kmACoordenada(db, "PR", 100);
    expect(posgar07.srid).toBe(5347);
    // Sobre el meridiano central el este es el falso este (5.500.000 m) y el norte es el arco de meridiano
    // GRS80 desde el polo sur hasta 30° S: 10.001.965,7 − 3.320.113,4 = 6.681.852,3 m.
    expect(Math.abs(posgar07.este - 5_500_000)).toBeLessThan(1);
    expect(Math.abs(posgar07.norte - 6_681_852.3)).toBeLessThan(1);

    // A 4° al oeste del meridiano central el este baja unos 397 km.
    const oeste = await kmACoordenada(db, "PO", 10);
    expect(oeste.posgar07.este).toBeGreaterThan(5_100_000);
    expect(oeste.posgar07.este).toBeLessThan(5_110_000);
  });

  it("un ramal que no existe responde no encontrado", async () => {
    expect(await codigoDe(kmACoordenada(db, "NO", 1))).toBe("404 no-encontrado");
  });

  it("un km fuera del eje no se ubica", async () => {
    expect(await codigoDe(kmACoordenada(db, "PR", 99))).toBe("422 km-fuera-del-ramal");
    expect(await codigoDe(kmACoordenada(db, "PR", 400))).toBe("422 km-fuera-del-ramal");
  });

  it("un ramal con menos de dos puntos fijos no está calibrado", async () => {
    expect(await codigoDe(kmACoordenada(db, "SC", 0))).toBe("422 ramal-sin-calibrar");
  });

  it("si se corrige el eje, los puntos fijos se recalibran y el km sigue en el mismo lugar", async () => {
    await db
      .updateTable("red.ramales")
      .set({
        eje: lineaWgs84([
          [-62, -29.9],
          [-62, -30.1],
        ]),
      })
      .where("id", "=", "PX")
      .execute();
    const km0 = await kmACoordenada(db, "PX", 0);
    const km5 = await kmACoordenada(db, "PX", 5);
    expect(await errorContraGeodesica(km0.wgs84, [-62, -30], 0)).toBeLessThan(10);
    expect(await errorContraGeodesica(km5.wgs84, [-62, -30], 5_000)).toBeLessThan(10);
  });
});

describe("coordenada → km", () => {
  it("REQ-PLA-007: km → coordenada → km vuelve al mismo km con error < 10 m", async () => {
    for (const [ramal, km] of [
      ["PR", 100],
      ["PR", 123.456],
      ["PR", 149.999],
      ["PO", 12.3],
      ["PH", 17],
    ] as const) {
      const { wgs84 } = await kmACoordenada(db, ramal, km);
      const vuelta = await coordenadaAKm(db, ramal, { sistema: "wgs84", ...wgs84 });
      expect(Math.abs(vuelta.km - km) * 1000).toBeLessThan(10);
      expect(vuelta.desvioM).toBeLessThan(1);
    }
  });

  it("REQ-PLA-007: una coordenada en POSGAR 07 se lleva al km del ramal", async () => {
    const { posgar07 } = await kmACoordenada(db, "PO", 10);
    const vuelta = await coordenadaAKm(db, "PO", { sistema: "posgar07", este: posgar07.este, norte: posgar07.norte });
    expect(Math.abs(vuelta.km - 10) * 1000).toBeLessThan(10);
  });

  it("REQ-PLA-007: un punto al costado de la vía se proyecta al eje y devuelve cuánto se desvía", async () => {
    // 30 m al este del km 120 de PR (30° S): 1° de longitud mide 111.320 × cos 30° m.
    const { wgs84 } = await kmACoordenada(db, "PR", 120);
    const lng = wgs84.lng + 30 / (111_320 * Math.cos((30 * Math.PI) / 180));
    const vuelta = await coordenadaAKm(db, "PR", { sistema: "wgs84", lng, lat: wgs84.lat });
    expect(Math.abs(vuelta.km - 120) * 1000).toBeLessThan(10);
    expect(Math.abs(vuelta.desvioM - 30)).toBeLessThan(1);
  });

  it("rechaza coordenadas inválidas y ramales que no existen", async () => {
    expect(await codigoDe(coordenadaAKm(db, "PR", { sistema: "wgs84", lng: -60, lat: 120 }))).toBe(
      "400 ubicacion-invalida",
    );
    expect(await codigoDe(coordenadaAKm(db, "PR", { sistema: "posgar07", este: Number.NaN, norte: 1 }))).toBe(
      "400 ubicacion-invalida",
    );
    expect(await codigoDe(coordenadaAKm(db, "NO", { sistema: "wgs84", lng: -60, lat: -30 }))).toBe("404 no-encontrado");
  });
});

describe("tramo entre dos km", () => {
  it("REQ-PLA-007: devuelve la geometría del tramo, su largo y las estaciones que contiene", async () => {
    const tramo = await tramoEntre(db, "PR", 110, 130);

    expect(tramo).toMatchObject({ ramal: "PR", kmDesde: 110, kmHasta: 130 });
    expect(Math.abs(tramo.longitudM - 20_000)).toBeLessThan(10);
    expect(tramo.geometria.type).toBe("LineString");
    const coordenadas = tramo.geometria.coordinates as [number, number][];
    const [primera] = coordenadas;
    const ultima = coordenadas.at(-1);
    if (!primera || !ultima) throw new Error("el tramo no tiene coordenadas");
    expect(await errorContraGeodesica({ lng: primera[0], lat: primera[1] }, INICIO_PR, 10_000)).toBeLessThan(10);
    expect(await errorContraGeodesica({ lng: ultima[0], lat: ultima[1] }, INICIO_PR, 30_000)).toBeLessThan(10);
    expect(tramo.estaciones.map((e) => [e.nombre, e.km])).toEqual([["Estación B", 118.25]]);
  });

  it("incluye las estaciones de los extremos y sigue los quiebres del eje", async () => {
    const tramo = await tramoEntre(db, "PR", 105.5, 170);
    expect(tramo.estaciones.map((e) => e.nombre)).toEqual(["Estación A", "Estación B", "Estación C", "Estación D"]);
    // Pasa por el quiebre de (-60, -30.5): la geometría tiene ese vértice.
    expect(tramo.geometria.coordinates).toContainEqual([-60, -30.5]);
  });

  it("REQ-PLA-007: con progresivas descendentes ubica el km y orienta el tramo de kmDesde a kmHasta", async () => {
    // En PD el km 45 está 5 km al sur del inicio y el km 35, 15 km al sur.
    const km45 = await kmACoordenada(db, "PD", 45);
    expect(await errorContraGeodesica(km45.wgs84, INICIO_PD, 5_000)).toBeLessThan(10);
    const vuelta = await coordenadaAKm(db, "PD", { sistema: "wgs84", ...km45.wgs84 });
    expect(Math.abs(vuelta.km - 45) * 1000).toBeLessThan(10);

    const tramo = await tramoEntre(db, "PD", 35, 45);
    expect(Math.abs(tramo.longitudM - 10_000)).toBeLessThan(10);
    const coordenadas = tramo.geometria.coordinates as [number, number][];
    const [primera] = coordenadas;
    if (!primera) throw new Error("el tramo no tiene coordenadas");
    expect(await errorContraGeodesica({ lng: primera[0], lat: primera[1] }, INICIO_PD, 15_000)).toBeLessThan(10);
  });

  it("rechaza un tramo con los km invertidos o fuera del eje", async () => {
    expect(await codigoDe(tramoEntre(db, "PR", 130, 110))).toBe("400 ubicacion-invalida");
    expect(await codigoDe(tramoEntre(db, "PR", 90, 110))).toBe("422 km-fuera-del-ramal");
    expect(await codigoDe(tramoEntre(db, "NO", 1, 2))).toBe("404 no-encontrado");
  });

  it("escribe geometrías desde coordenadas WGS84", async () => {
    const { rows } = await sql<{ texto: string }>`select ST_AsText(${puntoWgs84([-60.5, -30.25])}) as texto`.execute(
      db,
    );
    expect(rows[0]?.texto).toBe("POINT(-60.5 -30.25)");
  });
});
