// Piezas que comparten los casos de uso del STC: dependencias, filtro de alcance en SQL y conflictos.
import { type Kysely, sql, type Transaction } from "@crm/db";
import { type Alcance, SIN_RESTRICCION, tieneRol, type Usuario } from "@crm/identidad";
import { conflicto, prohibido, type Reloj } from "@crm/nucleo";
import type { TablasDeStc } from "../db/esquema.ts";

export type Db = Kysely<TablasDeStc>;
export type Trx = Transaction<TablasDeStc>;

export type DependenciasDeStc = {
  db: Db;
  /** Fin de la concesión (`AAAA-MM-DD`), de la configuración de la app: de él sale `conservar_hasta`. */
  concesion: { finDeConcesion: string };
  /**
   * La TdP vigente (`AAAA-MM-DD`), de la configuración de la app: un aviso de falta de sistema emitido con otra TdP ya
   * no cuenta como sin resolver. Sin ella, la de cada aviso.
   */
  tomaDePosesion?: string;
  /** Hora actual (`relojDelSistema` si no se pasa): fija en los tests. */
  reloj?: Reloj;
};

export const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

/**
 * Separación de funciones: elegir y documentar el sistema de control de cada línea y tener sus licencias vigentes es
 * obligación del concesionario (contrato 5.2.1 inc. 7 y 7.7.2). Dar de alta o corregir el sistema conectado y sus
 * instrumentos exige el rol `concesionario`; un operador o un subcontratista, aunque escriban en otros módulos, reciben
 * 403. Se exige antes de buscar el registro: el 403 no confirma que exista. El alcance lo sigue aplicando `exigir`.
 */
export function exigirConcesionario(usuario: Usuario): void {
  if (!tieneRol(usuario, "concesionario")) {
    throw prohibido("Solo el concesionario configura el sistema conectado de la línea y sus instrumentos");
  }
}

/**
 * Condición SQL del alcance del usuario para un registro de línea entera (empresa y línea; contrato 7.2.10.2), para
 * filtrar un listado en la consulta y no después. El registro no tiene ramal: un usuario restringido a ciertos ramales
 * no lo ve, igual que en `exigir` (sin el dato en el recurso, la dimensión restringida lo deja fuera).
 */
export function condicionDeAlcance(alcance: Alcance, alias: string) {
  if (alcance.ramales !== SIN_RESTRICCION) return sql<boolean>`false`;
  const partes = (
    [
      [alcance.empresas, "empresa_id"],
      [alcance.lineas, "linea"],
    ] as const
  ).flatMap(([ambito, columna]) =>
    ambito === SIN_RESTRICCION ? [] : [sql<boolean>`${sql.ref(`${alias}.${columna}`)} = any(${[...ambito]}::text[])`],
  );
  return partes.length ? sql<boolean>`(${sql.join(partes, sql` and `)})` : sql<boolean>`true`;
}

/** Alcance para leer un listado, o 403 si ningún rol lo permite (el permiso de la ruta ya lo frena antes). */
export function alcanceDeLectura(filtro: Alcance | null): Alcance {
  if (!filtro) throw prohibido();
  return filtro;
}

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

/** Cambios de un registro: los campos cuyo valor nuevo difiere del anterior (comparados como JSON). */
export const camposCambiados = <T extends Record<string, unknown>>(antes: T, despues: T): string[] =>
  Object.keys(despues).filter((campo) => JSON.stringify(antes[campo]) !== JSON.stringify(despues[campo]));
