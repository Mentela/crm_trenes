// Lógica de presentación de las pantallas de la red, pura y testeable: la tira del ramal (los tramos en su lugar por
// km, en el sentido del ramal, y lo que hay a lo largo), los textos del dominio, los formatos de la Argentina y la
// dirección de la ficha. Los tipos son los de las respuestas de la API (`../aplicacion/lecturas.ts` y `../contratos.ts`):
// solo tipos. Del dominio no se importa ningún valor: arrastra `@crm/nucleo`, que usa `node:crypto` y no corre en el
// navegador (lo controla `limites.test.ts`). Las reglas del km y de la fecha repiten las del dominio, y un test
// comprueba que dan lo mismo; la API las vuelve a aplicar siempre.
import type { TonoInsignia } from "@crm/ui";
import type { RamalesPorLinea, SituacionesDelRamal, TramoPublico } from "../aplicacion/lecturas.ts";
import type {
  EstacionCercana,
  FichaDeUbicacion,
  ObraDeArteCercana,
  PasoANivelCercano,
  SituacionDeLaFicha,
} from "../contratos.ts";
import type { CampoSinDato } from "../dominio/capas.ts";
import type { TipoDeObraDeArte } from "../dominio/obrasDeArte.ts";
import type { CaracterDePaso, ProteccionDePaso, TipoDePaso } from "../dominio/pasosANivel.ts";
import type { TipoDePunto } from "../dominio/puntos.ts";
import type { TipoDeResponsable } from "../dominio/responsables.ts";
import type { SituacionDeTramo } from "../dominio/situacion.ts";

export type {
  EstacionCercana,
  FichaDeUbicacion,
  ObraDeArteCercana,
  PasoANivelCercano,
  RamalesPorLinea,
  SituacionesDelRamal,
};
export type TramoDeLaRed = TramoPublico;

/** Dónde monta la web las páginas del módulo (ADR 0010: `/modulos/<slug>`, con el slug del catálogo de la web). */
export const RAIZ_DEL_MODULO = "/modulos/red";

// ---------------------------------------------------------------------------------------------------------------
// Formatos

const KM = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const DISTANCIA = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });

/** Técnico 25.3.7.10: el km con sus tres decimales (resolución de 1 m), con punto de miles y coma decimal. */
export const kmCorto = (km: number) => KM.format(km);

/** Una distancia en km sin ceros de más: «0,25 km». */
export const distanciaCorta = (km: number) => `${DISTANCIA.format(km)} km`;

/** Un tramo de progresivas en su sentido: «km 10,000 a 12,500». */
export const rangoDeKm = (desde: number, hasta: number) => `km ${kmCorto(desde)} a ${kmCorto(hasta)}`;

/** AAAA-MM-DD → dd/mm/aaaa. */
export function fechaCorta(fecha: string | null): string {
  if (!fecha) return "—";
  const [anio, mes, dia] = fecha.slice(0, 10).split("-");
  return `${dia}/${mes}/${anio}`;
}

/** Argentina usa UTC−3 todo el año (sin horario de verano desde 2009). */
const DESFASE_ARGENTINA_MS = 3 * 60 * 60 * 1000;

/** La red no tiene «ahora»: toda lectura va a una fecha, y por omisión es el día de hoy en la Argentina. */
export const hoyEnArgentina = (ahora: Date = new Date()) =>
  new Date(ahora.getTime() - DESFASE_ARGENTINA_MS).toISOString().slice(0, 10);

/** Una fecha civil AAAA-MM-DD que existe (la misma regla que `esFechaCivil` del dominio). */
export function esFecha(valor: unknown): valor is string {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const instante = Date.parse(`${valor}T12:00:00Z`);
  return !Number.isNaN(instante) && new Date(instante).toISOString().slice(0, 10) === valor;
}

/** Los ramales se nombran por su código en mayúsculas: «F1», «C3». */
export const nombreDeRamal = (ramal: string) => ramal.toUpperCase();

