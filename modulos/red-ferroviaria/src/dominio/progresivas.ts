// Cambio de progresivas de un tramo (REQ-RED-003). Reglas puras, sin base ni reloj.
//
// Técnico 24.1.3: las progresivas son referenciales y la AC puede cambiarlas con la Inspección de Obra; técnico
// 25.3.7.10: toda la documentación se refiere a las progresivas globales del ramal. Un cambio exige el acto que lo
// ordena y su fecha, no pisa la versión anterior (le pone la baja y crea otra, REQ-RED-033) y una ubicación guardada
// antes se sigue leyendo con la versión vigente a su fecha y se puede traducir a la nueva.
import { ErrorDeDominio } from "@crm/nucleo";
import { enMetros, normalizarKm } from "./km.ts";
import type { ExtensionDeTramo } from "./tramos.ts";
import {
  type CambioConVigencia,
  cambioInvalido,
  type ErrorDeCampo,
  type FechaCivil,
  validarCambio,
} from "./vigencia.ts";

/** Lo que pide un cambio de progresivas: los km nuevos (número o texto de un listado) y el acto con su fecha. */
export type DatosDeCambioDeProgresivas = {
  kmDesde: number | string;
  kmHasta: number | string;
  acto: string;
  actoFecha: FechaCivil;
  /** Desde cuándo rigen las progresivas nuevas; si falta, desde la fecha del acto. */
  vigenteDesde?: FechaCivil;
  /** Obligatorio si el cambio rige desde antes de hoy (retroactivo). */
  fundamento?: string | null;
};

export type CambioDeProgresivas = { kmDesde: number; kmHasta: number; cambio: CambioConVigencia };

/**
 * Valida el cambio de progresivas de la versión vigente de un tramo. Junta en un `cambio-invalido` (422) los errores
 * del acto, la vigencia y los km: el acto y su fecha son obligatorios; solo cambia la versión que rige sin baja; la
 * nueva rige después del inicio de la vigente; los km nuevos se normalizan, tienen largo y no son los mismos.
 */
export function validarCambioDeProgresivas(
  vigente: ExtensionDeTramo,
  entrada: DatosDeCambioDeProgresivas,
  opciones: { autor: string; hoy: FechaCivil },
): CambioDeProgresivas {
  const errores: ErrorDeCampo[] = [];
  let cambio: CambioConVigencia | undefined;
  try {
    // Técnico 24.1.3: las progresivas cambian por decisión de la AC, con el acto que lo ordena y su fecha.
    cambio = validarCambio(entrada, { ...opciones, exigirActo: true });
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push(...(error.errores ?? []));
  }
  const km = (valor: unknown, campo: string) => {
    try {
      return normalizarKm(valor as number | string, campo);
    } catch (error) {
      if (!(error instanceof ErrorDeDominio)) throw error;
      errores.push(...(error.errores ?? []));
      return undefined;
    }
  };
  const kmDesde = km(entrada?.kmDesde, "kmDesde");
  const kmHasta = km(entrada?.kmHasta, "kmHasta");
  if (kmDesde !== undefined && kmHasta !== undefined) {
    if (kmDesde === kmHasta) {
      errores.push({
        campo: "kmHasta",
        mensaje: "El tramo tiene que tener largo: km desde y km hasta no pueden coincidir",
      });
    } else if (enMetros(kmDesde) === enMetros(vigente.kmDesde) && enMetros(kmHasta) === enMetros(vigente.kmHasta)) {
      errores.push({
        campo: "kmHasta",
        mensaje: "Las progresivas nuevas son las mismas que las vigentes: no hay cambio",
      });
    }
  }
  if (vigente.vigenteHasta !== null) {
    errores.push({
      campo: "tramoId",
      mensaje: `Esa versión del tramo ya tiene su baja (${vigente.vigenteHasta}): solo cambia la que rige sin baja`,
    });
  } else if (cambio && cambio.vigenteDesde <= vigente.vigenteDesde) {
    // REQ-RED-033: la historia no se reescribe; la versión nueva empieza después de la que reemplaza.
    errores.push({
      campo: "vigenteDesde",
      mensaje: `Las progresivas nuevas tienen que regir después del ${vigente.vigenteDesde}, cuando empezó la versión vigente`,
    });
  }
  if (errores.length > 0) throw cambioInvalido(errores);
  return { kmDesde: kmDesde as number, kmHasta: kmHasta as number, cambio: cambio as CambioConVigencia };
}

/**
 * Traduce un km de una versión del tramo a otra (REQ-RED-003). El punto de la vía no se mueve: conserva la fracción
 * del recorrido desde el km desde, así un corrimiento suma lo mismo a cada km, una inversión de sentido lo refleja y
 * una remedición lo reparte a lo largo del tramo. El resultado va al metro.
 */
export function traducirKm(
  anterior: Pick<ExtensionDeTramo, "kmDesde" | "kmHasta">,
  nueva: Pick<ExtensionDeTramo, "kmDesde" | "kmHasta">,
  km: number,
): number {
  const desdeA = enMetros(anterior.kmDesde);
  const hastaA = enMetros(anterior.kmHasta);
  const metros = enMetros(normalizarKm(km));
  if (metros < Math.min(desdeA, hastaA) || metros > Math.max(desdeA, hastaA)) {
    throw new ErrorDeDominio({
      codigo: "ubicacion-invalida",
      titulo: "Ubicación inválida",
      estado: 400,
      detalle: `El km ${km} no está en el tramo (km ${anterior.kmDesde} a ${anterior.kmHasta})`,
      errores: [{ campo: "km", mensaje: "El km no está en el tramo que se traduce" }],
    });
  }
  const desdeN = enMetros(nueva.kmDesde);
  const hastaN = enMetros(nueva.kmHasta);
  const fraccion = (metros - desdeA) / (hastaA - desdeA);
  return Math.round(desdeN + fraccion * (hastaN - desdeN)) / 1000 + 0;
}
