// Quién está usando la web, como lo ven las pantallas (ADR 0010): el usuario y sus roles, de solo lectura.
// Cómo se arma el usuario a partir del token de Keycloak (`usuarioDesdeToken`) queda en apps/web: este paquete no
// conoce Keycloak ni el token. Esconder un botón acá es comodidad, no seguridad: la API autoriza cada pedido con
// @crm/identidad (ADR 0004).

/**
 * Roles del realm que la web conoce. Espeja el catálogo de @crm/identidad (`ROLES`), que no se puede importar en el
 * navegador porque su índice arrastra Fastify; `usuario.test.ts` verifica que coincidan.
 */
export const ROLES_WEB = {
  concesionario: { nombre: "Concesionario", escribe: true, soloLectura: false },
  subcontratista: { nombre: "Subcontratista de ramal", escribe: true, soloLectura: false },
  operador: { nombre: "Operador con acceso abierto", escribe: true, soloLectura: false },
  // Técnico 10.2: la CNRT accede a tráfico y mantenimiento en solo lectura, con cada consulta auditada.
  cnrt: { nombre: "CNRT", escribe: false, soloLectura: true },
  // Técnico 9.2.6 y Ley 25.326: roles que las rutas exigen por nombre; por sí solos no habilitan ninguna acción.
  administracion: { nombre: "Administración de la concesión", escribe: false, soloLectura: false },
  datos_reservados: { nombre: "Datos personales reservados", escribe: false, soloLectura: false },
} as const satisfies Record<string, { nombre: string; escribe: boolean; soloLectura: boolean }>;

export type RolWeb = keyof typeof ROLES_WEB;

/** El valor es un rol que la web conoce (los claims traen también roles propios de Keycloak, que se ignoran). */
export const esRolWeb = (valor: unknown): valor is RolWeb =>
  typeof valor === "string" && Object.hasOwn(ROLES_WEB, valor);

export type UsuarioWeb = {
  id: string;
  nombre: string;
  empresa: string | null;
  roles: readonly RolWeb[];
};

/**
 * Puede ver acciones de escritura: algún rol escribe y ninguno es de solo lectura (el de la CNRT quita la escritura
 * aunque se combine con otro, y los roles reservados no la dan por sí solos, igual que `rolPermite` en @crm/identidad).
 */
export function puedeEscribir(usuario: UsuarioWeb | null): boolean {
  if (!usuario) return false;
  const roles = usuario.roles.map((rol) => ROLES_WEB[rol]);
  return roles.some((r) => r.escribe) && !roles.some((r) => r.soloLectura);
}

/**
 * Los roles en palabras, para la cuenta: «CNRT · solo lectura», «Concesionario». Con solo roles reservados, que no
 * habilitan ninguna acción, lo dice: «Administración de la concesión · sin acceso a los módulos».
 */
export function nombreDeRoles(usuario: UsuarioWeb): string {
  if (usuario.roles.length === 0) return "Sin rol asignado";
  const nombres = usuario.roles.map((rol) => ROLES_WEB[rol].nombre);
  const lista = new Intl.ListFormat("es-AR", { type: "conjunction" }).format(nombres);
  if (puedeEscribir(usuario)) return lista;
  if (usuario.roles.some((rol) => ROLES_WEB[rol].soloLectura)) return `${lista} · solo lectura`;
  return `${lista} · sin acceso a los módulos`;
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
