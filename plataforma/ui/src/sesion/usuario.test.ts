import { readFileSync } from "node:fs";
import path from "node:path";
import { ROLES, rolPermite, type Usuario } from "@crm/identidad";
import { describe, expect, it } from "vitest";
import { esRolWeb, iniciales, nombreDeRoles, puedeEscribir, ROLES_WEB, type RolWeb } from "./usuario.ts";

describe("roles que la web conoce", () => {
  it("reconoce los roles del catálogo e ignora los propios de Keycloak y lo que no es texto", () => {
    expect(esRolWeb("cnrt")).toBe(true);
    expect(esRolWeb("concesionario")).toBe(true);
    expect(esRolWeb("offline_access")).toBe(false);
    expect(esRolWeb("toString")).toBe(false);
    expect(esRolWeb(3)).toBe(false);
  });
});

describe("acciones de escritura por rol", () => {
  const con = (...roles: RolWeb[]) => ({ id: "u", nombre: "u", empresa: "e", roles });

  it("REQ-PLA-006: la CNRT no escribe, ni siquiera combinada con un rol que escribe", () => {
    expect(puedeEscribir(con("cnrt"))).toBe(false);
    expect(puedeEscribir(con("cnrt", "concesionario"))).toBe(false);
    expect(puedeEscribir(con("concesionario"))).toBe(true);
    expect(puedeEscribir(con())).toBe(false);
    expect(puedeEscribir(null)).toBe(false);
  });

  it("REQ-PLA-006: los roles reservados no habilitan la escritura por sí solos", () => {
    expect(puedeEscribir(con("administracion"))).toBe(false);
    expect(puedeEscribir(con("datos_reservados"))).toBe(false);
    expect(puedeEscribir(con("administracion", "datos_reservados"))).toBe(false);
    expect(puedeEscribir(con("administracion", "concesionario"))).toBe(true);
    expect(puedeEscribir(con("datos_reservados", "cnrt"))).toBe(false);
  });

  it("REQ-PLA-006: coincide con rolPermite de @crm/identidad para toda combinación de roles", () => {
    const todos = Object.keys(ROLES) as (keyof typeof ROLES)[];
    expect(Object.keys(ROLES_WEB).sort()).toEqual([...todos].sort());
    for (let mascara = 0; mascara < 2 ** todos.length; mascara++) {
      const roles = todos.filter((_, i) => mascara & (2 ** i));
      const usuario: Usuario = {
        id: "u",
        nombre: "u",
        empresa: "e",
        roles,
        alcance: { empresas: [], lineas: [], ramales: [] },
      };
      expect(puedeEscribir(con(...roles)), roles.join("+") || "sin roles").toBe(rolPermite(usuario, "escribir"));
    }
  });

  it("los usuarios de ejemplo del realm tienen roles que la web conoce", () => {
    const realm = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, "../../../identidad/keycloak/realm-crm.json"), "utf8"),
    ) as { users: { username: string; realmRoles: string[] }[] };
    for (const usuario of realm.users) {
      for (const rol of usuario.realmRoles) expect(Object.keys(ROLES_WEB), usuario.username).toContain(rol);
    }
  });

  it("nombra los roles para la banda", () => {
    expect(nombreDeRoles(con("cnrt"))).toBe("CNRT · solo lectura");
    expect(nombreDeRoles(con("subcontratista", "operador"))).toBe(
      "Subcontratista de ramal y Operador con acceso abierto",
    );
    expect(nombreDeRoles(con())).toBe("Sin rol asignado");
    expect(nombreDeRoles(con("concesionario", "administracion"))).toBe(
      "Concesionario y Administración de la concesión",
    );
    expect(nombreDeRoles(con("administracion"))).toBe("Administración de la concesión · sin acceso a los módulos");
  });

  it("arma las iniciales del avatar de la cuenta con el nombre y el apellido", () => {
    expect(iniciales("Centro de Control")).toBe("CC");
    expect(iniciales("Lucía Benítez")).toBe("LB");
    expect(iniciales("inspección cnrt")).toBe("IC");
    expect(iniciales("Ñandú")).toBe("Ñ");
    expect(iniciales("  ")).toBe("?");
  });
});
