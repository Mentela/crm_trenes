// Los ramales del selector de alcance (T1-63, ADR 0014 opción A): la web pide `GET /red/ramales` (los ramales que el
// token deja ver, agrupados por línea) y se los pasa a `ProveedorAlcance` de @crm/ui como catálogo. Acá está la parte
// pura: el catálogo que sale de la consulta, qué opciones se ven según la línea elegida y qué se dice cuando no hay
// ramales o falló el listado. El alcance elegido es solo un filtro de vista: la API autoriza con el token (REQ-PLA-006).

import {
  type AlcanceElegido,
  type AlcancePermitido,
  type CatalogoDeRamales,
  ErrorDeApi,
  type EstadoDeRamales,
  filtrarOpciones,
  type OpcionDeAlcance,
  palabrasDe,
  SIN_RESTRICCION,
} from "@crm/ui";
import { esRolNoHabilitado } from "./errores.ts";

/** La respuesta de `GET /red/ramales` (esquema `ramalesPorLinea` de modulos/red-ferroviaria/src/http/esquemas.ts). */
export type RamalesDeLaRed = {
  lineas: { codigo: string; nombre: string; ramales: { id: string; nombre: string }[] }[];
};

/** Lo que el catálogo necesita de la consulta de TanStack Query. */
export type ConsultaDeRamales = {
  status: "pending" | "error" | "success";
  data: RamalesDeLaRed | undefined;
  error: unknown;
};

/** Por qué no llegó el listado, en palabras para quien usa el selector. */
export function motivoDelError(error: unknown): string {
  if (!(error instanceof ErrorDeApi)) return "No se pudo cargar el listado de ramales.";
  if (error.estado === 401) return "Tu sesión venció. Volvé a ingresar para ver los ramales.";
  if (error.estado === 403) return "Tu rol no permite ver los ramales de la red.";
  if (error.estado === 0 || error.estado >= 500) return "El servidor no respondió. Probá de nuevo en un momento.";
  return error.message;
}

/**
 * El catálogo que la web le pasa a `ProveedorAlcance`. Si ya hay datos rigen ellos, aunque un reintento posterior
 * haya fallado: el selector no pierde los ramales por un corte momentáneo.
 */
export function catalogoDeLaConsulta(consulta: ConsultaDeRamales): CatalogoDeRamales {
  if (consulta.data) {
    return {
      estado: "listo",
      lineas: consulta.data.lineas.map((l) => ({
        codigo: l.codigo,
        ramales: l.ramales.map((r) => ({ id: r.id, nombre: r.nombre })),
      })),
    };
  }
  if (consulta.status === "error") return { estado: "error", lineas: [], motivo: motivoDelError(consulta.error) };
  return { estado: "cargando", lineas: [] };
}

/**
 * Los ramales no llegaron por el 403 `rol-reservado-no-habilitado` (y no hay datos de antes): la web no pasa catálogo
 * ni arma un motivo de error propio, porque ese 403 ya lo avisa la franja de asignación de roles (T1-138).
 */
export function rolNoHabilitadoEnLaConsulta(consulta: ConsultaDeRamales): boolean {
  return consulta.data === undefined && consulta.status === "error" && esRolNoHabilitado(consulta.error);
}

/**
 * Las opciones que muestra el selector. Sin búsqueda, los ramales sueltos se ven solo debajo de la línea elegida
 * (con «Todas las líneas», ninguno): la lista queda corta aunque la red tenga decenas de ramales. Buscando, se
 * encuentra cualquier ramal de cualquier línea. La primera opción de cada línea es la línea misma (o su único ramal,
 * si el usuario tiene uno solo ahí) y siempre se ve.
 */
export function opcionesALaVista(
  opciones: readonly OpcionDeAlcance[],
  actual: AlcanceElegido | null,
  consulta: string,
): OpcionDeAlcance[] {
  if (palabrasDe(consulta).length > 0) return filtrarOpciones(opciones, consulta);
  const lineasVistas = new Set<string>();
  return opciones.filter((o) => {
    if (o.linea === null) return true;
    const esLaLinea = !lineasVistas.has(o.linea);
    lineasVistas.add(o.linea);
    return esLaLinea || o.linea === actual?.linea;
  });
}

export type AvisoDeRamales = {
  /**
   * `deshabilitado`: «Todos los ramales» deshabilitado (sin catálogo, como antes de ADR 0014). `cargando`, `error`
   * y `sin-ramales`: el motivo. `elegir-linea`: hay ramales, pero se ven al elegir una línea.
   */
  tipo: "deshabilitado" | "cargando" | "error" | "sin-ramales" | "elegir-linea";
  texto: string;
};

/**
 * Lo que el selector dice de los ramales debajo de la lista, o `null` si no hay nada que decir. `hayRamalesOcultos`:
 * `opcionesALaVista` dejó ramales fuera de la lista (si cada línea es su único ramal, no hay a qué invitar).
 * `rolNoHabilitado`: no hay catálogo porque la API respondió el 403 `rol-reservado-no-habilitado`; el motivo remite a
 * la franja de asignación de roles en lugar de sumar otro aviso (T1-138).
 */
export function avisoDeRamales(
  ramales: EstadoDeRamales,
  permitido: AlcancePermitido,
  actual: AlcanceElegido | null,
  hayRamalesOcultos = true,
  rolNoHabilitado = false,
): AvisoDeRamales | null {
  switch (ramales.estado) {
    case "sin-catalogo":
      if (permitido.ramales !== SIN_RESTRICCION) return null;
      return {
        tipo: "deshabilitado",
        texto: rolNoHabilitado
          ? "Los ramales se eligen cuando corrijan tu asignación de roles."
          : "Los ramales de cada línea se eligen cuando esté cargada la red ferroviaria.",
      };
    case "cargando":
      return { tipo: "cargando", texto: "Cargando los ramales de la red…" };
    case "error":
      return { tipo: "error", texto: `No se pudieron cargar los ramales. ${ramales.motivo}` };
    case "sin-ramales":
      return { tipo: "sin-ramales", texto: ramales.motivo };
    case "listo":
      return actual && actual.linea === null && hayRamalesOcultos
        ? { tipo: "elegir-linea", texto: "Elegí una línea para ver sus ramales, o buscá el ramal por su nombre." }
        : null;
  }
}