/** Prefijo «km», «Km.» o «KM», y espacios (también el duro y el angosto) que se usan como separador de miles. */
const RE_PREFIJO = /^km\.?\s*/i;
const RE_ESPACIOS = /[\s\u00a0\u202f]+/g;
/** Parte entera: cifras solas o agrupadas de a tres con punto de miles. */
const RE_ENTERO = /^(\d+|\d{1,3}(\.\d{3})+)$/;
const RE_CIFRAS = /^\d+$/;
/** Las progresivas se guardan como `numeric(9, 3)`. */
const METROS_MAXIMOS = 1_000_000_000;

/**
 * El km que escribe la persona, con las reglas de `normalizarKm` del dominio (técnico 25.3.7.10: resolución de 1 m;
 * coma decimal y punto de miles; lo ambiguo no se adivina, contrato 5.2.7). Devuelve el km o cómo corregirlo.
 */
export function leerKm(texto: string): { km: number } | { error: string } {
  const original = texto.trim();
  let resto = original.replace(RE_PREFIJO, "").replace(RE_ESPACIOS, "");
  if (resto === "") return { error: "Escribí un km, por ejemplo 12,345." };
  const negativo = resto.startsWith("-");
  if (negativo) resto = resto.slice(1);
  const noEsKm = { error: `«${original}» no es un km: escribilo con coma decimal, por ejemplo 12,345.` };
  let entero = resto;
  let decimales = "";
  const partes = resto.split(",");
  if (partes.length > 2) return noEsKm;
  if (partes.length === 2) {
    [entero, decimales] = partes as [string, string];
    if (!RE_CIFRAS.test(decimales)) return noEsKm;
  } else {
    // Sin coma, un único punto es decimal, salvo que deje tres cifras detrás de un grupo de una a tres.
    const puntos = resto.split(".");
    if (puntos.length === 2) {
      const [antes, despues] = puntos as [string, string];
      if (/^\d{1,3}$/.test(antes) && /^\d{3}$/.test(despues)) {
        return {
          error: `«${original}» es ambiguo (punto de miles o decimal): escribilo con coma, como 1.200,000 o 1,200.`,
        };
      }
      if (!RE_CIFRAS.test(antes) || !RE_CIFRAS.test(despues)) return noEsKm;
      entero = antes;
      decimales = despues;
    }
  }
  if (!RE_ENTERO.test(entero)) return noEsKm;
  if (/[^0]/.test(decimales.slice(3))) {
    return { error: `«${original}» tiene más precisión que el metro: el km va con hasta tres decimales.` };
  }
  const metros = Number(entero.replaceAll(".", "")) * 1000 + Number(decimales.slice(0, 3).padEnd(3, "0"));
  if (metros >= METROS_MAXIMOS) return { error: "El km va de -999.999,999 a 999.999,999." };
  return { km: (negativo ? -metros : metros) / 1000 + 0 };
}

/** La query de un pedido, sin los filtros vacíos (en el orden en que llegan). */
export function consultaDe(filtros: Record<string, string | number | null | undefined>): string {
  const parametros = new URLSearchParams();
  for (const [clave, valor] of Object.entries(filtros)) {
    if (valor === null || valor === undefined || valor === "") continue;
    parametros.set(clave, String(valor));
  }
  const texto = parametros.toString();
  return texto ? `?${texto}` : "";
}

// ---------------------------------------------------------------------------------------------------------------
// Textos del dominio

type Vista = { texto: string; tono: TonoInsignia };

/**
 * La clave de la situación de un tramo en la tira: las del dominio, sin registrar, fuera de la concesión o «no
 * disponible» (la API no respondió: no se afirma que no tenga).
 */
export type ClaveDeSituacion = SituacionDeTramo | "sin-situacion" | "fuera-de-la-concesion" | "situacion-no-disponible";

/**
 * REQ-RED-005; técnico anexo III, p. 521, 525 y 531, y 2.3: la situación de un tramo en palabras. Los tonos siguen la
 * regla de las insignias: verde opera, rojo está cortado, azul es un régimen o un cambio en curso y neutro lo que no
 * tiene dato o no es de la concesión.
 */
