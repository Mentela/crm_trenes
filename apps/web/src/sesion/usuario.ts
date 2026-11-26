// Quién está usando la web, leído del token de acceso del realm `crm` (ADR 0004). Es lo único de la sesión que
// conoce Keycloak: el usuario y su alcance se le pasan al contexto de sesión de @crm/ui (ADR 0010), que es de donde
// los leen el shell y las pantallas de los módulos.
// La web NO verifica la firma: solo lee los claims para decidir qué mostrar. Quien autoriza es la API, que valida
// cada token con @crm/identidad; esconder un botón acá es comodidad, no seguridad.

import { type AlcancePermitido, type Ambito, esRolWeb, SIN_ALCANCE, SIN_RESTRICCION, type UsuarioWeb } from "@crm/ui";

function cargaDelToken(token: string): Record<string, unknown> | null {
  const partes = token.split(".");
  const carga = partes[1];
  if (partes.length !== 3 || !carga) return null;
  try {
    const base64 = carga
      .replaceAll("-", "+")
      .replaceAll("_", "/")
      .padEnd(Math.ceil(carga.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof claims === "object" && claims !== null && !Array.isArray(claims)
      ? (claims as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const texto = (valor: unknown): string | undefined => (typeof valor === "string" && valor !== "" ? valor : undefined);

/** Usuario de la interfaz a partir del token de acceso, o `null` si el token no se puede leer o no tiene sujeto. */
export function usuarioDesdeToken(token: string): UsuarioWeb | null {
  const claims = cargaDelToken(token);
  const id = texto(claims?.sub);
  if (!claims || !id) return null;
  const roles = (claims.realm_access as { roles?: unknown } | undefined)?.roles;
  return {
    id,
    nombre: texto(claims.name) ?? texto(claims.preferred_username) ?? id,
    empresa: texto(claims.empresa) ?? null,
    roles: Array.isArray(roles) ? roles.filter(esRolWeb) : [],
  };
}

/** Un atributo de Keycloak llega como texto (un valor) o como lista; `*` es sin restricción. Roto: `null`. */
function ambito(valor: unknown): Ambito | null {
  const lista = typeof valor === "string" ? [valor] : valor;
  if (!Array.isArray(lista) || lista.length === 0) return null;
  if (!lista.every((v): v is string => typeof v === "string" && v !== "")) return null;
  return lista.includes("*") ? SIN_RESTRICCION : lista;
}

/**
 * Las líneas y los ramales que el token permite (claims `lineas` y `ramales`, ADR 0004), para que el selector de
 * alcance ofrezca solo esos (REQ-PLA-006). Mínimo privilegio, como `usuarioDesdeClaims` de @crm/identidad: sin el
 * claim, o con un claim que no se entiende, no hay líneas ni ramales.
 */
export function alcanceDesdeToken(token: string): AlcancePermitido {
  const claims = cargaDelToken(token);
  const lineas = ambito(claims?.lineas);
  const ramales = ambito(claims?.ramales);
  if (!lineas || !ramales) return SIN_ALCANCE;
  return { lineas, ramales };
}
