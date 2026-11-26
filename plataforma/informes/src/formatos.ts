// Formatos de fecha y número para las plantillas, escritos a mano a propósito: Intl depende de la versión de ICU que
// trae Node y su salida cambia entre versiones (espacios, abreviaturas). Un informe tiene que poder regenerarse igual
// durante toda la concesión y 10 años más (contrato 24.3.3), así que el PDF no puede depender de eso.

/**
 * Argentina usa UTC-3 sin horario de verano desde 2009. Si eso cambia, el cambio va en versiones nuevas de las
 * plantillas: las versiones ya emitidas tienen que seguir dando el mismo PDF.
 */
const DESFASE_ARGENTINA_MS = -3 * 60 * 60 * 1000;

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const dos = (n: number) => String(n).padStart(2, "0");

/** La fecha y hora de pared en Argentina, como un Date cuyos campos UTC son los locales. */
function enArgentina(instante: Date | string): Date {
  const fecha = new Date(instante);
  if (Number.isNaN(fecha.getTime())) throw new Error(`Fecha inválida: ${String(instante)}`);
  return new Date(fecha.getTime() + DESFASE_ARGENTINA_MS);
}

/** dd/mm/aaaa */
export function fechaArgentina(instante: Date | string): string {
  const f = enArgentina(instante);
  return `${dos(f.getUTCDate())}/${dos(f.getUTCMonth() + 1)}/${f.getUTCFullYear()}`;
}

/** hh:mm (24 h) */
export function horaArgentina(instante: Date | string): string {
  const f = enArgentina(instante);
  return `${dos(f.getUTCHours())}:${dos(f.getUTCMinutes())}`;
}

/** dd/mm/aaaa hh:mm */
export function fechaHoraArgentina(instante: Date | string): string {
  return `${fechaArgentina(instante)} ${horaArgentina(instante)}`;
}

/** «lunes 1 de marzo de 2027» a partir de un día AAAA-MM-DD. */
export function diaLargo(dia: string): string {
  const [, anio, mes, numero] = (/^(\d{4})-(\d{2})-(\d{2})$/.exec(dia) ?? []).map(Number);
  const fecha = new Date(Date.UTC(anio ?? Number.NaN, (mes ?? 0) - 1, numero));
  // Date corrige en silencio el 30 de febrero: si el día o el mes no son los pedidos, el día no existe.
  if (fecha.getUTCDate() !== numero || fecha.getUTCMonth() !== (mes ?? 0) - 1) throw new Error(`Día inválido: ${dia}`);
  return `${DIAS[fecha.getUTCDay()]} ${fecha.getUTCDate()} de ${MESES[fecha.getUTCMonth()]} de ${fecha.getUTCFullYear()}`;
}

/** Número con coma decimal y punto de miles («1.234,5»). */
export function decimalArgentino(valor: number, decimales: number): string {
  if (!Number.isFinite(valor)) throw new Error(`Número inválido: ${valor}`);
  const [entera = "", fraccion] = Math.abs(valor).toFixed(decimales).split(".");
  const miles = entera.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const signo = valor < 0 && Number(`${entera}.${fraccion ?? 0}`) !== 0 ? "-" : "";
  return `${signo}${miles}${fraccion ? `,${fraccion}` : ""}`;
}
