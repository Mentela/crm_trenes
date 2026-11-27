// Lectura de la fecha, hora y posición de captura que la cámara deja en el EXIF de una foto JPEG (CIPA DC-008, Exif
// 2.32). Contrato 19.4.1 y circular 5, consulta 68: la línea de base registra con fotos el estado previo a la TdP, y la
// fecha y la posición de cada foto salen del archivo o del dispositivo, nunca de la hora de carga (REQ-AMB-001).
// Es puro: recibe los bytes y devuelve lo que encuentra. Un EXIF ausente o roto no es un error acá: la foto queda sin
// datos del archivo y la regla de captura (captura.ts) pide los del dispositivo.

export type PosicionWgs84 = { lat: number; lon: number };

export type DatosExif = {
  /** DateTimeOriginal como `AAAA-MM-DDTHH:MM:SS`, sin zona (la cámara la guarda en hora local). */
  fechaHora?: string;
  /** OffsetTimeOriginal (`-03:00`), si la cámara lo guardó. */
  desfase?: string;
  /** GPSLatitude y GPSLongitude en grados decimales, con el signo de su referencia (S y W negativos). */
  posicion?: PosicionWgs84;
};

const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_FECHA_ORIGINAL = 0x9003;
const TAG_DESFASE_ORIGINAL = 0x9011;
const TAG_LAT_REF = 0x0001;
const TAG_LAT = 0x0002;
const TAG_LON_REF = 0x0003;
const TAG_LON = 0x0004;

/** Bytes por valor de cada tipo TIFF que se lee: ASCII, SHORT, LONG y RATIONAL. */
const TAMANOS: Record<number, number> = { 2: 1, 3: 2, 4: 4, 5: 8 };

type Entrada = { tipo: number; cuenta: number; desde: number };

const FECHA_EXIF = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const DESFASE = /^[+-]\d{2}:\d{2}$/;

/** El TIFF del segmento APP1 «Exif» de un JPEG, o `null` si el archivo no es JPEG o no lo tiene. */
function tiffDelJpeg(b: Uint8Array): DataView | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marca = b[i + 1] as number;
    const largo = ((b[i + 2] as number) << 8) | (b[i + 3] as number);
    // Inicio de la imagen comprimida: después ya no hay metadatos.
    if (marca === 0xda) return null;
    const firma = String.fromCharCode(...b.subarray(i + 4, i + 10));
    if (marca === 0xe1 && firma === "Exif\0\0") {
      // Acotado a los bytes recibidos: un archivo truncado no lee más allá de su final.
      if (i + 2 + largo > b.length) return null;
      return new DataView(b.buffer, b.byteOffset + i + 10, largo - 8);
    }
    i += 2 + largo;
  }
  return null;
}

function leerTiff(v: DataView): DatosExif {
  const orden = v.getUint16(0);
  // «II»: little endian (Intel); «MM»: big endian (Motorola).
  if (orden !== 0x4949 && orden !== 0x4d4d) return {};
  const le = orden === 0x4949;

  const entradas = (inicio: number): Map<number, Entrada> => {
    const mapa = new Map<number, Entrada>();
    const cantidad = v.getUint16(inicio, le);
    for (let k = 0; k < cantidad; k++) {
      const pos = inicio + 2 + k * 12;
      const tipo = v.getUint16(pos + 2, le);
      const cuenta = v.getUint32(pos + 4, le);
      const tamano = (TAMANOS[tipo] ?? 1) * cuenta;
      // Hasta 4 bytes el valor va en la misma entrada; si no, la entrada guarda dónde está.
      mapa.set(v.getUint16(pos, le), { tipo, cuenta, desde: tamano <= 4 ? pos + 8 : v.getUint32(pos + 8, le) });
    }
    return mapa;
  };
  const texto = (e: Entrada | undefined) => {
    if (e?.tipo !== 2) return undefined;
    if (e.desde + e.cuenta > v.byteLength) throw new RangeError("texto fuera del EXIF");
    return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + e.desde, e.cuenta)).replace(/\0+$/, "");
  };
  const grados = (e: Entrada | undefined) => {
    if (e?.tipo !== 5 || e.cuenta !== 3) return undefined;
    const [g, m, s] = [0, 1, 2].map((k) => v.getUint32(e.desde + k * 8, le) / v.getUint32(e.desde + k * 8 + 4, le));
    return (g as number) + (m as number) / 60 + (s as number) / 3600;
  };

  const salida: DatosExif = {};
  const ifd0 = entradas(v.getUint32(4, le));
  const exif = ifd0.get(TAG_EXIF_IFD);
  if (exif) {
    const datos = entradas(v.getUint32(exif.desde, le));
    const fecha = FECHA_EXIF.exec(texto(datos.get(TAG_FECHA_ORIGINAL)) ?? "");
    if (fecha) salida.fechaHora = `${fecha[1]}-${fecha[2]}-${fecha[3]}T${fecha[4]}:${fecha[5]}:${fecha[6]}`;
    const desfase = texto(datos.get(TAG_DESFASE_ORIGINAL));
    if (desfase && DESFASE.test(desfase)) salida.desfase = desfase;
  }
  const gps = ifd0.get(TAG_GPS_IFD);
  if (gps) {
    const datos = entradas(v.getUint32(gps.desde, le));
    const lat = grados(datos.get(TAG_LAT));
    const lon = grados(datos.get(TAG_LON));
    if (lat !== undefined && lon !== undefined && Number.isFinite(lat) && Number.isFinite(lon)) {
      salida.posicion = {
        lat: texto(datos.get(TAG_LAT_REF)) === "S" ? -lat : lat,
        lon: texto(datos.get(TAG_LON_REF)) === "W" ? -lon : lon,
      };
    }
  }
  return salida;
}

/** Fecha, hora y posición de captura del EXIF de una foto. Lo que falta o no se puede leer, no viene. */
export function leerExif(contenido: Uint8Array): DatosExif {
  try {
    const tiff = tiffDelJpeg(contenido);
    return tiff ? leerTiff(tiff) : {};
  } catch {
    // Un EXIF truncado o con punteros fuera del segmento (RangeError): como si no lo tuviera.
    return {};
  }
}
