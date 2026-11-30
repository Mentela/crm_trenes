import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  consultaAuditada,
  dentroDeAlcance,
  exigir,
  filtroDeAlcance,
  puede,
  type Recurso,
  rolPermite,
  SIN_RESTRICCION,
  tieneRol,
  type Usuario,
} from "./permisos.ts";

const subcontratistaC3: Usuario = {
  id: "u-sub",
  nombre: "Vía Norte",
  empresa: "via-norte",
  roles: ["subcontratista"],
  alcance: { empresas: ["via-norte", "concesionaria"], lineas: ["belgrano"], ramales: ["C3"] },
};

const cnrt: Usuario = {
  id: "u-cnrt",
  nombre: "Inspección CNRT",
  empresa: "cnrt",
  roles: ["cnrt"],
  alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};

const operador: Usuario = {
  id: "u-ope",
  nombre: "Operador",
  empresa: "operador-uno",
  roles: ["operador"],
  alcance: { empresas: ["operador-uno"], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
};

const deRamal = (ramal: string): Recurso => ({
  tipo: "suceso",
  id: `suc-${ramal}`,
  empresa: "concesionaria",
  linea: "belgrano",
  ramal,
});

describe("alcance por empresa, línea y ramal", () => {
  it("REQ-PLA-006: un usuario de subcontratista de ramal no puede leer un recurso de otro ramal", () => {
    expect(puede(subcontratistaC3, "leer", deRamal("C3"))).toBe(true);
    expect(puede(subcontratistaC3, "leer", deRamal("C14"))).toBe(false);
  });

  it("REQ-PLA-006: leer un recurso de otro ramal responde 404 y no confirma que existe (contrato 7.2.10.2)", () => {
    const error = capturar(() => exigir(subcontratistaC3, "leer", deRamal("C14")));
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ estado: 404, codigo: "no-encontrado" });
  });

  it("REQ-PLA-006: un usuario no ve recursos de otra empresa ni de otra línea", () => {
    expect(puede(operador, "leer", { tipo: "tren", empresa: "operador-uno", linea: "belgrano" })).toBe(true);
    expect(puede(operador, "leer", { tipo: "tren", empresa: "operador-dos", linea: "belgrano" })).toBe(false);
    expect(puede(operador, "leer", { tipo: "tren", empresa: "operador-uno", linea: "urquiza" })).toBe(false);
  });

  it("REQ-PLA-006: con el alcance restringido a ramales, un recurso de toda la línea queda fuera", () => {
    expect(dentroDeAlcance(subcontratistaC3, { tipo: "plan", empresa: "concesionaria", linea: "belgrano" })).toBe(
      false,
    );
    expect(dentroDeAlcance(subcontratistaC3, { tipo: "plan", empresa: "concesionaria" })).toBe(false);
  });

  it("REQ-PLA-006: sin restricción en una dimensión, el recurso entra aunque no la tenga", () => {
    expect(dentroDeAlcance(cnrt, { tipo: "operador", empresa: "operador-dos" })).toBe(true);
  });
});

describe("CNRT en solo lectura", () => {
  it("REQ-PLA-006: el rol CNRT puede leer y no puede escribir", () => {
    expect(puede(cnrt, "leer", deRamal("C14"))).toBe(true);
    expect(puede(cnrt, "escribir", deRamal("C14"))).toBe(false);
  });

  it("REQ-PLA-006: escribir como CNRT sobre un recurso visible responde 403", () => {
    const error = capturar(() => exigir(cnrt, "escribir", deRamal("C14")));
    expect(error).toMatchObject({ estado: 403, codigo: "prohibido" });
  });

  it("REQ-PLA-006: el rol CNRT sigue en solo lectura aunque se combine con otro rol que escribe", () => {
    const mixto: Usuario = { ...cnrt, roles: ["cnrt", "concesionario"] };
    expect(rolPermite(mixto, "leer")).toBe(true);
    expect(rolPermite(mixto, "escribir")).toBe(false);
  });

  it("REQ-PLA-006: las consultas de la CNRT se auditan y las del concesionario no", () => {
    expect(consultaAuditada(cnrt)).toBe(true);
    expect(consultaAuditada(subcontratistaC3)).toBe(false);
  });
});

describe("roles", () => {
  it("un usuario sin roles conocidos no puede nada", () => {
    const sinRoles: Usuario = { ...subcontratistaC3, roles: [] };
    expect(puede(sinRoles, "leer", deRamal("C3"))).toBe(false);
    expect(capturar(() => exigir(sinRoles, "leer", deRamal("C3")))).toMatchObject({ estado: 403 });
  });

  it("exigir no lanza cuando el usuario puede", () => {
    expect(() => exigir(subcontratistaC3, "escribir", deRamal("C3"))).not.toThrow();
  });
});

describe("filtro de alcance para las consultas", () => {
  it("REQ-PLA-006: devuelve el alcance del usuario para filtrar listados por empresa, línea y ramal", () => {
    expect(filtroDeAlcance(subcontratistaC3, "leer")).toEqual(subcontratistaC3.alcance);
  });

  it("REQ-PLA-006: sin la acción permitida no hay filtro posible", () => {
    expect(filtroDeAlcance(cnrt, "escribir")).toBeNull();
  });
});

describe("roles de administración y de datos reservados", () => {
  const concesionario: Usuario = {
    id: "u-con",
    nombre: "Centro de Control",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: ["C3"] },
  };

  it("tieneRol dice si el usuario tiene el rol por nombre", () => {
    const administrador: Usuario = { ...concesionario, roles: ["concesionario", "administracion"] };
    expect(tieneRol(administrador, "administracion")).toBe(true);
    expect(tieneRol(administrador, "datos_reservados")).toBe(false);
    expect(tieneRol(concesionario, "administracion")).toBe(false);
  });

  it("el rol de administración no da por sí solo acceso a los recursos de cada módulo", () => {
    for (const rol of ["administracion", "datos_reservados"] as const) {
      const solo: Usuario = { ...concesionario, roles: [rol] };
      expect(rolPermite(solo, "leer")).toBe(false);
      expect(rolPermite(solo, "escribir")).toBe(false);
      expect(capturar(() => exigir(solo, "leer", deRamal("C3")))).toMatchObject({ estado: 403 });
      expect(filtroDeAlcance(solo, "leer")).toBeNull();
    }
  });

  it("sumado al rol del concesionario, no cambia lo que este permite ni amplía su alcance", () => {
    const conReservados: Usuario = { ...concesionario, roles: ["concesionario", "administracion", "datos_reservados"] };
    expect(rolPermite(conReservados, "escribir")).toBe(true);
    expect(() => exigir(conReservados, "escribir", deRamal("C3"))).not.toThrow();
    expect(capturar(() => exigir(conReservados, "leer", deRamal("C4")))).toMatchObject({ estado: 404 });
    expect(consultaAuditada(conReservados)).toBe(false);
  });
});

function capturar(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("no lanzó");
}
