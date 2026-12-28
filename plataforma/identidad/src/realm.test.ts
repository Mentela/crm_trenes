import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CARGOS, type Cargo, CLAIM_CARGOS, ocupaCargo } from "./cargos.ts";
import { filtroDeAlcance, puede, ROLES, SIN_RESTRICCION } from "./permisos.ts";
import { USUARIOS_CON_CARGO, USUARIOS_CON_DATOS_RESERVADOS, USUARIOS_DE_EJEMPLO } from "./pruebas.ts";
import { CLAIMS_DE_ALCANCE, rolesReservadosValidos, usuarioDesdeClaims } from "./verificador.ts";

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

  // Contrato 7.2.10.2: el subcontratista ve solo lo de su ramal. Los módulos lo guardan en minúscula (`c3`) y el alcance
  // se compara tal cual: con el realm en `C3` no veía nada, y que no viera otro ramal no probaba su aislamiento (T1-404).
  it("REQ-PLA-006: el subcontratista del realm ve lo del ramal c3, como lo escriben los módulos, y nada de otro ramal", () => {
    const delRealm = realm.users.find((u) => u.username === "subcontratista");
    if (!delRealm) throw new Error("falta el usuario subcontratista en el realm");
    const usuario = usuarioDesdeClaims(claimsDe(delRealm));
    const de = (ramal?: string, linea = "belgrano") =>
      ({ tipo: "suceso", empresa: "concesionaria", linea, ...(ramal ? { ramal } : {}) }) as const;

    for (const accion of ["leer", "escribir"] as const) {
      expect(puede(usuario, accion, de("c3")), accion).toBe(true);
      // Otros ramales de Belgrano, incluidos los que empiezan igual, y lo que es de toda la línea.
      for (const otro of ["c", "c12", "c14", "c30", "f1", undefined]) {
        expect(puede(usuario, accion, de(otro)), `${accion} ${otro ?? "sin ramal"}`).toBe(false);
      }
      expect(puede(usuario, accion, de("c3", "urquiza")), `${accion} c3 de otra línea`).toBe(false);
    }
    // El filtro de los listados lleva el mismo código que las tablas de los módulos.
    expect(filtroDeAlcance(usuario, "leer")?.ramales).toEqual(["c3"]);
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

  // Desde acá, los usuarios que hacen falta para completar un expediente con firmas (T1-377).
  const CONCESIONARIA = USUARIOS_DE_EJEMPLO.concesionario.empresa;
  const usuarios = realm.users.map((u) => ({ username: u.username, usuario: usuarioDesdeClaims(claimsDe(u)) }));

  /** Quién del concesionario firma por el cargo en la línea: lo ocupa, es de la empresa y su alcance la cubre. */
  const quienesFirman = (cargo: Cargo, linea: string) =>
    usuarios
      .filter(
        ({ usuario }) =>
          usuario.roles.includes("concesionario") &&
          ocupaCargo(usuario, cargo, { linea, ramal: "r1" }) &&
          puede(usuario, "escribir", { tipo: "suceso", empresa: CONCESIONARIA, linea, ramal: "r1" }),
      )
      .map(({ username }) => username);

  // SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5; SO-001 IV.4.5. Un usuario por cargo: una persona no firma dos.
  it("en Belgrano hay un usuario distinto del concesionario para cada cargo que firma el expediente", () => {
    expect({
      jefe_via_y_obras: quienesFirman("jefe_via_y_obras", "belgrano"),
      jefe_transporte: quienesFirman("jefe_transporte", "belgrano"),
      jefe_mecanica: quienesFirman("jefe_mecanica", "belgrano"),
      jefe_up: quienesFirman("jefe_up", "belgrano"),
      referente_so: quienesFirman("referente_so", "belgrano"),
      responsable_concesionario: quienesFirman("responsable_concesionario", "belgrano"),
    }).toEqual({
      jefe_via_y_obras: ["jefe-via-belgrano"],
      jefe_transporte: ["jefe-transporte-belgrano"],
      jefe_mecanica: ["jefe-mecanica-belgrano"],
      jefe_up: ["jefe-up-belgrano"],
      referente_so: ["referente-so-belgrano"],
      responsable_concesionario: ["responsable-concesionario-belgrano"],
    });
  });

  it("San Martín y Urquiza tienen su Jefe de Vía y Obras y su Jefe de UP, que no firman por Belgrano", () => {
    for (const linea of ["san-martin", "urquiza"]) {
      expect(quienesFirman("jefe_via_y_obras", linea), linea).toEqual(["jefe-via-san-martin-urquiza"]);
      expect(quienesFirman("jefe_up", linea), linea).toEqual(["jefe-up-san-martin-urquiza"]);
    }
  });

  // Los documentos a la CNRT llevan los sucesos de todas las empresas de la línea: valida un envío quien ocupa el cargo
  // de Jefe de UP y las ve a todas. Técnico 8.4.1; contrato 7.6.5.1 y 24.1.3.1; SO-PE-001, formulario /01.
  it("REQ-PLA-006: los dos Jefes de UP ven todas las empresas de sus líneas, y ningún otro usuario con cargo", () => {
    const deCargo = usuarios.filter(({ usuario }) => usuario.cargos?.length);
    const conTodas = deCargo.filter(({ usuario }) => usuario.alcance.empresas === SIN_RESTRICCION);
    expect(Object.fromEntries(conTodas.map((u) => [u.username, u.usuario.alcance]))).toEqual({
      "jefe-up-belgrano": { empresas: SIN_RESTRICCION, lineas: ["belgrano"], ramales: SIN_RESTRICCION },
      "jefe-up-san-martin-urquiza": {
        empresas: SIN_RESTRICCION,
        lineas: ["san-martin", "urquiza"],
        ramales: SIN_RESTRICCION,
      },
    });
    for (const { username, usuario } of deCargo.filter((u) => !conTodas.includes(u))) {
      expect(usuario.alcance.empresas, username).toEqual([usuario.empresa]);
    }
  });

  it("ningún usuario con cargo tiene un rol reservado", () => {
    const conCargo = realm.users.filter((u) => u.attributes.cargos?.length);
    // Los mismos que declara el código: si el atributo cambia de nombre, el test no pasa por no mirar a nadie.
    expect(conCargo.map((u) => u.username).sort()).toEqual(Object.keys(USUARIOS_CON_CARGO).sort());
    for (const usuario of conCargo) {
      expect(usuario.realmRoles, usuario.username).not.toContain("administracion");
      expect(usuario.realmRoles, usuario.username).not.toContain("datos_reservados");
    }
  });

  // Ley 25.326: la lectura de datos personales protegidos va en un usuario del concesionario aparte.
  it("un solo usuario lee los datos reservados: es del concesionario, no ocupa cargos y el verificador lo admite", () => {
    const lectores = usuarios.filter(({ usuario }) => usuario.roles.includes("datos_reservados"));
    expect(Object.fromEntries(lectores.map((l) => [l.username, l.usuario]))).toEqual(USUARIOS_CON_DATOS_RESERVADOS);
    for (const { usuario } of lectores) {
      expect(rolesReservadosValidos(usuario, CONCESIONARIA)).toBe(true);
      expect(usuario.cargos).toEqual([]);
    }
  });

  it("ningún usuario repite el id ni el nombre de otro", () => {
    expect(new Set(realm.users.map((u) => u.id)).size).toBe(realm.users.length);
    expect(new Set(realm.users.map((u) => u.username)).size).toBe(realm.users.length);
  });
});
