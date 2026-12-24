import { crc32, deflateSync } from "node:zlib";
import { PREFIJO } from "./ficticios.ts";

const ANCHO = 160;
const ALTO = 120;

function bloque(tipo: string, datos: Buffer): Buffer {
  const contenido = Buffer.concat([Buffer.from(tipo, "latin1"), datos]);
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const control = Buffer.alloc(4);
  control.writeUInt32BE(crc32(contenido));
  return Buffer.concat([largo, contenido, control]);
}

/**
 * Una «foto» que no es de ningún lugar: un PNG de franjas grises con «DATO DE PRUEBA» y su leyenda en los metadatos. La
 * misma leyenda da los mismos bytes; otra, otra huella.
 */
export function crearFoto(leyenda: string): Buffer {
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(ANCHO, 0);
  cabecera.writeUInt32BE(ALTO, 4);
  cabecera.set([8, 0], 8); // 8 bits por punto, escala de grises.
  const puntos = Buffer.alloc((ANCHO + 1) * ALTO);
  for (let y = 0; y < ALTO; y++) {
    for (let x = 0; x < ANCHO; x++) puntos[y * (ANCHO + 1) + x + 1] = (x + y) % 32 < 16 ? 0x99 : 0xcc;
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloque("IHDR", cabecera),
    bloque("tEXt", Buffer.from(`Comment\0${PREFIJO}: ${leyenda}`, "latin1")),
    bloque("IDAT", deflateSync(puntos)),
    bloque("IEND", Buffer.alloc(0)),
  ]);
}
