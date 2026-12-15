import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import type { SucesoParaExpediente } from "./expediente.ts";
import { ordenesDePaso, validarCierreDelCruce, validarCruceDelCierre } from "./pasoANivel.ts";

const suceso = (cambios: Partial<SucesoParaExpediente> = {}): SucesoParaExpediente => ({
  clase: "accidente",
  categoria: "colision",
  subtipo: "zona_via",
  conTerceros: true,
  conOperador: false,
  conDanos: false,
  pasoANivel: null,
  ...cambios,
});

function errorDe(fn: () => unknown): ErrorDeDominio {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("No lanzó");
}

describe("órdenes sobre el paso a nivel", () => {
  it("REQ-SUC-032: un accidente en un paso a nivel abre la orden de relevamiento de Infraestructura", () => {
    expect(ordenesDePaso(suceso({ pasoANivel: "regular" }))).toEqual([
      expect.objectContaining({ orden: "relevamiento", area: "infraestructura", norma: "SO-PE-001 V.3.3.3" }),
    ]);
    // El subtipo en paso a nivel alcanza, aunque el expediente todavía no diga de qué paso se trata.
    expect(ordenesDePaso(suceso({ subtipo: "paso_nivel" })).map((o) => o.orden)).toEqual(["relevamiento"]);
  });

  it("REQ-SUC-032: en un cruce irregular abre además la orden de cierre de Vía y Obras", () => {
    expect(ordenesDePaso(suceso({ pasoANivel: "cruce_irregular" }))).toEqual([
      expect.objectContaining({ orden: "relevamiento", area: "infraestructura" }),
      expect.objectContaining({ orden: "cierre", area: "via_y_obras", norma: "SO-PE-001 V.3.3.4" }),
    ]);
  });

  it("REQ-SUC-032: fuera del paso, o en un incidente, no hay orden", () => {
    expect(ordenesDePaso(suceso())).toEqual([]);
    expect(
      ordenesDePaso(
        suceso({
          clase: "incidente",
          categoria: "incidencia",
          subtipo: "cruce_no_autorizado",
          pasoANivel: "cruce_irregular",
        }),
      ),
    ).toEqual([]);
  });
});

describe("cierre del cruce irregular", () => {
  const horaSuceso = new Date("2027-07-06T10:00:00-03:00");
  const ahora = new Date("2027-07-08T12:00:00-03:00");
  const enCruce = suceso({ pasoANivel: "cruce_irregular" });

  it("REQ-SUC-032: solo se cierra el cruce irregular de un accidente, entre la hora del suceso y ahora", () => {
    expect(() =>
      validarCierreDelCruce(enCruce, { cerradoEn: new Date("2027-07-08T09:00:00-03:00"), horaSuceso, ahora }),
    ).not.toThrow();
    expect(
      errorDe(() => validarCierreDelCruce(suceso({ pasoANivel: "regular" }), { cerradoEn: ahora, horaSuceso, ahora })),
    ).toMatchObject({ codigo: "sin-cruce-irregular", estado: 422 });
    expect(
      errorDe(() =>
        validarCierreDelCruce(enCruce, { cerradoEn: new Date("2027-07-06T09:00:00-03:00"), horaSuceso, ahora }),
      ).errores?.map((e) => e.campo),
    ).toEqual(["cerradoEn"]);
    expect(
      errorDe(() =>
        validarCierreDelCruce(enCruce, { cerradoEn: new Date("2027-07-09T09:00:00-03:00"), horaSuceso, ahora }),
      ).errores?.map((e) => e.campo),
    ).toEqual(["cerradoEn"]);
  });
});

describe("cruce del cierre contra la red", () => {
  const delSuceso = { linea: "belgrano", ramal: "c3", km: 312.75 };
  const paso = (cambios: Partial<{ linea: string; ramal: string; km: number; vigente: boolean }> = {}) => ({
    linea: "belgrano",
    ramal: "c3",
    km: 312.75,
    vigente: true,
    ...cambios,
  });

  it("REQ-SUC-032: el PaN vigente de la línea, el ramal y el km del suceso se acepta", () => {
    expect(() => validarCruceDelCierre(delSuceso, "pan-1", paso())).not.toThrow();
    // El km de la base llega como texto numérico: 312.750 es el mismo km.
    expect(() => validarCruceDelCierre({ ...delSuceso, km: Number("312.750") }, "pan-1", paso())).not.toThrow();
  });

  it("REQ-SUC-032: cada falla del cruce responde 422 con su motivo, sobre el campo cruceId", () => {
    for (const [encontrado, codigo] of [
      [null, "cruce-inexistente"],
      [paso({ vigente: false }), "cruce-dado-de-baja"],
      [paso({ ramal: "c14" }), "cruce-de-otro-ramal"],
      [paso({ linea: "san_martin" }), "cruce-de-otro-ramal"],
      [paso({ km: 312.751 }), "cruce-en-otro-km"],
      [paso({ km: 400 }), "cruce-en-otro-km"],
    ] as const) {
      const error = errorDe(() => validarCruceDelCierre(delSuceso, "pan-1", encontrado));
      expect(error.estado).toBe(422);
      expect(error.codigo).toBe(codigo);
      expect(error.errores?.map((e) => e.campo)).toEqual(["cruceId"]);
    }
  });
});
