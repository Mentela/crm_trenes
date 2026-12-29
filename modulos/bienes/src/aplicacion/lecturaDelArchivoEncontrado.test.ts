// Cuánto se lee de un archivo sin el metadato de la huella al mirar su clave (T1-565; REQ-BIE-005 y REQ-BIE-006; contrato
// 5.4.2 y 6.1.5): hasta el máximo y sin dejar la descarga abierta. Con el `fetch` real contra un servidor HTTP local, porque
// MinIO no deja ver si la conexión se cerró ni contestar sin el largo. Por ruta y con MinIO: `cierreDeFotosEncontradas.test.ts`
// y `cierreDePdf.test.ts`.
import { createHash } from "node:crypto";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type AlmacenDeLaConciliacionDePdfs, buscarEnElAlmacen } from "./conciliacionDePdfsDelActa.ts";

const MEGA = 1024 * 1024;
const TROZO = Buffer.alloc(64 * 1024, 0x41);
const REGISTRADO = 100;
const huella = "a".repeat(64);

let servidor: Server;
/** Cómo contesta el almacén la lectura del archivo. */
let contestar: (respuesta: ServerResponse) => void;
let ultima: ServerResponse;
let servidos = 0;
beforeAll(async () => {
  servidor = createServer((_, respuesta) => {
    ultima = respuesta;
    servidos = 0;
    contestar(respuesta);
  });
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
});
afterAll(async () => {
  servidor.closeAllConnections();
  await new Promise((listo) => servidor.close(listo));
});

/** Escribe sin parar mientras la conexión siga abierta. */
function sinFin(respuesta: ServerResponse): void {
  while (!respuesta.destroyed) {
    servidos += TROZO.length;
    if (!respuesta.write(TROZO)) return void respuesta.once("drain", () => sinFin(respuesta));
  }
}

const almacen = {
  consultar: async () => {
    throw new ErrorDeDominio({ codigo: "archivo-sin-huella", titulo: "Sin huella", estado: 500 });
  },
  versionesDe: async () => [
    { clave: "c", version: "v1", modificado: new Date(), ultima: true, marcaDeBorrado: false, retencion: {} },
  ],
  urlFirmada: async () => `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/`,
} as unknown as AlmacenDeLaConciliacionDePdfs;
const buscar = (maximo: number) =>
  buscarEnElAlmacen(almacen, { clave: "c", huella, tamano: REGISTRADO, documentoId: "d" }, undefined, 10_000, maximo);
const comun = { tipo: "tamano-distinto", version: "v1", huellaDelMetadato: null };
/** Que se cierre porque el módulo la soltó: las respuestas siguen a mano para que no la cierre el recolector de basura. */
const respuestas: Response[] = [];
const conexionCerrada = () => expect.poll(() => ultima.closed, { interval: 10, timeout: 2000 }).toBe(true);
beforeAll(() => {
  const real = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (...pedido) => {
    const respuesta = await real(...pedido);
    respuestas.push(respuesta);
    return respuesta;
  });
  return () => vi.restoreAllMocks();
});

describe("la lectura de un archivo sin metadato (T1-565)", () => {
  it("REQ-BIE-005: uno que declara más que el máximo no se baja, y la descarga no queda abierta", async () => {
    contestar = (respuesta) => {
      respuesta.writeHead(200, { "content-length": String(1024 * MEGA) });
      sinFin(respuesta);
    };
    expect(await buscar(MEGA)).toEqual({ ...comun, huella: null, tamano: 1024 * MEGA, topeDeLectura: MEGA });
    await conexionCerrada();
    expect(servidos).toBeLessThan(16 * MEGA);
  });

  it("REQ-BIE-005: si no se sabe el largo se corta al pasar el registrado: sin huella, sin tamaño y sin dejar la descarga abierta", async () => {
    contestar = (respuesta) => {
      respuesta.writeHead(200);
      sinFin(respuesta);
    };
    expect(await buscar(50 * MEGA)).toEqual({ ...comun, huella: null, tamano: null, topeDeLectura: REGISTRADO });
    await conexionCerrada();
    expect(servidos).toBeLessThan(16 * MEGA);
  });

  it("REQ-BIE-005: uno que se corta antes de su largo es un error del almacén, no la huella de un pedazo", async () => {
    contestar = (respuesta) => {
      respuesta.writeHead(200, { "content-length": String(MEGA) });
      respuesta.write(TROZO, () => respuesta.destroy());
    };
    expect(await buscar(MEGA)).toMatchObject({ tipo: "error", motivo: "almacen" });
  });

  it("REQ-BIE-005: uno del máximo justo se lee entero", async () => {
    const todo = Buffer.alloc(MEGA, 0x42);
    contestar = (respuesta) => {
      respuesta.writeHead(200, { "content-length": String(todo.length) });
      respuesta.end(todo);
    };
    const suHuella = createHash("sha256").update(todo).digest("hex");
    expect(await buscar(MEGA)).toEqual({ ...comun, huella: suHuella, tamano: MEGA });
  });
});
