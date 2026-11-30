// Reglas puras de la ocupación de los inmuebles (REQ-BIE-004). Contrato 6.1.2: el informe inicial incluye el estado de
// ocupación de los inmuebles con (i) la identificación de la zona, (ii) el carácter de la ocupación y (iii) la
// identidad de los ocupantes, si se conoce. PBCP, anexo 2 de cada línea: los inmuebles con usurpaciones.
import { ErrorDeDominio } from "@crm/nucleo";
import { type Coordenadas, dentroDeLaArgentina, type ErrorDeCampo, fechaValida } from "./bienes.ts";
import type { Existencia } from "./relevamiento.ts";

/**
 * Contrato 6.1.2 (ii) y REQ-BIE-004: el carácter de la ocupación. `uso_operador_pasajeros` es el uso del operador de
 * los servicios de pasajeros; `otra` exige el detalle.
 */
export const CARACTERES_DE_OCUPACION = [
  "usurpacion",
  "intrusion",
  "ocupacion_con_titulo",
  "uso_operador_pasajeros",
  "instalacion_municipal",
  "otra",
] as const;

export type CaracterDeOcupacion = (typeof CARACTERES_DE_OCUPACION)[number];

/** Contrato 6.1.2 (i): la zona ocupada, como polígono (WGS84), como tramo de un ramal entre dos km, o los dos. */
export type ZonaDeOcupacion = {
  poligono: Coordenadas[] | null;
  tramo: { ramal: string; kmDesde: number; kmHasta: number } | null;
};

export type DatosDeOcupacion = {
  zona: ZonaDeOcupacion;
  caracter: CaracterDeOcupacion;
  detalle: string | null;
  /** AAAA-MM-DD desde cuándo se conoce la ocupación, y en que se liberó la zona (sin fecha, sigue ocupada). */
  desde: string | null;
  liberadaEl: string | null;
};

export type EntradaDeZona = {
  poligono?: { lat?: number | null; lon?: number | null }[] | null;
  tramo?: { ramal?: string | null; kmDesde?: number | null; kmHasta?: number | null } | null;
};

export type EntradaDeOcupacion = {
  zona?: EntradaDeZona | null;
  caracter?: string | null;
  detalle?: string | null;
  desde?: string | null;
  liberadaEl?: string | null;
};

const CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const KM_MAXIMO = 999_999.999;
const VERTICES_MAXIMOS = 1000;

const esCaracter = (valor: string): valor is CaracterDeOcupacion =>
  (CARACTERES_DE_OCUPACION as readonly string[]).includes(valor);
const texto = (valor: string | null | undefined) =>
  valor === null || valor === undefined ? null : valor.trim() || null;
const kmValido = (km: number | null | undefined): km is number =>
  typeof km === "number" && Number.isFinite(km) && km >= 0 && km <= KM_MAXIMO;
/** Resolución de un metro, como `numeric(9, 3)`. */
const aMetro = (km: number) => Math.round(km * 1000) / 1000;

function validarZona(zona: EntradaDeZona | null | undefined, errores: ErrorDeCampo[]): ZonaDeOcupacion {
  const poligonoPedido = zona?.poligono ?? null;
  const tramoPedido = zona?.tramo ?? null;
  if (poligonoPedido === null && tramoPedido === null) {
    errores.push({ campo: "zona", mensaje: "Zona de la ocupación: polígono o tramo de ramal y km (contrato 6.1.2)" });
    return { poligono: null, tramo: null };
  }
  let poligono: Coordenadas[] | null = null;
  if (poligonoPedido !== null) {
    const vertices: Coordenadas[] = [];
    poligonoPedido.slice(0, VERTICES_MAXIMOS).forEach((v, i) => {
      const lat = v.lat ?? null;
      const lon = v.lon ?? null;
      if (lat === null || lon === null || !dentroDeLaArgentina({ lat, lon })) {
        errores.push({ campo: `zona/poligono/${i}`, mensaje: "Vértice WGS84 dentro de la Argentina" });
      } else {
        vertices.push({ lat, lon });
      }
    });
    if (poligonoPedido.length > VERTICES_MAXIMOS) {
      errores.push({ campo: "zona/poligono", mensaje: `Hasta ${VERTICES_MAXIMOS} vértices` });
    }
    // Se guarda abierto: el primer vértice no se repite al final.
    const primero = vertices[0];
    const ultimo = vertices.at(-1);
    if (vertices.length > 1 && primero && ultimo && primero.lat === ultimo.lat && primero.lon === ultimo.lon) {
      vertices.pop();
    }
    const distintos = new Set(vertices.map((v) => `${v.lat},${v.lon}`)).size;
    if (distintos < 3) errores.push({ campo: "zona/poligono", mensaje: "Un polígono tiene al menos tres vértices" });
    poligono = vertices;
  }
  let tramo: ZonaDeOcupacion["tramo"] = null;
  if (tramoPedido !== null) {
    const ramal = texto(tramoPedido.ramal);
    const { kmDesde, kmHasta } = tramoPedido;
    if (ramal === null || !CODIGO.test(ramal)) errores.push({ campo: "zona/tramo/ramal", mensaje: "Ramal" });
    if (!kmValido(kmDesde)) errores.push({ campo: "zona/tramo/kmDesde", mensaje: "Km desde, 0 o más" });
    if (!kmValido(kmHasta)) errores.push({ campo: "zona/tramo/kmHasta", mensaje: "Km hasta, 0 o más" });
    if (kmValido(kmDesde) && kmValido(kmHasta) && aMetro(kmDesde) > aMetro(kmHasta)) {
      errores.push({ campo: "zona/tramo/kmHasta", mensaje: "El km hasta no puede ser menor que el km desde" });
    }
    if (ramal !== null && CODIGO.test(ramal) && kmValido(kmDesde) && kmValido(kmHasta)) {
      tramo = { ramal, kmDesde: aMetro(kmDesde), kmHasta: aMetro(kmHasta) };
    }
  }
  return { poligono, tramo };
}

