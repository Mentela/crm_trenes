// `ConsultasDeRed.obrasDeArteCercanas` (ADR 0009 §2) contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: el puerto crece con las OdA a menos de una distancia dada (REQ-RED-017), con su tablero, su alcance y la
// calificación vigente en la fecha (REQ-RED-018). También la marca «fuera de la concesión» de una estación más allá de
// un límite (REQ-RED-007). El consumidor solo conoce la interfaz de `contratos.ts`.
import path from "node:path";
import type { Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarLimite } from "./aplicacion/limites.ts";
import { calificarObraDeArte, importarObrasDeArte, obrasDeArteALaFecha } from "./aplicacion/obrasDeArte.ts";
import { puntosALaFecha, registrarPunto } from "./aplicacion/puntos.ts";
import { crearConsultasDeRed } from "./consultas.ts";
import type { ConsultasDeRed } from "./contratos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const ACTOR = { actor: "usuario:vyo-1" };

let base: BaseDePrueba;
const consultas: ConsultasDeRed = crearConsultasDeRed();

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
    await darDeAltaRamal(trx, { id: "uc", linea: "urquiza", nombre: "UC" });
  });
  await registrarLimite(
    base.db,
    {
      ramal: "uc",
      km: 582.4,
      tipo: "fin-de-concesion",
      fuente: "PBCP Urquiza anexo 1, p. 22",
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );
  await importarObrasDeArte(
    base.db,
    {
      linea: "urquiza",
      archivo: "oda.csv",
      vigenteDesde: "2026-01-01",
      contenido: [
        "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
        "30;1;UC;570,000;Puente metálico;Abierto;;20,00;Acero;Misiones;B;B;B;MB;(prueba)",
        "30;2;UC;576,500;Alcantarilla;;;2,00;Hormigón;Misiones;B;B;B;B;(prueba)",
        "30;3;UC;590,000;Obra de arte;;45,00;;;Misiones;;;;;Puente con Paraguay (prueba)",
        "30;4;UC;600,000;Obra de arte;;10,00;;;Misiones;;;;;(prueba)",
      ].join("\n"),
    },
    ACTOR,
  );
  const [puente] = await obrasDeArteALaFecha(base.db, { fecha: "2026-01-01", ramal: "uc", kmDesde: 570, kmHasta: 570 });
  await calificarObraDeArte(
    base.db,
    {
      obraDeArteId: puente?.obraDeArteId as string,
      calificacion: "regular",
      fecha: "2026-04-01",
      inspector: "Ing. Paz",
    },
    ACTOR,
    relojFijo("2026-05-01T15:00:00Z"),
  );
});

afterAll(() => base?.cerrar());

describe("ConsultasDeRed.obrasDeArteCercanas", () => {
  it("REQ-RED-017: el puerto devuelve las OdA del ramal a menos de la distancia pedida, de la más cercana a la más lejana (a igual distancia, por km)", async () => {
    const cercanas = await consultas.obrasDeArteCercanas?.(base.db, {
      ramal: "uc",
      km: 580,
      fecha: "2026-02-01",
      distanciaKm: 10,
    });
    expect(cercanas).toEqual([
      {
        obraDeArteId: expect.stringMatching(/^\d+$/),
        linea: "urquiza",
        ramal: "uc",
        km: 576.5,
        distanciaKm: 3.5,
        tipo: "alcantarilla",
        tablero: null,
        alcance: "concesion",
        calificacion: { calificacion: "bueno", valorOriginal: "B", fecha: "2026-01-01", origen: "inventario-inicial" },
      },
      {
        obraDeArteId: expect.stringMatching(/^\d+$/),
        linea: "urquiza",
        ramal: "uc",
        km: 570,
        distanciaKm: 10,
        tipo: "puente-metalico",
        tablero: "abierto",
        alcance: "concesion",
        calificacion: { calificacion: "bueno", valorOriginal: "MB", fecha: "2026-01-01", origen: "inventario-inicial" },
      },
      {
        obraDeArteId: expect.stringMatching(/^\d+$/),
        linea: "urquiza",
        ramal: "uc",
        km: 590,
        distanciaKm: 10,
        tipo: { sinDato: true, texto: "Obra de arte" },
        tablero: { sinDato: true, texto: "" },
        alcance: "fuera-de-la-concesion",
        calificacion: null,
      },
    ]);
    expect(Object.isFrozen(cercanas?.[0])).toBe(true);
  });

  it("REQ-RED-018: el puerto trae la calificación vigente en la fecha consultada", async () => {
    const enLaFecha = async (fecha: string) =>
      (await consultas.obrasDeArteCercanas?.(base.db, { ramal: "uc", km: 570, fecha, distanciaKm: 0 }))?.[0]
        ?.calificacion;
    expect(await enLaFecha("2026-03-31")).toMatchObject({ calificacion: "bueno", origen: "inventario-inicial" });
    // La inspección del 1 de abril rige desde el día siguiente (la última anterior a ese día).
    expect(await enLaFecha("2026-04-01")).toMatchObject({ calificacion: "bueno", origen: "inventario-inicial" });
    expect(await enLaFecha("2026-04-02")).toMatchObject({ calificacion: "regular", origen: "inspeccion" });
  });

  it("REQ-RED-017: el consumidor lee dentro de su propia transacción; una fecha, un km o una distancia inválidos se rechazan", async () => {
    const enTransaccion = await base.db.transaction().execute(async (trx) =>
      // Un consumidor con sus propias tablas: el puerto lee dentro de su transacción.
      consultas.obrasDeArteCercanas?.(trx as unknown as Kysely<{ "consumidor.sucesos": { id: string } }>, {
        ramal: "uc",
        km: 600,
        fecha: "2026-02-01",
        distanciaKm: 0,
      }),
    );
    expect(enTransaccion?.map((o) => o.km)).toEqual([600]);
    const pedir = (consulta: Record<string, unknown>) =>
      errorDe(
        consultas.obrasDeArteCercanas?.(base.db, {
          ramal: "uc",
          km: 570,
          fecha: "2026-02-01",
          distanciaKm: 1,
          ...consulta,
        } as never) as Promise<unknown>,
      );
    expect((await pedir({ fecha: "ayer" })).codigo).toBe("ubicacion-invalida");
    expect((await pedir({ km: "x" })).codigo).toBe("km-invalido");
    expect((await pedir({ distanciaKm: -1 })).codigo).toBe("ubicacion-invalida");
    // Antes de la carga del inventario no hay OdA.
    expect(
      await consultas.obrasDeArteCercanas?.(base.db, { ramal: "uc", km: 570, fecha: "2025-12-31", distanciaKm: 50 }),
    ).toEqual([]);
  });
});

describe("estaciones más allá de un límite", () => {
  it("REQ-RED-007: una estación más allá de un límite de la concesión sale marcada «fuera de la concesión»", async () => {
    for (const [nombre, km] of [
      ["Garupá (prueba)", 582.4],
      ["Posadas (prueba)", 598.199],
    ] as const) {
      await registrarPunto(
        base.db,
        {
          ramal: "uc",
          tipo: "estacion",
          nombre,
          km,
          fuente: "PBCP Urquiza anexo 1, p. 28",
          vigenteDesde: "2026-01-01",
        },
        ACTOR,
      );
    }
    const puntos = await puntosALaFecha(base.db, { fecha: "2026-02-01", ramal: "uc" });
    expect(puntos.map((p) => [p.nombre, p.alcance])).toEqual([
      ["Garupá (prueba)", "concesion"],
      ["Posadas (prueba)", "fuera-de-la-concesion"],
    ]);
  });
});
