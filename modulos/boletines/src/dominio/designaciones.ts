// Reglas de las designaciones (ADR 0012, punto 2): quién cumple cada función que el reglamento reserva a una persona, en qué
// línea y desde y hasta qué día. Los días son de la Argentina, los dos incluidos. «Hoy» llega como parámetro.
import { conflicto, ErrorDeDominio, prohibido } from "@crm/nucleo";
import { esFechaCivil } from "@crm/plazos";

export type Vigencia = {
  /** `AAAA-MM-DD`. */
  vigenteDesde: string;
  /** `AAAA-MM-DD`, incluido; `null`, hasta que se revoca. */
  vigenteHasta: string | null;
};
export type EstadoDeVigencia = Vigencia & { revocadaEn: string | null };

/** Vale del primer al último día. Revocada, no vale más. */
export const estaVigente = ({ vigenteDesde, vigenteHasta, revocadaEn }: EstadoDeVigencia, hoy: string): boolean =>
  revocadaEn === null && vigenteDesde <= hoy && (vigenteHasta === null || hoy <= vigenteHasta);

/**
 * Con qué se compara a una persona en todo el módulo: su id sin mayúsculas. La base usa la misma regla
 * (`boletines.clave_de_persona`): por eso van letra por letra y la `İ` turca da `i`.
 */
const claveDePersona = (usuarioId: string) =>
  Array.from(usuarioId.trim().replaceAll("İ", "i"), (letra) => letra.toLowerCase()).join("");
export const esLaMismaPersona = (a: string, b: string) => claveDePersona(a) === claveDePersona(b);

/** ADR 0012: nadie crea, revoca ni cambia la vigencia de una designación propia. El mismo id en mayúsculas es él mismo. */
export function exigirQueNoSeaPropia(usuarioId: string, designado: string): void {
  if (esLaMismaPersona(usuarioId, designado)) {
    throw prohibido("Nadie crea, revoca ni cambia la vigencia de una designación propia: la hace otra persona");
  }
}

const invalida = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "designacion-invalida",
    titulo: "La designación no es válida",
    estado: 422,
    errores: [{ campo, mensaje }],
  });

/** Una designación empieza hoy o después: no respalda actos anteriores a ella. */
export function validarVigencia({ vigenteDesde, vigenteHasta }: Vigencia, hoy: string): void {
  if (!esFechaCivil(vigenteDesde)) throw invalida("vigenteDesde", "Fecha que existe, como AAAA-MM-DD");
  if (vigenteHasta !== null && !esFechaCivil(vigenteHasta)) {
    throw invalida("vigenteHasta", "Fecha que existe, como AAAA-MM-DD");
  }
  if (vigenteDesde < hoy) throw invalida("vigenteDesde", "No puede ser anterior a hoy");
  if (vigenteHasta !== null && vigenteHasta < vigenteDesde) {
    throw invalida("vigenteHasta", "No puede ser anterior al comienzo");
  }
}

export type CambioDeVigencia = Partial<Vigencia>;

/**
 * La vigencia nueva. Los días que ya corrieron no se reescriben: el comienzo cambia solo si no llegó, el fin no va antes de
 * hoy, y una designación vencida o revocada no revive (409). Para cortarla en el momento se revoca.
 */
export function cambiarVigencia(antes: EstadoDeVigencia, cambio: CambioDeVigencia, hoy: string): Vigencia {
  exigirSinRevocar(antes);
  if (antes.vigenteHasta !== null && antes.vigenteHasta < hoy) {
    throw conflicto("La designación ya venció: hace falta otra");
  }
  const despues = {
    vigenteDesde: cambio.vigenteDesde ?? antes.vigenteDesde,
    vigenteHasta: cambio.vigenteHasta === undefined ? antes.vigenteHasta : cambio.vigenteHasta,
  };
  if (despues.vigenteDesde === antes.vigenteDesde && despues.vigenteHasta === antes.vigenteHasta) {
    throw invalida("vigenteHasta", "Indicá qué día cambia");
  }
  if (antes.vigenteDesde > hoy) {
    validarVigencia(despues, hoy);
    return despues;
  }
  if (despues.vigenteDesde !== antes.vigenteDesde) {
    throw invalida("vigenteDesde", "Ya empezó: el comienzo no cambia");
  }
  // Ya empezó, así que el fin se controla contra hoy.
  if (despues.vigenteHasta !== null) validarVigencia({ vigenteDesde: hoy, vigenteHasta: despues.vigenteHasta }, hoy);
  return despues;
}

export function exigirSinRevocar({ revocadaEn }: { revocadaEn: string | null }): void {
  if (revocadaEn !== null) throw conflicto("La designación ya está revocada");
}
