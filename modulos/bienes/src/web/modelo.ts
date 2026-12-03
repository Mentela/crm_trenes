// Lógica de presentación de las pantallas de bienes, pura y testeable: textos del dominio, formatos de la Argentina,
// la consulta a la API y la agrupación de la capa geográfica en ramales y tramos. Los tipos son los de las respuestas
// de la API (`../aplicacion/`): solo tipos, que no entran en el código de la web.
import type { TonoInsignia } from "@crm/ui";
import type { Bien, BienDelInforme, BienEnLaCapa } from "../aplicacion/index.ts";
import type { ClaseDeBien, TipoDeBien } from "../dominio/bienes.ts";
import type { EstadoDeTramo } from "../dominio/capa.ts";
import type { Existencia } from "../dominio/relevamiento.ts";

export type BienDelInventario = Bien;
/** La pantalla del relevamiento todavía no muestra la discrepancia (REQ-BIE-005): la API la manda, la web no la exige. */
export type ItemDelRelevamiento = Omit<BienDelInforme, "enDiscrepancia"> & { enDiscrepancia?: boolean };
export type ItemDeLaCapa = BienEnLaCapa;

/** Una página de un listado de la API: los ítems y el cursor de la siguiente. */
export type Pagina<T> = { items: T[]; siguiente: string | null };

/** Contrato 1.1.1.20: las cinco clases de bienes, en el orden del contrato. */
export const NOMBRE_DE_CLASE: Record<ClaseDeBien, string> = {
  transferido: "Transferido",
  instrumental: "Instrumental de medición",
  material: "Material e insumos",
  incorporado: "Incorporado",
  resultante_de_obra: "Resultante de obra",
};

export const NOMBRE_DE_TIPO: Record<TipoDeBien, string> = {
  via: "Vía",
  obra_de_arte: "Obra de arte",
  estacion: "Estación",
  instalacion: "Instalación",
  instrumental: "Instrumental",
  material: "Material",
  otro: "Otro",
  inmueble: "Inmueble",
  vehiculo: "Vehículo",
  maquina_vial: "Máquina vial",
};

type Vista = { texto: string; tono: TonoInsignia };

/**
 * REQ-BIE-008: el estado del tramo dicho en palabras. Los tonos siguen la regla de los cuatro estados: verde opera, rojo
 * está cortado, azul corre (el traspaso) y neutro lo que no es de la concesión o no tiene dato.
 */
export const VISTA_DE_ESTADO: Record<EstadoDeTramo, Vista> = {
  en_operacion: { texto: "En operación", tono: "exito" },
  sin_operacion: { texto: "Sin operación", tono: "alerta" },
  en_traspaso: { texto: "En traspaso", tono: "info" },
  fuera_de_la_concesion: { texto: "Fuera de la concesión", tono: "neutro" },
  sin_situacion: { texto: "Sin situación registrada", tono: "neutro" },
};

/** Cómo se dibuja un estado en la tira y en la leyenda, además de su color. */
export type MarcaDeEstado = "lisa" | "rayada" | "punteada" | "rombo" | "contorno";

/**
 * REQ-BIE-008 y T1-102 (WCAG 1.4.1, uso del color): cada estado del tramo se reconoce también por su marca, sin ver el
 * color. La tira y la leyenda usan las mismas clases; el dibujo de cada marca vive en bienes.css. Fuera de la concesión
 * no tiene tramo: es un rombo en el km de cada bien.
 */
export const MARCA_DE_ESTADO: Record<EstadoDeTramo, MarcaDeEstado> = {
  en_operacion: "lisa",
  sin_operacion: "rayada",
  en_traspaso: "punteada",
  fuera_de_la_concesion: "rombo",
  sin_situacion: "contorno",
};

/** Las clases de la muestra de un estado: su color (`capa__tramo--`) y su marca (`capa__marca--`). */
export const clasesDeEstado = (estado: EstadoDeTramo) =>
  `capa__tramo--${estado} capa__marca--${MARCA_DE_ESTADO[estado]}`;

/** Contrato 6.1.1: la existencia de un bien transferido en el relevamiento del informe conjunto. */
export const VISTA_DE_EXISTENCIA: Record<Existencia, Vista> = {
  verificada: { texto: "Verificada", tono: "exito" },
  faltante: { texto: "Faltante", tono: "alerta" },
  no_relevada: { texto: "Sin relevar", tono: "neutro" },
};

