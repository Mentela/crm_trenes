import type { Usuario } from "@crm/identidad";
import { claimsDe, USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { SIN_ALCANCE, SIN_RESTRICCION } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { alcanceDesdeToken, usuarioDesdeToken } from "./usuario.ts";

// Lo que apps/web lee del token de Keycloak. Los roles, `puedeEscribir`, las iniciales y las opciones de alcance son
// de @crm/ui y se prueban allá (plataforma/ui/src/sesion/usuario.test.ts y alcance/alcance.test.ts).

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

/** El alcance que la web lee del token que Keycloak le daría al usuario de prueba de @crm/identidad. */
const alcanceDe = (usuario: Usuario) => alcanceDesdeToken(token(claimsDe(usuario)));

describe("alcance permitido, leído del token de acceso", () => {
  it("REQ-PLA-006: lee líneas y ramales de los usuarios de prueba igual que la API", () => {
    expect(alcanceDe(USUARIOS_DE_EJEMPLO.cnrt)).toEqual({ lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION });
    expect(alcanceDe(USUARIOS_DE_EJEMPLO.subcontratista)).toEqual({ lineas: ["belgrano"], ramales: ["c3"] });
    expect(alcanceDe(USUARIOS_DE_EJEMPLO.operador)).toEqual({
      lineas: ["belgrano", "urquiza"],
      ramales: SIN_RESTRICCION,
    });
  });

  it("REQ-PLA-006: lee del token el mismo alcance que @crm/identidad le da a cada usuario de prueba", () => {
    for (const usuario of Object.values(USUARIOS_DE_EJEMPLO)) {
      expect(alcanceDe(usuario), usuario.nombre).toEqual({
        lineas: usuario.alcance.lineas,
        ramales: usuario.alcance.ramales,
      });
    }
  });

  it("REQ-PLA-006: mínimo privilegio, sin claims o con claims rotos no hay líneas ni ramales", () => {
    expect(alcanceDesdeToken(token({ sub: "u" }))).toEqual(SIN_ALCANCE);
    expect(alcanceDesdeToken(token({ sub: "u", lineas: [1, "belgrano"], ramales: "" }))).toEqual(SIN_ALCANCE);
    expect(alcanceDesdeToken("no-es-un-jwt")).toEqual(SIN_ALCANCE);
    // Keycloak manda un atributo de un solo valor como texto.
    expect(alcanceDesdeToken(token({ sub: "u", lineas: "urquiza", ramales: "*" }))).toEqual({
      lineas: ["urquiza"],
      ramales: SIN_RESTRICCION,
    });
  });
});
