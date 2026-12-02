// Verificación del access token (JWT) del realm `crm` de Keycloak y su conversión en `Usuario` (ADR 0004).

import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import { createRemoteJWKSet, errors, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from "jose";
import { CLAIM_CARGOS, cargosDesdeClaim } from "./cargos.ts";
import {
  type Ambito,
  esRol,
  esRolReservado,
  ROLES_VEDADOS_A_RESERVADOS,
  rolesDelConcesionarioValidos,
  SIN_RESTRICCION,
  type Usuario,
} from "./permisos.ts";

/** Claims que agrega el scope `alcance` del realm (atributos del usuario en Keycloak). */
export const CLAIM_EMPRESA = "empresa";
export const CLAIMS_DE_ALCANCE = ["empresas", "lineas", "ramales"] as const;

/** Algoritmos aceptados: los asimétricos que firma Keycloak. Nunca `none` ni HMAC con un secreto compartido. */
const ALGORITMOS = ["RS256", "PS256", "ES256"];

export const noAutenticado = (detalle = "Falta el token de acceso o no es válido") =>
  new ErrorDeDominio({ codigo: "no-autenticado", titulo: "No autenticado", estado: 401, detalle });

export const tokenVencido = () =>
  new ErrorDeDominio({ codigo: "token-vencido", titulo: "No autenticado", estado: 401, detalle: "El token venció" });

/**
 * Código del 403 de un token válido con un rol reservado que no corresponde o con `concesionario` combinado con un
 * rol incompatible (subcontratista, operador, CNRT; contrato 7.2.10.2, T1-197). El contrato lo fija el consumidor
 * (`CODIGO_ROL_RESERVADO_NO_HABILITADO` en `@crm/ui`, plataforma/ui/SPEC.md, T1-113; ADR 0012 §1 por analogía).
 */
export const CODIGO_ROL_RESERVADO_NO_HABILITADO = "rol-reservado-no-habilitado";

/**
 * RFC 9110 §15.5.4: el token es válido (está autenticado) pero no tiene permiso con esa asignación de roles. Nunca
 * 401: la web tomaría un 401 como sesión vencida y renovaría en bucle un token que siempre trae el mismo rol.
 * Cubre también los roles combinados del concesionario (T1-197): mismo código y no uno propio, porque la web toma
 * cualquier otro 403 como rechazo definitivo y la cola sin conexión perdería lo capturado (plataforma/ui/SPEC.md).
 */
export const rolReservadoNoHabilitado = (
  detalle = "El token combina un rol reservado con un rol o una empresa que no lo admiten",
) =>
  new ErrorDeDominio({
    codigo: CODIGO_ROL_RESERVADO_NO_HABILITADO,
    titulo: "Rol reservado no habilitado",
    estado: 403,
    detalle,
  });

export type OpcionesVerificador = {
  /** URL del realm, que es el `iss` de sus tokens: `http://localhost:8080/realms/crm`. */
  emisor: string;
  /**
   * El token tiene que tenerla en `aud` (el realm agrega `crm-api` con un audience mapper). Es obligatoria: sin ella
   * se aceptaría un ID token o un token emitido para otro cliente del realm.
   */
  audiencia: string;
  /** Claves públicas. Por omisión, el JWKS del realm (`/protocol/openid-connect/certs`), con caché de jose. */
  claves?: JWTVerifyGetKey;
  reloj?: Reloj;
  /**
   * Empresa del concesionario (en las apps, `CONCESION_EMPRESA`). Los roles reservados (`administracion`,
   * `datos_reservados`) solo se aceptan en usuarios de esta empresa. Sin ella, un token con un rol reservado se rechaza.
   */
  empresaConcesionaria?: string;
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
        audience: opciones.audiencia,
        algorithms: ALGORITMOS,
        currentDate: reloj.ahora(),
        requiredClaims: ["exp", "sub"],
      }));
    } catch (error) {
      if (error instanceof errors.JWTExpired) throw tokenVencido();
      if (esFallaDeInfraestructura(error)) throw error;
      throw noAutenticado();
    }
    // Keycloak marca el access token con typ "Bearer"; un ID token ("ID") o de refresco no autoriza llamadas.
    if (claims.typ !== undefined && claims.typ !== "Bearer") throw noAutenticado();
    let usuario: Usuario;
    try {
      usuario = usuarioDesdeClaims(claims);
    } catch {
      throw noAutenticado("El token no trae los datos de identidad que hacen falta");
    }
    // Recién acá, con firma, emisor, audiencia, typ y claims verificados: un token inválido nunca llega a un 403.
    if (!rolesReservadosValidos(usuario, opciones.empresaConcesionaria)) throw rolReservadoNoHabilitado();
    // Contrato 7.2.10.2: el concesionario no se combina con subcontratista, operador ni CNRT (T1-197).
    if (!rolesDelConcesionarioValidos(usuario)) {
      throw rolReservadoNoHabilitado("El token combina el rol de concesionario con un rol que no lo admite");
    }
    return usuario;
  };
}

/**
 * Un rol reservado (administración, datos reservados) solo vale en un usuario de la empresa del concesionario y sin
 * roles de subcontratista, operador o CNRT (contrato 7.2.10.2, Ley 25.326). Un token así revela un error de
 * asignación en Keycloak: se rechaza entero (403 `rol-reservado-no-habilitado`) en vez de quitar el rol en silencio.
 * Sin `empresaConcesionaria`, ningún rol reservado es válido: se cierra, no se abre.
 */
export function rolesReservadosValidos(usuario: Usuario, empresaConcesionaria: string | undefined): boolean {
  if (!usuario.roles.some(esRolReservado)) return true;
  if (empresaConcesionaria === undefined || usuario.empresa !== empresaConcesionaria) return false;
  return !usuario.roles.some((rol) => ROLES_VEDADOS_A_RESERVADOS.includes(rol));
}

/**
 * El JWKS del realm no respondió o respondió algo inválido: no es culpa del cliente. Se propaga para que salga como
 * 500 y quede en el log, en vez de esconder la caída de Keycloak detrás de un 401 para todos.
 */
function esFallaDeInfraestructura(error: unknown): boolean {
  if (error instanceof errors.JWKSTimeout || error instanceof errors.JWKSInvalid) return true;
  return !(error instanceof errors.JOSEError);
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
 * Los cargos salen de su propio claim, nunca de los roles (ADR 0013); uno desconocido o mal formado se descarta.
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
    cargos: cargosDesdeClaim(claims[CLAIM_CARGOS]),
  };
}
