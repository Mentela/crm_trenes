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
 * también puede ser un aviso que llegó tarde. La base hace la misma cuenta (migración 0006).
 */
export function desfaseEnSegundos(fuente: FuenteDeTransicion, origen: Date, recepcion: Date): number | null {
  if (fuente === "cct") return null;
  const segundos = (origen.getTime() - recepcion.getTime()) / 1000;
  return Math.abs(segundos) > UMBRAL_DE_DESFASE_SEGUNDOS ? segundos : null;
}

/** El día del listado en la hora oficial argentina: el pedido, u hoy. `hasta` ya es del día siguiente. */
export function diaDe(pedido: string | undefined, ahora: Date): { dia: string; desde: Date; hasta: Date } {
  const dia = pedido ?? fechaCivilAR(ahora);
  exigirSinErrores(
    esFechaCivil(dia) ? [] : [{ campo: "dia", mensaje: "Una fecha que exista, como 2027-03-01" }],
    "El listado de desfases",
    "dia-invalido",
  );
  return { dia, desde: inicioDelDiaAR(dia), hasta: inicioDelDiaAR(sumarDias(dia, 1)) };
}
