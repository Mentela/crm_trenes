import { describe, expect, it } from "vitest";
import { ALCANCE_VACIO, alcanceSegunRed } from "./asignaciones.ts";
import { type Alcance, filtroDeAlcance, puede, SIN_RESTRICCION, type Usuario } from "./permisos.ts";

const TOKEN: Alcance = { empresas: ["via-norte", "concesionaria"], lineas: ["belgrano"], ramales: ["C3", "C14"] };

describe("alcanceSegunRed", () => {
  it("REQ-RED-006: deja solo los ramales que la empresa mantiene u opera", () => {
    const alcance = alcanceSegunRed(TOKEN, [{ linea: "belgrano", ramal: "C3" }]);
    expect(alcance).toEqual({ empresas: ["via-norte", "concesionaria"], lineas: ["belgrano"], ramales: ["C3"] });
  });

  it("REQ-RED-006: nunca suma un ramal ni una línea que el token no tenga", () => {
    const alcance = alcanceSegunRed(TOKEN, [
      { linea: "belgrano", ramal: "C3" },
      { linea: "belgrano", ramal: "C15" },
      { linea: "urquiza", ramal: "U1" },
    ]);
    expect(alcance.lineas).toEqual(["belgrano"]);
    expect(alcance.ramales).toEqual(["C3"]);
  });

  it("REQ-RED-006: nunca toca las empresas del token", () => {
    const alcance = alcanceSegunRed(TOKEN, [{ linea: "belgrano", ramal: "C3" }]);
    expect(alcance.empresas).toBe(TOKEN.empresas);
    const sinRestriccion = alcanceSegunRed({ ...TOKEN, empresas: SIN_RESTRICCION }, []);
    expect(sinRestriccion.empresas).toBe(SIN_RESTRICCION);
  });

  it("REQ-RED-006: con líneas y ramales sin restricción en el token, quedan los de la red", () => {
    const alcance = alcanceSegunRed({ empresas: ["via-norte"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION }, [
      { linea: "belgrano", ramal: "C3" },
      { linea: "san-martin", ramal: "SM2" },
      { linea: "belgrano", ramal: "C3" },
    ]);
    expect(alcance).toEqual({ empresas: ["via-norte"], lineas: ["belgrano", "san-martin"], ramales: ["C3", "SM2"] });
  });

  it("REQ-RED-006: un ramal de una línea que el token no cubre no entra aunque el código coincida", () => {
    const alcance = alcanceSegunRed({ empresas: ["via-norte"], lineas: ["belgrano"], ramales: SIN_RESTRICCION }, [
      { linea: "urquiza", ramal: "C3" },
    ]);
    expect(alcance.lineas).toEqual([]);
    expect(alcance.ramales).toEqual([]);
  });

  it("REQ-RED-006: sin ramales asignados no ve ninguno", () => {
    const alcance = alcanceSegunRed(TOKEN, []);
    expect(alcance.lineas).toEqual([]);
    expect(alcance.ramales).toEqual([]);
  });

  it("REQ-RED-006: el alcance vacío niega todo recurso, y los permisos siguen siendo sincrónicos", () => {
    const usuario: Usuario = {
      id: "u",
      nombre: "Sin red",
      empresa: "via-norte",
      roles: ["subcontratista"],
      alcance: ALCANCE_VACIO,
    };
    const recurso = { tipo: "Suceso", empresa: "via-norte", linea: "belgrano", ramal: "C3" };
    expect(puede(usuario, "leer", recurso)).toBe(false);
    expect(filtroDeAlcance(usuario, "leer")).toEqual({ empresas: [], lineas: [], ramales: [] });
  });
});
