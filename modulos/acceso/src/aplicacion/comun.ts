// Piezas que comparten los casos de uso del acceso abierto: dependencias, fecha de hoy con el reloj inyectable, filtro
// de alcance en SQL, línea de la red y conversiones de fechas.
import type { Almacen } from "@crm/archivos";
import { type Kysely, sql, type Transaction } from "@crm/db";
import { type Alcance, exigir, type Recurso, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, prohibido, type Reloj, relojDelSistema } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { puedeGestionarCriterios } from "../dominio/criterios.ts";
import type { LimitesDeCargas } from "../dominio/limiteDeCargas.ts";

export type Db = Kysely<TablasDeAcceso>;
export type Trx = Transaction<TablasDeAcceso>;

/** Datos de la concesión que usan las reglas; salen de la configuración de la app. */
export type Concesion = {
  /** Empresa de la concesionaria en la identidad (`empresa` del token): si se inscribe como operador, es vinculada. */
  empresa: string;
  /** Instante de la TdP: un convenio firmado antes rige desde ella (contrato 5.2.4). */
  tomaDePosesion: Date;
  /** `AAAA-MM-DD`: fin de la concesión, para la conservación (contrato 24.3.3). */
  finDeConcesion: string;
};

export type DependenciasDeAcceso = {
  db: Db;
  concesion: Concesion;
  /** Hora actual inyectable (los tests fijan la fecha); por omisión, la del sistema. */
  reloj?: Reloj;
  /** Donde van las evidencias, con bloqueo de objetos (ADR 0002). Sin él, presentar una responde 503. */
  almacen?: Almacen;
  /** Bytes de un archivo que acepta el almacén: con él se rechaza antes de anotarlo. */
  tamanoMaximoDeArchivo?: number;
  /** Cuántas evidencias se pueden cargar; por omisión, `LIMITES_DE_CARGAS`. */
  limitesDeCargas?: LimitesDeCargas;
};

/** Lo que necesita quien escribe sin un usuario ni una conexión propia: la tarea y el suscriptor. */
export type DelSistema = Pick<DependenciasDeAcceso, "concesion" | "reloj">;

export const ahora = (deps: Pick<DependenciasDeAcceso, "reloj">) => (deps.reloj ?? relojDelSistema).ahora();

/** Fecha argentina `AAAA-MM-DD` de hoy. */
export const hoy = (deps: Pick<DependenciasDeAcceso, "reloj">) => fechaCivilAR(ahora(deps));

/**
 * Condición SQL del alcance del usuario sobre un registro del acceso abierto, para filtrar un listado en la consulta
 * y no después (contrato 7.2.10.2). La empresa que cuenta es la del operador: así el operador ve lo suyo. Una
 * dimensión restringida a una lista vacía no deja ver nada; el acceso abierto no se asigna por ramal, así que un
 * usuario restringido a ramales no ve estos registros.
 */
export function condicionDeAlcance(alcance: Alcance, alias: string) {
  const partes = [
    ...(alcance.empresas === SIN_RESTRICCION
      ? []
      : [sql<boolean>`${sql.ref(`${alias}.operador_empresa_id`)} = any(${[...alcance.empresas]}::text[])`]),
    ...(alcance.lineas === SIN_RESTRICCION
      ? []
      : [sql<boolean>`${sql.ref(`${alias}.linea`)} = any(${[...alcance.lineas]}::text[])`]),
    ...(alcance.ramales === SIN_RESTRICCION ? [] : [sql<boolean>`false`]),
  ];
  return partes.length ? sql<boolean>`(${sql.join(partes, sql` and `)})` : sql<boolean>`true`;
}

/** Alcance para leer un listado, o 403 si ningún rol lo permite (el permiso de la ruta ya lo frena antes). */
export function alcanceDeLectura(filtro: Alcance | null): Alcance {
  if (!filtro) throw prohibido();
  return filtro;
}

/** Límite de un listado: 50 por omisión, hasta 200. */
export const limiteDeListado = (limite: number | undefined) => Math.min(Math.max(Math.trunc(limite ?? 50), 1), 200);

/** Columnas `date` leídas como texto `AAAA-MM-DD`, sin pasar por la zona horaria del proceso. */
export const comoTexto = <C extends string>(alias: string, columna: C) =>
  sql<string>`${sql.ref(`${alias}.${columna}`)}::text`.as(columna);

export const comoTextoOpcional = <C extends string>(alias: string, columna: C) =>
  sql<string | null>`${sql.ref(`${alias}.${columna}`)}::text`.as(columna);

export const iso = (instante: Date | string) => new Date(instante).toISOString();
export const isoOpcional = (instante: Date | string | null) => (instante === null ? null : iso(instante));

/** La línea existe en la red (`plataforma/red`); si no, 422 en el campo `linea`. */
export async function exigirLineaDeLaRed(db: Db | Trx, linea: string) {
  const { rows } = await sql<{ codigo: string }>`select codigo from red.lineas where codigo = ${linea}`.execute(db);
  if (rows.length === 0) {
    throw new ErrorDeDominio({
      codigo: "linea-inexistente",
      titulo: "La línea no está en la red",
      estado: 422,
      detalle: `La línea ${linea} no está dada de alta en la red`,
      errores: [{ campo: "linea", mensaje: "Línea de la red" }],
    });
  }
}

/**
 * Ordena las altas de operadores con las publicaciones para «todos los operadores registrados» (contrato 7.2.10.1): el
 * alta y su confirmación lo toman compartido, y no se esperan entre sí; la publicación, exclusivo, y así espera a las
 * altas en curso y las que llegan después la esperan a ella. Dura hasta el fin de la transacción.
 *
 * Quien lo toma lee la hora después, para que la hora siga el orden de las transacciones. Para no interbloquearse, los
 * bloqueos se piden siempre en este orden: el de los criterios, este, las filas y, al final, la cabeza de la auditoría.
 */
export const bloquearAltasDeOperadores = (trx: Trx, modo: "compartido" | "exclusivo") =>
  (modo === "exclusivo"
    ? sql`select pg_advisory_xact_lock(hashtextextended('acceso.altas-de-operadores', 0))`
    : sql`select pg_advisory_xact_lock_shared(hashtextextended('acceso.altas-de-operadores', 0))`
  ).execute(trx);

/**
 * Lo registra solo el concesionario, sobre toda la concesión (T2-119; contrato 7.2.6.1): rol `concesionario` de la empresa
 * concesionaria. `exigir` no alcanza, porque el operador y el subcontratista también escriben. Si el recurso es de un
 * operador, un tercero recibe 404 y el propio operador, 403. El subcontratista, 403 siempre: no hay nada suyo acá.
 */
export function exigirFiscalizador(deps: DependenciasDeAcceso, usuario: Usuario, recurso?: Recurso): void {
  const detalle = "Lo registra el concesionario";
  const { roles } = usuario;
  if (roles.includes("subcontratista")) throw prohibido(detalle);
  if (recurso) exigir(usuario, "escribir", recurso);
  if (!puedeGestionarCriterios(usuario, deps.concesion.empresa)) throw prohibido(detalle);
  // Lo de toda la concesión no lo toca un concesionario acotado a algunas líneas o ramales.
  if (!recurso) exigir(usuario, "escribir", { tipo: "Concesión", empresa: deps.concesion.empresa });
}

/** Error de PostgreSQL por violar una restricción de unicidad. */
export const esDuplicado = (error: unknown) => (error as { code?: string } | null)?.code === "23505";
