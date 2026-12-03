// Permisos por rol y alcance por empresa, línea y ramal (ADR 0004).
// Contrato 7.2.10.2: cada empresa (concesionario, subcontratistas, operadores) ve solo lo suyo.
// Técnico 10.2: la CNRT accede a los sistemas de tráfico y mantenimiento, en solo lectura y con cada consulta auditada.
// Técnico 9.2.6 y Ley 25.326: la exportación completa y los datos personales protegidos se reservan a roles que se
// exigen por nombre (`administracion`, `datos_reservados`) y que no dan acceso por sí solos a ningún recurso.

import { noEncontrado, prohibido } from "@crm/nucleo";
import type { CargoOcupado } from "./cargos.ts";

export type Accion = "leer" | "escribir";

export const ACCIONES: readonly Accion[] = ["leer", "escribir"];

type DefinicionDeRol = {
  nombre: string;
  acciones: readonly Accion[];
  /** Un rol de solo lectura quita la escritura aunque el usuario tenga otro rol que escriba. */
  soloLectura: boolean;
  /** Cada consulta de un usuario con este rol queda en la auditoría (técnico 10.2). */
  consultaAuditada: boolean;
};

/** Roles del realm `crm`. Los roles funcionales de cada módulo se suman cuando el módulo los necesite. */
export const ROLES = {
  concesionario: { nombre: "Concesionario", acciones: ACCIONES, soloLectura: false, consultaAuditada: false },
  subcontratista: {
    nombre: "Subcontratista de ramal",
    acciones: ACCIONES,
    soloLectura: false,
    consultaAuditada: false,
  },
  operador: { nombre: "Operador con acceso abierto", acciones: ACCIONES, soloLectura: false, consultaAuditada: false },
  cnrt: { nombre: "CNRT (solo lectura)", acciones: ["leer"], soloLectura: true, consultaAuditada: true },
  // Sin acciones: solo habilitan las rutas que los exigen por nombre, sumados al rol que permite la acción.
  administracion: {
    nombre: "Administración de la concesión",
    acciones: [],
    soloLectura: false,
    consultaAuditada: false,
  },
  datos_reservados: {
    nombre: "Datos personales reservados (Ley 25.326)",
    acciones: [],
    soloLectura: false,
    consultaAuditada: false,
  },
} as const satisfies Record<string, DefinicionDeRol>;

export type Rol = keyof typeof ROLES;

export const esRol = (valor: string): valor is Rol => Object.hasOwn(ROLES, valor);

/** Roles que una ruta exige por nombre (`config.permiso: { rol, recurso }`). */
export const ROLES_RESERVADOS = ["administracion", "datos_reservados"] as const;

export type RolReservado = (typeof ROLES_RESERVADOS)[number];

export const esRolReservado = (valor: unknown): valor is RolReservado =>
  (ROLES_RESERVADOS as readonly unknown[]).includes(valor);

/**
 * Roles que no pueden convivir con uno reservado: los datos reservados y la administración de toda la concesión son
 * del concesionario, nunca de un subcontratista, un operador o la CNRT (contrato 7.2.10.2, Ley 25.326).
 */
export const ROLES_VEDADOS_A_RESERVADOS: readonly Rol[] = ["subcontratista", "operador", "cnrt"];

/**
 * Roles que no pueden convivir con `concesionario` en un mismo usuario. Contrato 7.2.10.2: el concesionario se separa
 * del operador vinculado y de sus subcontratistas; con los dos roles, el usuario pasaría los controles que piden el
 * concesionario de la empresa del recurso (el expediente para la autoridad, la validación de la difusión). Técnico
 * 10.2: la CNRT es solo lectura y pide el expediente por su vía, pero el rol de solo lectura no frena una exportación
 * que solo lee, así que tampoco se combina (T1-197).
 */
export const ROLES_INCOMPATIBLES_CON_CONCESIONARIO: readonly Rol[] = ["subcontratista", "operador", "cnrt"];

