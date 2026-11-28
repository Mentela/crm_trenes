// Estaciones, apeaderos, puertos, patios y desvíos particulares de la red (REQ-RED-012). Reglas puras, sin base.
//
// PBCP Urquiza anexo 1, p. 27–28: el listado de estaciones trae, por ramal, el km, el tipo de activo (estación, puerto
// o apeadero) y el nombre. Técnico 2.1.1.19 y reglamento operativo art. 14 y 310: el patio ferroviario se ubica por sus
// límites sobre la vía principal (km de inicio y de fin), que contienen el km del patio. Técnico 5.5.1 inc. 7 y 8: un
// desvío particular empalma con la red en un ramal y un km, tiene un titular y rige desde su habilitación hasta su
// baja. La estación como punto (ramal, km, nombre) es de `plataforma/red`; acá solo sus atributos (ADR 0009 §1).
import { ErrorDeDominio } from "@crm/nucleo";
import { enMetros, normalizarKm } from "./km.ts";
import { type ErrorDeCampo, esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

export const TIPOS_DE_PUNTO = ["estacion", "apeadero", "puerto", "patio"] as const;
export type TipoDePunto = (typeof TIPOS_DE_PUNTO)[number];

/** Los límites de un patio sobre la vía principal (reglamento operativo art. 14 y 310). */
export type LimitesDePatio = { kmInicio: number; kmFin: number };

/** Lo que pide el alta de un punto de la red. */
export type DatosDePunto = {
  tipo: TipoDePunto;
  nombre: string;
  ramal: string;
  km: number | string;
  /** De dónde sale el punto (por ejemplo «PBCP Urquiza anexo 1, p. 27»). */
  fuente: string;
  /** Desde cuándo rige el km del punto en la red. */
  vigenteDesde: FechaCivil;
  /** Solo los patios, y ellos siempre. */
  limitesDePatio?: { kmInicio: number | string; kmFin: number | string } | null;
};

export type PuntoValidado = Omit<DatosDePunto, "km" | "limitesDePatio"> & {
  km: number;
  limitesDePatio: LimitesDePatio | null;
};

/** Lo que pide el alta de un desvío particular, además del acto de habilitación (patrón de vigencia, REQ-RED-033). */
export type DatosDeDesvio = {
  ramal: string;
  /** El km del empalme con la vía de la red. */
  km: number | string;
  titular: string;
  descripcion?: string | null;
};

export type DesvioValidado = { ramal: string; km: number; titular: string; descripcion: string | null };

export const puntoInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "punto-invalido",
    titulo: "El punto de la red no se puede registrar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

export const desvioInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "desvio-invalido",
    titulo: "El desvío particular no se puede registrar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;
/** Un nombre, un titular o una fuente del pliego; más largo no es un nombre. */
const LARGO_MAXIMO = 200;

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

function km(valor: unknown, campo: string, errores: ErrorDeCampo[]): number | undefined {
  try {
    return normalizarKm(valor as number | string, campo);
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push({ campo, mensaje: error.message });
    return undefined;
  }
}

function textoObligatorio(valor: unknown, campo: string, mensaje: string, errores: ErrorDeCampo[]) {
  const t = texto(valor);
  if (t === "" || t.length > LARGO_MAXIMO)
    errores.push({ campo, mensaje: `${mensaje} (hasta ${LARGO_MAXIMO} caracteres)` });
  return t;
}

function ramal(valor: unknown, errores: ErrorDeCampo[]) {
  if (typeof valor !== "string" || !RE_CODIGO.test(valor)) {
    errores.push({ campo: "ramal", mensaje: "El ramal va en minúsculas, dígitos y guiones" });
  }
  return valor as string;
}

/**
 * Valida el alta de un punto: tipo, nombre, ramal, km, fuente y vigencia; un patio, además, sus límites sobre la vía
 * principal, distintos y con el km del patio entre ellos (reglamento operativo art. 14). Los otros tipos no llevan
 * límites. Lanza `punto-invalido` (422) con todos los problemas juntos.
 */
export function validarPunto(entrada: DatosDePunto): PuntoValidado {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const tipo = e.tipo as TipoDePunto;
  if (!TIPOS_DE_PUNTO.includes(tipo)) {
    errores.push({ campo: "tipo", mensaje: `El tipo es uno de ${TIPOS_DE_PUNTO.join(", ")}` });
  }
  const nombre = textoObligatorio(e.nombre, "nombre", "Indicá el nombre", errores);
  const r = ramal(e.ramal, errores);
  const kmDelPunto = km(e.km, "km", errores);
  const fuente = textoObligatorio(e.fuente, "fuente", "Indicá de dónde sale el punto", errores);
  if (!esFechaCivil(e.vigenteDesde)) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha desde la que rige el punto va como AAAA-MM-DD" });
  }

  let limitesDePatio: LimitesDePatio | null = null;
  const limites = e.limitesDePatio as Record<string, unknown> | null | undefined;
  if (tipo === "patio") {
    if (typeof limites !== "object" || limites === null) {
      errores.push({ campo: "limitesDePatio", mensaje: "Un patio lleva los km de inicio y de fin de su límite" });
    } else {
      const kmInicio = km(limites.kmInicio, "limitesDePatio.kmInicio", errores);
      const kmFin = km(limites.kmFin, "limitesDePatio.kmFin", errores);
      if (kmInicio !== undefined && kmFin !== undefined) {
        const [a, b] = [enMetros(kmInicio), enMetros(kmFin)].sort((x, y) => x - y) as [number, number];
        if (a === b) {
          errores.push({
            campo: "limitesDePatio.kmFin",
            mensaje: "El inicio y el fin del límite del patio no coinciden",
          });
        } else if (kmDelPunto !== undefined && (enMetros(kmDelPunto) < a || enMetros(kmDelPunto) > b)) {
          errores.push({ campo: "km", mensaje: "El km del patio queda entre el inicio y el fin de su límite" });
        }
        limitesDePatio = { kmInicio, kmFin };
      }
    }
  } else if (limites !== undefined && limites !== null) {
    errores.push({ campo: "limitesDePatio", mensaje: "Solo un patio lleva límites" });
  }

  if (errores.length > 0) throw puntoInvalido(errores);
  return {
    tipo,
    nombre,
    ramal: r,
    km: kmDelPunto as number,
    fuente,
    vigenteDesde: e.vigenteDesde as FechaCivil,
    limitesDePatio,
  };
}

