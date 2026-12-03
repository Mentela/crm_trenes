// Empaquetado en streaming de la exportación completa: el tar que produce lo lee el `tar` del sistema y trae los mismos
// bytes que los archivos de origen.
import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { cabeceraDeArchivo, ErrorDeEmpaquetado, empaquetar } from "./empaquetado.ts";

const ejecutar = promisify(execFile);
const carpetas: string[] = [];

afterEach(async () => {
  for (const carpeta of carpetas.splice(0)) await rm(carpeta, { recursive: true, force: true });
});

async function carpetaNueva() {
  const carpeta = await mkdtemp(path.join(tmpdir(), "crm-empaquetado-"));
  carpetas.push(carpeta);
  return carpeta;
}

const FECHA = new Date("2077-02-28T12:00:00Z");

describe("empaquetado ustar en streaming", () => {
  it("REQ-PLA-011: el tar lo lee el tar del sistema y trae los mismos bytes, también con rutas largas", async () => {
    const carpeta = await carpetaNueva();
    const largo = `${"esquema_con_nombre_largo/".repeat(5)}${"tabla_".repeat(12)}.csv`;
    const contenidos: Record<string, Buffer> = {
      "manifiesto.json": Buffer.from('{"ok":true}\n'),
      "auditoria/registro.csv": Buffer.from("secuencia,huella\n1,abc\n"),
      "vacio/tabla.csv": Buffer.alloc(0),
      [largo]: Buffer.alloc(3000, "x"),
    };
    const entradas = [];
    for (const [nombre, contenido] of Object.entries(contenidos)) {
      const origen = path.join(carpeta, "origen", nombre);
      await mkdir(path.dirname(origen), { recursive: true });
      await writeFile(origen, contenido);
      entradas.push({ nombre, origen });
    }
    const paquete = path.join(carpeta, "paquete.tar");
    await pipeline(Readable.from(empaquetar(entradas, { fecha: FECHA })), createWriteStream(paquete));

    const inicio = await readFile(paquete);
    expect(inicio.subarray(257, 262).toString()).toBe("ustar");
    expect(inicio.length % 512).toBe(0);
    const { stdout } = await ejecutar("tar", ["-tf", paquete]);
    expect(stdout.trim().split("\n")).toEqual(Object.keys(contenidos));
    const destino = path.join(carpeta, "destino");
    await mkdir(destino);
    await ejecutar("tar", ["-xf", paquete, "-C", destino]);
    for (const [nombre, contenido] of Object.entries(contenidos)) {
      expect(await readFile(path.join(destino, nombre))).toEqual(contenido);
    }
  });

  it("REQ-PLA-011: un archivo de más de 8 GiB lleva el tamaño en base 256 en lugar de octal", () => {
    const tamano = 9 * 1024 ** 3;
    const cabecera = cabeceraDeArchivo("auditoria/registro.csv", tamano, FECHA);
    expect(cabecera[124]).toBe(0x80);
    expect(cabecera.readBigUInt64BE(128)).toBe(BigInt(tamano));
    expect(cabeceraDeArchivo("a.csv", 10, FECHA).subarray(124, 136).toString()).toBe("00000000012\0");
  });

  it("REQ-PLA-011: rechaza rutas que salen del paquete y corta si el trabajo se aborta", async () => {
    expect(() => cabeceraDeArchivo("../fuera.csv", 1, FECHA)).toThrow(ErrorDeEmpaquetado);
    expect(() => cabeceraDeArchivo("/absoluta.csv", 1, FECHA)).toThrow(ErrorDeEmpaquetado);
    expect(() => cabeceraDeArchivo(`${"x".repeat(101)}`, 1, FECHA)).toThrow(ErrorDeEmpaquetado);

    const carpeta = await carpetaNueva();
    const origen = path.join(carpeta, "a.csv");
    await writeFile(origen, "a\n");
    const control = new AbortController();
    control.abort(new Error("venció"));
    const iterador = empaquetar([{ nombre: "a.csv", origen }], { fecha: FECHA, senal: control.signal });
    await expect(iterador.next()).rejects.toThrow("venció");
  });
});
