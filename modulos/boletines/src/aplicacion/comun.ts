// Piezas que comparten los casos de uso de boletines: dependencias, quién es la concesionaria y los topes de los listados.
import type { Kysely, Transaction } from "@crm/db";
import {
  type Alcance,
  type Ambito,
  filtroDeAlcance,
  rolesDelConcesionarioValidos,
  SIN_RESTRICCION,
  tieneRol,
  type Usuario,
} from "@crm/identidad";
import { prohibido, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeBoletines } from "../db/esquema.ts";
import { LINEAS_DE_LA_CONCESION } from "../dominio/catalogos.ts";

export type Db = Kysely<TablasDeBoletines>;
export type Trx = Transaction<TablasDeBoletines>;

export type DependenciasDeBoletines = {
  db: Db;
  /** La empresa concesionaria, como en el token (`CONCESION_EMPRESA`). */
  concesion: { empresa: string };
  /** De dónde salen la hora de emisión y «hoy»; por defecto, el del sistema. */
  reloj?: Reloj;
};

export const ahoraDe = ({ reloj }: { reloj?: Reloj | undefined }) => (reloj ?? relojDelSistema).ahora();
export const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

/** Contrato 7.2.10.2: el concesionario se separa de sus subcontratistas y de los operadores; con los dos roles no lo es. */
const esLaConcesionaria = ({ concesion }: DependenciasDeBoletines, usuario: Usuario) =>
  tieneRol(usuario, "concesionario") && rolesDelConcesionarioValidos(usuario) && usuario.empresa === concesion.empresa;

/** 403 a quien no es de la concesionaria. */
export function exigirConcesionaria(deps: DependenciasDeBoletines, usuario: Usuario, detalle: string): void {
  if (!esLaConcesionaria(deps, usuario)) throw prohibido(detalle);
}

/** Lo que tiene a cargo de las líneas de la concesión. */
const deLaConcesion = (lineas: Ambito): Ambito =>
  LINEAS_DE_LA_CONCESION.filter((linea) => lineas === SIN_RESTRICCION || lineas.includes(linea));

/**
 * El usuario con cada alcance con que lee boletines: ve lo que entra en alguno. SO-001 IV.3.1.3: la información de un
 * incidente es confidencial, así que hasta que T2-71 defina los destinatarios lo ve quien ya puede ver ese suceso (la misma empresa, línea y ramal) y la
 * concesionaria, que es de quien es el centro de control, sea de quien sea el suceso, en las líneas y ramales que tenga. El de
 * una línea que no es de la concesión, solo quien en la concesionaria tenga toda la concesión a cargo.
 */
export function lectoresDeBoletines(deps: DependenciasDeBoletines, usuario: Usuario): Usuario[] {
  if (!esLaConcesionaria(deps, usuario)) return [usuario];
  const { lineas, ramales } = usuario.alcance;
  const todaLaConcesion = lineas === SIN_RESTRICCION && ramales === SIN_RESTRICCION;
  const alcance: Alcance = {
    empresas: SIN_RESTRICCION,
    lineas: todaLaConcesion ? lineas : deLaConcesion(lineas),
    ramales,
  };
  return [usuario, { ...usuario, alcance }];
}

/** Alcance para leer un listado, o 403 si ningún rol lo permite. */
export function alcanceDeLectura(usuario: Usuario): Alcance {
  const alcance = filtroDeAlcance(usuario, "leer");
  if (!alcance) throw prohibido();
  return alcance;
}

/** Límite de un listado: 50 por omisión, hasta 200. */
export const limiteDeListado = (limite: number | undefined) => Math.min(Math.max(Math.trunc(limite ?? 50), 1), 200);

/** La página y el id desde donde sigue. Recibe una fila de más, que dice si hay otra página. */
export function paginar<F extends { id: string }>(
  filas: F[],
  limite: number,
): { pagina: F[]; siguiente: string | null } {
  const pagina = filas.slice(0, limite);
  return { pagina, siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null };
}
