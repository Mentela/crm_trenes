// Emisor de tokens de prueba (ADR 0004): firma JWT como los del realm `crm` con una clave generada en memoria,
// para que los tests de cualquier módulo autentiquen sin levantar Keycloak. Se importa desde
// `@crm/identidad/pruebas`; el código de producción nunca lo usa.

import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, type JWTVerifyGetKey, SignJWT } from "jose";
import { type CargoOcupado, CLAIM_CARGOS, textoDeCargo } from "./cargos.ts";
import { type Ambito, SIN_RESTRICCION, type Usuario } from "./permisos.ts";

/** Los mismos usuarios de ejemplo que el realm de desarrollo (`keycloak/realm-crm.json`), por nombre de usuario. */
export const USUARIOS_DE_EJEMPLO = {
  concesionario: {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a01",
    nombre: "Centro de Control",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
    cargos: [],
  },
  subcontratista: {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a02",
    nombre: "Vía Norte Ramal C3",
    empresa: "via-norte",
    roles: ["subcontratista"],
    alcance: { empresas: ["via-norte", "concesionaria"], lineas: ["belgrano"], ramales: ["c3"] },
    cargos: [],
  },
  operador: {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a03",
    nombre: "Operador de Ejemplo",
    empresa: "operador-ejemplo",
    roles: ["operador"],
    alcance: { empresas: ["operador-ejemplo"], lineas: ["belgrano", "urquiza"], ramales: SIN_RESTRICCION },
    cargos: [],
  },
  cnrt: {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a04",
    nombre: "Inspección CNRT",
    empresa: "cnrt",
    roles: ["cnrt"],
    alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
    cargos: [],
  },
} as const satisfies Record<string, Usuario>;

/**
 * Usuarios del realm de desarrollo que ocupan un cargo funcional (ADR 0013), aparte de `USUARIOS_DE_EJEMPLO` para
 * que los tests que recorren los cuatro roles de base no cambien.
 */
export const USUARIOS_CON_CARGO = {
  "jefe-via-belgrano": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a05",
    nombre: "Jefe de Vía y Obras Belgrano",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
    cargos: [{ cargo: "jefe_via_y_obras", linea: "belgrano" }],
  },
  "responsable-operador": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a06",
    nombre: "Responsable del Operador",
    empresa: "operador-ejemplo",
    roles: ["operador"],
    alcance: { empresas: ["operador-ejemplo"], lineas: ["belgrano", "urquiza"], ramales: SIN_RESTRICCION },
    cargos: [{ cargo: "responsable_operador" }],
  },
  "jefe-transporte-belgrano": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a07",
    nombre: "Jefe de Transporte Belgrano",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
    cargos: [{ cargo: "jefe_transporte", linea: "belgrano" }],
  },
  "jefe-mecanica-belgrano": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a08",
    nombre: "Jefe de Mecánica Belgrano",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
    cargos: [{ cargo: "jefe_mecanica", linea: "belgrano" }],
  },
  "jefe-up-belgrano": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a09",
    nombre: "Jefe de UP Belgrano",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
    cargos: [{ cargo: "jefe_up", linea: "belgrano" }],
  },
  "referente-so-belgrano": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a10",
    nombre: "Referente de Seguridad Operacional Belgrano",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
    cargos: [{ cargo: "referente_so", linea: "belgrano" }],
  },
  "responsable-concesionario-belgrano": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a11",
    nombre: "Responsable del Concesionario Belgrano",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
    cargos: [{ cargo: "responsable_concesionario", linea: "belgrano" }],
  },
  "jefe-via-san-martin-urquiza": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a12",
    nombre: "Jefe de Vía y Obras San Martín y Urquiza",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["concesionaria"], lineas: ["san-martin", "urquiza"], ramales: SIN_RESTRICCION },
    cargos: [
      { cargo: "jefe_via_y_obras", linea: "san-martin" },
      { cargo: "jefe_via_y_obras", linea: "urquiza" },
    ],
  },
  "jefe-up-san-martin-urquiza": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a13",
    nombre: "Jefe de UP San Martín y Urquiza",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: ["concesionaria"], lineas: ["san-martin", "urquiza"], ramales: SIN_RESTRICCION },
    cargos: [
      { cargo: "jefe_up", linea: "san-martin" },
      { cargo: "jefe_up", linea: "urquiza" },
    ],
  },
} as const satisfies Record<string, Usuario>;

/**
 * Usuarios del realm de desarrollo con el rol reservado `datos_reservados` (Ley 25.326). Van aparte y no ocupan ningún
 * cargo: quien firma un expediente no lee por eso los datos personales protegidos.
 */
export const USUARIOS_CON_DATOS_RESERVADOS = {
  "lector-datos-reservados": {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a14",
    nombre: "Lector de Datos Reservados",
    empresa: "concesionaria",
    roles: ["concesionario", "datos_reservados"],
    alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
    cargos: [],
  },
} as const satisfies Record<string, Usuario>;

/** El usuario con esos cargos además de los que ya tenía (para dar un cargo en un test). */
export const conCargos = (usuario: Usuario, ...cargos: CargoOcupado[]): Usuario => ({
  ...usuario,
  cargos: [...(usuario.cargos ?? []), ...cargos],
});

export type OpcionesDeFirma = {
  /** Vencimiento relativo a ahora, en el formato de jose (`"5m"`, `"1h"`) o segundos. Por omisión, 5 minutos. */
  expiraEn?: string | number;
  emisor?: string;
  audiencia?: string;
};

export type EmisorDePrueba = {
  emisor: string;
  audiencia: string;
  /** Para `crearVerificador({ claves })`. */
  claves: JWTVerifyGetKey;
  firmar(claims: JWTPayload, opciones?: OpcionesDeFirma): Promise<string>;
  tokenDe(usuario: Usuario, opciones?: OpcionesDeFirma): Promise<string>;
};

const comoAtributo = (ambito: Ambito): string[] => (ambito === SIN_RESTRICCION ? ["*"] : [...ambito]);

/** Claims de un access token de Keycloak para el usuario, con los mappers del scope `alcance` y el de `cargos`. */
export function claimsDe(usuario: Usuario): JWTPayload {
  return {
    sub: usuario.id,
    name: usuario.nombre,
    empresa: usuario.empresa,
    empresas: comoAtributo(usuario.alcance.empresas),
    lineas: comoAtributo(usuario.alcance.lineas),
    ramales: comoAtributo(usuario.alcance.ramales),
    realm_access: { roles: [...usuario.roles] },
    // Keycloak no emite el claim de un atributo vacío. `textoDeCargo` rechaza un ramal sin línea: el emisor nunca
    // convierte un cargo de un ramal en uno de toda la concesión.
    ...(usuario.cargos?.length ? { [CLAIM_CARGOS]: usuario.cargos.map(textoDeCargo) } : {}),
  };
}

export async function crearEmisorDePrueba(
  opciones: { emisor?: string; audiencia?: string } = {},
): Promise<EmisorDePrueba> {
  const emisor = opciones.emisor ?? "http://localhost:8080/realms/crm";
  const audiencia = opciones.audiencia ?? "crm-api";
  const kid = "clave-de-prueba";
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const claves = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" }] });

  const firmar = (claims: JWTPayload, firma: OpcionesDeFirma = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
      .setIssuer(firma.emisor ?? emisor)
      .setAudience(firma.audiencia ?? audiencia)
      .setIssuedAt()
      .setExpirationTime(firma.expiraEn ?? "5m")
      .sign(privateKey);

  return { emisor, audiencia, claves, firmar, tokenDe: async (usuario, firma) => firmar(claimsDe(usuario), firma) };
}
