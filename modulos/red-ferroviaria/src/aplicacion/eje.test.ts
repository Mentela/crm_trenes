// Eje georreferenciado, capa de la concesión y calibración contra las estaciones del anexo 2 (REQ-RED-024; técnico
// 25.2.14.2; PBCG 2.1.1.85 a 2.1.1.87; circular 5, C62), contra una base efímera real (ADR 0006) migrada con todo el
// monorepo. El eje de prueba baja por el meridiano 58° O (faja 6 de POSGAR 07) de 31° S a 31,9° S, del km 200 al 300.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal, kmACoordenada, registrarPuntoFijo } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importarCoordenadasDelAnexo2 } from "./anexo2.ts";
import { calibracionContraEstaciones, capaDeLaConcesion, registrarEjeDeRamal } from "./eje.ts";
import { registrarPunto } from "./puntos.ts";
import { cambiarSituacion } from "./situacion.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
const RELOJ = relojFijo("2026-01-01T15:00:00Z");
const FUENTE = "PBCP Urquiza anexo 1, p. 27";

/** Vértices cada 0,05° de latitud sobre el meridiano 58° O, de 31° S a 31,9° S. */
const VERTICES: [number, number][] = Array.from({ length: 19 }, (_, i) => [-58, -(31 + i * 0.05)]);

let base: BaseDePrueba;
const tramos: Record<string, string> = {};
const estaciones: Record<string, string> = {};

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const tramo = async (clave: string, ramal: string, kmDesde: number, kmHasta: number, fila: number, desde: string) => {
  tramos[clave] = (
    await registrarTramo(
      base.db,
      {
        ramal,
        kmDesde,
        kmHasta,
        origen: { tipo: "anexo-i", linea: ramal.startsWith("b-") ? "belgrano" : "urquiza", pagina: 22, fila },
        vigenteDesde: desde,
      },
      ACTOR,
    )
  ).tramoId;
};

const estacion = async (nombre: string, ramal: string, km: number) => {
  estaciones[nombre] = (
    await registrarPunto(
      base.db,
      { tipo: "estacion", nombre, ramal, km, fuente: FUENTE, vigenteDesde: "2026-01-01" },
      ACTOR,
    )
  ).estacionId;
};

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "u-troncal", linea: "urquiza", nombre: "Troncal" });
    await darDeAltaRamal(trx, { id: "u-concordia", linea: "urquiza", nombre: "Concordia" });
    await darDeAltaRamal(trx, { id: "b-c", linea: "belgrano", nombre: "C" });
  });
  await tramo("troncal", "u-troncal", 200, 300, 1, "2026-01-01");
  // Afectado después: a marzo todavía no es de la concesión.
  await tramo("prolongacion", "u-troncal", 300, 320, 2, "2026-06-01");
  await tramo("concordia", "u-concordia", 0, 50, 3, "2026-01-01");
  await tramo("belgrano", "b-c", 0, 10, 1, "2026-01-01");
  await cambiarSituacion(
    base.db,
    {
      tramoId: tramos.concordia as string,
      situacion: "sin-circulacion",
      causa: "Anexo III: sin circulación",
      acto: "Acta de toma de posesión",
      actoFecha: "2026-01-01",
    },
    ACTOR,
    RELOJ,
  );

  await estacion("Villa Media", "u-troncal", 250);
  await estacion("Paso Corrido", "u-troncal", 220);
  await estacion("Sin Anexo", "u-troncal", 280);
  await estacion("Ramal Sin Eje", "u-concordia", 10);
  await importarCoordenadasDelAnexo2(
    base.db,
    {
      linea: "urquiza",
      archivo: "prueba-anexo2.csv",
      contenido: [
        "pagina;fila;nombre;ramal;latitud;longitud",
        // Km 250 cae a mitad del eje: 31,45° S sobre el meridiano 58° O.
        `55;1;VILLA MEDIA;U Troncal;31°27'00" S;58°00'00" O`,
        // Km 220 cae en 31,18° S; el anexo lo imprime 36" (unos 950 m) al oeste.
        `55;2;PASO CORRIDO;U Troncal;31°10'48" S;58°00'36" O`,
        `55;3;RAMAL SIN EJE;U Concordia;31°23'30" S;58°01'12" O`,
      ].join("\n"),
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );
  await registrarEjeDeRamal(
    base.db,
    {
      ramal: "u-troncal",
      vertices: VERTICES,
      kmInicial: 200,
      kmFinal: 300,
      vigenteDesde: "2026-01-01",
      fundamento: "Relevamiento GPS del eje de la troncal",
    },
    ACTOR,
    RELOJ,
  );
});

