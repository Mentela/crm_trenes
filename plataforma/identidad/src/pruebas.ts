// Emisor de tokens de prueba (ADR 0004): firma JWT como los del realm `crm` con una clave generada en memoria,
// para que los tests de cualquier módulo autentiquen sin levantar Keycloak. Se importa desde
// `@crm/identidad/pruebas`; el código de producción nunca lo usa.

import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, type JWTVerifyGetKey, SignJWT } from "jose";
import { type Ambito, SIN_RESTRICCION, type Usuario } from "./permisos.ts";

/** Los mismos usuarios de ejemplo que el realm de desarrollo (`keycloak/realm-crm.json`), por nombre de usuario. */
export const USUARIOS_DE_EJEMPLO = {
  concesionario: {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a01",
    nombre: "Centro de Control",
    empresa: "concesionaria",
    roles: ["concesionario"],
    alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
  },
  subcontratista: {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a02",
    nombre: "Vía Norte Ramal C3",
    empresa: "via-norte",
    roles: ["subcontratista"],
    alcance: { empresas: ["via-norte", "concesionaria"], lineas: ["belgrano"], ramales: ["C3"] },
  },
  operador: {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a03",
    nombre: "Operador de Ejemplo",
    empresa: "operador-ejemplo",
    roles: ["operador"],
    alcance: { empresas: ["operador-ejemplo"], lineas: ["belgrano", "urquiza"], ramales: SIN_RESTRICCION },
  },
  cnrt: {
    id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a04",
    nombre: "Inspección CNRT",
    empresa: "cnrt",
    roles: ["cnrt"],
    alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
  },
} as const satisfies Record<string, Usuario>;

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

/** Claims de un access token de Keycloak para el usuario, con los mappers del scope `alcance`. */
export function claimsDe(usuario: Usuario): JWTPayload {
  return {
    sub: usuario.id,
    name: usuario.nombre,
    empresa: usuario.empresa,
    empresas: comoAtributo(usuario.alcance.empresas),
    lineas: comoAtributo(usuario.alcance.lineas),
    ramales: comoAtributo(usuario.alcance.ramales),
    realm_access: { roles: [...usuario.roles] },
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

  return { emisor, audiencia, claves, firmar, tokenDe: (usuario, firma) => firmar(claimsDe(usuario), firma) };
}
