// Verificación del access token (JWT) del realm `crm` de Keycloak y su conversión en `Usuario` (ADR 0004).

import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import { createRemoteJWKSet, errors, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from "jose";
import { type Ambito, esRol, SIN_RESTRICCION, type Usuario } from "./permisos.ts";

/** Claims que agrega el scope `alcance` del realm (atributos del usuario en Keycloak). */
export const CLAIM_EMPRESA = "empresa";
export const CLAIMS_DE_ALCANCE = ["empresas", "lineas", "ramales"] as const;

/** Algoritmos aceptados: los asimétricos que firma Keycloak. Nunca `none` ni HMAC con un secreto compartido. */
const ALGORITMOS = ["RS256", "PS256", "ES256"];

export const noAutenticado = (detalle = "Falta el token de acceso o no es válido") =>
  new ErrorDeDominio({ codigo: "no-autenticado", titulo: "No autenticado", estado: 401, detalle });

export const tokenVencido = () =>
  new ErrorDeDominio({ codigo: "token-vencido", titulo: "No autenticado", estado: 401, detalle: "El token venció" });

export type OpcionesVerificador = {
  /** URL del realm, que es el `iss` de sus tokens: `http://localhost:8080/realms/crm`. */
  emisor: string;
  /** Si se indica, el token tiene que tenerla en `aud` (el realm la agrega con un audience mapper). */
  audiencia?: string;
  /** Claves públicas. Por omisión, el JWKS del realm (`/protocol/openid-connect/certs`), con caché de jose. */
  claves?: JWTVerifyGetKey;
  reloj?: Reloj;
};

export type Verificador = (token: string) => Promise<Usuario>;

export function crearVerificador(opciones: OpcionesVerificador): Verificador {
  const claves =
    opciones.claves ??
    createRemoteJWKSet(new URL(`${opciones.emisor.replace(/\/$/, "")}/protocol/openid-connect/certs`));
  const reloj = opciones.reloj ?? relojDelSistema;
  return async (token) => {
    let claims: JWTPayload;
    try {
      ({ payload: claims } = await jwtVerify(token, claves, {
        issuer: opciones.emisor,
        ...(opciones.audiencia ? { audience: opciones.audiencia } : {}),
        algorithms: ALGORITMOS,
        currentDate: reloj.ahora(),
        requiredClaims: ["exp", "sub"],
      }));
    } catch (error) {
      if (error instanceof errors.JWTExpired) throw tokenVencido();
      throw noAutenticado();
    }
    try {
      return usuarioDesdeClaims(claims);
    } catch {
      throw noAutenticado("El token no trae los datos de identidad que hacen falta");
    }
  };
}

function texto(claims: Record<string, unknown>, nombre: string): string | undefined {
  const valor = claims[nombre];
  if (valor === undefined) return undefined;
  if (typeof valor !== "string" || valor === "") throw new Error(`claim ${nombre} inválido`);
  return valor;
}

/** Un atributo de Keycloak llega como texto (un valor) o como lista (multivalued). `*` es sin restricción. */
function ambito(claims: Record<string, unknown>, nombre: string, porOmision: readonly string[]): Ambito {
  const valor = claims[nombre];
  if (valor === undefined) return porOmision;
  const lista = typeof valor === "string" ? [valor] : valor;
  if (!Array.isArray(lista) || !lista.every((v): v is string => typeof v === "string" && v !== "")) {
    throw new Error(`claim ${nombre} inválido`);
  }
  return lista.includes("*") ? SIN_RESTRICCION : lista;
}

/**
 * Convierte los claims del token en `Usuario`. Mínimo privilegio: sin `lineas` ni `ramales` no ve ninguna; sin
 * `empresas` ve solo la suya. Los roles que no son del catálogo (offline_access y otros de Keycloak) se ignoran.
 */
export function usuarioDesdeClaims(claims: Record<string, unknown>): Usuario {
  const id = texto(claims, "sub");
  const empresa = texto(claims, CLAIM_EMPRESA);
  if (!id || !empresa) throw new Error("faltan sub o empresa");
  const accesoAlRealm = claims.realm_access as { roles?: unknown } | undefined;
  const roles = Array.isArray(accesoAlRealm?.roles) ? accesoAlRealm.roles : [];
  return {
    id,
    nombre: texto(claims, "name") ?? texto(claims, "preferred_username") ?? id,
    empresa,
    roles: roles.filter((r): r is string => typeof r === "string").filter(esRol),
    alcance: {
      empresas: ambito(claims, "empresas", [empresa]),
      lineas: ambito(claims, "lineas", []),
      ramales: ambito(claims, "ramales", []),
    },
  };
}