export const VISTA_DE_SITUACION: Record<ClaveDeSituacion, Vista> = {
  "en-operacion": { texto: "En operación", tono: "exito" },
  "a-la-demanda": { texto: "A la demanda", tono: "info" },
  "en-traspaso": { texto: "En traspaso", tono: "info" },
  "sin-operacion": { texto: "Sin operación", tono: "alerta" },
  "sin-circulacion": { texto: "Sin circulación", tono: "alerta" },
  "clausurado-transitorio": { texto: "Clausurado transitorio", tono: "alerta" },
  "clausurado-definitivo": { texto: "Clausurado definitivo", tono: "alerta" },
  "sin-situacion": { texto: "Sin situación registrada", tono: "neutro" },
  "fuera-de-la-concesion": { texto: "Fuera de la concesión", tono: "neutro" },
  "situacion-no-disponible": { texto: "Situación no disponible", tono: "neutro" },
};

/** La clave de la situación que trae la ficha. */
export function claveDeSituacion(situacion: FichaDeUbicacion["situacion"]): ClaveDeSituacion {
  if (situacion === null) return "sin-situacion";
  if (typeof situacion === "string") return "fuera-de-la-concesion";
  return (situacion as SituacionDeLaFicha).situacion;
}

export const NOMBRE_DE_PUNTO: Record<TipoDePunto, string> = {
  estacion: "Estación",
  apeadero: "Apeadero",
  puerto: "Puerto",
  patio: "Patio",
};

export const NOMBRE_DE_TIPO_DE_PASO: Record<TipoDePaso, string> = { vehicular: "Vehicular", peatonal: "Peatonal" };
export const NOMBRE_DE_CARACTER: Record<CaracterDePaso, string> = { publico: "Público", particular: "Particular" };

/** Anexo IV 5.3.3: la protección del paso. */
export const NOMBRE_DE_PROTECCION: Record<ProteccionDePaso, string> = {
  "senalizacion-pasiva": "Señalización pasiva",
  "barrera-manual": "Barrera manual",
  "barrera-automatica": "Barrera automática",
  fonoluminosa: "Fonoluminosa",
};

export const NOMBRE_DE_OBRA: Record<TipoDeObraDeArte, string> = {
  "puente-metalico": "Puente metálico",
  "puente-de-hormigon": "Puente de hormigón",
  alcantarilla: "Alcantarilla",
  viaducto: "Viaducto",
  tunel: "Túnel",
  "puente-a-desnivel": "Puente a desnivel",
};

export const NOMBRE_DE_CALIFICACION: Record<string, string> = { bueno: "Bueno", regular: "Regular", malo: "Malo" };

export const NOMBRE_DE_RESPONSABLE: Record<TipoDeResponsable, string> = {
  concesionario: "Concesionario",
  subcontratista: "Subcontratista",
  "operador-de-pasajeros": "Operador de pasajeros",
  "otra-concesion": "Otra concesión",
  adif: "ADIF",
  "otra-linea": "Otra línea",
};

export const NOMBRE_DE_VIA: Record<string, string> = {
  unica: "Vía única",
  ascendente: "Vía ascendente",
  descendente: "Vía descendente",
};

const esSinDato = (valor: unknown): valor is CampoSinDato =>
  typeof valor === "object" && valor !== null && (valor as CampoSinDato).sinDato === true;

/**
 * Un campo del pliego en palabras: su nombre, «Sí» o «No», o «Sin dato» con el texto que imprimió el anexo (contrato
 * 5.2.7: lo que no está no se adivina).
 */
export function textoDeCampo(valor: unknown, nombres: Record<string, string> = {}): string {
  if (valor === null || valor === undefined) return "—";
  if (esSinDato(valor)) return valor.texto.trim() ? `Sin dato («${valor.texto}»)` : "Sin dato";
  if (typeof valor === "boolean") return valor ? "Sí" : "No";
  const texto = String(valor);
  return nombres[texto] ?? texto;
}

// ---------------------------------------------------------------------------------------------------------------
// La tira del ramal

export type Sentido = "ascendente" | "descendente";

/**
 * Por dónde se dibuja el ramal: del km `inicio` (a la izquierda) al km `fin`. Técnico anexo III: hay ramales con
 * progresivas descendentes (el F1 de Belgrano), que se dibujan en su sentido, del km mayor al menor.
 */
export type Extension = { inicio: number; fin: number; sentido: Sentido };

