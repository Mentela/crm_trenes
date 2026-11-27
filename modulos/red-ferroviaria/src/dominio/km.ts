// Progresivas de la red (REQ-RED-003). Reglas puras, sin base.
//
// Técnico 25.3.7.10: toda ubicación se refiere a las progresivas globales del ramal, con resolución de 1 m (tres
// decimales de km). Los listados del pliego las imprimen en formato argentino («7.165,092»: punto de miles y coma
// decimal) y a veces con espacios; los km se normalizan sin perder las milésimas y lo que no es un km se rechaza, nunca
// se corrige en silencio (contrato 5.2.7: la información del pliego no se da por exacta). Técnico anexo III: hay
// ramales con progresivas descendentes (el F1 de Belgrano), que se aceptan con su sentido y dan las mismas longitudes
// y búsquedas que uno ascendente.
import { ErrorDeDominio } from "@crm/nucleo";
import type { ExtensionDeTramo } from "./tramos.ts";
import { esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

/** Las progresivas se guardan como `numeric(9, 3)`: hasta 999.999,999 km, en metros. */
const METROS_MAXIMOS = 1_000_000_000;

/** Un texto o un número que no es un km del ramal. */
export const kmInvalido = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "km-invalido",
    titulo: "El km no es válido",
    estado: 422,
    detalle: mensaje,
    errores: [{ campo, mensaje }],
  });

const ubicacionInvalida = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: mensaje,
    errores: [{ campo, mensaje }],
  });

/** Prefijo «km», «Km.» o «KM» que traen algunos listados. */
const RE_PREFIJO = /^km\.?\s*/i;
/** Espacios (también el duro y el angosto) que los listados usan como separador de miles. */
const RE_ESPACIOS = /[\s  ]+/g;
/** Parte entera: cifras solas o agrupadas de a tres con punto de miles. */
const RE_ENTERO = /^(\d+|\d{1,3}(\.\d{3})+)$/;
const RE_DECIMALES = /^\d+$/;

/** Km a partir de metros enteros: el número de punto flotante más cercano a la milésima exacta. */
const deMetros = (metros: number) => metros / 1000;

function metrosDeTexto(texto: string, campo: string): number {
  const original = texto;
  let resto = texto.trim().replace(RE_PREFIJO, "").replace(RE_ESPACIOS, "");
  const negativo = resto.startsWith("-");
  if (negativo) resto = resto.slice(1);
  const noEsKm = () =>
    kmInvalido(campo, `${campo}: «${original}» no es un km (por ejemplo 7.165,092: punto de miles y coma decimal)`);

  let entero: string;
  let decimales = "";
  const partes = resto.split(",");
  if (partes.length > 2) throw noEsKm();
  if (partes.length === 2) {
    [entero, decimales] = partes as [string, string];
    if (!RE_DECIMALES.test(decimales)) throw noEsKm();
  } else {
    entero = resto;
    // Sin coma, un único punto es decimal (como en un CSV), salvo que deje tres cifras detrás de un grupo de una a
    // tres: «1.200» puede ser 1200 km o 1,2 km, y no se adivina.
    const puntos = resto.split(".");
    if (puntos.length === 2) {
      const [antes, despues] = puntos as [string, string];
      if (/^\d{1,3}$/.test(antes) && /^\d{3}$/.test(despues)) {
        throw kmInvalido(
          campo,
          `${campo}: «${original}» es ambiguo (punto de miles o decimal): escribilo con coma decimal, como 1.200,000 o 1,200`,
        );
      }
      if (!RE_DECIMALES.test(antes) || !RE_DECIMALES.test(despues)) throw noEsKm();
      entero = antes;
      decimales = despues;
    }
  }
  if (!RE_ENTERO.test(entero)) throw noEsKm();
  // Más de tres decimales solo si sobran ceros: la resolución es 1 m y no se redondea en silencio.
  const sobrantes = decimales.slice(3);
  if (/[^0]/.test(sobrantes)) {
    throw kmInvalido(campo, `${campo}: «${original}» tiene más precisión que el metro (tres decimales de km)`);
  }
  const metros = Number(entero.replaceAll(".", "")) * 1000 + Number(decimales.slice(0, 3).padEnd(3, "0"));
  if (metros >= METROS_MAXIMOS) throw kmInvalido(campo, `${campo}: el km va de -999.999,999 a 999.999,999`);
  return negativo ? -metros : metros;
}

/**
 * Normaliza un km de un listado o de una entrada: acepta un número o un texto con punto de miles, coma decimal,
 * espacios y el prefijo «km». Devuelve el km con sus milésimas exactas; rechaza (`km-invalido`, 422) lo que no es un
 * km, lo ambiguo y lo que tiene más precisión que el metro (técnico 25.3.7.10).
 */
export function normalizarKm(valor: string | number, campo = "km"): number {
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) throw kmInvalido(campo, `${campo}: el km tiene que ser un número`);
    const metros = Math.round(valor * 1000);
    if (Math.abs(metros) >= METROS_MAXIMOS) {
      throw kmInvalido(campo, `${campo}: el km va de -999.999,999 a 999.999,999`);
    }
    return deMetros(metros) + 0;
  }
  if (typeof valor !== "string") throw kmInvalido(campo, `${campo}: el km tiene que ser un número o un texto`);
  return deMetros(metrosDeTexto(valor, campo)) + 0;
}

/** Km en metros enteros: se compara a la milésima de km, sin error de coma flotante. */
export const enMetros = (km: number) => Math.round(km * 1000);

/** Extremos del tramo en metros, de menor a mayor: vale igual para progresivas descendentes (técnico anexo III). */
export function extremosEnMetros(t: Pick<ExtensionDeTramo, "kmDesde" | "kmHasta">): [number, number] {
  const a = enMetros(t.kmDesde);
  const b = enMetros(t.kmHasta);
  return a < b ? [a, b] : [b, a];
}

/** Longitud del tramo en km (a la milésima), sea ascendente o descendente. */
export function longitudDelTramo(t: Pick<ExtensionDeTramo, "kmDesde" | "kmHasta">): number {
  const [desde, hasta] = extremosEnMetros(t);
  return deMetros(hasta - desde);
}

/**
 * Los tramos del ramal vigentes en `fecha` que comparten km con el rango entre `kmA` y `kmB` (en cualquier orden).
 * Compartir solo un extremo no cuenta. Un ramal descendente da lo mismo que uno ascendente (técnico anexo III).
 */
export function tramosEntre<T extends ExtensionDeTramo>(
  tramos: readonly T[],
  rango: { ramal: string; kmA: number; kmB: number; fecha: FechaCivil },
): T[] {
  if (!esFechaCivil(rango.fecha)) throw ubicacionInvalida("fecha", "La fecha va como AAAA-MM-DD");
  const a = normalizarKm(rango.kmA, "kmA");
  const b = normalizarKm(rango.kmB, "kmB");
  if (a === b) throw ubicacionInvalida("kmB", "El rango tiene que tener largo: los dos km no pueden coincidir");
  const [desde, hasta] = extremosEnMetros({ kmDesde: a, kmHasta: b });
  return tramos.filter((t) => {
    if (t.ramal !== rango.ramal || !rigeEn(t, rango.fecha)) return false;
    const [d, h] = extremosEnMetros(t);
    return Math.max(d, desde) < Math.min(h, hasta);
  });
}
