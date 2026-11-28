// Eje georreferenciado de cada ramal y control de su calibración contra las estaciones del anexo 2 (REQ-RED-024).
// Reglas puras, sin base.
//
// Técnico 25.2.14.2: la planimetría se refiere a POSGAR 07 / Gauss-Krüger; el eje llega en WGS 84 (`[lon, lat]`, como
// lo guarda `plataforma/red`) y sale en las dos. Circular 5, C62: la capa geográfica de la concesión se arma a partir
// del anexo I, así que el eje solo sirve si cada km del tramo cae sobre él: por eso el eje se carga con el km de su
// primer y de su último vértice, que quedan como puntos fijos de la calibración. Contrato 5.2.7: la información del
// pliego no se da por exacta; la posición del anexo 2 de cada estación se compara con la que da su km sobre el eje y
// las que se alejan más que el umbral quedan para calibrar, sin corregir nada en silencio.
import { ErrorDeDominio } from "@crm/nucleo";
import { normalizarKm } from "./km.ts";
import type { ErrorDeCampo } from "./vigencia.ts";

export type DatosDeEje = {
  ramal: string;
  /** Vértices del eje en WGS 84, `[lon, lat]` en grados decimales, del primero al último. */
  vertices: readonly (readonly [number, number])[];
  /** Km (progresiva global del ramal) del primer vértice. */
  kmInicial: number | string;
  /** Km del último vértice; puede ser menor que el inicial (progresivas descendentes). */
  kmFinal: number | string;
};

export type EjeValidado = {
  ramal: string;
  vertices: [number, number][];
  kmInicial: number;
  kmFinal: number;
};

export const ejeInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "eje-invalido",
    titulo: "El eje del ramal no se puede registrar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

export const umbralInvalido = () =>
  new ErrorDeDominio({
    codigo: "umbral-invalido",
    titulo: "Umbral de calibración inválido",
    estado: 400,
    detalle: "El umbral de calibración es una distancia en metros mayor que cero",
    errores: [{ campo: "umbralM", mensaje: "Indicá una distancia en metros mayor que cero" }],
  });

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;

const esVertice = (v: unknown): v is [number, number] =>
  Array.isArray(v) &&
  v.length === 2 &&
  Number.isFinite(v[0]) &&
  Number.isFinite(v[1]) &&
  Math.abs(v[0] as number) <= 180 &&
  Math.abs(v[1] as number) <= 90;

/**
 * Valida el eje de un ramal: código de ramal, al menos dos vértices WGS 84 en rango y los km de los extremos (distintos,
 * normalizados a la milésima). Junta todos los campos con problemas en un solo `eje-invalido` (422).
 */
export function validarEje(entrada: DatosDeEje): EjeValidado {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const ramal = typeof e.ramal === "string" ? e.ramal.trim() : "";
  if (!RE_CODIGO.test(ramal)) errores.push({ campo: "ramal", mensaje: "Indicá el código del ramal" });

  const vertices: [number, number][] = [];
  if (!Array.isArray(e.vertices) || e.vertices.length < 2) {
    errores.push({ campo: "vertices", mensaje: "El eje necesita al menos dos vértices [lon, lat]" });
  } else {
    e.vertices.forEach((v: unknown, i: number) => {
      if (esVertice(v)) vertices.push([v[0], v[1]]);
      else errores.push({ campo: `vertices[${i}]`, mensaje: "Cada vértice es [lon, lat] en grados WGS 84 en rango" });
    });
  }

  const km = (campo: "kmInicial" | "kmFinal") => {
    try {
      return normalizarKm(e[campo] as number | string, campo);
    } catch (error) {
      if (error instanceof ErrorDeDominio) {
        errores.push({ campo, mensaje: `${campo}: el km tiene que ser un número` });
        return null;
      }
      throw error;
    }
  };
  const kmInicial = km("kmInicial");
  const kmFinal = km("kmFinal");
  if (kmInicial !== null && kmFinal !== null && kmInicial === kmFinal) {
    errores.push({ campo: "kmFinal", mensaje: "Los dos extremos del eje no pueden tener el mismo km" });
  }
  if (errores.length > 0) throw ejeInvalido(errores);
  return { ramal, vertices, kmInicial: kmInicial as number, kmFinal: kmFinal as number };
}

/** El umbral (en metros) a partir del cual una estación queda para calibrar; tiene que ser mayor que cero. */
export function validarUmbralDeCalibracion(umbralM: number): number {
  if (typeof umbralM !== "number" || !Number.isFinite(umbralM) || umbralM <= 0) throw umbralInvalido();
  return umbralM;
}

/** Los sistemas en que se pide la capa: WGS 84 (GeoJSON estándar) o POSGAR 07 en una faja (técnico 25.2.14.2). */
export const SISTEMAS_DE_COORDENADAS = ["wgs84", "posgar07"] as const;

export type SistemaDeCoordenadas = (typeof SISTEMAS_DE_COORDENADAS)[number];

export type Faja = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const sistemaInvalido = (campo: "sistema" | "faja", mensaje: string) =>
  new ErrorDeDominio({
    codigo: "sistema-de-coordenadas-invalido",
    titulo: "Sistema de coordenadas inválido",
    estado: 400,
    detalle: mensaje,
    errores: [{ campo, mensaje }],
  });

/** Valida el sistema pedido (por omisión WGS 84) y la faja de POSGAR 07, si viene (1 a 7). */
export function validarSistema(sistema: unknown, faja: unknown): { sistema: SistemaDeCoordenadas; faja: Faja | null } {
  const elegido = sistema ?? "wgs84";
  if (!(SISTEMAS_DE_COORDENADAS as readonly unknown[]).includes(elegido)) {
    throw sistemaInvalido("sistema", "El sistema de coordenadas es wgs84 o posgar07");
  }
  if (faja === undefined || faja === null) return { sistema: elegido as SistemaDeCoordenadas, faja: null };
  if (elegido !== "posgar07" || !Number.isInteger(faja) || (faja as number) < 1 || (faja as number) > 7) {
    throw sistemaInvalido("faja", "La faja va solo con POSGAR 07 y es un entero de 1 a 7");
  }
  return { sistema: "posgar07", faja: faja as Faja };
}

/** Las mediciones que superan el umbral (estrictamente), de la más lejana a la más cercana. */
export function estacionesParaCalibrar<T extends { estacionId: string; distanciaM: number }>(
  mediciones: readonly T[],
  umbralM: number,
): T[] {
  return mediciones
    .filter((m) => m.distanciaM > umbralM)
    .sort((a, b) => b.distanciaM - a.distanciaM || a.estacionId.localeCompare(b.estacionId));
}
