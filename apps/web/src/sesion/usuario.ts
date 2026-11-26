// Quién está usando la web, leído del token de acceso del realm `crm` (ADR 0004).
// La web NO verifica la firma: solo lee los claims para decidir qué mostrar. Quien autoriza es la API, que valida
// cada token con @crm/identidad; esconder un botón acá es comodidad, no seguridad.

/**
 * Roles del realm que la web conoce. Espeja el catálogo de @crm/identidad (`ROLES`), que no se puede importar en el
 * navegador porque su índice arrastra Fastify; `usuario.test.ts` verifica que coincidan.
 */
export const ROLES_WEB = {
  concesionario: { nombre: "Concesionario", soloLectura: false },
  subcontratista: { nombre: "Subcontratista de ramal", soloLectura: false },
  operador: { nombre: "Operador con acceso abierto", soloLectura: false },
  // Técnico 10.2: la CNRT accede a tráfico y mantenimiento en solo lectura, con cada consulta auditada.
  cnrt: { nombre: "CNRT", soloLectura: true },
} as const satisfies Record<string, { nombre: string; soloLectura: boolean }>;

export type RolWeb = keyof typeof ROLES_WEB;

const esRolWeb = (valor: unknown): valor is RolWeb => typeof valor === "string" && Object.hasOwn(ROLES_WEB, valor);

export type UsuarioWeb = {
  id: string;
  nombre: string;
  empresa: string | null;
  roles: readonly RolWeb[];
};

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

/**
 * Puede ver acciones de escritura: tiene algún rol y ninguno es de solo lectura (el de la CNRT quita la escritura
 * aunque se combine con otro, igual que `rolPermite` en @crm/identidad).
 */
export function puedeEscribir(usuario: UsuarioWeb | null): boolean {
  if (!usuario || usuario.roles.length === 0) return false;
  return !usuario.roles.some((rol) => ROLES_WEB[rol].soloLectura);
}

/** Los roles en palabras, para la cuenta: «CNRT · solo lectura», «Concesionario». */
export function nombreDeRoles(usuario: UsuarioWeb): string {
  if (usuario.roles.length === 0) return "Sin rol asignado";
  const nombres = usuario.roles.map((rol) => ROLES_WEB[rol].nombre);
  const lista = new Intl.ListFormat("es-AR", { type: "conjunction" }).format(nombres);
  return puedeEscribir(usuario) ? lista : `${lista} · solo lectura`;
}

/** Iniciales para el avatar de la cuenta: la primera letra del nombre y la del apellido («Centro de Control» → CC). */
export function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  const primera = palabras[0];
  if (!primera) return "?";
  const ultima = palabras.length > 1 ? palabras.at(-1) : undefined;
  return [primera, ultima]
    .filter((p): p is string => Boolean(p))
    .map((p) => p.charAt(0).toLocaleUpperCase("es-AR"))
    .join("");
}
