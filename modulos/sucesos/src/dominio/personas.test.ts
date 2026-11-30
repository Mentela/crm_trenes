import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { ROLES_DE_PERSONA, validarPersona } from "./personas.ts";

const campos = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error.errores?.map((e) => e.campo);
    throw error;
  }
  throw new Error("No lanzó");
};

describe("personas del suceso", () => {
  it("REQ-SUC-024: se identifica a testigos, víctimas, conductores de vehículos, a quien socorrió y al personal", () => {
    expect(ROLES_DE_PERSONA).toEqual(["testigo", "victima", "conductor_vehiculo", "socorrista", "personal"]);
  });

  it("REQ-SUC-024: una persona se registra con su nombre, su documento o su legajo", () => {
    expect(() => validarPersona({ nombre: "Ana Gómez" })).not.toThrow();
    expect(() => validarPersona({ documento: "30111222" })).not.toThrow();
    expect(() => validarPersona({ legajo: "L-1" })).not.toThrow();
    expect(campos(() => validarPersona({ nombre: "  ", lesiones: "Fractura" }))).toEqual(["nombre"]);
  });
});