/** La extensión del ramal a partir de sus tramos, o `null` si no tiene tramos. */
export function extensionDe(tramos: readonly Pick<TramoDeLaRed, "kmDesde" | "kmHasta">[]): Extension | null {
  if (tramos.length === 0) return null;
  const km = tramos.flatMap((t) => [t.kmDesde, t.kmHasta]);
  const menor = Math.min(...km);
  const mayor = Math.max(...km);
  const conLargo = tramos.filter((t) => t.kmDesde !== t.kmHasta);
  const descendente = conLargo.length > 0 && conLargo.every((t) => t.kmDesde > t.kmHasta);
  return descendente
    ? { inicio: mayor, fin: menor, sentido: "descendente" }
    : { inicio: menor, fin: mayor, sentido: "ascendente" };
}

const aLaMilesima = (km: number) => Math.round(km * 1000) / 1000 + 0;

/** Dónde cae un km sobre la tira, en porcentaje desde la izquierda (0 a 100). */
export function posicionEn(km: number, extension: Extension): number {
  const largo = extension.fin - extension.inicio;
  if (largo === 0) return 50;
  return Math.min(100, Math.max(0, ((km - extension.inicio) / largo) * 100));
}

/** El km en una fracción de la tira (0 a 1, desde la izquierda), a la milésima. */
export function kmEnFraccion(fraccion: number, extension: Extension): number {
  const acotada = Math.min(1, Math.max(0, fraccion));
  return aLaMilesima(extension.inicio + acotada * (extension.fin - extension.inicio));
}

/** El km del medio de un tramo, a la milésima. */
export const kmMedio = (t: { kmDesde: number; kmHasta: number }) => aLaMilesima((t.kmDesde + t.kmHasta) / 2);

/**
 * El km en una fracción de un tramo (0 a 1, desde su borde izquierdo en la tira), a la milésima: el borde izquierdo es
 * el km más cercano al inicio del ramal, en su sentido.
 */
export function kmEnElTramo(
  tramo: { kmDesde: number; kmHasta: number },
  fraccion: number,
  extension: Extension,
): number {
  const menor = Math.min(tramo.kmDesde, tramo.kmHasta);
  const mayor = Math.max(tramo.kmDesde, tramo.kmHasta);
  const [izquierda, derecha] = extension.sentido === "ascendente" ? [menor, mayor] : [mayor, menor];
  const acotada = Math.min(1, Math.max(0, fraccion));
  return aLaMilesima(izquierda + acotada * (derecha - izquierda));
}

/** El radio más grande que acepta la ficha para buscar lo cercano (`distanciaKm` de GET /red/ficha). */
export const DISTANCIA_MAXIMA_DE_CERCANIA_KM = 1000;

/**
 * Desde dónde y con qué radio se pide lo que hay a lo largo del ramal (estaciones, PaN y OdA): el medio del ramal y la
 * mitad de su largo, en metros enteros para cubrir los dos extremos. Si el ramal es más largo de lo que acepta la
 * ficha, se pide el radio máximo y `completa` es falso: la pantalla avisa que el listado no tiene todo.
 */
export type Cercania = { km: number; distanciaKm: number; completa: boolean };

export function cercaniaDelRamal(extension: Extension, maximoKm: number = DISTANCIA_MAXIMA_DE_CERCANIA_KM): Cercania {
  const inicio = Math.round(extension.inicio * 1000);
  const fin = Math.round(extension.fin * 1000);
  const centro = Math.round((inicio + fin) / 2);
  const radio = Math.max(Math.abs(centro - inicio), Math.abs(centro - fin));
  const maximo = Math.round(maximoKm * 1000);
  return { km: centro / 1000 + 0, distanciaKm: Math.min(radio, maximo) / 1000, completa: radio <= maximo };
}

export type CercanosDelRamal = {
  estaciones: readonly EstacionCercana[];
  pasosANivel: readonly PasoANivelCercano[];
  obrasDeArte: readonly ObraDeArteCercana[];
};

export type TipoDeMarca = "estacion" | "paso-a-nivel" | "obra-de-arte";

