// Exposición de referencia a multas de un reloj del suceso (REQ-SUC-036), migrada de la demo (componentes/Reloj.tsx).
// Anexo IV 3: UP = 100 × peaje máximo vigente; anexo IV 5.2 y 5.5: las multas. Es una lectura propia que se muestra
// rotulada «exposición de referencia», nunca como monto exigible («Interpretación: validar con el asesor»).
import { type EscenarioDePeaje, upEnDolares, validarPeajeMaximo } from "./penalidades.ts";
import { evaluarRelojDelSuceso, type RelojDelSuceso } from "./relojes.ts";

/** Cómo la UI rotula la exposición: nunca «multa» ni «monto», que sugieren algo exigible. */
export const ROTULO_DE_EXPOSICION = "Exposición de referencia";

const DIA_MS = 86_400_000;

export type ExposicionDeReferencia = {
  rotulo: typeof ROTULO_DE_EXPOSICION;
  /** Siempre false: asociar el reloj a la multa es una lectura propia, no un acto de la Autoridad. */
  exigible: false;
  /** Unidades de penalización; no cambian con el peaje. */
  up: number;
  /** Días de demora contados, para una multa por día; null si es por infracción. */
  dias: number | null;
  /** Valor en US$ con el peaje máximo del escenario, al centavo. */
  usd: number;
  norma: string;
  descripcion: string;
  escenario: EscenarioDePeaje;
};

/**
 * La exposición de un reloj vencido o cumplido tarde, con el peaje máximo del escenario elegido. null si el reloj no
 * venció, se cumplió a tiempo o no tiene multa propia. Cambiar el peaje cambia los US$ y nunca las UP.
 */
export function exposicionDeReferencia(
  r: RelojDelSuceso,
  ahora: Date,
  escenario: EscenarioDePeaje,
): ExposicionDeReferencia | null {
  validarPeajeMaximo(escenario.peajeMaximo);
  if (!r.multa) return null;
  const evaluacion = evaluarRelojDelSuceso(r, ahora);
  if (evaluacion.retrasoMs === null) return null;
  // Anexo IV 5.5: una multa por día de demora cuenta cada día empezado desde el vencimiento.
  const dias = r.multa.porDia ? Math.max(1, Math.ceil(evaluacion.retrasoMs / DIA_MS)) : null;
  const up = r.multa.up * (dias ?? 1);
  return {
    rotulo: ROTULO_DE_EXPOSICION,
    exigible: false,
    up,
    dias,
    usd: upEnDolares(up, escenario.peajeMaximo),
    norma: r.multa.norma,
    descripcion: r.multa.descripcion,
    escenario,
  };
}
