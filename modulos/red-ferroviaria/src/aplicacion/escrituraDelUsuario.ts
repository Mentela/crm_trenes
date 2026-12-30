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
import { ErrorDeDominio, prohibido, type Reloj } from "@crm/nucleo";
import { motivoObligatorio, type TablasDeRed } from "@crm/red";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { textoNoAdmitido } from "../dominio/cargaInicial.ts";
import { camposQueLaBaseNoAdmite } from "../dominio/inventarioDeInicio.ts";
import type { ErrorDeCampo } from "../dominio/vigencia.ts";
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
