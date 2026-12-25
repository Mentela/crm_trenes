import { describe, expect, it } from "vitest";
import {
  impedimentoDeLaCorreccion,
  MOTIVO_DE_LA_CORRECCION_MAXIMO,
  validarMotivoDeLaCorreccion,
} from "./revisionDeUbicaciones.ts";

describe("revisión de los sucesos registrados antes de cargar la red", () => {
  it("REQ-RED-001: se corrige en cualquier estado menos el cerrado, y solo con un tramo de su línea", () => {
    const belgrano = { linea: "belgrano" };
    for (const estado of ["registrado", "informado", "normalizado", "en_investigacion"] as const) {
      expect(impedimentoDeLaCorreccion({ estado, ...belgrano }, belgrano), estado).toBeNull();
      expect(impedimentoDeLaCorreccion({ estado, ...belgrano }, { linea: "urquiza" })).toBe("ramal_de_otra_linea");
    }
    expect(impedimentoDeLaCorreccion({ estado: "cerrado", ...belgrano }, belgrano)).toBe("cerrado");
  });

  it("REQ-RED-001: el motivo es obligatorio, sin espacios de más y con un largo máximo", () => {
    expect(validarMotivoDeLaCorreccion("  Se cargó la red  ")).toBe("Se cargó la red");
    for (const motivo of ["", " \n ", "x".repeat(MOTIVO_DE_LA_CORRECCION_MAXIMO + 1)]) {
      expect(() => validarMotivoDeLaCorreccion(motivo)).toThrow("Falta el motivo de la corrección");
    }
  });
});