/** Valida el empalme (ramal y km), el titular y la descripción de un desvío particular (`desvio-invalido`, 422). */
export function validarDesvio(entrada: DatosDeDesvio): DesvioValidado {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const r = ramal(e.ramal, errores);
  const kmDelEmpalme = km(e.km, "km", errores);
  const titular = textoObligatorio(e.titular, "titular", "Indicá el titular del desvío", errores);
  const descripcion = texto(e.descripcion);
  if (descripcion.length > 1000) {
    errores.push({ campo: "descripcion", mensaje: "La descripción tiene hasta 1000 caracteres" });
  }
  if (errores.length > 0) throw desvioInvalido(errores);
  return { ramal: r, km: kmDelEmpalme as number, titular, descripcion: descripcion === "" ? null : descripcion };
}

/**
 * Los desvíos particulares habilitados en `fecha`: los que rigen ese día (habilitación inclusive, baja exclusive).
 * El de la baja ese mismo día ya no está; el habilitado ese día, sí.
 */
export function desviosHabilitadosEn<D extends { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null }>(
  desvios: readonly D[],
  fecha: FechaCivil,
): D[] {
  return desvios.filter((d) => rigeEn(d, fecha));
}

/** La distancia, en km a la milésima y sobre las progresivas del ramal, de un punto al km consultado. */
export const distanciaSobreElRamal = (desde: number, hasta: number) =>
  Math.abs(enMetros(hasta) - enMetros(desde)) / 1000;

/**
 * Los puntos del ramal a menos de `distanciaKm` del km consultado (la distancia justa cuenta), del más cercano al más
 * lejano, con su distancia. La distancia es sobre las progresivas del ramal (técnico 25.3.7.10), no en línea recta.
 */
export function puntosAMenosDe<P extends { ramal: string; km: number }>(
  puntos: readonly P[],
  consulta: { ramal: string; km: number; distanciaKm: number },
): (P & { distanciaKm: number })[] {
  const tope = enMetros(consulta.distanciaKm);
  return puntos
    .filter((p) => p.ramal === consulta.ramal)
    .map((p) => ({ ...p, distanciaKm: distanciaSobreElRamal(consulta.km, p.km) }))
    .filter((p) => enMetros(p.distanciaKm) <= tope)
    .sort((a, b) => a.distanciaKm - b.distanciaKm || a.km - b.km);
}
