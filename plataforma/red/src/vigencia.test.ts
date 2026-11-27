// Eje opcional y vigencia de la calibración y de las estaciones (ADR 0009 §1). La red se carga sin georreferenciar y
// cambia durante toda la concesión sin perder cómo era en cada momento (contrato 1.1.1.78; anexo IV 5: cada
// infracción se juzga con el estado de la red del día en que ocurre).
import { sql, type Transaction } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cambiarKmDeEstacion,
  darDeAltaRamal,
  darDeBajaEje,
  darDeBajaEstacion,
  darDeBajaPuntoFijo,
  registrarEje,
  registrarEstacion,
  registrarPuntoFijo,
} from "./escritura.ts";
import {
  distanciaM,
  type EjeDePrueba,
  type Entorno,
  type EsquemaDePrueba,
  ejeGeodesico,
  posicionGeodesica,
  prepararEntorno,
  sembrarPuntosFijos,
  sembrarRamal,
} from "./pruebas.test-utils.ts";
import { coordenadaAKm, enTramo, kmACoordenada, tramoEntre } from "./ubicacion.ts";

const ANTES = "2024-06-01";
const CAMBIO = "2025-01-01";
const DESPUES = "2026-06-01";

let entorno: Entorno;

async function codigoDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    return error instanceof ErrorDeDominio ? `${error.codigo} ${error.estado}` : String(error);
  }
  return "sin-error";
}

async function coordenadasDe(...argumentos: Parameters<typeof kmACoordenada>) {
  const ubicacion = await kmACoordenada(...argumentos);
  if (ubicacion.sinEje) throw new Error(`El ramal ${ubicacion.ramal} no tiene eje a la fecha`);
  return ubicacion;
}

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(async () => {
  await entorno?.cerrar();
});

describe("ramal sin eje", () => {
  let eje: EjeDePrueba;

  beforeAll(async () => {
    const { db } = entorno;
    eje = await ejeGeodesico(db, { lon: -59, lat: -31 }, [
      { azimut: 10, largoKm: 6 },
      { azimut: 40, largoKm: 4 },
    ]);
    // Alta sin georreferenciar: el ramal, sus estaciones y sus puntos fijos (que traen coordenadas POSGAR 07),
    // pero todavía no el trazado del eje.
    await db.transaction().execute(async (trx) => {
      await darDeAltaRamal(trx, { id: "sin-eje", linea: "prueba", nombre: "Sin eje" });
      for (const [nombre, km] of [
        ["Kilómetro uno", 1],
        ["Kilómetro cuatro", 4],
        ["Kilómetro ocho", 8],
      ] as const) {
        await registrarEstacion(trx, { ramal: "sin-eje", nombre, km, vigenteDesde: "2020-01-01" });
      }
    });
    await sembrarPuntosFijos(db, { ramal: "sin-eje", eje, kmInicial: 0, cadaKm: 2, vigenteDesde: "2020-01-01" });
  });

  it("REQ-RED-024: un ramal se da de alta sin eje y el tramo entre dos km funciona por progresivas", async () => {
    const { db } = entorno;
    const tramo = await tramoEntre(db, { ramal: "sin-eje", kmDesde: 8, kmHasta: 0.5, fecha: ANTES });

    expect(tramo).toMatchObject({ ramal: "sin-eje", kmDesde: 8, kmHasta: 0.5, geometria: null, longitudM: 7500 });
    expect(tramo.estaciones.map((e) => [e.nombre, e.km])).toEqual([
      ["Kilómetro ocho", 8],
      ["Kilómetro cuatro", 4],
      ["Kilómetro uno", 1],
    ]);
    const enElTramo = await db
      .selectFrom("red.km_de_estaciones")
      .select((eb) => eb.fn.countAll<string>().as("cantidad"))
      .where(enTramo({ ramal: "sin-eje", kmDesde: 0, kmHasta: 5 }))
      .executeTakeFirstOrThrow();
    expect(enElTramo.cantidad).toBe("2");
  });

  it("REQ-RED-024: sin eje, kmACoordenada devuelve «sin eje» y coordenadaAKm no puede proyectar", async () => {
    const { db } = entorno;
    expect(await kmACoordenada(db, { ramal: "sin-eje", km: 3, fecha: ANTES })).toEqual({
      ramal: "sin-eje",
      km: 3,
      fecha: ANTES,
      sinEje: true,
    });
    expect(
      await codigoDe(
        coordenadaAKm(db, { ramal: "sin-eje", coordenada: { wgs84: { lon: -59, lat: -31 } }, fecha: ANTES }),
      ),
    ).toBe("ramal-sin-eje 422");
    // Un ramal que no existe sigue siendo «no encontrado», no «sin eje».
    expect(await codigoDe(kmACoordenada(db, { ramal: "no-existe", km: 3, fecha: ANTES }))).toBe("no-encontrado 404");
    expect(await codigoDe(tramoEntre(db, { ramal: "no-existe", kmDesde: 1, kmHasta: 3, fecha: ANTES }))).toBe(
      "no-encontrado 404",
    );
  });

  it("REQ-RED-024: cargar el eje después recalibra con los puntos fijos ya cargados, sin cambiar ningún km guardado", async () => {
    const { db } = entorno;
    const kmAntes = await db.selectFrom("red.km_de_estaciones").selectAll().where("ramal", "=", "sin-eje").execute();
    const fijosAntes = await db.selectFrom("red.puntos_fijos").selectAll().where("ramal", "=", "sin-eje").execute();

    await db
      .transaction()
      .execute((trx) => registrarEje(trx, { ramal: "sin-eje", vertices: eje.vertices, vigenteDesde: CAMBIO }));

    for (const d of [0.3, 3.7, 6, 9.2]) {
      const ubicacion = await coordenadasDe(db, { ramal: "sin-eje", km: d, fecha: DESPUES });
      expect(await distanciaM(db, ubicacion.wgs84, await posicionGeodesica(db, eje, d))).toBeLessThan(10);
      const vuelta = await coordenadaAKm(db, {
        ramal: "sin-eje",
        coordenada: { wgs84: ubicacion.wgs84 },
        fecha: DESPUES,
      });
      expect(Math.abs(vuelta.km - d) * 1000).toBeLessThan(10);
    }
    const tramo = await tramoEntre(db, { ramal: "sin-eje", kmDesde: 1, kmHasta: 8, fecha: DESPUES });
    expect(tramo.geometria?.type).toBe("LineString");
    expect(Math.abs(tramo.longitudM - 7000)).toBeLessThan(10);

    // Antes de la vigencia del eje el ramal sigue sin georreferenciar: la consulta a esa fecha no cambia.
    expect(await kmACoordenada(db, { ramal: "sin-eje", km: 3, fecha: ANTES })).toMatchObject({ sinEje: true });
    expect(await db.selectFrom("red.km_de_estaciones").selectAll().where("ramal", "=", "sin-eje").execute()).toEqual(
      kmAntes,
    );
    expect(await db.selectFrom("red.puntos_fijos").selectAll().where("ramal", "=", "sin-eje").execute()).toEqual(
      fijosAntes,
    );
  });
});