export const NOMBRE_DE_MARCA: Record<TipoDeMarca, { uno: string; varios: string }> = {
  estacion: { uno: "estación", varios: "estaciones" },
  "paso-a-nivel": { uno: "paso a nivel", varios: "pasos a nivel" },
  "obra-de-arte": { uno: "obra de arte", varios: "obras de arte" },
};

/** Lo que hay en un km del ramal: una estación (o apeadero, puerto, patio), un PaN o una OdA, a qué distancia del km
 * consultado. */
export type Cercano = {
  clave: string;
  tipo: TipoDeMarca;
  km: number;
  distanciaKm: number;
  nombre: string;
  detalle: string;
};

/**
 * Un cercano ubicado sobre la tira: `en` es el porcentaje desde la izquierda; `columna` (desde 1) es el segmento de la
 * tira donde cae y `enColumna`, el porcentaje dentro de ese segmento.
 */
export type Marca = Cercano & { en: number; columna: number; enColumna: number };

export type TramoDeLaTira = {
  tramoId: string;
  kmDesde: number;
  kmHasta: number;
  situacion: ClaveDeSituacion;
  /** Porcentaje desde la izquierda donde empieza y cuánto ocupa. */
  desde: number;
  largo: number;
  /** El segmento de la tira (desde 1) que ocupa el tramo. */
  columna: number;
};

/**
 * Un segmento de la tira, de izquierda a derecha: un tramo o un hueco sin tramo, con su peso en porcentaje del largo
 * del ramal. La pantalla hace una columna de grilla por segmento: el tramo tiene un ancho mínimo (el área táctil) y el
 * resto se reparte por peso, así un tramo corto no se superpone con el de al lado ni se sale de la tira.
 */
export type SegmentoDeLaTira = { tramoId: string | null; peso: number };

export type Tira = {
  ramal: string;
  extension: Extension | null;
  tramos: TramoDeLaTira[];
  segmentos: SegmentoDeLaTira[];
  marcas: Marca[];
  /** La tira en palabras, para quien no la ve. */
  descripcion: string;
};

const unidos = (detalles: string[]) => detalles.filter((d) => d && d !== "—").join(" · ");

/** Las estaciones, los PaN y las OdA en palabras, en ese orden y sin repetidos. */
export function cercanosDe(cercanos: CercanosDelRamal): Cercano[] {
  const lista: Cercano[] = [];
  const vistas = new Set<string>();
  const sumar = (cercano: Cercano) => {
    if (vistas.has(cercano.clave)) return;
    vistas.add(cercano.clave);
    lista.push(cercano);
  };
  for (const e of cercanos.estaciones) {
    sumar({
      clave: `estacion:${e.estacionId}`,
      tipo: "estacion",
      km: e.km,
      distanciaKm: e.distanciaKm,
      nombre: e.nombre,
      detalle: e.tipo ? NOMBRE_DE_PUNTO[e.tipo] : "Punto sin tipo",
    });
  }
  for (const p of cercanos.pasosANivel) {
    sumar({
      clave: `paso-a-nivel:${p.pasoANivelId}`,
      tipo: "paso-a-nivel",
      km: p.km,
      distanciaKm: p.distanciaKm,
      nombre: esSinDato(p.denominacion) ? "Paso a nivel sin denominación" : String(p.denominacion),
      detalle: unidos([textoDeCampo(p.tipo, NOMBRE_DE_TIPO_DE_PASO), textoDeCampo(p.proteccion, NOMBRE_DE_PROTECCION)]),
    });
  }
  for (const o of cercanos.obrasDeArte) {
    sumar({
      clave: `obra-de-arte:${o.obraDeArteId}`,
      tipo: "obra-de-arte",
      km: o.km,
      distanciaKm: o.distanciaKm,
      nombre: textoDeCampo(o.tipo, NOMBRE_DE_OBRA),
      detalle: unidos([
        o.tablero === null ? "" : `Tablero ${textoDeCampo(o.tablero).toLowerCase()}`,
        o.calificacion ? textoDeCampo(o.calificacion.calificacion, NOMBRE_DE_CALIFICACION) : "Sin calificar",
      ]),
    });
  }
  return lista;
}

type Posicionado = { tramoId: string; desde: number; largo: number };

