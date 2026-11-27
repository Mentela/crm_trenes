// Fotos de prueba armadas byte a byte: un JPEG con el EXIF que se le pida (fecha original, desfase y GPS, en
// little o big endian), un JPEG sin EXIF y un PNG mínimo. Así los tests no dependen de archivos binarios del repo.

type Opciones = {
  /** `AAAA:MM:DD HH:MM:SS`, como lo escribe la cámara. */
  fechaHora?: string;
  desfase?: string;
  posicion?: { lat: number; lon: number };
  bigEndian?: boolean;
  /** Bytes de relleno al final, para que dos fotos con el mismo EXIF tengan huellas distintas. */
  relleno?: number;
};

type Valor = { tag: number; tipo: number; cuenta: number; bytes: number[] };

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);

export function jpegConExif(opciones: Opciones = {}): Uint8Array {
  const le = !opciones.bigEndian;
  const u16 = (n: number) => (le ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
  const u32 = (n: number) => {
    const b = [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
    return le ? b.reverse() : b;
  };
  const racional = (x: number) => {
    const g = Math.floor(x);
    const m = Math.floor((x - g) * 60);
    const s = Math.round(((x - g) * 60 - m) * 60 * 10000);
    return [...u32(g), ...u32(1), ...u32(m), ...u32(1), ...u32(s), ...u32(10000)];
  };

  const exif: Valor[] = [];
  if (opciones.fechaHora) exif.push({ tag: 0x9003, tipo: 2, cuenta: 20, bytes: ascii(opciones.fechaHora) });
  if (opciones.desfase) exif.push({ tag: 0x9011, tipo: 2, cuenta: 7, bytes: ascii(opciones.desfase) });
  const gps: Valor[] = [];
  if (opciones.posicion) {
    const { lat, lon } = opciones.posicion;
    gps.push({ tag: 0x0001, tipo: 2, cuenta: 2, bytes: ascii(lat < 0 ? "S" : "N") });
    gps.push({ tag: 0x0002, tipo: 5, cuenta: 3, bytes: racional(Math.abs(lat)) });
    gps.push({ tag: 0x0003, tipo: 2, cuenta: 2, bytes: ascii(lon < 0 ? "W" : "E") });
    gps.push({ tag: 0x0004, tipo: 5, cuenta: 3, bytes: racional(Math.abs(lon)) });
  }

  const tamanoIfd = (n: number) => 2 + 12 * n + 4;
  const ifd0: Valor[] = [];
  const conExif = exif.length > 0;
  const conGps = gps.length > 0;
  const n0 = Number(conExif) + Number(conGps);
  const inicioExif = 8 + tamanoIfd(n0);
  const inicioGps = inicioExif + (conExif ? tamanoIfd(exif.length) : 0);
  let datos = inicioGps + (conGps ? tamanoIfd(gps.length) : 0);
  if (conExif) ifd0.push({ tag: 0x8769, tipo: 4, cuenta: 1, bytes: u32(inicioExif) });
  if (conGps) ifd0.push({ tag: 0x8825, tipo: 4, cuenta: 1, bytes: u32(inicioGps) });

  const area: number[] = [];
  const escribirIfd = (valores: Valor[]) => {
    const salida = [...u16(valores.length)];
    for (const v of valores) {
      salida.push(...u16(v.tag), ...u16(v.tipo), ...u32(v.cuenta));
      if (v.bytes.length <= 4) salida.push(...v.bytes, ...Array(4 - v.bytes.length).fill(0));
      else {
        salida.push(...u32(datos));
        area.push(...v.bytes);
        datos += v.bytes.length;
      }
    }
    return [...salida, ...u32(0)];
  };
  const tiff = [
    ...(le ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(42),
    ...u32(8),
    ...escribirIfd(ifd0),
    ...(conExif ? escribirIfd(exif) : []),
    ...(conGps ? escribirIfd(gps) : []),
  ];
  tiff.push(...area);

  const app1 = [...ascii("Exif"), 0, ...tiff];
  const largo = app1.length + 2;
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe1,
    largo >> 8,
    largo & 0xff,
    ...app1,
    ...cuerpoDeImagen(opciones.relleno ?? 0),
  ]);
}

/** Un JPEG con solo el segmento JFIF y la imagen: sin datos de captura. */
export function jpegSinExif(relleno = 0): Uint8Array {
  const jfif = [...ascii("JFIF"), 1, 1, 0, 0, 1, 0, 1, 0, 0];
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, jfif.length + 2, ...jfif, ...cuerpoDeImagen(relleno)]);
}

function cuerpoDeImagen(relleno: number): number[] {
  // SOS con su largo, unos bytes de imagen y EOI.
  return [0xff, 0xda, 0, 2, ...Array(8 + relleno).fill(0x11), 0xff, 0xd9];
}

/** Un PNG mínimo (solo la firma y unos bytes): el PNG no trae EXIF, así que la captura sale del dispositivo. */
export const pngMinimo = (relleno = 0) =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(16 + relleno).fill(0)]);

/** Base64 de los bytes, como los manda la PWA en el cuerpo JSON. */
export const enBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
