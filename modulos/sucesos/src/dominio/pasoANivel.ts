// Después de un accidente en un paso a nivel o un cruce irregular (SO-PE-001 V.3.3.2 a V.3.3.4; REQ-SUC-032):
// Infraestructura releva el paso con el mayor detalle y corrige las deficiencias después de documentarlas; si es un
// cruce irregular, Vía y Obras lo cierra con fotos, documentos y constancia de escribano. Sucesos emite la orden (el
// evento que abre la orden de trabajo en mantenimiento) y registra el cierre; la baja del cruce la hace red
// ferroviaria al escuchar `sucesos.cruce-irregular-cerrado`.
import { ErrorDeDominio } from "@crm/nucleo";
import { accidenteEnPasoANivel, type SucesoParaExpediente } from "./expediente.ts";

export type Orden = "relevamiento" | "cierre";

export type OrdenDePaso = {
  orden: Orden;
  /** Quién la cumple. */
  area: "infraestructura" | "via_y_obras";
  norma: string;
  descripcion: string;
};

export const ORDENES_DE_PASO: Record<Orden, OrdenDePaso> = {
  relevamiento: {
    orden: "relevamiento",
    area: "infraestructura",
    // SO-PE-001 V.3.3.3: Infraestructura releva el paso a nivel con el mayor detalle posible.
    norma: "SO-PE-001 V.3.3.3",
    descripcion: "Relevar el paso con el mayor detalle y corregir las deficiencias después de documentarlas",
  },
  cierre: {
    orden: "cierre",
    area: "via_y_obras",
    // SO-PE-001 V.3.3.4: Vía y Obras cierra el cruce irregular con fotos, documentos y constancia de escribano.
    norma: "SO-PE-001 V.3.3.4",
    descripcion: "Cerrar el cruce irregular con fotos, documentos y constancia de escribano",
  },
};

/** Las órdenes que abre el suceso: ninguna fuera del paso o en un incidente; el cierre, solo en el cruce irregular. */
export function ordenesDePaso(s: SucesoParaExpediente): OrdenDePaso[] {
  if (!accidenteEnPasoANivel(s)) return [];
  return s.pasoANivel === "cruce_irregular"
    ? [ORDENES_DE_PASO.relevamiento, ORDENES_DE_PASO.cierre]
    : [ORDENES_DE_PASO.relevamiento];
}

/**
 * SO-PE-001 V.3.3.4: se cierra el cruce irregular de un accidente, después del suceso y no a futuro. La constancia de
 * escribano la exige el caso de uso con `faltantesDelExpediente(…, "cierre")`.
 */
export function validarCierreDelCruce(
  s: SucesoParaExpediente,
  cierre: { cerradoEn: Date; horaSuceso: Date; ahora: Date },
): void {
  if (!accidenteEnPasoANivel(s) || s.pasoANivel !== "cruce_irregular") {
    throw new ErrorDeDominio({
      codigo: "sin-cruce-irregular",
      titulo: "El suceso no es un accidente en un cruce irregular",
      detalle: "Solo se cierra un cruce irregular después de un accidente en él (SO-PE-001 V.3.3.4)",
    });
  }
  const en = cierre.cerradoEn;
  const mensaje =
    !(en instanceof Date) || Number.isNaN(en.getTime())
      ? "No es un instante válido"
      : en.getTime() < cierre.horaSuceso.getTime()
        ? "No puede ser anterior a la hora del suceso"
        : en.getTime() > cierre.ahora.getTime()
          ? "No puede estar en el futuro"
          : null;
  if (mensaje) {
    throw new ErrorDeDominio({
      codigo: "validacion",
      titulo: "El cierre del cruce no es válido",
      errores: [{ campo: "cerradoEn", mensaje }],
    });
  }
}