/**
 * Los segmentos de la tira de izquierda a derecha (`tramos` ordenados por `desde`): un tramo empieza donde terminó el
 * anterior si se pisan (un dato que no debería pasar, pero no se dibuja encima), y entre dos tramos separados queda un
 * hueco. Los pesos suman 100.
 */
function segmentosDe(tramos: readonly Posicionado[]): { segmentos: SegmentoDeLaTira[]; columnas: number[] } {
  const segmentos: SegmentoDeLaTira[] = [];
  const columnas: number[] = [];
  let hasta = 0;
  for (const t of tramos) {
    const inicio = Math.max(t.desde, hasta);
    if (inicio > hasta) segmentos.push({ tramoId: null, peso: inicio - hasta });
    const fin = Math.max(inicio, t.desde + t.largo);
    segmentos.push({ tramoId: t.tramoId, peso: fin - inicio });
    columnas.push(segmentos.length);
    hasta = fin;
  }
  if (hasta < 100) segmentos.push({ tramoId: null, peso: 100 - hasta });
  return { segmentos, columnas };
}

/** El segmento (desde 1) donde cae una posición de la tira y el porcentaje dentro de él. */
function ubicarEnSegmentos(en: number, segmentos: readonly SegmentoDeLaTira[]): { columna: number; enColumna: number } {
  let inicio = 0;
  for (const [i, s] of segmentos.entries()) {
    const fin = inicio + s.peso;
    if (en <= fin || i === segmentos.length - 1) {
      const enColumna = s.peso === 0 ? 50 : ((Math.min(en, fin) - inicio) / s.peso) * 100;
      return { columna: i + 1, enColumna: Math.min(100, Math.max(0, enColumna)) };
    }
    inicio = fin;
  }
  return { columna: 1, enColumna: 50 };
}

/** Los cercanos sobre la tira, ordenados en el sentido del ramal. */
function marcasDe(cercanos: CercanosDelRamal, extension: Extension, segmentos: readonly SegmentoDeLaTira[]): Marca[] {
  const signo = extension.sentido === "ascendente" ? 1 : -1;
  return cercanosDe(cercanos)
    .map((c) => {
      const en = posicionEn(c.km, extension);
      return { ...c, en, ...ubicarEnSegmentos(en, segmentos) };
    })
    .sort((a, b) => signo * (a.km - b.km) || a.clave.localeCompare(b.clave));
}

/** La situación de cada tramo, de la respuesta de GET /red/situaciones (los que no vienen no tienen situación). */
export function situacionesPorTramo(respuesta: SituacionesDelRamal): Record<string, ClaveDeSituacion> {
  return Object.fromEntries(respuesta.situaciones.map((s) => [s.tramoId, s.situacion]));
}

const cuenta = (n: number, tipo: TipoDeMarca) =>
  `${n} ${n === 1 ? NOMBRE_DE_MARCA[tipo].uno : NOMBRE_DE_MARCA[tipo].varios}`;