const NOMBRE_DE_LINEA: Record<string, string> = {
  belgrano: "Belgrano",
  "san-martin": "San Martín",
  urquiza: "Urquiza",
};

export const nombreDeLinea = (linea: string) => NOMBRE_DE_LINEA[linea] ?? linea;
/** El ramal como lo nombra la red: «c3» → «C3». */
export const nombreDeRamal = (ramal: string) => ramal.toUpperCase();

const KM = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 3, maximumFractionDigits: 3, useGrouping: false });
const GRADOS = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 5, maximumFractionDigits: 5 });

/** Progresiva con coma decimal y resolución de un metro: 150,250. */
export const kmCorto = (km: number) => KM.format(km);

/** AAAA-MM-DD → dd/mm/aaaa. */
export function fechaCorta(fecha: string | null): string {
  if (!fecha) return "—";
  const [anio, mes, dia] = fecha.slice(0, 10).split("-");
  return `${dia}/${mes}/${anio}`;
}

/** La Argentina no tiene horario de verano: UTC−3 todo el año. */
const DESFASE_ARGENTINA_MS = 3 * 60 * 60 * 1000;

/** Un instante ISO 8601 como la fecha civil de la Argentina, dd/mm/aaaa. */
export const fechaDeInstante = (instante: string) =>
  fechaCorta(new Date(new Date(instante).getTime() - DESFASE_ARGENTINA_MS).toISOString());

/** Dónde está un bien, como se lee en una celda: ramal y km, coordenadas o la línea. */
export function ubicacionDe(bien: Pick<Bien, "linea" | "ramal" | "km" | "coordenadas">): string {
  if (bien.ramal !== null && bien.km !== null) return `${nombreDeRamal(bien.ramal)} · km ${kmCorto(bien.km)}`;
  if (bien.coordenadas) {
    return `lat ${GRADOS.format(bien.coordenadas.lat)} · lon ${GRADOS.format(bien.coordenadas.lon)}`;
  }
  return `Línea ${nombreDeLinea(bien.linea)}`;
}

/** La query de un pedido, sin los filtros vacíos (en el orden en que llegan). */
export function consultaDe(filtros: Record<string, string | number | null | undefined>): string {
  const pares = Object.entries(filtros).filter(
    (par): par is [string, string | number] => par[1] !== null && par[1] !== undefined && par[1] !== "",
  );
  if (pares.length === 0) return "";
  return `?${new URLSearchParams(pares.map(([clave, valor]) => [clave, String(valor)])).toString()}`;
}

/** Cuántos bienes de la lista están verificados, faltantes o sin relevar. */
export function resumenDeExistencias(bienes: readonly { existencia: Existencia }[]): Record<Existencia, number> {
  const cuenta: Record<Existencia, number> = { verificada: 0, faltante: 0, no_relevada: 0 };
  for (const bien of bienes) cuenta[bien.existencia] += 1;
  return cuenta;
}

/**
 * Un tramo de la capa con sus bienes. Lo que cae fuera de la concesión no tiene tramo: se junta por km, en un punto
 * `fuera|<ramal>|<km>` (T1-102: un rango entre dos bienes fuera de la concesión taparía los tramos concesionados del
 * medio, que sí son de la concesión).
 */
export type TramoDeLaCapa = {
  clave: string;
  tramoId: string | null;
  estado: EstadoDeTramo;
  situacion: string | null;
  /** Progresivas en orden creciente (la red admite tramos descendentes). */
  kmDesde: number;
  kmHasta: number;
  bienes: ItemDeLaCapa[];
};

export type RamalDeLaCapa = {
  clave: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  tramos: TramoDeLaCapa[];
};

/**
 * REQ-BIE-008: los bienes de la capa agrupados por línea y ramal y, dentro, por tramo (con su estado), en orden de km.
 * El largo de cada ramal va del menor al mayor km entre sus tramos y sus bienes.
 */
