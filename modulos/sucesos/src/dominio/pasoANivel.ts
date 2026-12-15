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

/** Lo que dice red ferroviaria de un paso a nivel por su id, a la fecha del cierre (`ConsultasDeRed.pasoANivel`). */
export type PasoDeLaRed = { linea: string; ramal: string; km: number; vigente: boolean };

/** El km al metro, la precisión del maestro de pasos a nivel: 312.75 y 312.750 son el mismo km. */
const metros = (km: number) => Math.round(km * 1000);

const cruceRechazado = (codigo: string, titulo: string, mensaje: string) =>
  new ErrorDeDominio({ codigo, titulo, errores: [{ campo: "cruceId", mensaje }] });

/**
 * SO-PE-001 V.3.3.4 y T1-118: el `cruceId` del cierre tiene que ser un paso a nivel de la red que rija a la fecha del
 * cierre, en la línea, el ramal y el mismo km del suceso. Red ferroviaria da de baja ese PaN al escuchar el cierre
 * (REQ-RED-014): sin este control, quien escribe un suceso podría publicar la baja de cualquier PaN del maestro. La
 * tolerancia es la igualdad exacta (al metro), el mismo criterio que aplica el suscriptor (`cruce-en-otro-km`); ningún
 * artículo fija otra. Interpretación: validar con el asesor.
 */
export function validarCruceDelCierre(
  suceso: { linea: string; ramal: string; km: number },
  _cruceId: string,
  paso: PasoDeLaRed | null,
): void {
  // Los mensajes son fijos: no muestran la línea, el ramal ni el km del PaN encontrado, para que la ruta no sirva de
  // oráculo del maestro de PaN de otras líneas o ramales (fuera del alcance de quien cierra). Por lo mismo, la línea
  // y el ramal se revisan antes que la vigencia: un PaN ajeno responde `cruce-de-otro-ramal` esté vigente o no.
  if (!paso) {
    throw cruceRechazado(
      "cruce-inexistente",
      "El cruce no existe en la red ferroviaria",
      "No hay un paso a nivel con ese id en la red ferroviaria",
    );
  }
  if (paso.linea !== suceso.linea || paso.ramal !== suceso.ramal) {
    throw cruceRechazado(
      "cruce-de-otro-ramal",
      "El cruce está en otra línea o en otro ramal",
      "El paso a nivel no corresponde a la línea y el ramal del suceso",
    );
  }
  if (!paso.vigente) {
    throw cruceRechazado(
      "cruce-dado-de-baja",
      "El cruce no está vigente en la red ferroviaria",
      "El paso a nivel no regía el día del cierre",
    );
  }
  if (metros(paso.km) !== metros(suceso.km)) {
    throw cruceRechazado("cruce-en-otro-km", "El cruce está en otro km", "El paso a nivel no está en el km del suceso");
  }
}
