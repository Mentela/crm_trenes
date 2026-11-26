// Relojes vencidos por módulo (docs/arquitectura.md#observabilidad: alertas sobre relojes vencidos). La lectura la
// da quien sabe contarlos (cada módulo con @crm/plazos); acá solo se publica como métrica para el colector.
import type { ObservableResult } from "@opentelemetry/api";
import type { Observabilidad } from "./observabilidad.ts";

export const METRICA_RELOJES_VENCIDOS = "crm.relojes.vencidos";

export type RelojesVencidos = { modulo: string; cantidad: number };
export type LeerRelojesVencidos = () => readonly RelojesVencidos[] | Promise<readonly RelojesVencidos[]>;

/**
 * Publica `crm.relojes.vencidos` por módulo, leyendo en cada recolección (cada intervalo de exportación). Si la lectura
 * falla, esa recolección no informa relojes y el error va a `alFallar`; el resto de las métricas sale igual.
 * Devuelve la función que deja de observar. Sin exportador no lee nunca.
 */
export function observarRelojesVencidos(
  obs: Observabilidad,
  leer: LeerRelojesVencidos,
  alFallar?: (error: unknown) => void,
): () => void {
  const medidor = obs.meter.createObservableGauge(METRICA_RELOJES_VENCIDOS, {
    description: "Relojes de plazo vencidos y sin cumplir, por módulo",
    unit: "{reloj}",
  });
  const observar = async (resultado: ObservableResult) => {
    try {
      for (const { modulo, cantidad } of await leer()) resultado.observe(cantidad, { modulo });
    } catch (error) {
      alFallar?.(error);
    }
  };
  medidor.addCallback(observar);
  return () => medidor.removeCallback(observar);
}
