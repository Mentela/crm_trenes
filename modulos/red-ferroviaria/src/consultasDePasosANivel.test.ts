// `ConsultasDeRed.pasosANivelCercanos` (ADR 0009 §2) contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: el puerto crece con los PaN a menos de una distancia dada (REQ-RED-013), que SUC usa para la recurrencia.
// El consumidor solo conoce la interfaz de `contratos.ts` y lee dentro de su propia transacción.
import path from "node:path";
import type { Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cambiarAtributosDePasoANivel, importarPasosANivel, pasosANivelALaFecha } from "./aplicacion/pasosANivel.ts";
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
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaRamal(trx, { id: "sb", linea: "san-martin", nombre: "SB" });
    await darDeAltaRamal(trx, { id: "sm45", linea: "san-martin", nombre: "SM45" });
  });
  await importarPasosANivel(
    base.db,
    {
      linea: "san-martin",
      archivo: "prueba.csv",
      contenido: [
        "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
        "36;1;SB;128,500;Público;;Vehicular;Público;Señalización pasiva;;;",
        "36;2;SB;133,000;Circunvalación;;Vehicular;Público;Fonoluminosa;Sí;;",
        "36;3;SB;140,250;Ruta Provincial 46;;Vehicular;Público;Barrera manual;No;;",
        "36;4;SM45;130,000;Otro ramal;;;;;;;",
      ].join("\n"),
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
    relojFijo("2026-01-01T15:00:00Z"),
  );
  const [circunvalacion] = await pasosANivelALaFecha(base.db, {
    fecha: "2026-01-01",
    ramal: "sb",
    kmDesde: 133,
    kmHasta: 133,
  });
  await cambiarAtributosDePasoANivel(
    base.db,
    {
      pasoANivelId: circunvalacion?.pasoANivelId ?? "",
      proteccion: "barrera-automatica",
      fundamento: "Obra LSM 1",
      vigenteDesde: "2026-05-01",
    },
    ACTOR,
    relojFijo("2026-05-01T15:00:00Z"),
  );
});

afterAll(() => base?.cerrar());

describe("ConsultasDeRed.pasosANivelCercanos", () => {
  it("REQ-RED-013: el puerto devuelve los PaN del ramal a menos de la distancia dada, del más cercano al más lejano, con la protección de la fecha", async () => {
    const cercanos = await base.db.transaction().execute(
      (trx) =>
        // Un consumidor con sus propias tablas: el puerto lee dentro de su transacción.
        consultas.pasosANivelCercanos?.(trx as unknown as Kysely<{ "consumidor.sucesos": { id: string } }>, {
          ramal: "sb",
          km: 132,
          fecha: "2026-03-01",
          distanciaKm: 3.5,
        }) ?? Promise.reject(new Error("falta pasosANivelCercanos")),
    );
    expect(cercanos).toEqual([
      {
        pasoANivelId: expect.stringMatching(/^\d+$/),
        linea: "san-martin",
        ramal: "sb",
        km: 133,
        distanciaKm: 1,
        denominacion: "Circunvalación",
        tipo: "vehicular",
        caracter: "publico",
        proteccion: "fonoluminosa",
        zonaUrbana: true,
      },
      expect.objectContaining({ km: 128.5, distanciaKm: 3.5, proteccion: "senalizacion-pasiva" }),
    ]);
    expect(Object.isFrozen(cercanos)).toBe(true);
    expect(Object.isFrozen(cercanos[0])).toBe(true);
  });

  it("REQ-RED-013: mira los atributos a la fecha: después del cambio, la protección nueva", async () => {
    const cercanos = await consultas.pasosANivelCercanos?.(base.db, {
      ramal: "sb",
      km: 132,
      fecha: "2026-05-01",
      distanciaKm: 1,
    });
    expect(cercanos?.map((p) => p.proteccion)).toEqual(["barrera-automatica"]);
    expect(
      await consultas.pasosANivelCercanos?.(base.db, { ramal: "sb", km: 132, fecha: "2025-12-31", distanciaKm: 50 }),
    ).toEqual([]);
  });

  it("rechaza una fecha, un km o una distancia inválidos", async () => {
    const pedir = (cambios: Record<string, unknown>) =>
      consultas.pasosANivelCercanos?.(base.db, {
        ramal: "sb",
        km: 132,
        fecha: "2026-03-01",
        distanciaKm: 1,
        ...cambios,
      }) as Promise<unknown>;
    expect((await errorDe(pedir({ fecha: "ayer" }))).codigo).toBe("ubicacion-invalida");
    expect((await errorDe(pedir({ km: Number.NaN }))).codigo).toBe("km-invalido");
    expect((await errorDe(pedir({ distanciaKm: 5000 }))).codigo).toBe("ubicacion-invalida");
  });
});