function enumerar(partes: string[]): string {
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}`;
}

function describir(ramal: string, extension: Extension, tramos: TramoDeLaTira[], marcas: Marca[]): string {
  const deTramos = tramos
    .map((t) => `${rangoDeKm(t.kmDesde, t.kmHasta)} ${VISTA_DE_SITUACION[t.situacion].texto.toLowerCase()}`)
    .join("; ");
  const porTipo = (["estacion", "paso-a-nivel", "obra-de-arte"] as const).map((tipo) =>
    cuenta(marcas.filter((m) => m.tipo === tipo).length, tipo),
  );
  return (
    `Ramal ${nombreDeRamal(ramal)}, del km ${kmCorto(extension.inicio)} al ${kmCorto(extension.fin)} ` +
    `(${extension.sentido}): ${deTramos}. ${enumerar(porTipo)}.`
  );
}

/**
 * La tira del ramal a una fecha (REQ-RED-001, REQ-RED-005 y REQ-RED-035): cada tramo en su lugar por km, en el sentido
 * del ramal, con la situación que regía (el tramo que no la tiene queda «sin situación registrada»; con `situaciones`
 * nulo, porque no se pudo traer, todos quedan «situación no disponible»), y las estaciones, los PaN y las OdA ordenados
 * a lo largo del ramal.
 */
export function armarTira(datos: {
  ramal: string;
  tramos: readonly TramoDeLaRed[];
  situaciones: Readonly<Record<string, ClaveDeSituacion>> | null;
  cercanos: CercanosDelRamal;
}): Tira {
  const extension = extensionDe(datos.tramos);
  if (!extension) {
    return { ramal: datos.ramal, extension: null, tramos: [], segmentos: [], marcas: [], descripcion: "" };
  }
  const { situaciones } = datos;
  const situacionDe = (tramoId: string): ClaveDeSituacion =>
    situaciones === null ? "situacion-no-disponible" : (situaciones[tramoId] ?? "sin-situacion");
  const ubicados = datos.tramos
    .map((t) => {
      const a = posicionEn(t.kmDesde, extension);
      const b = posicionEn(t.kmHasta, extension);
      return { tramo: t, tramoId: t.tramoId, desde: Math.min(a, b), largo: Math.abs(b - a) };
    })
    .sort((a, b) => a.desde - b.desde || a.largo - b.largo);
  const { segmentos, columnas } = segmentosDe(ubicados);
  const tramos = ubicados.map(
    ({ tramo, desde, largo }, i): TramoDeLaTira => ({
      tramoId: tramo.tramoId,
      kmDesde: tramo.kmDesde,
      kmHasta: tramo.kmHasta,
      situacion: situacionDe(tramo.tramoId),
      desde,
      largo,
      columna: columnas[i] as number,
    }),
  );
  const marcas = marcasDe(datos.cercanos, extension, segmentos);
  return {
    ramal: datos.ramal,
    extension,
    tramos,
    segmentos,
    marcas,
    descripcion: describir(datos.ramal, extension, tramos, marcas),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// La dirección de la ficha

export type UbicacionPedida = { fecha: string; ramal: string; km: number };

const RE_RAMAL = /^[a-z0-9][a-z0-9-]*$/;
const RE_KM = /^-?\d+(\.\d{1,3})?$/;

/** La página de la ficha de una ubicación a una fecha: `/modulos/red/ficha/<fecha>/<ramal>/<km>`. */
export const rutaDeLaFicha = ({ fecha, ramal, km }: UbicacionPedida) =>
  `${RAIZ_DEL_MODULO}/ficha/${fecha}/${encodeURIComponent(ramal)}/${km}`;

/** Los parámetros de la página de la ficha, o `null` si la dirección no es una ubicación válida. */
export function parametrosDeFicha(params: Record<string, string>): UbicacionPedida | null {
  const { fecha, ramal, km } = params;
  if (!esFecha(fecha) || !ramal || !RE_RAMAL.test(ramal) || !km || !RE_KM.test(km)) return null;
  return { fecha, ramal, km: Number(km) };
}

// ---------------------------------------------------------------------------------------------------------------
// El ramal que se ve

export type LineaConRamales = RamalesPorLinea["lineas"][number];

/**
 * Los ramales que ofrece el selector: los de la línea elegida en la barra, o todos si eligió «todas» (la API ya los
 * filtró por el alcance del token; la barra es solo un filtro de la vista).
 */
export function ramalesDeLaVista(datos: RamalesPorLinea, linea: string | null): LineaConRamales[] {
  const conRamales = datos.lineas.filter((l) => l.ramales.length > 0);
  if (linea === null) return conRamales;
  const deLaLinea = conRamales.filter((l) => l.codigo === linea);
  return deLaLinea.length > 0 ? deLaLinea : conRamales;
}

/** El ramal que se muestra: el que eligió la persona, el de la barra o el primero que se ofrece. */
export function ramalQueRige(
  lineas: readonly LineaConRamales[],
  elegido: string | null,
  deLaBarra: string | null,
): string | null {
  const ofrecidos = lineas.flatMap((l) => l.ramales.map((r) => r.id));
  if (elegido && ofrecidos.includes(elegido)) return elegido;
  if (deLaBarra && ofrecidos.includes(deLaBarra)) return deLaBarra;
  return ofrecidos[0] ?? null;
}