export function agruparCapa(items: readonly ItemDeLaCapa[]): RamalDeLaCapa[] {
  const ramales = new Map<string, RamalDeLaCapa>();
  for (const item of items) {
    const claveRamal = `${item.linea}|${item.ramal}`;
    let ramal = ramales.get(claveRamal);
    if (!ramal) {
      ramal = {
        clave: claveRamal,
        linea: item.linea,
        ramal: item.ramal,
        kmDesde: item.km,
        kmHasta: item.km,
        tramos: [],
      };
      ramales.set(claveRamal, ramal);
    }
    const claveTramo = item.tramo?.tramoId ?? `fuera|${item.ramal}|${item.km}`;
    let tramo = ramal.tramos.find((t) => t.clave === claveTramo);
    if (!tramo) {
      const [desde, hasta] = item.tramo
        ? [Math.min(item.tramo.kmDesde, item.tramo.kmHasta), Math.max(item.tramo.kmDesde, item.tramo.kmHasta)]
        : [item.km, item.km];
      tramo = {
        clave: claveTramo,
        tramoId: item.tramo?.tramoId ?? null,
        estado: item.estado,
        situacion: item.situacion,
        kmDesde: desde,
        kmHasta: hasta,
        bienes: [],
      };
      ramal.tramos.push(tramo);
    }
    tramo.bienes.push(item);
    ramal.kmDesde = Math.min(ramal.kmDesde, tramo.kmDesde, item.km);
    ramal.kmHasta = Math.max(ramal.kmHasta, tramo.kmHasta, item.km);
  }
  const porKm = (a: { kmDesde: number }, b: { kmDesde: number }) => a.kmDesde - b.kmDesde;
  return [...ramales.values()]
    .map((ramal) => ({
      ...ramal,
      tramos: ramal.tramos.map((t) => ({ ...t, bienes: [...t.bienes].sort((a, b) => a.km - b.km) })).sort(porKm),
    }))
    .sort((a, b) => a.clave.localeCompare(b.clave, "es", { numeric: true }));
}

/** La posición de un km en la tira de su ramal, de 0 a 100 %. Un ramal de largo cero pone todo al medio. */
export function posicionEn(km: number, desde: number, hasta: number): number {
  if (hasta <= desde) return 50;
  return Math.min(100, Math.max(0, ((km - desde) / (hasta - desde)) * 100));
}

/** Un tramo de progresivas: «km 0,000 a 100,000», o «km 250,000» si es un punto. */
export const rangoDeKm = (desde: number, hasta: number) =>
  desde === hasta ? `km ${kmCorto(desde)}` : `km ${kmCorto(desde)} a ${kmCorto(hasta)}`;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Las situaciones de un tramo en RED (REQ-RED-005; técnico anexo III, p. 521, 525 y 531, y 2.3). */
const NOMBRE_DE_SITUACION: Record<string, string> = {
  "en-operacion": "En operación",
  "a-la-demanda": "A la demanda",
  "sin-operacion": "Sin operación",
  "sin-circulacion": "Sin circulación",
  "clausurado-transitorio": "Clausurado transitorio",
  "clausurado-definitivo": "Clausurado definitivo",
  "en-traspaso": "En proceso de traspaso",
};

/** La situación del tramo en la red en palabras; una que la pantalla no conoce se muestra como llega. */
export function textoDeSituacion(tramo: Pick<TramoDeLaCapa, "situacion" | "estado">): string {
  if (tramo.estado === "fuera_de_la_concesion") return "Fuera del anexo I";
  if (!tramo.situacion) return "Sin registrar";
  return NOMBRE_DE_SITUACION[tramo.situacion] ?? tramo.situacion;
}

/**
 * La tira de un ramal dicha en palabras, para quien no la ve (el nombre accesible de la imagen): el largo del ramal y
 * cada tramo con su estado y cuántos bienes tiene.
 */
export function descripcionDelRamal(ramal: RamalDeLaCapa): string {
  const tramos = ramal.tramos.map(
    (t) =>
      `${rangoDeKm(t.kmDesde, t.kmHasta)} ${VISTA_DE_ESTADO[t.estado].texto.toLowerCase()} (${plural(t.bienes.length, "bien", "bienes")})`,
  );
  return (
    `Ramal ${nombreDeRamal(ramal.ramal)} de ${nombreDeLinea(ramal.linea)}, del km ${kmCorto(ramal.kmDesde)} al ` +
    `${kmCorto(ramal.kmHasta)}: ${tramos.join("; ")}`
  );
}