/** El usuario no combina `concesionario` con un rol de `ROLES_INCOMPATIBLES_CON_CONCESIONARIO` (contrato 7.2.10.2). */
export function rolesDelConcesionarioValidos(usuario: Usuario): boolean {
  if (!tieneRol(usuario, "concesionario")) return true;
  return !usuario.roles.some((rol) => ROLES_INCOMPATIBLES_CON_CONCESIONARIO.includes(rol));
}

/** Una dimensión del alcance sin restricción (en Keycloak, el valor `*` del atributo). */
export const SIN_RESTRICCION = "sin-restriccion";

export type Ambito = typeof SIN_RESTRICCION | readonly string[];

/** Qué datos puede tocar el usuario. Una dimensión restringida exige que el recurso la tenga y esté en la lista. */
export type Alcance = { empresas: Ambito; lineas: Ambito; ramales: Ambito };

export type Usuario = {
  id: string;
  nombre: string;
  /** Empresa a la que pertenece el usuario. */
  empresa: string;
  roles: readonly Rol[];
  alcance: Alcance;
  /**
   * Cargos funcionales que ocupa (ADR 0013), aparte de los roles: no dan acciones ni alcance, solo habilitan a firmar
   * por el cargo (`ocupaCargo`). El verificador siempre los trae; es opcional para los usuarios armados a mano.
   */
  cargos?: readonly CargoOcupado[];
};

/** Lo mínimo que hace falta saber de un recurso para autorizar: de qué empresa es y dónde está. */
export type Recurso = { tipo: string; id?: string; empresa: string; linea?: string; ramal?: string };

function cubre(ambito: Ambito, valor: string | undefined): boolean {
  if (ambito === SIN_RESTRICCION) return true;
  // Sin el dato en el recurso no se puede comprobar: con la dimensión restringida, queda fuera.
  return valor !== undefined && ambito.includes(valor);
}

/** El recurso es de una empresa, línea y ramal que el usuario puede ver. */
export function dentroDeAlcance(usuario: Usuario, recurso: Recurso): boolean {
  const { empresas, lineas, ramales } = usuario.alcance;
  return cubre(empresas, recurso.empresa) && cubre(lineas, recurso.linea) && cubre(ramales, recurso.ramal);
}

/** El usuario tiene el rol, por nombre. Para los casos de uso que exigen un rol reservado; no reemplaza a `exigir`. */
export function tieneRol(usuario: Usuario, rol: Rol): boolean {
  return usuario.roles.includes(rol);
}

/** Algún rol del usuario permite la acción, y ningún rol de solo lectura la impide si es escribir. */
export function rolPermite(usuario: Usuario, accion: Accion): boolean {
  const roles = usuario.roles.map((rol) => ROLES[rol]);
  if (accion !== "leer" && roles.some((r) => r.soloLectura)) return false;
  return roles.some((r) => (r.acciones as readonly Accion[]).includes(accion));
}

export function puede(usuario: Usuario, accion: Accion, recurso: Recurso): boolean {
  return rolPermite(usuario, accion) && dentroDeAlcance(usuario, recurso);
}

/**
 * Lanza si el usuario no puede. Fuera de alcance responde 404 para no confirmar que el recurso existe en otra
 * empresa o ramal (contrato 7.2.10.2); una acción no permitida sobre algo visible responde 403.
 */
export function exigir(usuario: Usuario, accion: Accion, recurso: Recurso): void {
  if (!dentroDeAlcance(usuario, recurso)) throw noEncontrado(recurso.tipo, recurso.id ?? "");
  if (!rolPermite(usuario, accion)) throw prohibido();
}

/** Las consultas de este usuario se auditan una por una (técnico 10.2). */
export function consultaAuditada(usuario: Usuario): boolean {
  return usuario.roles.some((rol) => ROLES[rol].consultaAuditada);
}

/**
 * Alcance con el que filtrar un listado (empresa, línea y ramal en la consulta, no después) o `null` si ningún
 * rol del usuario permite la acción.
 */
export function filtroDeAlcance(usuario: Usuario, accion: Accion): Alcance | null {
  return rolPermite(usuario, accion) ? usuario.alcance : null;
}