afterAll(() => base?.cerrar());

describe("registrarEjeDeRamal", () => {
  it("REQ-RED-024: el eje del ramal se registra con plataforma/red en la transacción del caso de uso, con su cambio, auditado y publicado", async () => {
    const { rows } = await sql<{ ejes: number; cambios: number; eventos: number; auditorias: number }>`
      select (select count(*)::int from red.ejes where ramal = 'u-troncal' and vigente_hasta is null) as ejes,
             (select count(*)::int from red_ferroviaria.cambios where recurso = 'eje/u-troncal' and tipo = 'eje') as cambios,
             (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.eje-registrado'
                and datos->>'ramal' = 'u-troncal') as eventos,
             (select count(*)::int from auditoria.registro where recurso = 'red-ferroviaria.eje/u-troncal') as auditorias`.execute(
      base.db,
    );
    expect(rows[0]).toEqual({ ejes: 1, cambios: 1, eventos: 1, auditorias: 1 });
    // Los extremos quedan como puntos fijos: el km se pasa a coordenadas desde ya.
    const ubicacion = await kmACoordenada(base.db, { ramal: "u-troncal", km: 250, fecha: "2026-03-01" });
    expect(ubicacion.sinEje).toBe(false);
    if (ubicacion.sinEje) return;
    expect(ubicacion.wgs84.lon).toBeCloseTo(-58, 4);
    expect(ubicacion.wgs84.lat).toBeCloseTo(-31.45, 3);
  });

  it("REQ-RED-024: devuelve el eje registrado con la línea, los km de los extremos y el cambio", async () => {
    await base.db.transaction().execute(async (trx) => {
      await darDeAltaRamal(trx, { id: "u-nuevo", linea: "urquiza", nombre: "Nuevo" });
    });
    const registrado = await registrarEjeDeRamal(
      base.db,
      {
        ramal: "u-nuevo",
        vertices: [
          [-58.5, -30],
          [-58.5, -30.1],
        ],
        kmInicial: "12,500",
        kmFinal: 1,
        acto: "Nota GG 3/2026",
        actoFecha: "2026-01-01",
      },
      ACTOR,
      RELOJ,
    );
    expect(registrado).toEqual({
      ejeId: expect.stringMatching(/^\d+$/),
      linea: "urquiza",
      ramal: "u-nuevo",
      kmInicial: 12.5,
      kmFinal: 1,
      vigenteDesde: "2026-01-01",
      cambio: {
        vigenteDesde: "2026-01-01",
        acto: "Nota GG 3/2026",
        actoFecha: "2026-01-01",
        fundamento: null,
        autor: "usuario:vyo-1",
        retroactivo: false,
      },
    });
  });

  it("REQ-RED-024: rechaza un eje inválido, un cambio sin acto ni fundamento y un ramal que no está en la red, sin escribir nada", async () => {
    const valido = {
      ramal: "u-fantasma",
      vertices: VERTICES,
      kmInicial: 0,
      kmFinal: 10,
      vigenteDesde: "2026-01-01",
      fundamento: "Relevamiento",
    };
    expect((await errorDe(registrarEjeDeRamal(base.db, { ...valido, vertices: [] }, ACTOR, RELOJ))).codigo).toBe(
      "eje-invalido",
    );
    expect((await errorDe(registrarEjeDeRamal(base.db, { ...valido, fundamento: null }, ACTOR, RELOJ))).codigo).toBe(
      "cambio-invalido",
    );
    const noEsta = await errorDe(registrarEjeDeRamal(base.db, valido, ACTOR, RELOJ));
    expect(noEsta.estado).toBe(404);
    const { rows } = await sql<{ cambios: number }>`
      select count(*)::int as cambios from red_ferroviaria.cambios where recurso = 'eje/u-fantasma'`.execute(base.db);
    expect(rows[0]?.cambios).toBe(0);
  });
});

