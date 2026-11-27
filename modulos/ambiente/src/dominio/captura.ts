// Fecha, hora y posición de captura de una foto de la línea de base (REQ-AMB-001; contrato 19.4.1; circular 5,
// consulta 68). Salen del archivo (EXIF) o del dispositivo que la tomó (la PWA de campo las manda junto con la foto),
// nunca de la hora de carga: una foto subida hoy de algo fotografiado hace un mes vale por la fecha de la toma.
// Primero el archivo, que viaja con la foto; lo que el archivo no trae, del dispositivo. Sin una de las dos, la foto
// no entra.
import type { DatosExif, PosicionWgs84 } from "./exif.ts";

export type OrigenDeCaptura = "archivo" | "dispositivo";

/** Lo que manda el dispositivo de captura. `tomadaEn` en ISO 8601 con zona horaria. */
export type DatosDelDispositivo = { tomadaEn?: string; posicion?: PosicionWgs84 };

export type Captura = {
  tomadaEn: Date;
  posicion: PosicionWgs84;
  origenFecha: OrigenDeCaptura;
  origenPosicion: OrigenDeCaptura;
};

export type ErrorDeCampo = { campo: string; mensaje: string };

/**
 * Hora oficial argentina (UTC−3, sin horario de verano desde 2009): la de una cámara que guardó DateTimeOriginal sin
 * OffsetTimeOriginal. Las fotos de la línea de base se toman en la zona de la concesión.
 */
export const DESFASE_ARGENTINA = "-03:00";

const ISO_CON_ZONA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

/** Instante de una fecha ISO con zona, o `null` si no existe en el calendario (un 30 de febrero) o no tiene zona. */
export function instanteIso(texto: string): Date | null {
  if (!ISO_CON_ZONA.test(texto)) return null;
  const [anio, mes, dia, hora, minuto] = texto.split(/[-T:]/).map(Number) as [number, number, number, number, number];
  const diasDelMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  if (mes < 1 || mes > 12 || dia < 1 || dia > diasDelMes || hora > 23 || minuto > 59) return null;
  const instante = new Date(texto);
  return Number.isNaN(instante.getTime()) ? null : instante;
}

export const posicionValida = (p: PosicionWgs84 | undefined): p is PosicionWgs84 =>
  p !== undefined &&
  Number.isFinite(p.lat) &&
  Number.isFinite(p.lon) &&
  Math.abs(p.lat) <= 90 &&
  Math.abs(p.lon) <= 180;

/** Captura de una foto con sus errores por campo (`campo` es el prefijo, como `fotos[0]`). */
export function resolverCaptura(
  exif: DatosExif,
  dispositivo: DatosDelDispositivo | undefined,
  campo: string,
): { captura: Captura | null; errores: ErrorDeCampo[] } {
  const errores: ErrorDeCampo[] = [];

  const delArchivo = exif.fechaHora ? instanteIso(`${exif.fechaHora}${exif.desfase ?? DESFASE_ARGENTINA}`) : null;
  let tomadaEn = delArchivo;
  let origenFecha: OrigenDeCaptura = "archivo";
  if (!tomadaEn) {
    origenFecha = "dispositivo";
    const texto = dispositivo?.tomadaEn;
    tomadaEn = texto ? instanteIso(texto) : null;
    if (texto && !tomadaEn) {
      errores.push({ campo: `${campo}.dispositivo.tomadaEn`, mensaje: "Fecha ISO 8601 con zona horaria" });
    } else if (!tomadaEn) {
      errores.push({
        campo: `${campo}.tomadaEn`,
        mensaje: "La foto no trae fecha de captura en el archivo ni del dispositivo: la hora de carga no vale",
      });
    }
  }

  let posicion = posicionValida(exif.posicion) ? exif.posicion : null;
  let origenPosicion: OrigenDeCaptura = "archivo";
  if (!posicion) {
    origenPosicion = "dispositivo";
    const delDispositivo = dispositivo?.posicion;
    posicion = posicionValida(delDispositivo) ? delDispositivo : null;
    if (delDispositivo && !posicion) {
      errores.push({ campo: `${campo}.dispositivo.posicion`, mensaje: "Latitud y longitud WGS84 válidas" });
    } else if (!posicion) {
      errores.push({
        campo: `${campo}.posicion`,
        mensaje: "La foto no trae posición de captura en el archivo ni del dispositivo",
      });
    }
  }

  return {
    captura: tomadaEn && posicion ? { tomadaEn, posicion, origenFecha, origenPosicion } : null,
    errores,
  };
}
