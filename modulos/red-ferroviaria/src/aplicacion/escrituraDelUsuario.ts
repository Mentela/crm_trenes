// Quién escribe en la red por HTTP (T1-379; plan/decisiones.md, 2026-12-22, «Quién carga y quién cambia la red»): el
// concesionario, con alcance sobre la línea o el ramal. La AC, la CNRT y los demás roles solo leen. A diferencia de las
// lecturas, que responden 404 a lo que está fuera del alcance, una escritura ajena responde 403: las líneas y los
// ramales están en el pliego, que es público, y quien carga tiene que saber por qué se le rechaza.
import type { Kysely } from "@crm/db";
import {
  dentroDeAlcance,
  rolesDelConcesionarioValidos,
  rolPermite,
  SIN_RESTRICCION,
  tieneRol,
  type Usuario,
} from "@crm/identidad";
import { ErrorDeDominio, prohibido, type Reloj, relojDelSistema } from "@crm/nucleo";
import { motivoObligatorio, type TablasDeRed } from "@crm/red";
import type { Conexion } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import type { Capa } from "../dominio/capas.ts";
import { textoNoAdmitido } from "../dominio/cargaInicial.ts";
import { camposQueLaBaseNoAdmite } from "../dominio/inventarioDeInicio.ts";
import { laDecideElRtv } from "../dominio/rtv.ts";
import { type ErrorDeCampo, type FechaCivil, fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import { type KmDesdeUnDia, kmQueMantiene } from "./kmQueMantiene.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

export type TablasDeEscritura = TablasDeRedFerroviaria &
  Pick<TablasDeRed, "red.lineas" | "red.ramales" | "red.estaciones">;

export type DependenciasDeEscritura = {
  db: Kysely<TablasDeEscritura>;
  /** La empresa del concesionario: solo sus usuarios escriben en la red. */
  empresaConcesionaria: string;
  /** De dónde sale «hoy»; por omisión, el del sistema. */
  reloj?: Reloj;
};

export const contextoDe = (usuario: Usuario): ContextoDeEscritura => ({ actor: `usuario:${usuario.id}` });

/**
 * El usuario es del concesionario y su alcance cubre la empresa, la línea y el ramal; sin `ramal`, la línea entera: un
 * alcance restringido a ciertos ramales no alcanza (contrato 7.2.10.2). Si no, 403.
 */
export function exigirEscrituraDeLaRed(
  usuario: Usuario,
  empresaConcesionaria: string,
  recurso: { linea: string; ramal?: string },
): void {
  exigirConcesionarioDeLaRed(usuario, empresaConcesionaria);
  if (!dentroDeAlcance(usuario, { tipo: "Red", empresa: empresaConcesionaria, ...recurso })) {
    throw prohibido(
      recurso.ramal === undefined
        ? `Tu alcance no cubre la línea ${recurso.linea} entera`
        : `Tu alcance no cubre el ramal ${recurso.ramal} de ${recurso.linea}`,
    );
  }
}

/**
 * Dónde está lo que se pide, sin contarle a quien tiene un alcance restringido si existe lo que no ve (T1-422; contrato
 * 7.2.10.2): para él, lo ajeno y lo que no está en la red responden el mismo 403. A quien ve toda la red, lo que no está le
 * responde 404.
 */
export async function ubicarSinDelatar<D extends { linea: string; ramal?: string }>(
  usuario: Usuario,
  empresaConcesionaria: string,
  que: string,
  ubicar: () => Promise<D>,
): Promise<D> {
  const ajeno = () => prohibido(`Tu alcance no cubre ${que}, o no está en la red`);
  const { lineas, ramales } = usuario.alcance;
  let donde: D;
  try {
    donde = await ubicar();
  } catch (error) {
    const veTodo = lineas === SIN_RESTRICCION && ramales === SIN_RESTRICCION;
    throw error instanceof ErrorDeDominio && error.estado === 404 && !veTodo ? ajeno() : error;
  }
  const { linea, ramal } = donde;
  if (!dentroDeAlcance(usuario, { tipo: "Red", empresa: empresaConcesionaria, linea, ramal })) throw ajeno();
  return donde;
}

/** Con el rol `concesionario` y de su empresa: solo él ve el motivo y el autor de una baja (T1-514). */
export const esDelConcesionario = (usuario: Usuario, empresaConcesionaria: string): boolean =>
  tieneRol(usuario, "concesionario") &&
  rolesDelConcesionarioValidos(usuario) &&
  usuario.empresa === empresaConcesionaria;

/** El rol y la empresa, sin mirar todavía de qué línea es: va antes de leer nada. */
export function exigirConcesionarioDeLaRed(usuario: Usuario, empresaConcesionaria: string): void {
  if (!esDelConcesionario(usuario, empresaConcesionaria) || !rolPermite(usuario, "escribir")) {
    throw prohibido("La red la carga y la corrige el concesionario; los demás solo la leen");
  }
}

/** Dónde se escribe: la línea, el ramal y, en un segmento de las capas de la vía, su capa y los km que se tocan. */
export type LugarDeLaEscritura = {
  linea: string;
  ramal?: string;
  capa?: Capa;
  /** Se lee solo si hace falta, y con el candado de la línea tomado. */
  km?: () => Promise<readonly KmDesdeUnDia[]>;
};

/** La transacción en la que se escribe y el día de hoy en Argentina. */
export type Ahora = { trx: Conexion; hoy: FechaCivil };

/**
 * Quién puede escribir: `antes`, sin leer nada, y `ahi`, cuando ya se sabe de dónde es. Los dos lanzan 403. `ahi` va con el
 * candado de la línea tomado: el responsable de los km que mira no puede cambiar hasta que termine la escritura.
 */
export type QuienEscribe = {
  antes(usuario: Usuario, empresaConcesionaria: string): void;
  ahi(usuario: Usuario, empresaConcesionaria: string, donde: LugarDeLaEscritura, ahora: Ahora): Promise<void>;
};

export const ahoraEn = (trx: Conexion, { reloj = relojDelSistema }: Pick<DependenciasDeEscritura, "reloj">): Ahora => ({
  trx,
  hoy: fechaCivilEnArgentina(reloj.ahora()),
});

/** Lo de toda la red: el concesionario, con su alcance. */
export const EL_CONCESIONARIO: QuienEscribe = {
  antes: exigirConcesionarioDeLaRed,
  ahi: async (usuario, empresaConcesionaria, { linea, ramal }) =>
    exigirEscrituraDeLaRed(usuario, empresaConcesionaria, { linea, ...(ramal === undefined ? {} : { ramal }) }),
};

/**
 * El subcontratista de ramal. Sus ramales salen de los responsables de la red (ADR 0009 §4), que lo dejan siempre con una
 * lista: sin ella no se sabe cuáles administra, y no entra a ninguno. La lista junta los que mantiene y los que solo
 * opera: para escribir se mira además qué km mantiene (`kmQueMantiene`).
 */
function ramalesQueAdministra(usuario: Usuario): readonly string[] {
  const { empresas, ramales } = usuario.alcance;
  const administra = tieneRol(usuario, "subcontratista") && rolPermite(usuario, "escribir") && empresas.length > 0;
  return administra && ramales !== SIN_RESTRICCION ? ramales : [];
}

/**
 * Las capas de la vía: además del concesionario, el subcontratista fija la velocidad máxima y la carga por eje de los
 * ramales que administra (T2-01; contrato 21.1.1; REQ-ACC-030), y ninguna otra capa. Lo hace porque mantiene la vía: su
 * empresa tiene que tener hoy el mantenimiento de todos los km que toca, y con solo la circulación no alcanza. El operador escribe en otros módulos
 * con la misma línea en su alcance: por eso se mira el rol (anexo IV 5.2).
 */
export const QUIEN_ESCRIBE_LAS_CAPAS: QuienEscribe = {
  antes(usuario, empresaConcesionaria) {
    if (ramalesQueAdministra(usuario).length > 0 && !tieneRol(usuario, "concesionario")) return;
    exigirConcesionarioDeLaRed(usuario, empresaConcesionaria);
  },
  async ahi(usuario, empresaConcesionaria, donde, ahora) {
    const suyos = ramalesQueAdministra(usuario);
    if (suyos.length === 0 || tieneRol(usuario, "concesionario")) {
      return EL_CONCESIONARIO.ahi(usuario, empresaConcesionaria, donde, ahora);
    }
    const { lineas } = usuario.alcance;
    const deSuLinea = lineas === SIN_RESTRICCION || lineas.includes(donde.linea);
    const esSuya = donde.capa !== undefined && laDecideElRtv(donde.capa);
    const { ramal, km } = donde;
    if (!esSuya || !deSuLinea || ramal === undefined || km === undefined || !suyos.includes(ramal)) {
      throw ajenoAlSubcontratista();
    }
    const mantiene = await kmQueMantiene(ahora.trx, { empresa: usuario.empresa, ramal, hoy: ahora.hoy });
    if (!mantiene(await km())) throw ajenoAlSubcontratista();
  },
};

/** El mismo 403 para lo ajeno y para lo que no existe: no le cuenta qué hay en los ramales que no administra. */
const ajenoAlSubcontratista = () =>
  prohibido("El subcontratista solo fija la velocidad máxima y la carga por eje de los ramales que administra");

/** `ubicar`, sin que un 404 le diga a un subcontratista que algo ajeno no existe (contrato 7.2.10.2). */
export async function ubicarParaEscribir<D>(usuario: Usuario, ubicar: () => D | Promise<D>): Promise<D> {
  try {
    return await ubicar();
  } catch (error) {
    const esAjeno = error instanceof ErrorDeDominio && error.estado === 404 && ramalesQueAdministra(usuario).length > 0;
    throw esAjeno ? ajenoAlSubcontratista() : error;
  }
}

/** Un texto con U+0000 o con un surrogate suelto responde 400 con su campo, y no un error de la base. */
export function exigirTextosAdmitidos(entrada: unknown): void {
  const errores: ErrorDeCampo[] = [];
  camposQueLaBaseNoAdmite(entrada, "", errores);
  if (errores.length > 0) throw textoNoAdmitido(errores);
}

/** El motivo de una corrección, obligatorio (`motivo-obligatorio`, 422; contrato 5.4.2). */
export function exigirMotivo(motivo: unknown): string {
  const texto = typeof motivo === "string" ? motivo.trim() : "";
  if (texto === "") throw motivoObligatorio();
  return texto;
}