describe("capaDeLaConcesion", () => {
  it("REQ-RED-024: cada tramo en operación con eje sale con su geometría; la capa lleva solo los tramos del alcance vigente a la fecha", async () => {
    const capa = await capaDeLaConcesion(base.db, { fecha: "2026-03-01", linea: "urquiza" });
    expect(capa.type).toBe("FeatureCollection");
    expect(capa.sistema).toEqual({ nombre: "wgs84", epsg: 4326 });
    expect(capa.features.map((f) => f.properties.tramoId)).toEqual([tramos.troncal]);
    const [troncal] = capa.features;
    expect(troncal?.properties).toMatchObject({
      linea: "urquiza",
      ramal: "u-troncal",
      kmDesde: 200,
      kmHasta: 300,
      operativo: true,
    });
    expect(troncal?.geometry.type).toBe("LineString");
    const coordenadas = troncal?.geometry.coordinates ?? [];
    expect(coordenadas[0]?.[0]).toBeCloseTo(-58, 6);
    expect(coordenadas[0]?.[1]).toBeCloseTo(-31, 6);
    expect(coordenadas.at(-1)?.[1]).toBeCloseTo(-31.9, 6);
    expect(troncal?.properties.longitudM).toBeGreaterThan(99_000);
    expect(troncal?.properties.longitudM).toBeLessThan(101_000);
    // El tramo sin eje queda listado para georreferenciar, con su situación; el de la otra línea y el que todavía no
    // rige no están.
    expect(capa.sinGeometria).toEqual([
      {
        tramoId: tramos.concordia,
        linea: "urquiza",
        ramal: "u-concordia",
        kmDesde: 0,
        kmHasta: 50,
        operativo: false,
        motivo: "sin-eje",
      },
    ]);
  });

  it("REQ-RED-024: un tramo del alcance que se sale del eje queda listado como fuera del eje", async () => {
    const capa = await capaDeLaConcesion(base.db, { fecha: "2026-07-01" });
    expect(capa.features.map((f) => f.properties.tramoId)).toEqual([tramos.troncal]);
    expect(capa.sinGeometria.map((t) => [t.ramal, t.motivo])).toEqual([
      ["b-c", "sin-eje"],
      ["u-concordia", "sin-eje"],
      ["u-troncal", "km-fuera-del-eje"],
    ]);
  });

  it("REQ-RED-024: la capa se puede pedir en POSGAR 07, en la faja que corresponde (faja 6 en el meridiano 58° O)", async () => {
    const capa = await capaDeLaConcesion(base.db, { fecha: "2026-03-01", linea: "urquiza", sistema: "posgar07" });
    expect(capa.sistema).toEqual({ nombre: "posgar07", epsg: 5348, faja: 6 });
    const [x, y] = capa.features[0]?.geometry.coordinates[0] ?? [];
    // Faja 6: meridiano central 57° O, falso este 6.500.000 m; 58° O queda unos 95 km al oeste.
    expect(x).toBeGreaterThan(6_400_000);
    expect(x).toBeLessThan(6_410_000);
    expect(y).toBeGreaterThan(6_500_000);
    // Con la faja pedida, toda la capa sale en esa faja.
    const enFaja5 = await capaDeLaConcesion(base.db, {
      fecha: "2026-03-01",
      linea: "urquiza",
      sistema: "posgar07",
      faja: 5,
    });
    expect(enFaja5.sistema).toEqual({ nombre: "posgar07", epsg: 5347, faja: 5 });
    expect(enFaja5.features[0]?.geometry.coordinates[0]?.[0]).toBeGreaterThan(5_600_000);
  });

  it("REQ-RED-024: rechaza una fecha, un sistema o una faja inválidos", async () => {
    expect((await errorDe(capaDeLaConcesion(base.db, { fecha: "1/3/2026" }))).estado).toBe(400);
    expect((await errorDe(capaDeLaConcesion(base.db, { fecha: "2026-03-01", sistema: "utm" as "wgs84" }))).estado).toBe(
      400,
    );
    expect(
      (await errorDe(capaDeLaConcesion(base.db, { fecha: "2026-03-01", sistema: "posgar07", faja: 9 as 1 }))).estado,
    ).toBe(400);
  });
});

