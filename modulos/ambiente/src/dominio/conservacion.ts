// Conservación de los antecedentes ambientales (REQ-AMB-021). Contrato 24.3.3: se conservan durante toda la concesión
// y no menos de 10 años desde su terminación. Cada registro lleva la fecha hasta la que se conserva; la base, además,
// rechaza el DELETE (migración 0001-inalterabilidad.sql).

/** Años que se conservan los antecedentes después del fin de la concesión (contrato 24.3.3). */
export const ANIOS_DE_CONSERVACION = 10;

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Fecha (`AAAA-MM-DD`) hasta la que se conserva un registro: el fin de la concesión más 10 años. Un 29 de febrero que
 * no existe diez años después pasa al 1 de marzo: «no menos de 10 años», nunca un día antes.
 */
export function conservarHasta(finDeConcesion: string): string {
  const partes = FECHA.exec(finDeConcesion);
  const fecha = partes ? new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]))) : null;
  if (!fecha || fecha.toISOString().slice(0, 10) !== finDeConcesion) {
    throw new Error(`Fin de la concesión inválido: "${finDeConcesion}" (va como AAAA-MM-DD)`);
  }
  fecha.setUTCFullYear(fecha.getUTCFullYear() + ANIOS_DE_CONSERVACION);
  return fecha.toISOString().slice(0, 10);
}
