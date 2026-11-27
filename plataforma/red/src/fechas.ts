// Fecha de vigencia de la red (REQ-RED-033): fecha civil 'AAAA-MM-DD', siempre explícita (ADR 0009 §2: sin «ahora»
// implícito). Una versión rige desde su `vigente_desde` inclusive hasta su `vigente_hasta` (la baja) exclusive.
import { sql } from "@crm/db";
import { ubicacionInvalida } from "./errores.ts";

/** Fecha civil 'AAAA-MM-DD'. */
export type FechaDeVigencia = string;

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Valida una fecha 'AAAA-MM-DD' que exista en el calendario; `campo` la nombra en el error. */
export function validarFecha(fecha: FechaDeVigencia, campo = "fecha"): void {
  const instante = typeof fecha === "string" && RE_FECHA.test(fecha) ? Date.parse(`${fecha}T12:00:00Z`) : Number.NaN;
  // Date.parse rechaza un mes 13 pero acepta un 30 de febrero (lo corre al 1 de marzo): por eso la vuelta a texto.
  const valida = !Number.isNaN(instante) && new Date(instante).toISOString().slice(0, 10) === fecha;
  if (!valida) {
    throw ubicacionInvalida(`"${String(fecha)}" no es una fecha AAAA-MM-DD válida`, [
      { campo, mensaje: "La fecha va como AAAA-MM-DD" },
    ]);
  }
}

/** Condición SQL «la versión de alias `alias` rige en `fecha`». Usa el índice de la restricción de exclusión. */
export const vigenteEn = (alias: string, fecha: FechaDeVigencia) =>
  sql<boolean>`daterange(${sql.ref(`${alias}.vigente_desde`)}, ${sql.ref(`${alias}.vigente_hasta`)}) @> ${fecha}::date`;
