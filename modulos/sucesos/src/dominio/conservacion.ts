// Conservación de los registros de sucesos (REQ-SUC-016). Contrato 24.3.3 y técnico 8.4.1.1: los registros e informes
// de accidentes e incidencias se conservan durante toda la concesión y no menos de 10 años desde su terminación, o el
// plazo mayor de la ley aplicable. Cada registro lleva la fecha hasta la que se conserva (`conservar_hasta`); la base,
// además, rechaza el DELETE y que esa fecha se acorte (migraciones 0001 y 0002).

/** Años mínimos que se conservan los registros después del fin de la concesión (contrato 24.3.3). */
export const ANIOS_DE_CONSERVACION = 10;

/** Lo que sale de la configuración de la app: el fin de la concesión y, si la ley pide más, los años de conservación. */
export type ConfiguracionDeConservacion = {
  /** Fecha `AAAA-MM-DD` de terminación de la concesión. */
  finDeConcesion: string;
  /** Años después del fin de la concesión; por defecto 10 y nunca menos (técnico 8.4.1.1: «o el plazo mayor»). */
  aniosDeConservacion?: number;
};

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Fecha (`AAAA-MM-DD`) hasta la que se conserva un registro: el fin de la concesión más los años de conservación. Un
 * 29 de febrero que no existe al final pasa al 1 de marzo: «no menos de 10 años», nunca un día antes. Una
 * configuración inválida es un error de arranque, no de quien carga el suceso: lanza `Error`.
 */
export function conservarHasta({
  finDeConcesion,
  aniosDeConservacion = ANIOS_DE_CONSERVACION,
}: ConfiguracionDeConservacion): string {
  if (!Number.isInteger(aniosDeConservacion) || aniosDeConservacion < ANIOS_DE_CONSERVACION) {
    throw new Error(
      `Años de conservación inválidos: ${aniosDeConservacion} (contrato 24.3.3: no menos de 10 años desde el fin de la concesión)`,
    );
  }
  const partes = FECHA.exec(finDeConcesion);
  const fecha = partes ? new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]))) : null;
  if (!fecha || fecha.toISOString().slice(0, 10) !== finDeConcesion) {
    throw new Error(`Fin de la concesión inválido: "${finDeConcesion}" (va como AAAA-MM-DD)`);
  }
  fecha.setUTCFullYear(fecha.getUTCFullYear() + aniosDeConservacion);
  return fecha.toISOString().slice(0, 10);
}
