import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { describe, expect, it } from "vitest";
import { exigirSeparacionDeFunciones } from "./separacion.ts";

const todo = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;
const usuario = (id: string, empresa: string, roles: Usuario["roles"]): Usuario => ({
  id,
  nombre: id,
  empresa,
  roles,
  alcance: todo,
});

const CONCESIONARIA = "concesionaria";
const caso = (u: Usuario, operadorEmpresaId: string, cargadoPor: string | null = "usuario:otro") =>
  exigirSeparacionDeFunciones({ usuario: u, operadorEmpresaId, empresaConcesionaria: CONCESIONARIA, cargadoPor });

describe("separación de funciones en el acceso abierto", () => {
  it("REQ-ACC-001: un usuario del concesionario resuelve sobre un operador de otra empresa", () => {
    expect(caso(usuario("a", CONCESIONARIA, ["concesionario"]), "cargas-norte")).toEqual({ esLaConcesionaria: false });
  });

  it("REQ-ACC-001: sin el rol concesionario es 403, aunque sea de otra empresa", () => {
    expect(() => caso(usuario("o", "cargas-norte", ["operador"]), "cargas-norte")).toThrow(
      expect.objectContaining({ estado: 403 }),
    );
    expect(() => caso(usuario("o", "otra", ["operador"]), "cargas-norte")).toThrow(
      expect.objectContaining({ estado: 403 }),
    );
    expect(() => caso(usuario("s", CONCESIONARIA, ["subcontratista"]), "cargas-norte")).toThrow(
      expect.objectContaining({ estado: 403 }),
    );
  });

  it("REQ-ACC-001: un usuario con rol concesionario de la empresa del operador no resuelve lo suyo (403)", () => {
    expect(() => caso(usuario("x", "cargas-norte", ["concesionario", "operador"]), "cargas-norte")).toThrow(
      expect.objectContaining({ estado: 403, codigo: "conflicto-de-interes" }),
    );
  });

  it("REQ-ACC-001: si el operador es la concesionaria, resuelve otro usuario concesionario, no quien cargó", () => {
    const a = usuario("a", CONCESIONARIA, ["concesionario"]);
    const b = usuario("b", CONCESIONARIA, ["concesionario"]);
    expect(() => caso(a, CONCESIONARIA, "usuario:a")).toThrow(
      expect.objectContaining({ estado: 403, codigo: "misma-persona" }),
    );
    expect(caso(b, CONCESIONARIA, "usuario:a")).toEqual({ esLaConcesionaria: true });
  });

  it("REQ-ACC-001: el alta de la concesionaria como operador la carga uno y la confirma otro", () => {
    const a = usuario("a", CONCESIONARIA, ["concesionario"]);
    // Al cargar todavía no hay quién cargó: entra pendiente de confirmación.
    expect(caso(a, CONCESIONARIA, null)).toEqual({ esLaConcesionaria: true });
  });
});
