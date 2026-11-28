// `ConsultasDeRed.estacionesCercanas` (ADR 0009 §2) contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: el puerto crece con las estaciones a menos de una distancia dada (REQ-RED-012). El consumidor solo conoce la
// interfaz de `contratos.ts` y lee dentro de su propia transacción.
import path from "node:path";
import type { Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal, darDeBajaEstacion, registrarEstacion } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importarCoordenadasDelAnexo2 } from "./aplicacion/anexo2.ts";
import { registrarPunto } from "./aplicacion/puntos.ts";
import { crearConsultasDeRed } from "./consultas.ts";
import type { ConsultasDeRed } from "./contratos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const ACTOR = { actor: "usuario:vyo-1" };
const FUENTE = "PBCP Urquiza anexo 1, p. 27";

let base: BaseDePrueba;
const consultas: ConsultasDeRed = crearConsultasDeRed();
const ids: Record<string, string> = {};

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "u-troncal", linea: "urquiza", nombre: "Troncal" });
    await darDeAltaRamal(trx, { id: "u-concordia", linea: "urquiza", nombre: "Concordia" });
  });
  const alta = async (tipo: "estacion" | "apeadero" | "puerto", nombre: string, km: number, ramal = "u-troncal") => {
    ids[nombre] = (
      await registrarPunto(base.db, { tipo, nombre, ramal, km, fuente: FUENTE, vigenteDesde: "2026-01-01" }, ACTOR)
    ).estacionId;
  };
  await alta("estacion", "Concordia", 237.5);
  await alta("apeadero", "Yuquerí", 241.2);
  await alta("estacion", "Ayuí", 250);
  await alta("estacion", "Benito Legerén", 239, "u-concordia");
  await registrarPunto(
    base.db,
    {
      tipo: "patio",
      nombre: "Patio Concordia",
      ramal: "u-troncal",
      km: 236.9,
      limitesDePatio: { kmInicio: 236.5, kmFin: 237.4 },
      fuente: FUENTE,
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );
  // Una estación de plataforma/red sin atributos en el módulo, dada de baja a mitad de año.
  await base.db.transaction().execute(async (trx) => {
    const { id } = await registrarEstacion(trx, {
      ramal: "u-troncal",
      nombre: "Parada km 236",
      km: 236,
      vigenteDesde: "2026-01-01",
    });
    ids["Parada km 236"] = id;
    await darDeBajaEstacion(trx, { estacion: id, desde: "2026-07-01" });
  });
  await importarCoordenadasDelAnexo2(
    base.db,
    {
      linea: "urquiza",
      archivo: "prueba-anexo2.csv",
      contenido: ["pagina;fila;nombre;ramal;latitud;longitud", `55;1;CONCORDIA;U Troncal;31°23'30" S;58°01'12" O`].join(
        "\n",
      ),
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );
});

afterAll(() => base?.cerrar());

describe("ConsultasDeRed.estacionesCercanas", () => {
  it("REQ-RED-012: el puerto devuelve las estaciones del ramal a menos de la distancia dada, de la más cercana a la más lejana", async () => {
    const cercanas = await base.db.transaction().execute(
      (trx) =>
        // Un consumidor con sus propias tablas: el puerto lee dentro de su transacción.
        consultas.estacionesCercanas?.(trx as unknown as Kysely<{ "consumidor.sucesos": { id: string } }>, {
          ramal: "u-troncal",
          km: 238,
          fecha: "2026-03-01",
          distanciaKm: 3.2,
        }) ?? Promise.reject(new Error("falta estacionesCercanas")),
    );
    expect(cercanas).toEqual([
      {
        estacionId: ids.Concordia,
        nombre: "Concordia",
        ramal: "u-troncal",
        km: 237.5,
        distanciaKm: 0.5,
        tipo: "estacion",
        coordenadas: { latitud: -31.391667, longitud: -58.02 },
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
      },
      expect.objectContaining({ nombre: "Patio Concordia", tipo: "patio", distanciaKm: 1.1, coordenadas: null }),
      expect.objectContaining({ nombre: "Parada km 236", tipo: null, distanciaKm: 2, vigenteHasta: "2026-07-01" }),
      expect.objectContaining({ nombre: "Yuquerí", tipo: "apeadero", distanciaKm: 3.2 }),
    ]);
    expect(Object.isFrozen(cercanas)).toBe(true);
    expect(Object.isFrozen(cercanas[0])).toBe(true);
  });

  it("REQ-RED-012: mira la red a la fecha: una estación dada de baja ya no está cerca", async () => {
    const cercanas = await consultas.estacionesCercanas?.(base.db, {
      ramal: "u-troncal",
      km: 238,
      fecha: "2026-07-01",
      distanciaKm: 3.2,
    });
    expect(cercanas?.map((e) => e.nombre)).toEqual(["Concordia", "Patio Concordia", "Yuquerí"]);
    expect(
      await consultas.estacionesCercanas?.(base.db, {
        ramal: "u-troncal",
        km: 238,
        fecha: "2025-12-31",
        distanciaKm: 50,
      }),
    ).toEqual([]);
  });

  it("rechaza una fecha, un km o una distancia inválidos", async () => {
    const pedir = (cambios: Record<string, unknown>) =>
      consultas.estacionesCercanas?.(base.db, {
        ramal: "u-troncal",
        km: 238,
        fecha: "2026-03-01",
        distanciaKm: 1,
        ...cambios,
      }) as Promise<unknown>;
    expect((await errorDe(pedir({ fecha: "ayer" }))).codigo).toBe("ubicacion-invalida");
    expect((await errorDe(pedir({ km: Number.NaN }))).codigo).toBe("km-invalido");
    expect((await errorDe(pedir({ distanciaKm: -1 }))).codigo).toBe("ubicacion-invalida");
    expect((await errorDe(pedir({ distanciaKm: 5000 }))).codigo).toBe("ubicacion-invalida");
  });
});
