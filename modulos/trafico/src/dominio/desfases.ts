// La marca de desfase y el día de su listado (REQ-TRA-036; T2-88). Reglas puras.
//
// Reglamento operativo de San Martín y Urquiza, art. 30 y 32: se opera con la hora oficial y un reloj se ajusta si
// difiere en más de 30 segundos. Belgrano, art. 135: prevalece la hora de tráfico, que acá es la de recepción.
import { esFechaCivil, fechaCivilAR, inicioDelDiaAR, sumarDias } from "@crm/plazos";
import { type CanalDeTransicion, FUENTES_DE_TRANSICION, type FuenteDeTransicion } from "./circulaciones.ts";
import { exigirSinErrores } from "./decision.ts";

export const UMBRAL_DE_DESFASE_SEGUNDOS = 30;

/** Las fuentes de un dato que llega de afuera, con su propia hora: todas menos la programación, que se hace acá. */
export const FUENTES_EXTERNAS = FUENTES_DE_TRANSICION.filter((f): f is CanalDeTransicion => f !== "cct");

/**
 * Los segundos entre la hora de origen y la de recepción si pasan de 30; `null` si no, o si no es un dato externo.
 * Positivos: la hora de origen está adelantada, y eso solo lo explica un reloj o un error al escribirla. Negativos:
 * también puede ser un aviso que llegó tarde.
 *
 * Es la regla escrita; la marca la guarda la base (migración 0006), y un test compara las dos. Las respuestas leen la
 * guardada: `Date` llega al milisegundo y la base al microsegundo, así que recalcularla podría contradecir al filtro.
 */
export function desfaseEnSegundos(fuente: FuenteDeTransicion, origen: Date, recepcion: Date): number | null {
  if (fuente === "cct") return null;
  const segundos = (origen.getTime() - recepcion.getTime()) / 1000;
  return Math.abs(segundos) > UMBRAL_DE_DESFASE_SEGUNDOS ? segundos : null;
}

/**
 * El día del listado en la hora oficial argentina: el pedido, u hoy. Uno que no existe o que todavía no llegó, 422: su
 * listado vacío parecería decir que no hubo desfases. `hasta` ya es del día siguiente.
 */
export function diaDe(pedido: string | undefined, ahora: Date): { dia: string; desde: Date; hasta: Date } {
  const hoy = fechaCivilAR(ahora);
  const dia = pedido ?? hoy;
  const exigirDia = (vale: boolean, mensaje: string) =>
    exigirSinErrores(vale ? [] : [{ campo: "dia", mensaje }], "El listado de desfases", "dia-invalido");
  exigirDia(esFechaCivil(dia), "Una fecha que exista, como 2027-03-01");
  exigirDia(dia <= hoy, `Ese día todavía no llegó: hoy es ${hoy}`);
  return { dia, desde: inicioDelDiaAR(dia), hasta: inicioDelDiaAR(sumarDias(dia, 1)) };
}
