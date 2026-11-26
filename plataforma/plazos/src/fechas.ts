// Fechas civiles en hora argentina. Argentina usa UTC−3 todo el año (sin horario de verano desde 2009),
// así que alcanza con un desplazamiento fijo. Un plazo en días se cuenta por fecha civil argentina, no UTC:
// algo notificado el lunes a las 23:30 en Buenos Aires ya es martes en UTC.
import { plazoInvalido } from "./errores.ts";

/** Fecha civil argentina 'AAAA-MM-DD'. */
export type FechaCivil = string;

const DESPLAZAMIENTO_AR_MS = -3 * 3_600_000;
const DIA_MS = 86_400_000;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function esFechaCivil(texto: string): boolean {
  if (!RE_FECHA.test(texto)) return false;
  const t = Date.parse(`${texto}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === texto;
}

export function validarFecha(fecha: FechaCivil, campo = "fecha"): FechaCivil {
  if (!esFechaCivil(fecha)) throw plazoInvalido(campo, `"${fecha}" no es una fecha AAAA-MM-DD válida`);
  return fecha;
}

export function validarInstante(instante: Date, campo = "instante"): Date {
  if (!(instante instanceof Date) || Number.isNaN(instante.getTime()))
    throw plazoInvalido(campo, "No es un instante válido");
  return instante;
}

/** Fecha civil argentina de un instante. */
export function fechaCivilAR(instante: Date): FechaCivil {
  validarInstante(instante);
  return new Date(instante.getTime() + DESPLAZAMIENTO_AR_MS).toISOString().slice(0, 10);
}

export function sumarDias(fecha: FechaCivil, dias: number): FechaCivil {
  validarFecha(fecha);
  return new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10);
}

/** 0 = domingo … 6 = sábado. */
export function diaSemana(fecha: FechaCivil): number {
  return new Date(`${validarFecha(fecha)}T12:00:00Z`).getUTCDay();
}

export function inicioDelDiaAR(fecha: FechaCivil): Date {
  return new Date(`${validarFecha(fecha)}T00:00:00.000-03:00`);
}

/** Último instante del día: los plazos en días vencen a la medianoche (CCyC art. 6). */
export function finDelDiaAR(fecha: FechaCivil): Date {
  return new Date(`${validarFecha(fecha)}T23:59:59.999-03:00`);
}
