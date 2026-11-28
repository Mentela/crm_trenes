// Reglas puras de la autoridad vial de los PaN y las señales P.1 y P.3 colocadas (REQ-RED-015; técnico 27.10.4).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { agruparPorAutoridadVial, validarAutoridadVial, validarColocacionDeSenal } from "./autoridadVial.ts";

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("validarAutoridadVial", () => {
  it("REQ-RED-015: la autoridad vial es nacional, provincial o municipal y tiene nombre", () => {
    expect(validarAutoridadVial({ nivel: "municipal", nombre: " Municipalidad de Concordia " })).toEqual({
      nivel: "municipal",
      nombre: "Municipalidad de Concordia",
    });
    const error = errorDe(() => validarAutoridadVial({ nivel: "barrial", nombre: "" }));
    expect(error.codigo).toBe("paso-a-nivel-invalido");
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo)).toEqual(["nivel", "nombre"]);
  });
});

describe("validarColocacionDeSenal", () => {
  it("REQ-RED-015: la colocación es de P.1 o P.3, con fecha no futura y constancia", () => {
    expect(validarColocacionDeSenal({ senal: "p3", fecha: "2026-02-01", constancia: " OT 55 " }, "2026-03-01")).toEqual(
      { senal: "p3", fecha: "2026-02-01", constancia: "OT 55" },
    );
    const error = errorDe(() => validarColocacionDeSenal({ senal: "p2", fecha: "2026-04-01" }, "2026-03-01"));
    expect(error.errores?.map((e) => e.campo)).toEqual(["senal", "fecha", "constancia"]);
  });
});

describe("agruparPorAutoridadVial", () => {
  it("REQ-RED-015: agrupa por autoridad (nacional, provincial, municipal, por nombre) y deja «sin dato» al final", () => {
    const municipal = { nivel: "municipal" as const, nombre: "Municipalidad de Concordia" };
    const nacional = { nivel: "nacional" as const, nombre: "Vialidad Nacional" };
    const grupos = agruparPorAutoridadVial([
      { id: "1", autoridadVial: null },
      { id: "2", autoridadVial: municipal },
      { id: "3", autoridadVial: nacional },
      { id: "4", autoridadVial: { nivel: "municipal" as const, nombre: "municipalidad de  concordia" } },
    ]);
    expect(grupos.map((g) => [g.autoridadVial, g.pasos.map((p) => p.id)])).toEqual([
      [nacional, ["3"]],
      [municipal, ["2", "4"]],
      [null, ["1"]],
    ]);
  });
});
