// Tipos de evento y filtros de suscripción: `*` (todos), un tipo exacto o `modulo.*` (todo un módulo).

const TIPO = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const PREFIJO = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*\.\*$/;

export const tipoValido = (tipo: string) => TIPO.test(tipo);

export const filtroValido = (filtro: string) => filtro === "*" || TIPO.test(filtro) || PREFIJO.test(filtro);

/** ¿El tipo coincide con alguno de los filtros? */
export function coincide(tipo: string, filtros: readonly string[]): boolean {
  return filtros.some((f) => f === "*" || f === tipo || (f.endsWith(".*") && tipo.startsWith(f.slice(0, -1))));
}
