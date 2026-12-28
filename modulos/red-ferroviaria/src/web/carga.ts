// Lógica de presentación del informe de carga de los listados del pliego (REQ-RED-004; contrato 5.2.7: la carga nunca
// corrige en silencio) y de los listados para relevar (REQ-RED-008, 011, 013, 017, 020 y 021), pura y testeable. Los
// tipos son los de las respuestas de `GET /red/importaciones` y `/red/relevar/*`: solo tipos, como en `modelo.ts`. El
// informe se guarda tal como lo arma cada importación (`informe` es abierto): lo que no tiene la forma esperada no se
// muestra, nunca rompe la página.
import type { TonoInsignia } from "@crm/ui";
import type {
  HuecosParaRelevar,
  ImportacionConInforme,
  ListadoImportado,
  ResumenDeImportacion,
  SinDatoParaRelevar,
} from "../aplicacion/lecturas.ts";
import type { Capa } from "../dominio/capas.ts";
import type { EntradaDelInforme, MotivoDeCarga } from "../dominio/informeDeCarga.ts";
import type { ComparacionDeTotal, ConceptoDeTotal, HuecoEntreTramos } from "../dominio/listadoDeRamales.ts";
import { NOMBRE_DE_VIA, RAIZ_DEL_MODULO } from "./modelo.ts";

export type {
  EntradaDelInforme,
  HuecosParaRelevar,
  ImportacionConInforme,
  ListadoImportado,
  ResumenDeImportacion,
  SinDatoParaRelevar,
};

/** La dirección del informe de una importación. */
export const rutaDelInforme = (importacionId: string) =>
  `${RAIZ_DEL_MODULO}/carga/${encodeURIComponent(importacionId)}`;

/** El id de la importación de la dirección, si es uno (la API usa enteros). */
export const importacionDeLaRuta = (params: Record<string, string>) =>
  /^\d{1,18}$/.test(params.importacionId ?? "") ? (params.importacionId as string) : null;

/** El listado del pliego en palabras, con el anexo de donde sale. */
export const NOMBRE_DE_LISTADO: Record<ListadoImportado, string> = {
  ramales: "Ramales (anexo 1)",
  "anexo-iii": "Clase de vía (técnico, anexo III)",
  "activos-lineales": "Activos lineales (anexo 1)",
  "anexo-2": "Coordenadas de estaciones (anexo 2)",
  "pasos-a-nivel": "Pasos a nivel (anexo 1)",
  "obras-de-arte": "Obras de arte (anexo 1)",
};

const NOMBRE_DE_LINEA: Record<string, string> = {
  belgrano: "Belgrano",
  "san-martin": "San Martín",
  urquiza: "Urquiza",
};

/** La línea en palabras; un código que no se conoce sale como viene. */
export const nombreDeLinea = (linea: string) => NOMBRE_DE_LINEA[linea] ?? linea;

/** REQ-RED-004: el motivo de cada fila rechazada u observada, en palabras. */
export const TEXTO_DE_MOTIVO: Record<MotivoDeCarga, string> = {
  "sin-ramal": "Sin ramal",
  "longitud-cero": "Longitud cero",
  "progresiva-invalida": "Progresiva inválida",
  duplicado: "Duplicado",
  superposicion: "Se superpone con otro tramo",
  "celda-vacia": "Celda vacía",
  "fila-desalineada": "Fila desalineada",
  "ubicacion-invalida": "Ubicación inválida",
  "fila-repetida": "Fila repetida",
  "numero-invalido": "Número inválido",
  "situacion-invalida": "Situación no reconocida",
  "cruza-limite": "Cruza un límite de la concesión",
  "ramal-de-otra-linea": "Ramal de otra línea",
  "fila-ya-cargada-con-otros-datos": "Ya cargada con otros datos",
  "longitud-distinta": "La longitud impresa no cierra",
  "km-via-distinto": "El km-vía impreso no cierra",
  "fuera-de-la-concesion": "Fuera de la concesión",
  "total-desconocido": "Total que no se reconoce",
  "ramal-desconocido": "Ramal que no está en la red",
  "valor-no-reconocido": "Valor no reconocido",
  "sin-dato": "Sin dato",
  "coordenada-invalida": "Coordenada inválida",
  "punto-desconocido": "Punto que no está en la red",
  "provincia-distinta": "Provincia distinta a la del km",
  "eje-de-estacion": "Eje de estación (referencia)",
  "nombre-anterior": "Estación reconocida por un nombre anterior",
  "fila-corregida": "Fila corregida después de cargarla",
  "fila-sin-tramo": "Cargada sin tramo en la concesión",
  "dado-de-baja": "Dado de baja por mal cargado",
};

