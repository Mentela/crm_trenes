import { readFileSync } from "node:fs";
import path from "node:path";
import { ROLES, rolPermite, type Usuario } from "@crm/identidad";
import { describe, expect, it } from "vitest";
import { iniciales, nombreDeRoles, puedeEscribir, ROLES_WEB, type RolWeb, usuarioDesdeToken } from "./usuario.ts";

/** Un JWT sin firma válida: la web no verifica (eso lo hace la API), solo lee los claims para la interfaz. */
function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.firma`;
}

const claimsCnrt = {
  sub: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a04",
  name: "Inspección CNRT",
  empresa: "cnrt",
  realm_access: { roles: ["cnrt", "offline_access", "default-roles-crm"] },
};

describe("usuario desde el token de acceso", () => {
  it("lee id, nombre (con acentos), empresa y solo los roles del catálogo", () => {
    expect(usuarioDesdeToken(token(claimsCnrt))).toEqual({
      id: claimsCnrt.sub,
      nombre: "Inspección CNRT",
      empresa: "cnrt",
      roles: ["cnrt"],
    });
  });

  it("sin nombre usa el usuario de Keycloak y, si tampoco está, el id", () => {
    expect(usuarioDesdeToken(token({ sub: "u1", preferred_username: "cnrt" }))?.nombre).toBe("cnrt");
    expect(usuarioDesdeToken(token({ sub: "u1" }))).toEqual({ id: "u1", nombre: "u1", empresa: null, roles: [] });
  });

  it("un token mal formado o sin sujeto no es un usuario", () => {
    expect(usuarioDesdeToken("no-es-un-jwt")).toBeNull();
    expect(usuarioDesdeToken("a.%%%.c")).toBeNull();
    expect(usuarioDesdeToken(token({ name: "sin sub" }))).toBeNull();
    expect(usuarioDesdeToken(`a.${Buffer.from("[1,2]").toString("base64url")}.c`)).toBeNull();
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
      readFileSync(
        path.resolve(import.meta.dirname, "../../../../plataforma/identidad/keycloak/realm-crm.json"),
        "utf8",
      ),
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
  });

  it("arma las iniciales del avatar de la cuenta con el nombre y el apellido", () => {
    expect(iniciales("Centro de Control")).toBe("CC");
    expect(iniciales("Lucía Benítez")).toBe("LB");
    expect(iniciales("inspección cnrt")).toBe("IC");
    expect(iniciales("Ñandú")).toBe("Ñ");
    expect(iniciales("  ")).toBe("?");
  });
});