describe("calibracionContraEstaciones", () => {
  it("REQ-RED-024: para cada estación con coordenadas del anexo 2 se calcula la distancia a la posición de su km sobre el eje, y las que superan el umbral salen para calibrar", async () => {
    const control = await calibracionContraEstaciones(base.db, { fecha: "2026-03-01", umbralM: 50 });
    expect(control.umbralM).toBe(50);
    expect(control.estaciones.map((e) => e.nombre)).toEqual(["Paso Corrido", "Villa Media"]);
    const media = control.estaciones.find((e) => e.nombre === "Villa Media");
    const corrida = control.estaciones.find((e) => e.nombre === "Paso Corrido");
    expect(media?.distanciaM).toBeLessThan(20);
    expect(corrida?.distanciaM).toBeGreaterThan(900);
    expect(corrida?.distanciaM).toBeLessThan(1000);
    expect(control.paraCalibrar.map((e) => e.estacionId)).toEqual([estaciones["Paso Corrido"]]);
    // La estación de un ramal sin eje no se puede medir: queda aparte, con el motivo.
    expect(control.sinPosicionSobreElEje).toEqual([
      {
        estacionId: estaciones["Ramal Sin Eje"],
        nombre: "Ramal Sin Eje",
        linea: "urquiza",
        ramal: "u-concordia",
        km: 10,
        motivo: "sin-eje",
      },
    ]);
    // Con un umbral mayor ninguna queda para calibrar.
    expect((await calibracionContraEstaciones(base.db, { fecha: "2026-03-01", umbralM: 1000 })).paraCalibrar).toEqual(
      [],
    );
  });

  it("REQ-RED-024: cada posición sale en WGS 84 y en POSGAR 07 con su faja", async () => {
    const control = await calibracionContraEstaciones(base.db, {
      fecha: "2026-03-01",
      umbralM: 50,
      ramal: "u-troncal",
    });
    const corrida = control.paraCalibrar[0];
    expect(corrida).toMatchObject({ linea: "urquiza", ramal: "u-troncal", km: 220 });
    expect(corrida?.anexo2.wgs84).toEqual({ lon: -58.01, lat: -31.18 });
    expect(corrida?.anexo2.posgar07).toMatchObject({ faja: 6, epsg: 5348 });
    expect(corrida?.sobreElEje.wgs84.lon).toBeCloseTo(-58, 4);
    expect(corrida?.sobreElEje.wgs84.lat).toBeCloseTo(-31.18, 3);
    expect(corrida?.sobreElEje.posgar07).toMatchObject({ faja: 6, epsg: 5348 });
    // La diferencia en POSGAR 07 es casi toda al este: 36" de longitud.
    const dx = (corrida?.sobreElEje.posgar07.x ?? 0) - (corrida?.anexo2.posgar07.x ?? 0);
    expect(dx).toBeGreaterThan(900);
    expect(dx).toBeLessThan(1000);
  });

  it("REQ-RED-024: rechaza un umbral o una fecha inválidos", async () => {
    expect((await errorDe(calibracionContraEstaciones(base.db, { fecha: "2026-03-01", umbralM: 0 }))).codigo).toBe(
      "umbral-invalido",
    );
    expect((await errorDe(calibracionContraEstaciones(base.db, { fecha: "ayer", umbralM: 50 }))).estado).toBe(400);
  });
});

// Al final: suma un ramal con la calibración rota que los casos de arriba no esperan.
describe("calibración rota", () => {
  it("REQ-RED-024: un tramo y una estación sobre un eje con puntos fijos que no avanzan en el mismo sentido salen como sin calibrar, sin cortar la consulta", async () => {
    await base.db.transaction().execute(async (trx) => {
      await darDeAltaRamal(trx, { id: "u-torcido", linea: "urquiza", nombre: "Torcido" });
    });
    await registrarEjeDeRamal(
      base.db,
      {
        ramal: "u-torcido",
        vertices: [
          [-59, -30],
          [-59, -30.5],
        ],
        kmInicial: 0,
        kmFinal: 50,
        vigenteDesde: "2026-01-01",
        fundamento: "Relevamiento GPS",
      },
      ACTOR,
      RELOJ,
    );
    // Un punto fijo mal cargado: el km 60 a mitad del eje, entre el 0 y el 50.
    await base.db.transaction().execute(async (trx) => {
      await registrarPuntoFijo(trx, {
        ramal: "u-torcido",
        km: 60,
        ubicacion: { wgs84: { lon: -59, lat: -30.25 } },
        vigenteDesde: "2026-01-01",
      });
    });
    await tramo("torcido", "u-torcido", 0, 50, 4, "2026-01-01");
    await estacion("Torcida", "u-torcido", 10);
    await importarCoordenadasDelAnexo2(
      base.db,
      {
        linea: "urquiza",
        archivo: "prueba-anexo2-torcido.csv",
        contenido: ["pagina;fila;nombre;ramal;latitud;longitud", `56;1;TORCIDA;U Torcido;30°06'00" S;59°00'00" O`].join(
          "\n",
        ),
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    );

    const capa = await capaDeLaConcesion(base.db, { fecha: "2026-03-01", linea: "urquiza" });
    expect(capa.features.map((f) => f.properties.ramal)).toEqual(["u-troncal"]);
    expect(capa.sinGeometria.find((t) => t.ramal === "u-torcido")?.motivo).toBe("sin-calibrar");
    const control = await calibracionContraEstaciones(base.db, { fecha: "2026-03-01", umbralM: 50 });
    expect(control.estaciones.map((e) => e.nombre)).toEqual(["Paso Corrido", "Villa Media"]);
    expect(control.sinPosicionSobreElEje.find((e) => e.ramal === "u-torcido")?.motivo).toBe("sin-calibrar");
  });
});