export const textoDeMotivo = (motivo: string) => TEXTO_DE_MOTIVO[motivo as MotivoDeCarga] ?? motivo;

/** Rechazada: no se cargó (rojo). Observada: se cargó con la observación a la vista (trigo, a revisar). */
export const VISTA_DE_ESTADO: Record<EntradaDelInforme["estado"], { texto: string; tono: TonoInsignia }> = {
  rechazada: { texto: "Rechazada", tono: "alerta" },
  observada: { texto: "Observada", tono: "atencion" },
};

/** Las cifras del resumen de una importación, en el orden en que se leen, con su nombre. */
const NOMBRE_DE_CIFRA: Record<string, string> = {
  leidas: "Leídas",
  cargadas: "Cargadas",
  observadas: "Observadas",
  rechazadas: "Rechazadas",
  totales: "Filas de totales",
  referencias: "Referencias",
};

export function cifrasDe(filas: ResumenDeImportacion["filas"]): { clave: string; nombre: string; valor: number }[] {
  const conocidas = Object.keys(NOMBRE_DE_CIFRA).filter((c) => typeof filas[c] === "number");
  const otras = Object.keys(filas).filter((c) => !(c in NOMBRE_DE_CIFRA) && typeof filas[c] === "number");
  return [...conocidas, ...otras].map((clave) => ({
    clave,
    nombre: NOMBRE_DE_CIFRA[clave] ?? clave,
    valor: filas[clave] as number,
  }));
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Las filas rechazadas y observadas del informe, en el orden del archivo. */
export function entradasDelInforme(informe: ImportacionConInforme["informe"]): EntradaDelInforme[] {
  const entradas = informe.entradas;
  if (!Array.isArray(entradas)) return [];
  return entradas.filter(
    (e): e is EntradaDelInforme =>
      esObjeto(e) && (e.estado === "rechazada" || e.estado === "observada") && typeof e.motivo === "string",
  );
}

export type FiltroDeEntradas = "todas" | EntradaDelInforme["estado"];

export const filtrarEntradas = (entradas: readonly EntradaDelInforme[], filtro: FiltroDeEntradas) =>
  filtro === "todas" ? [...entradas] : entradas.filter((e) => e.estado === filtro);

/** Los conceptos de los totales del listado de ramales, en palabras. */
export const NOMBRE_DE_CONCEPTO: Record<ConceptoDeTotal, string> = {
  enOperacion: "Km de ramal en operación",
  sinOperacion: "Km de ramal sin operación",
  kmDeRamal: "Km de ramal",
  kmVia: "Km de vía",
  kmViaEnOperacion: "Km de vía en operación",
  kmViaSinOperacion: "Km de vía sin operación",
};

export type FilaDeTotal = ComparacionDeTotal & { concepto: string; nombre: string };

/** Los totales impresos contra los calculados (solo el listado de ramales los tiene). */
export function totalesDelInforme(informe: ImportacionConInforme["informe"]): FilaDeTotal[] {
  const totales = informe.totales;
  if (!esObjeto(totales)) return [];
  const numero = (v: unknown) => (typeof v === "number" ? v : null);
  return Object.entries(totales)
    .filter((par): par is [string, Record<string, unknown>] => esObjeto(par[1]))
    .map(([concepto, t]) => ({
      concepto,
      nombre: NOMBRE_DE_CONCEPTO[concepto as ConceptoDeTotal] ?? concepto,
      impreso: numero(t.impreso),
      calculado: numero(t.calculado),
      diferencia: numero(t.diferencia),
    }));
}

/** El total cierra (verde), no cierra (rojo) o falta una de las dos cifras para compararlo (neutro). */
export function vistaDeTotal(fila: ComparacionDeTotal): { texto: string; tono: TonoInsignia } {
  if (fila.diferencia === null)
    return { texto: fila.impreso === null ? "Sin total impreso" : "Sin calcular", tono: "neutro" };
  return fila.diferencia === 0 ? { texto: "Cierra", tono: "exito" } : { texto: "No cierra", tono: "alerta" };
}

/** Los km sin tramo entre dos tramos cargados del mismo ramal (listado de ramales). */
export function huecosDelInforme(informe: ImportacionConInforme["informe"]): HuecoEntreTramos[] {
  const huecos = informe.huecos;
  if (!Array.isArray(huecos)) return [];
  return huecos.filter(
    (h): h is HuecoEntreTramos => esObjeto(h) && typeof h.ramal === "string" && typeof h.kmDesde === "number",
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Listados para relevar

export const NOMBRE_DE_CAPA: Record<Capa, string> = {
  clase: "clase de vía",
  velocidad: "velocidad máxima",
  "carga-por-eje": "carga por eje",
  superestructura: "superestructura",
  intervencion: "intervención",
  regimen: "régimen",
};

/** Un tramo de km o un elemento por relevar, con su ramal y su ubicación. */
export type ItemParaRelevar = {
  clave: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number | null;
  detalle: string;
};

/** Una fila del resumen de lo que falta relevar: qué, de qué línea, cuántos y cuántos km, con su detalle. */
export type FilaParaRelevar = {
  clave: string;
  que: string;
  requisito: string;
  linea: string | null;
  cantidad: number;
  km: number | null;
  items: ItemParaRelevar[];
};

const sumaDeKm = (items: readonly { kmDesde: number; kmHasta: number }[]) =>
  items.reduce((suma, i) => suma + Math.round(Math.abs(i.kmHasta - i.kmDesde) * 1000), 0) / 1000;

const tramoDeKm = (i: { tramoId: string; ramal: string; kmDesde: number; kmHasta: number }, detalle = "") => ({
  clave: `${i.tramoId}|${i.kmDesde}`,
  ramal: i.ramal,
  kmDesde: i.kmDesde,
  kmHasta: i.kmHasta,
  detalle,
});

const camposEnPalabras = (campos: readonly unknown[]) =>
  campos
    .map((c) => (typeof c === "string" ? c : esObjeto(c) && typeof c.campo === "string" ? c.campo : ""))
    .filter(Boolean)
    .join(", ");

/**
 * Lo que falta relevar a la fecha, de los ramales que el usuario ve, en una sola tabla: los km sin segmento de cada
 * capa, sin jurisdicción, sin zona de vía y con la superestructura sin dato, y los PaN y las OdA con datos por relevar.
 * Solo lo que tiene algo: una fila con cero no se lista.
 */
export function filasParaRelevar(huecos: HuecosParaRelevar, sinDato: SinDatoParaRelevar): FilaParaRelevar[] {
  const filas: FilaParaRelevar[] = [
    ...huecos.capas.map((g) => ({
      clave: `capa|${g.capa}|${g.linea}`,
      que: `Km sin ${NOMBRE_DE_CAPA[g.capa] ?? g.capa}`,
      requisito: "REQ-RED-008",
      linea: g.linea,
      cantidad: g.huecos.length,
      km: g.km,
      items: g.huecos.map((h) => tramoDeKm(h)),
    })),
    {
      clave: "jurisdiccion",
      que: "Km sin jurisdicción",
      requisito: "REQ-RED-020",
      linea: null,
      cantidad: huecos.jurisdiccion.length,
      km: sumaDeKm(huecos.jurisdiccion),
      items: huecos.jurisdiccion.map((h) => tramoDeKm(h)),
    },
    ...huecos.zonas.map((g) => ({
      clave: `zona|${g.linea}`,
      que: "Km operativos sin zona de vía",
      requisito: "REQ-RED-021",
      linea: g.linea,
      cantidad: g.huecos.length,
      km: g.km,
      items: g.huecos.map((h) => tramoDeKm(h)),
    })),
    ...sinDato.superestructura.map((g) => ({
      clave: `superestructura|${g.linea}`,
      que: "Km con la superestructura sin dato",
      requisito: "REQ-RED-011",
      linea: g.linea,
      cantidad: g.segmentos.length,
      km: g.km,
      items: g.segmentos.map((s) => tramoDeKm(s, s.via ? (NOMBRE_DE_VIA[s.via] ?? s.via) : "")),
    })),
    ...porLinea(sinDato.pasosANivel).map(([linea, pasos]) => ({
      clave: `pasos|${linea}`,
      que: "Pasos a nivel con datos sin relevar",
      requisito: "REQ-RED-013",
      linea,
      cantidad: pasos.length,
      km: null,
      items: pasos.map((p) => ({
        clave: p.pasoANivelId,
        ramal: p.ramal,
        kmDesde: p.km,
        kmHasta: null,
        detalle: camposEnPalabras(p.campos),
      })),
    })),
    ...porLinea(sinDato.obrasDeArte).map(([linea, obras]) => ({
      clave: `obras|${linea}`,
      que: "Obras de arte con datos por relevar",
      requisito: "REQ-RED-017",
      linea,
      cantidad: obras.length,
      km: null,
      items: obras.map((o) => ({
        clave: o.obraDeArteId,
        ramal: o.ramal,
        kmDesde: o.km,
        kmHasta: null,
        detalle: camposEnPalabras(o.campos),
      })),
    })),
  ];
  return filas.filter((f) => f.cantidad > 0);
}

function porLinea<T extends { linea: string }>(items: readonly T[]): [string, T[]][] {
  const grupos = new Map<string, T[]>();
  for (const item of items) grupos.set(item.linea, [...(grupos.get(item.linea) ?? []), item]);
  return [...grupos.entries()];
}
