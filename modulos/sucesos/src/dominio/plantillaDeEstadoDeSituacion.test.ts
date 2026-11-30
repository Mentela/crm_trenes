import { type Bloque, generarInforme, leerMetadatos } from "@crm/informes";
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { estadoDeSituacionV1, PLANTILLA_DE_ESTADO_DE_SITUACION } from "./plantillaDeEstadoDeSituacion.ts";
import { type DatosDelEstadoDeSituacion, estadoDeSituacion } from "./tablero.ts";

const ar = (local: string) => new Date(`${local}-03:00`);
// Martes 17 de noviembre de 2026, 06:00 en Buenos Aires.
const corte = ar("2026-11-17T06:00:00");

const datos: DatosDelEstadoDeSituacion = estadoDeSituacion({
  empresa: "concesionaria",
  linea: "belgrano",
  corte,
  sucesos: [
    {
      numero: "BEL-2026-0007",
      horaSuceso: ar("2026-11-16T09:00:00"),
      ramal: "c3",
      km: 138.42,
      clase: "accidente",
      categoria: "descarrilamiento",
      subtipo: "falla_tecnica",
      gravedad: "accidente_leve",
      relojes: [
        {
          clave: "restitucion",
          tipo: "restitucion",
          inicio: ar("2026-11-16T09:10:00"),
          vence: ar("2026-11-17T09:10:00"),
          cumplidoEn: null,
          descartadoEn: null,
        },
        {
          clave: "expediente",
          tipo: "expediente",
          inicio: ar("2026-11-16T09:00:00"),
          vence: ar("2026-11-23T23:59:59.999"),
          cumplidoEn: null,
          descartadoEn: null,
        },
      ],
    },
    {
      numero: "BEL-2026-0003",
      horaSuceso: ar("2026-11-12T22:30:00"),
      ramal: "c14",
      km: 12,
      clase: "incidente",
      categoria: "incidencia",
      subtipo: null,
      gravedad: "incidente",
      relojes: [
        {
          clave: "expediente",
          tipo: "expediente",
          inicio: ar("2026-11-12T22:30:00"),
          vence: ar("2026-11-19T23:59:59.999"),
          cumplidoEn: ar("2026-11-16T11:00:00"),
          descartadoEn: null,
        },
      ],
    },
  ],
});

/**
 * Huella del PDF de estos datos con la versión 1 y ese corte. Si este test falla, cambió el PDF que produce la
 * versión 1 y los informes ya emitidos dejarían de poder reproducirse: el cambio va en una versión nueva de la
 * plantilla, nunca editando esta huella (REQ-PLA-009).
 */
const HUELLA_V1 = "330111c418995c5c6f1b93913d1c1ffdc791c540e844d09d08617588af728ee0";

const tablas = (bloques: Bloque[]) =>
  bloques.filter((b): b is Extract<Bloque, { tipo: "tabla" }> => b.tipo === "tabla");

describe("plantilla del estado de situación v1", () => {
  it("REQ-SUC-034: el estado de situación se reproduce byte a byte con el mismo corte (huella fija de la versión 1)", async () => {
    const primero = await generarInforme(estadoDeSituacionV1, { datos, corte });
    const segundo = await generarInforme(estadoDeSituacionV1, { datos: structuredClone(datos), corte });

    expect(segundo.huella).toBe(primero.huella);
    expect(primero.huella).toBe(HUELLA_V1);
    expect(await leerMetadatos(primero.pdf)).toMatchObject({
      plantilla: PLANTILLA_DE_ESTADO_DE_SITUACION,
      version: 1,
      corte,
    });
  });

  it("REQ-SUC-034: encabeza con la línea, la fecha de corte en hora argentina y la norma", () => {
    const documento = estadoDeSituacionV1.componer(datos, { corte });

    expect(documento.titulo).toBe("Estado de situación de los sucesos");
    expect(documento.subtitulos).toEqual(["Línea Belgrano · Seguridad Operacional"]);
    expect(documento.referencias).toEqual(["Corte: 17/11/2026 06:00 (hora argentina)", "SO-PE-001 V.7; SO-001 IV.4.8"]);
  });

  it("REQ-SUC-034: lista los sucesos por el vencimiento más próximo y cada reloj con su estado", () => {
    const { bloques } = estadoDeSituacionV1.componer(datos, { corte });

    expect(bloques.filter((b) => b.tipo === "seccion").map((b) => b.titulo)).toEqual([
      "Resumen",
      "Sucesos abiertos",
      "Relojes",
    ]);
    const [sucesos, relojes] = tablas(bloques);
    expect(sucesos?.filas.map((f) => f[0])).toEqual(["BEL-2026-0007", "BEL-2026-0003"]);
    expect(sucesos?.filas[0]).toEqual([
      "BEL-2026-0007",
      "16/11/2026 09:00",
      "Ramal C3, km 138,420",
      "Descarrilamientos · Por falla técnica\nAccidente leve o importante",
      "17/11/2026 09:10",
    ]);
    expect(sucesos?.filas[1]?.[4]).toBe("—");
    expect(relojes?.filas).toEqual([
      ["BEL-2026-0007", "Iniciar la restitución", "17/11/2026 09:10", "Por vencer", "—"],
      ["BEL-2026-0007", "Presentar el expediente", "23/11/2026 23:59", "En curso", "—"],
      ["BEL-2026-0003", "Presentar el expediente", "19/11/2026 23:59", "Cumplido", "16/11/2026 11:00"],
    ]);
    expect(bloques).toContainEqual({
      tipo: "parrafo",
      texto: "2 sucesos abiertos. Relojes: 1 en curso, 1 por vencer, 0 vencidos, 1 cumplido y 0 cumplidos tarde.",
    });
  });

  it("rechaza datos que no tienen la forma del estado de situación", () => {
    expect(() => estadoDeSituacionV1.validar({ ...datos, corte: "ayer" })).toThrow(ErrorDeDominio);
    expect(() =>
      estadoDeSituacionV1.validar({
        ...datos,
        sucesos: [{ ...datos.sucesos[0], relojes: [{ ...datos.sucesos[0]?.relojes[0], estado: "olvidado" }] }],
      }),
    ).toThrow(ErrorDeDominio);
  });
});
