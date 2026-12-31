// Piezas que comparten los casos de uso de tráfico: dependencias, filtro de alcance en SQL y conflictos.
import type { Almacen } from "@crm/archivos";
import { condicionDeAlcance, type Kysely, sql, type Transaction } from "@crm/db";
import { type Alcance, tieneRol, type Usuario } from "@crm/identidad";
import { conflicto, prohibido, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { ConsultasDeRed, LeerActaConfirmadaDeLaRed } from "@crm/red-ferroviaria/contratos";
import type { TablasDeTrafico } from "../db/esquema.ts";

export type Db = Kysely<TablasDeTrafico>;
export type Trx = Transaction<TablasDeTrafico>;

/** Lo que hace falta para fijar la hora de la toma de posesión de cada línea (REQ-TRA-001; T2-87). */
export type PuertoDeLaTomaDePosesion = {
  /** El Acta de TdP confirmada de la línea: `leerActaConfirmada` de `@crm/red-ferroviaria/consultas`. */
  actaDeLaRed: LeerActaConfirmadaDeLaRed;
  /** La empresa concesionaria y la toma de posesión de la configuración (`CONCESION_TOMA_DE_POSESION`). */
  concesion: { empresa: string; tomaDePosesion: Date };
};

export type DependenciasDeTrafico = {
  db: Db;
  /** Almacén con bloqueo de objetos donde quedan las constancias (`crearAlmacen` de @crm/archivos; REQ-PLA-008). */
  almacen: Almacen;
  /** De dónde sale «hoy» (la fecha máxima de una comunicación y el estado de los hitos); por defecto, el del sistema. */
  reloj?: Reloj;
  /** Sin él no se montan las rutas de la toma de posesión, y sus casos de uso responden 503. */
  tomaDePosesion?: PuertoDeLaTomaDePosesion;
  /**
   * La red (ADR 0009 §2): `crearConsultasDeRed` de `@crm/red-ferroviaria/consultas`, armada en el punto de composición. Sin
   * ella un surco no se puede comparar con la velocidad de la vía y sus escrituras responden 503 (REQ-TRA-005).
   */
  consultasDeRed?: ConsultasDeRed;
};

export const ahoraDe = ({ reloj }: { reloj?: Reloj }) => (reloj ?? relojDelSistema).ahora();

/**
 * Ordena, hasta el fin de la transacción, lo que depende de la toma de posesión de una línea: fijarla o cambiarla, y cada
 * transición de una circulación y cada corrección de su hora (T2-101). También programar un tren, para que no entre dos veces (T2-88). Se toma antes de auditar, y lo que se lee después de tenerlo es lo último confirmado
 * (READ COMMITTED).
 */
export const candadoDeLaLinea = (trx: Trx, linea: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`trafico.toma-de-posesion/${linea}`}, 0))`.execute(trx);

export const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

/**
 * Condición SQL del alcance del usuario para un registro de línea entera (empresa y línea; contrato 7.2.10.2), para
 * filtrar un listado en la consulta y no después. El registro no tiene ramal: un usuario restringido a ciertos ramales
 * no lo ve, igual que en `exigir` (sin el dato en el recurso, la dimensión restringida lo deja fuera).
 */
export const condicionDeLinea = (alcance: Alcance, alias: string) =>
  condicionDeAlcance(alcance, { empresa: "empresa_id", linea: "linea" }).enAlias(alias);

/** Alcance para leer un listado, o 403 si ningún rol lo permite (el permiso de la ruta ya lo frena antes). */
export function alcanceDeLectura(filtro: Alcance | null): Alcance {
  if (!filtro) throw prohibido();
  return filtro;
}

/**
 * Contrato 7.2.10.2: un operador ve solo las circulaciones que corre su empresa, aunque tenga otras en su alcance. A los
 * demás roles, también al subcontratista, los limita su alcance. Decide qué circulaciones ve cada uno y, por lo mismo,
 * quién ve lo que sale de todas las de una línea: en la toma de posesión, los números (`cambianDeLado`), la aceptación y
 * los motivos escritos, que los pueden repetir.
 */
export const soloVeLasSuyas = (usuario: Usuario) => tieneRol(usuario, "operador");

/** Roles de quien ejecuta o subcontrata en la línea: sumados al de concesionario, no lo representan. */
const ROLES_AJENOS_AL_CONCESIONARIO = ["subcontratista", "operador"] as const;

/**
 * Separación de funciones (contrato 5.2.1 inc. 7 y 5.2.2 inc. 2): la decisión del sistema de tráfico de una línea y
 * su comunicación a la AC son actos del concesionario de esa línea. Recibe 403 quien no tiene el rol `concesionario`,
 * quien además es subcontratista u operador (su opinión no es la del concesionario) y quien es concesionario de otra
 * empresa aunque la decisión esté en su alcance (contrato 7.2.10.2: cada empresa responde solo por lo suyo). Va
 * después de `exigir`: fuera del alcance sigue siendo 404.
 */
export function exigirConcesionario(
  usuario: Usuario,
  empresaDelRecurso: string,
  detalle = "La decisión del sistema de tráfico y su comunicación a la AC las registra el concesionario de la línea",
): void {
  if (!esDeLaConcesionaria(usuario, empresaDelRecurso)) throw prohibido(detalle);
}
/** La misma regla, para decidir qué se le muestra. */
export const esDeLaConcesionaria = (usuario: Usuario, empresaDelRecurso: string) =>
  tieneRol(usuario, "concesionario") &&
  !ROLES_AJENOS_AL_CONCESIONARIO.some((rol) => tieneRol(usuario, rol)) &&
  usuario.empresa === empresaDelRecurso;

/** Límite de un listado: 50 por omisión, hasta 200. */
export const limiteDeListado = (limite: number | undefined) => Math.min(Math.max(Math.trunc(limite ?? 50), 1), 200);

export const versionCambiada = () => conflicto("Otra persona lo cambió mientras lo editabas: volvé a cargarlo");

/** Una violación de unicidad de la base (23505) es un 409; cualquier otro error sigue su curso. */
export async function conflictoSiDuplicado<T>(promesa: Promise<T>, detalle: string): Promise<T> {
  try {
    return await promesa;
  } catch (error) {
    if ((error as { code?: unknown }).code === "23505") throw conflicto(detalle);
    throw error;
  }
}

/** Cambios de un registro: los campos cuyo valor nuevo difiere del anterior. */
export const camposCambiados = <T extends Record<string, unknown>>(antes: T, despues: T): string[] =>
  Object.keys(despues).filter((campo) => antes[campo] !== despues[campo]);
