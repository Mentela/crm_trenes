// Empaquetado en streaming de la exportación completa (ADR 0015; técnico 9.2.6): un tar POSIX (ustar) que se escribe
// archivo por archivo, leyendo cada uno del disco por trozos, sin juntar el paquete en memoria. Lo lee cualquier `tar`
// (GNU, bsdtar, 7-Zip) y el almacén de exportaciones lo reconoce por la firma `ustar` del byte 257 (T1-125).
//
// - Nombres hasta 100 bytes, o hasta 255 partidos en prefijo y nombre por la última barra (ustar).
// - Tamaños: octal hasta 8 GiB; más grandes, en binario base 256 (extensión de GNU que leen GNU tar y bsdtar), así una
//   tabla enorme del final de la concesión no hace fallar la entrega.
// - Sin dueño, grupo ni permisos de quien empaqueta: `0600`, uid y gid 0 y la fecha que se pasa, para que el mismo
//   contenido dé el mismo paquete.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";

const BLOQUE = 512;
const OCTAL_MAXIMO = 8 ** 11;

export type EntradaDelPaquete = {
  /** Ruta dentro del paquete, con `/` (sin `/` inicial ni `..`). */
  nombre: string;
  /** Archivo del disco que se copia. */
  origen: string;
};

export class ErrorDeEmpaquetado extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorDeEmpaquetado";
  }
}

function escribirTexto(cabecera: Buffer, desde: number, largo: number, texto: string) {
  const bytes = Buffer.from(texto, "utf8");
  if (bytes.length > largo) throw new ErrorDeEmpaquetado(`"${texto}" no entra en ${largo} bytes`);
  bytes.copy(cabecera, desde);
}

function escribirOctal(cabecera: Buffer, desde: number, largo: number, valor: number) {
  escribirTexto(cabecera, desde, largo, `${valor.toString(8).padStart(largo - 1, "0")}\0`);
}

function escribirTamano(cabecera: Buffer, tamano: number) {
  if (tamano < OCTAL_MAXIMO) return escribirOctal(cabecera, 124, 12, tamano);
  // Base 256: primer byte 0x80 y el número en big endian en los 11 restantes.
  cabecera[124] = 0x80;
  let resto = BigInt(tamano);
  for (let i = 135; i > 124; i--) {
    cabecera[i] = Number(resto & 0xffn);
    resto >>= 8n;
  }
}

/** Parte la ruta en prefijo (hasta 155 bytes) y nombre (hasta 100), como pide ustar. */
function partirNombre(nombre: string): { prefijo: string; nombre: string } {
  if (Buffer.byteLength(nombre) <= 100) return { prefijo: "", nombre };
  for (let i = nombre.lastIndexOf("/"); i > 0; i = nombre.lastIndexOf("/", i - 1)) {
    const prefijo = nombre.slice(0, i);
    const resto = nombre.slice(i + 1);
    if (Buffer.byteLength(prefijo) <= 155 && Buffer.byteLength(resto) <= 100) return { prefijo, nombre: resto };
  }
  throw new ErrorDeEmpaquetado(`La ruta ${nombre} es demasiado larga para un tar ustar`);
}

const RUTA_VALIDA = /^(?!\/)(?!.*(^|\/)\.\.?(\/|$))[^\0\\]+$/;

/** Cabecera ustar de un archivo regular. */
export function cabeceraDeArchivo(nombreCompleto: string, tamano: number, fecha: Date): Buffer {
  if (!RUTA_VALIDA.test(nombreCompleto)) throw new ErrorDeEmpaquetado(`Ruta inválida en el paquete: ${nombreCompleto}`);
  const cabecera = Buffer.alloc(BLOQUE);
  const { prefijo, nombre } = partirNombre(nombreCompleto);
  escribirTexto(cabecera, 0, 100, nombre);
  escribirOctal(cabecera, 100, 8, 0o600);
  escribirOctal(cabecera, 108, 8, 0);
  escribirOctal(cabecera, 116, 8, 0);
  escribirTamano(cabecera, tamano);
  escribirOctal(cabecera, 136, 12, Math.floor(fecha.getTime() / 1000));
  cabecera.fill(0x20, 148, 156); // la suma se calcula con el campo en espacios
  cabecera[156] = 0x30; // '0': archivo regular
  escribirTexto(cabecera, 257, 6, "ustar\0");
  escribirTexto(cabecera, 263, 2, "00");
  escribirTexto(cabecera, 345, 155, prefijo);
  let suma = 0;
  for (const byte of cabecera) suma += byte;
  escribirTexto(cabecera, 148, 8, `${suma.toString(8).padStart(6, "0")}\0 `);
  return cabecera;
}

/**
 * Produce el tar de `entradas`, en orden, leyendo cada archivo por trozos. Antes de cada trozo mira `senal`: un
 * trabajo vencido o abortado deja de empaquetar enseguida. Si un archivo cambia de tamaño mientras se lee, falla: el
 * paquete no puede llevar un archivo distinto del que se hasheó.
 */
export async function* empaquetar(
  entradas: readonly EntradaDelPaquete[],
  opciones: { fecha: Date; senal?: AbortSignal },
): AsyncGenerator<Buffer> {
  const { fecha, senal } = opciones;
  for (const { nombre, origen } of entradas) {
    senal?.throwIfAborted();
    const { size } = await stat(origen);
    yield cabeceraDeArchivo(nombre, size, fecha);
    let leidos = 0;
    for await (const trozo of createReadStream(origen, { highWaterMark: 1024 * 1024 })) {
      senal?.throwIfAborted();
      const bytes = trozo as Buffer;
      leidos += bytes.length;
      if (leidos > size) break;
      yield bytes;
    }
    if (leidos !== size) throw new ErrorDeEmpaquetado(`El archivo ${nombre} cambió mientras se empaquetaba`);
    const relleno = (BLOQUE - (size % BLOQUE)) % BLOQUE;
    if (relleno) yield Buffer.alloc(relleno);
  }
  // Fin del archivo: dos bloques en cero.
  yield Buffer.alloc(BLOQUE * 2);
}
