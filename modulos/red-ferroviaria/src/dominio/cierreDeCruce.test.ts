// Lector tolerante de `sucesos.cruce-irregular-cerrado` (versión 1) y la baja que pide (REQ-RED-014; ADR 0009 §3).
import { describe, expect, it } from "vitest";
import { bajaPorCierre, leerCierreDeCruce } from "./cierreDeCruce.ts";
import { validarCambio } from "./vigencia.ts";

const DATOS = {
  sucesoId: "suc_01",
  numero: "SUC-2026-000123",
  empresaId: "emp_1",
  linea: "urquiza",
  ramal: "uc",
  km: 270,
  cruceId: "42",
  cerradoEn: "2026-03-01T10:00:00-03:00",
  actaDeCierre: "doc_77",
};

describe("leerCierreDeCruce", () => {
  it("REQ-RED-014: lee el cierre con la forma del SPEC de sucesos y tolera campos de más", () => {
    const lectura = leerCierreDeCruce({ ...DATOS, campoNuevo: { algo: 1 }, otro: "x" });
    expect(lectura).toEqual({
      valido: true,
      cierre: {
        sucesoId: "suc_01",
        numero: "SUC-2026-000123",
        linea: "urquiza",
        ramal: "uc",
        km: 270,
        cruceId: "42",
        cerradoEn: "2026-03-01T13:00:00.000Z",
        actaDeCierre: "doc_77",
      },
    });
  });

  it("REQ-RED-014: sin cruce relevado ni acta, los dos quedan en null", () => {
    const lectura = leerCierreDeCruce({ ...DATOS, cruceId: null, actaDeCierre: null });
    expect(lectura).toMatchObject({ valido: true, cierre: { cruceId: null, actaDeCierre: null } });
  });

  it("REQ-RED-014: un mensaje que no tiene la forma devuelve todos sus errores juntos, sin lanzar", () => {
    expect(leerCierreDeCruce(null)).toEqual({
      valido: false,
      errores: [{ campo: "datos", mensaje: "Los datos del evento son un objeto" }],
    });
    const lectura = leerCierreDeCruce({
      ...DATOS,
      sucesoId: " ",
      ramal: 3,
      km: "270",
      cruceId: 42,
      cerradoEn: "2026-03-01T10:00:00",
      actaDeCierre: 5,
    });
    expect(lectura.valido).toBe(false);
    expect(lectura.valido === false && lectura.errores.map((e) => e.campo)).toEqual([
      "sucesoId",
      "ramal",
      "km",
      "cruceId",
      "cerradoEn",
      "actaDeCierre",
    ]);
  });

  it("REQ-RED-014: una fecha de cierre que no existe no valida", () => {
    const lectura = leerCierreDeCruce({ ...DATOS, cerradoEn: "2026-02-30T10:00:00Z" });
    expect(lectura).toMatchObject({ valido: false, errores: [{ campo: "cerradoEn" }] });
  });
});

describe("bajaPorCierre", () => {
  it("REQ-RED-014: la baja rige desde el día del cierre en Argentina, con el suceso y el acta como acto y fundamento", () => {
    const lectura = leerCierreDeCruce({ ...DATOS, cerradoEn: "2026-03-01T01:30:00Z" });
    if (!lectura.valido) throw new Error("se esperaba un cierre válido");
    const baja = bajaPorCierre(lectura.cierre);
    expect(baja).toEqual({
      vigenteDesde: "2026-02-28",
      acto: "Cierre del cruce irregular del suceso SUC-2026-000123 (acta doc_77)",
      actoFecha: "2026-02-28",
      fundamento:
        "SO-PE-001 V.3.3.4: Vía y Obras cerró el cruce irregular después del suceso SUC-2026-000123 (suc_01); lo informó sucesos",
    });
    // Siempre lleva fundamento: si el worker la procesa días después, la baja es retroactiva y vale igual.
    expect(validarCambio(baja, { autor: "sistema:x", hoy: "2026-03-10" })).toMatchObject({
      vigenteDesde: "2026-02-28",
      retroactivo: true,
    });
  });

  it("REQ-RED-014: sin acta, el acto nombra solo el suceso", () => {
    const lectura = leerCierreDeCruce({ ...DATOS, actaDeCierre: null });
    if (!lectura.valido) throw new Error("se esperaba un cierre válido");
    expect(bajaPorCierre(lectura.cierre).acto).toBe("Cierre del cruce irregular del suceso SUC-2026-000123");
  });
});