/**
 * Valida una ocupación y devuelve sus datos normalizados, o un 422 `ocupacion-invalida` con todas las faltas juntas:
 * no se guarda sin zona ni carácter (REQ-BIE-004). Las fechas no pueden ser posteriores a `hoy` (hora argentina).
 */
export function validarOcupacion(entrada: EntradaDeOcupacion, hoy: string): DatosDeOcupacion {
  const errores: ErrorDeCampo[] = [];
  const zona = validarZona(entrada.zona, errores);
  const caracter = entrada.caracter ?? null;
  if (caracter === null || !esCaracter(caracter)) {
    errores.push({
      campo: "caracter",
      mensaje:
        "Usurpación, intrusión, ocupación con título, uso del operador de pasajeros, instalación municipal u otra " +
        "(contrato 6.1.2)",
    });
  }
  const detalle = texto(entrada.detalle);
  if (caracter === "otra" && detalle === null) {
    errores.push({ campo: "detalle", mensaje: "Qué ocupación es, si el carácter es «otra»" });
  }
  if (detalle !== null && detalle.length > 4000) errores.push({ campo: "detalle", mensaje: "Hasta 4000 caracteres" });

  const desde = entrada.desde ?? null;
  const liberadaEl = entrada.liberadaEl ?? null;
  for (const [campo, valor] of [
    ["desde", desde],
    ["liberadaEl", liberadaEl],
  ] as const) {
    if (valor === null) continue;
    if (!fechaValida(valor)) errores.push({ campo, mensaje: "Fecha AAAA-MM-DD" });
    else if (valor > hoy) errores.push({ campo, mensaje: "No puede ser una fecha futura" });
  }
  if (desde !== null && liberadaEl !== null && liberadaEl < desde) {
    errores.push({ campo: "liberadaEl", mensaje: "La zona no se libera antes de que empiece la ocupación" });
  }

  if (errores.length > 0 || caracter === null || !esCaracter(caracter)) {
    throw new ErrorDeDominio({
      codigo: "ocupacion-invalida",
      titulo: "La ocupación no está completa",
      estado: 422,
      detalle: "Revisá los campos marcados",
      errores,
    });
  }
  return { zona, caracter, detalle, desde, liberadaEl };
}

/** La identidad del ocupante (contrato 6.1.2 iii): opcional; vacía es como no cargarla. */
export function validarOcupante(identidad: string | null | undefined): string | null {
  const valor = texto(identidad);
  if (valor !== null && valor.length > 1000) {
    throw new ErrorDeDominio({
      codigo: "ocupacion-invalida",
      titulo: "La ocupación no está completa",
      estado: 422,
      detalle: "Revisá los campos marcados",
      errores: [{ campo: "ocupante", mensaje: "Hasta 1000 caracteres" }],
    });
  }
  return valor;
}

/** Largo máximo del motivo de una lectura de la identidad de un ocupante. */
export const MOTIVO_MAXIMO = 500;

/**
 * Ley 25.326 (art. 9 y 10, seguridad y confidencialidad): toda lectura de la identidad de un ocupante dice para qué se
 * hace, y el motivo queda en la auditoría. Obligatorio, sin espacios de más y de hasta 500 caracteres.
 */
export function validarMotivoDeLectura(motivo: string | null | undefined): string {
  const valor = texto(motivo);
  if (valor === null || valor.length > MOTIVO_MAXIMO) {
    throw new ErrorDeDominio({
      codigo: "motivo-obligatorio",
      titulo: "Falta el motivo de la lectura",
      estado: 422,
      detalle: "Para leer la identidad de un ocupante hay que decir para qué (queda en la auditoría)",
      errores: [{ campo: "motivo", mensaje: `Motivo de la lectura, hasta ${MOTIVO_MAXIMO} caracteres` }],
    });
  }
  return valor;
}

/** Contrato 6.1.2 y PBCP anexo 2: la ocupación es de los inmuebles. */
export function exigirInmueble(tipo: string, bienId: string): void {
  if (tipo !== "inmueble") {
    throw new ErrorDeDominio({
      codigo: "bien-no-inmueble",
      titulo: "El bien no es un inmueble",
      estado: 422,
      detalle: `El bien ${bienId} no es un inmueble: la ocupación se releva sobre los inmuebles (contrato 6.1.2)`,
      errores: [{ campo: "bienId", mensaje: "Un bien de tipo inmueble" }],
    });
  }
}

export type EstadoDeOcupacion = "libre" | "ocupado" | "sin_relevar";

/**
 * REQ-BIE-004: cada inmueble queda libre u ocupado. Está ocupado si tiene alguna ocupación sin liberar; libre si no la
 * tiene y su existencia está verificada en el relevamiento (contrato 6.1.1) o todas las que tuvo se liberaron; si no,
 * todavía sin relevar.
 */
export function estadoDeOcupacion(
  ocupaciones: readonly { liberadaEl: string | null }[],
  existencia: Existencia | null,
): EstadoDeOcupacion {
  if (ocupaciones.some((o) => o.liberadaEl === null)) return "ocupado";
  return existencia === "verificada" || ocupaciones.length > 0 ? "libre" : "sin_relevar";
}
