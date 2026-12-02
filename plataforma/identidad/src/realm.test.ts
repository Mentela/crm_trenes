import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CARGOS, CLAIM_CARGOS } from "./cargos.ts";
import { ROLES } from "./permisos.ts";
import { USUARIOS_CON_CARGO, USUARIOS_DE_EJEMPLO } from "./pruebas.ts";
import { CLAIMS_DE_ALCANCE, usuarioDesdeClaims } from "./verificador.ts";

// El realm de desarrollo (keycloak/realm-crm.json) es lo que importa Keycloak en `docker compose`. Este test lo
// contrasta con el código: mismos roles, mappers que emiten los claims que lee el verificador y usuarios de
// ejemplo que se convierten en los mismos `Usuario` que usan los tests.

type UsuarioDelRealm = {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  attributes: Record<string, string[]>;
  realmRoles: string[];
};
type Mapper = { protocolMapper: string; config: Record<string, string> };
type Realm = {
  realm: string;
  roles: { realm: { name: string }[] };
  clients: { clientId: string; protocolMappers?: Mapper[] }[];
  users: UsuarioDelRealm[];
};

const realm: Realm = JSON.parse(readFileSync(new URL("../keycloak/realm-crm.json", import.meta.url), "utf8"));
const mappersDeLaWeb = realm.clients.find((c) => c.clientId === "crm-web")?.protocolMappers ?? [];

/** Claims que Keycloak pone en el access token de un usuario del realm con los mappers del cliente web. */
function claimsDe(usuario: UsuarioDelRealm): Record<string, unknown> {
  const claims: Record<string, unknown> = {
    sub: usuario.id,
    name: `${usuario.firstName} ${usuario.lastName}`,
    preferred_username: usuario.username,
    realm_access: { roles: usuario.realmRoles },
  };
  for (const mapper of mappersDeLaWeb.filter((m) => m.protocolMapper === "oidc-usermodel-attribute-mapper")) {
    const valor = usuario.attributes[mapper.config["user.attribute"] ?? ""];
    if (valor === undefined) continue;
    claims[mapper.config["claim.name"] ?? ""] = mapper.config.multivalued === "true" ? valor : valor[0];
  }
  return claims;
}

describe("realm de desarrollo crm", () => {
  it("se llama crm y define todos los roles del catálogo", () => {
    expect(realm.realm).toBe("crm");
    const roles = realm.roles.realm.map((r) => r.name);
    for (const rol of Object.keys(ROLES)) expect(roles).toContain(rol);
  });

  it("los roles de administración y de datos reservados documentan quién los asigna y a quién no", () => {
    const roles = realm.roles.realm as { name: string; description?: string }[];
    for (const nombre of ["administracion", "datos_reservados"]) {
      const descripcion = roles.find((r) => r.name === nombre)?.description ?? "";
      expect(descripcion, nombre).toMatch(/Lo asigna/);
      expect(descripcion, nombre).toMatch(/subcontratista/);
      expect(descripcion, nombre).toMatch(/operador/);
      expect(descripcion, nombre).toMatch(/cnrt/);
    }
  });

  it("ningún usuario de ejemplo combina un rol reservado con subcontratista, operador o cnrt", () => {
    for (const usuario of realm.users) {
      const reservado = usuario.realmRoles.some((r) => r === "administracion" || r === "datos_reservados");
      const vedado = usuario.realmRoles.some((r) => ["subcontratista", "operador", "cnrt"].includes(r));
      expect(reservado && vedado, usuario.username).toBe(false);
    }
  });

  it("el cliente web emite en el access token los claims que lee el verificador", () => {
    const emitidos = mappersDeLaWeb
      .filter((m) => m.config["access.token.claim"] === "true")
      .map((m) => m.config["claim.name"]);
    expect(emitidos).toEqual(expect.arrayContaining(["empresa", ...CLAIMS_DE_ALCANCE]));
  });

  it("el token del cliente web lleva la audiencia de la API", () => {
    const audiencia = mappersDeLaWeb.find((m) => m.protocolMapper === "oidc-audience-mapper");
    expect(audiencia?.config["included.client.audience"]).toBe("crm-api");
  });

  it("REQ-PLA-006: los usuarios de ejemplo (concesionario, subcontratista de ramal, operador, CNRT) dan el usuario esperado", () => {
    const porNombre = Object.fromEntries(realm.users.map((u) => [u.username, u]));
    for (const [nombre, esperado] of Object.entries(USUARIOS_DE_EJEMPLO)) {
      const delRealm = porNombre[nombre];
      expect(delRealm, `falta el usuario ${nombre} en el realm`).toBeDefined();
      if (delRealm) expect(usuarioDesdeClaims(claimsDe(delRealm))).toEqual(esperado);
    }
  });

  it("el cliente web emite los cargos en un claim multivaluado propio, que lee el verificador (ADR 0013)", () => {
    const mapper = mappersDeLaWeb.find((m) => m.config["claim.name"] === CLAIM_CARGOS);
    expect(mapper?.protocolMapper).toBe("oidc-usermodel-attribute-mapper");
    expect(mapper?.config).toMatchObject({
      "user.attribute": "cargos",
      multivalued: "true",
      "access.token.claim": "true",
    });
  });

  it("los cargos no son roles del realm: ningún rol se llama como un cargo", () => {
    const roles = realm.roles.realm.map((r) => r.name);
    for (const cargo of Object.keys(CARGOS)) expect(roles).not.toContain(cargo);
  });

  it("los usuarios de ejemplo con cargo dan el usuario esperado, con su cargo y su línea", () => {
    const porNombre = Object.fromEntries(realm.users.map((u) => [u.username, u]));
    for (const [nombre, esperado] of Object.entries(USUARIOS_CON_CARGO)) {
      const delRealm = porNombre[nombre];
      expect(delRealm, `falta el usuario ${nombre} en el realm`).toBeDefined();
      if (delRealm) expect(usuarioDesdeClaims(claimsDe(delRealm))).toEqual(esperado);
    }
  });
});
