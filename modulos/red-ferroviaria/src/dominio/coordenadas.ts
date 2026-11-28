// Coordenadas en grados, minutos y segundos del anexo 2 de cada línea (REQ-RED-012). Reglas puras, sin base.
//
// Hallazgos 10 (LB-28), 12 (SM-27) y 13: el listado de estaciones e inmuebles del anexo 2 imprime la posición de cada
// estación en grados, minutos y segundos (latitud sur, longitud oeste), con signos y separadores que cambian de una
// fila a otra. Se convierten a grados decimales (WGS 84, seis decimales: unos 10 cm) y se guardan junto al texto
// original. Contrato 5.2.7: la información del pliego no se da por exacta y lo que no se puede leer no se adivina: una
// coordenada que no se entiende, con minutos o segundos de 60 o más, con un hemisferio que no es el de la columna o
// fuera de la zona de la concesión no se convierte y queda en el informe de carga con el motivo.

export type EjeDeCoordenada = "latitud" | "longitud";

export type ConversionDeCoordenada = { valida: true; decimal: number } | { valida: false; motivo: string };

/**
 * La zona de las tres líneas, con margen: de Tierra del Fuego al norte de Salta y Jujuy, y de la cordillera a
 * Misiones, con las estaciones del otro lado de los pasos de frontera (Encarnación, Villazón). Fuera de esto la
 * coordenada está mal transcripta (por ejemplo, la latitud en la columna de la longitud).
 */
const ZONA: Record<EjeDeCoordenada, { min: number; max: number }> = {
  latitud: { min: -56, max: -21 },
  longitud: { min: -74, max: -53 },
};

/** El hemisferio que imprime la columna del anexo 2 y su contrario. */
const HEMISFERIOS: Record<EjeDeCoordenada, { propio: string[]; otro: string[] }> = {
  latitud: { propio: ["S"], otro: ["N"] },
  longitud: { propio: ["O", "W"], otro: ["E"] },
};

/** Grados, minutos (y segundos, si están); solo el último puede tener decimales, con punto o coma. */
const RE_DMS = /^(\d{1,3})\s*(?:°|\s)\s*(\d{1,2})(?:[.,](\d+))?\s*(?:'|\s|$)\s*(?:(\d{1,2})(?:[.,](\d+))?\s*"?)?$/;

const decimal = (entero: string, fraccion: string | undefined) => Number(`${entero}.${fraccion ?? "0"}`);

/** Unifica los signos tipográficos de grados, minutos y segundos con los del teclado. */
function normalizar(texto: string) {
  return texto
    .replace(/[º˚]/g, "°")
    .replace(/[’‘′´`]/g, "'")
    .replace(/[”“″]/g, '"')
    .replace(/''/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Convierte una coordenada del anexo 2 a grados decimales (seis decimales). Acepta el hemisferio adelante o atrás
 * (S, N, O, W, E) o el signo menos; sin ninguno, toma el de la columna (latitud sur, longitud oeste). Devuelve el motivo
 * cuando no se puede convertir, sin lanzar: la importación lo deja en el informe.
 */
export function convertirDms(texto: string, eje: EjeDeCoordenada): ConversionDeCoordenada {
  const invalida = (motivo: string): ConversionDeCoordenada => ({ valida: false, motivo });
  if (typeof texto !== "string" || texto.trim() === "") return invalida(`La ${eje} está vacía`);
  let resto = normalizar(texto);

  let hemisferio: string | null = null;
  const atras = /\s*([NSEOW])$/i.exec(resto);
  const adelante = /^([NSEOW])\s*/i.exec(resto);
  if (atras) {
    hemisferio = (atras[1] as string).toUpperCase();
    resto = resto.slice(0, atras.index);
  } else if (adelante) {
    hemisferio = (adelante[1] as string).toUpperCase();
    resto = resto.slice(adelante[0].length);
  }
  const negativo = resto.startsWith("-");
  if (negativo) resto = resto.slice(1).trimStart();

  const { propio, otro } = HEMISFERIOS[eje];
  if (hemisferio !== null && !propio.includes(hemisferio)) {
    return invalida(
      otro.includes(hemisferio)
        ? `«${texto}»: el hemisferio ${hemisferio} no es el de las líneas de la concesión (${propio[0]})`
        : `«${texto}»: ${hemisferio} no es un hemisferio de la ${eje}`,
    );
  }
  const partes = RE_DMS.exec(resto);
  if (!partes) return invalida(`«${texto}» no es una ${eje} en grados, minutos y segundos (por ejemplo 24°47'15,3" S)`);
  const [, grados, minutos, fraccionDeMinutos, segundos, fraccionDeSegundos] = partes as unknown as [
    string,
    string,
    string,
    string | undefined,
    string | undefined,
    string | undefined,
  ];
  if (fraccionDeMinutos !== undefined && segundos !== undefined) {
    return invalida(`«${texto}»: los minutos con decimales no llevan segundos`);
  }
  const m = decimal(minutos, fraccionDeMinutos);
  const s = segundos === undefined ? 0 : decimal(segundos, fraccionDeSegundos);
  if (m >= 60) return invalida(`«${texto}»: los minutos van de 0 a 59`);
  if (s >= 60) return invalida(`«${texto}»: los segundos van de 0 a 59`);

  // Sin hemisferio ni signo, el de la columna: el anexo 2 imprime latitud sur y longitud oeste.
  const valor = -(Math.round((Number(grados) + m / 60 + s / 3600) * 1e6) / 1e6);
  const { min, max } = ZONA[eje];
  if (valor < min || valor > max) {
    return invalida(`«${texto}» (${valor}) queda fuera de la zona de la concesión (${eje} entre ${min} y ${max})`);
  }
  return { valida: true, decimal: valor };
}