describe("vigencia de la calibración y de las estaciones", () => {
  let original: EjeDePrueba;
  let corrido: EjeDePrueba;
  let estacion: string;

  beforeAll(async () => {
    const { db } = entorno;
    const rectas = [
      { azimut: 0, largoKm: 5 },
      { azimut: 30, largoKm: 5 },
    ];
    original = await ejeGeodesico(db, { lon: -62, lat: -30 }, rectas);
    // El relevamiento nuevo corre el trazado unos 2 km al este (otra traza para el mismo ramal).
    corrido = await ejeGeodesico(db, { lon: -61.98, lat: -30 }, rectas);
    await sembrarRamal(db, { id: "versionado", eje: original, kmInicial: 200, cadaKm: 1, vigenteDesde: "2020-01-01" });
    estacion = (
      await db
        .transaction()
        .execute((trx) =>
          registrarEstacion(trx, { ramal: "versionado", nombre: "Versionada", km: 203, vigenteDesde: "2020-01-01" }),
        )
    ).id;

    // Desde CAMBIO: eje nuevo, puntos fijos nuevos sobre él (mismos km) y la estación en otro km.
    await db.transaction().execute(async (trx) => {
      await registrarEje(trx, { ramal: "versionado", vertices: corrido.vertices, vigenteDesde: CAMBIO });
      await cambiarKmDeEstacion(trx, { estacion, km: 207.5, vigenteDesde: CAMBIO });
    });
    await sembrarPuntosFijos(db, {
      ramal: "versionado",
      eje: corrido,
      kmInicial: 200,
      cadaKm: 1,
      vigenteDesde: CAMBIO,
    });
  });

  it("REQ-RED-033: una ubicación guardada antes de un cambio de calibración se sigue leyendo con la versión de su fecha", async () => {
    const { db } = entorno;
    for (const d of [0.4, 4.5, 7.25]) {
      const antes = await coordenadasDe(db, { ramal: "versionado", km: 200 + d, fecha: ANTES });
      const despues = await coordenadasDe(db, { ramal: "versionado", km: 200 + d, fecha: DESPUES });
      expect(await distanciaM(db, antes.wgs84, await posicionGeodesica(db, original, d))).toBeLessThan(10);
      expect(await distanciaM(db, despues.wgs84, await posicionGeodesica(db, corrido, d))).toBeLessThan(10);
      expect(await distanciaM(db, antes.wgs84, despues.wgs84)).toBeGreaterThan(1500);

      const vuelta = await coordenadaAKm(db, { ramal: "versionado", coordenada: { wgs84: antes.wgs84 }, fecha: ANTES });
      expect(Math.abs(vuelta.km - (200 + d)) * 1000).toBeLessThan(10);
      expect(vuelta.desvioM).toBeLessThan(0.01);
    }
    // El día del cambio ya rige la versión nueva; el anterior, la vieja.
    const vispera = await coordenadasDe(db, { ramal: "versionado", km: 202, fecha: "2024-12-31" });
    const dia = await coordenadasDe(db, { ramal: "versionado", km: 202, fecha: CAMBIO });
    expect(await distanciaM(db, vispera.wgs84, await posicionGeodesica(db, original, 2))).toBeLessThan(10);
    expect(await distanciaM(db, dia.wgs84, await posicionGeodesica(db, corrido, 2))).toBeLessThan(10);
  });

  it("REQ-RED-033: el tramo a una fecha trae el eje y el km de cada estación que regían ese día", async () => {
    const { db } = entorno;
    const antes = await tramoEntre(db, { ramal: "versionado", kmDesde: 201, kmHasta: 209, fecha: ANTES });
    const despues = await tramoEntre(db, { ramal: "versionado", kmDesde: 201, kmHasta: 209, fecha: DESPUES });

    expect(antes.estaciones).toEqual([{ id: estacion, nombre: "Versionada", km: 203 }]);
    expect(despues.estaciones).toEqual([{ id: estacion, nombre: "Versionada", km: 207.5 }]);
    const [lon0, lat0] = antes.geometria?.coordinates[0] ?? [0, 0];
    const [lon1, lat1] = despues.geometria?.coordinates[0] ?? [0, 0];
    expect(await distanciaM(db, { lon: lon0, lat: lat0 }, await posicionGeodesica(db, original, 1))).toBeLessThan(10);
    expect(await distanciaM(db, { lon: lon1, lat: lat1 }, await posicionGeodesica(db, corrido, 1))).toBeLessThan(10);
  });

  it("REQ-RED-033: un cambio crea una versión nueva y la anterior queda intacta, con su baja", async () => {
    const { db } = entorno;
    const ejes = await sql<{ desde: string; hasta: string | null }>`
      select vigente_desde::text as desde, vigente_hasta::text as hasta from red.ejes
       where ramal = 'versionado' order by vigente_desde`.execute(db);
    expect(ejes.rows).toEqual([
      { desde: "2020-01-01", hasta: CAMBIO },
      { desde: CAMBIO, hasta: null },
    ]);
    const kms = await sql<{ km: string; desde: string; hasta: string | null }>`
      select km::text as km, vigente_desde::text as desde, vigente_hasta::text as hasta from red.km_de_estaciones
       where estacion = ${estacion} order by vigente_desde`.execute(db);
    expect(kms.rows).toEqual([
      { km: "203.000", desde: "2020-01-01", hasta: CAMBIO },
      { km: "207.500", desde: CAMBIO, hasta: null },
    ]);
    const fijo = await sql<{ desde: string; hasta: string | null; lon: number }>`
      select vigente_desde::text as desde, vigente_hasta::text as hasta, public.st_x(ubicacion) as lon
        from red.puntos_fijos where ramal = 'versionado' and km = 200 order by vigente_desde`.execute(db);
    expect(fijo.rows).toEqual([
      { desde: "2020-01-01", hasta: CAMBIO, lon: expect.closeTo(-62, 9) },
      { desde: CAMBIO, hasta: null, lon: expect.closeTo(-61.98, 9) },
    ]);
  });

  it("REQ-RED-033: la base no deja pisar, borrar ni superponer versiones", async () => {
    const { db } = entorno;
    const fallo = (consulta: string) =>
      db
        .transaction()
        .execute((trx) => sql.raw(consulta).execute(trx))
        .then(
          () => "sin-error",
          (error: { code?: string }) => error.code,
        );
    expect(await fallo("update red.puntos_fijos set km = km + 1 where ramal = 'versionado' and km = 200")).toBe(
      "23001",
    );
    expect(await fallo("update red.ejes set vigente_desde = '2019-01-01' where ramal = 'versionado'")).toBe("23001");
    expect(await fallo("update red.km_de_estaciones set km = 1 where ramal = 'versionado'")).toBe("23001");
    expect(await fallo("delete from red.ejes where ramal = 'versionado'")).toBe("23001");
    expect(await fallo("delete from red.puntos_fijos where ramal = 'versionado'")).toBe("23001");
    expect(await fallo("delete from red.km_de_estaciones where ramal = 'versionado'")).toBe("23001");
    // Una baja ya puesta no se mueve.
    expect(
      await fallo(
        "update red.ejes set vigente_hasta = '2030-01-01' where ramal = 'versionado' and vigente_hasta is not null",
      ),
    ).toBe("23001");
    // Dos versiones del mismo punto fijo que se superponen en el tiempo.
    expect(
      await fallo(`insert into red.puntos_fijos (ramal, km, ubicacion, vigente_desde)
        values ('versionado', 200, public.st_setsrid(public.st_makepoint(-62, -30), 4326), '2023-01-01')`),
    ).toBe("23P01");
  });

  it("REQ-RED-033: una versión nueva tiene que empezar después de la última; antes, es superpuesta", async () => {
    const { db } = entorno;
    const enTrx = <T>(trabajo: (trx: Transaction<EsquemaDePrueba>) => Promise<T>) => db.transaction().execute(trabajo);
    expect(
      await codigoDe(
        enTrx((trx) => registrarEje(trx, { ramal: "versionado", vertices: original.vertices, vigenteDesde: CAMBIO })),
      ),
    ).toBe("vigencia-superpuesta 409");
    expect(
      await codigoDe(enTrx((trx) => cambiarKmDeEstacion(trx, { estacion, km: 209, vigenteDesde: "2024-12-31" }))),
    ).toBe("vigencia-superpuesta 409");
    expect(
      await codigoDe(
        enTrx((trx) =>
          registrarPuntoFijo(trx, {
            ramal: "versionado",
            km: 200,
            ubicacion: { wgs84: { lon: -62, lat: -30 } },
            vigenteDesde: "2022-01-01",
          }),
        ),
      ),
    ).toBe("vigencia-superpuesta 409");
    expect(await codigoDe(enTrx((trx) => darDeBajaEje(trx, { ramal: "versionado", desde: CAMBIO })))).toBe(
      "vigencia-superpuesta 409",
    );
  });

  it("REQ-RED-033: dar de baja el eje, un punto fijo o una estación rige desde su fecha y no borra la historia", async () => {
    const { db } = entorno;
    const baja = "2026-01-01";
    await db.transaction().execute(async (trx) => {
      await darDeBajaEstacion(trx, { estacion, desde: baja });
      await darDeBajaPuntoFijo(trx, { ramal: "versionado", km: 210, desde: baja });
      await darDeBajaEje(trx, { ramal: "versionado", desde: "2026-03-01" });
    });

    const antesDeLaBaja = await tramoEntre(db, {
      ramal: "versionado",
      kmDesde: 201,
      kmHasta: 209,
      fecha: "2025-12-31",
    });
    expect(antesDeLaBaja.estaciones.map((e) => e.km)).toEqual([207.5]);
    const despuesDeLaBaja = await tramoEntre(db, {
      ramal: "versionado",
      kmDesde: 201,
      kmHasta: 209,
      fecha: "2026-02-01",
    });
    expect(despuesDeLaBaja.estaciones).toEqual([]);
    // Sin el punto fijo del km 210, el último intervalo calibrado termina en el 209 y el 209,5 se extrapola.
    const extrapolado = await coordenadasDe(db, { ramal: "versionado", km: 209.5, fecha: "2026-02-01" });
    expect(await distanciaM(db, extrapolado.wgs84, await posicionGeodesica(db, corrido, 9.5))).toBeLessThan(10);
    // Desde la baja del eje el ramal vuelve a estar sin georreferenciar.
    expect(await kmACoordenada(db, { ramal: "versionado", km: 204, fecha: DESPUES })).toMatchObject({ sinEje: true });
    expect(await kmACoordenada(db, { ramal: "versionado", km: 204, fecha: "2026-02-01" })).toMatchObject({
      sinEje: false,
    });
    expect(
      await codigoDe(db.transaction().execute((trx) => darDeBajaEstacion(trx, { estacion, desde: "2027-01-01" }))),
    ).toBe("no-encontrado 404");
  });
});
