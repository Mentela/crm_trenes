// La comprobación de una exportación recibida (T1-653; REQ-PLA-011; técnico 9.2.6): lee por trozos, así que el tamaño de
// un archivo no la frena, y nunca da por bueno lo que no pudo leer. El tamaño se simula: ningún archivo pasa de 3 MB.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ErrorDeExportacion, verificarExportacion } from "./exportacion.ts";

type Falla = { operacion: "open" | "read" | "close"; codigo: string };

// `node:fs/promises` pasa todo al real, salvo lo que un test pida para un archivo por su nombre.
const disco = vi.hoisted(() => ({
  /** Error al abrir, en la segunda lectura o al cerrar. */
  fallas: new Map<string, Falla>(),
  /** Archivos que `readFile` rechaza como a uno de más de 2 GB. */
  enormes: new Set<string>(),
  /** Lo más que devuelve cada lectura: el sistema puede dar menos de lo pedido. */
  porLectura: Number.POSITIVE_INFINITY,
  pedidos: [] as number[],
  abiertos: 0,
}));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  const nombreDe = (ruta: unknown) => String(ruta).split(/[\\/]/).at(-1) ?? "";
  const error = (codigo: string) => Object.assign(new Error(`${codigo}: simulado`), { code: codigo });
  return {
    ...real,
    readFile: async (...args: Parameters<typeof real.readFile>) => {
      if (disco.enormes.has(nombreDe(args[0]))) throw error("ERR_FS_FILE_TOO_LARGE");
      const falla = disco.fallas.get(nombreDe(args[0]));
      if (falla) throw error(falla.codigo);
      return real.readFile(...args);
    },
    open: async (...args: Parameters<typeof real.open>) => {
      const falla = disco.fallas.get(nombreDe(args[0]));
      if (falla?.operacion === "open") throw error(falla.codigo);
      const archivo = await real.open(...args);
      disco.abiertos++;
      const leer = archivo.read.bind(archivo) as (b: Buffer, d: number, l: number, p: null) => Promise<unknown>;
      const cerrar = archivo.close.bind(archivo);
      let lecturas = 0;
      return Object.assign(archivo, {
        read: async (buffer: Buffer, desde: number, largo: number, posicion: null) => {
          disco.pedidos.push(largo);
          if (++lecturas === 2 && falla?.operacion === "read") throw error(falla.codigo);
          return leer(buffer, desde, Math.min(largo, disco.porLectura), posicion);
        },
        close: async () => {
          await cerrar();
          disco.abiertos--;
          if (falla?.operacion === "close") throw error(falla.codigo);
        },
      });
    },
  };
});

const MB = 1024 * 1024;
const VALIDA = { valida: true, alterados: [], faltantes: [] };
const huellaDe = (contenido: string | Buffer) => createHash("sha256").update(contenido).digest("hex");

let temporal: string;
beforeAll(async () => {
  temporal = await mkdtemp(path.join(tmpdir(), "crm-verificacion-"));
});
afterEach(() => {
  disco.fallas.clear();
  disco.enormes.clear();
  disco.porLectura = Number.POSITIVE_INFINITY;
  disco.pedidos = [];
  disco.abiertos = 0;
});
afterAll(async () => {
  if (temporal) await rm(temporal, { recursive: true, force: true });
});

let carpetas = 0;
async function carpetaCon(manifiesto: string | null): Promise<string> {
  const carpeta = path.join(temporal, `paquete-${++carpetas}`);
  await mkdir(carpeta);
  if (manifiesto !== null) await writeFile(path.join(carpeta, "manifiesto.json"), manifiesto);
  return carpeta;
}

/** Un paquete recibido: sus archivos y el manifiesto, con las huellas de `huellas` en lugar de las reales si se pasan. */
async function paquete(archivos: Record<string, string | Buffer>, huellas: Record<string, string> = {}) {
  const tablas = Object.entries(archivos).map(([archivo, contenido]) => ({
    archivo,
    huella: huellas[archivo] ?? huellaDe(contenido),
  }));
  const carpeta = await carpetaCon(JSON.stringify({ tablas }));
  for (const [archivo, contenido] of Object.entries(archivos)) await writeFile(path.join(carpeta, archivo), contenido);
  return carpeta;
}

/** Bytes que no se repiten cada tanto: un trozo salteado, repetido o desordenado cambia la huella. */
const contenidoLargo = (bytes: number) => Buffer.from(Uint32Array.from({ length: bytes / 4 }, (_, i) => i).buffer);

describe("verificarExportacion: archivos de cualquier tamaño (T1-653)", () => {
  it("REQ-PLA-011: un archivo que no entra en una sola lectura se comprueba por trozos, con la misma huella", async () => {
    const carpeta = await paquete({
      "grande.csv": contenidoLargo(3 * MB + 8),
      "vacia.csv": "",
      "chica.csv": "id\n1\n",
    });
    disco.enormes.add("grande.csv");
    expect(await verificarExportacion(carpeta)).toEqual(VALIDA);
    expect(disco.pedidos.length).toBeGreaterThan(3);
    expect(Math.max(...disco.pedidos)).toBeLessThanOrEqual(MB);
    expect(disco.abiertos).toBe(0);
  });

  it("REQ-PLA-011: la huella es la misma si el sistema devuelve menos de lo pedido", async () => {
    const carpeta = await paquete({ "grande.csv": contenidoLargo(64 * 1024) });
    disco.porLectura = 1000;
    expect(await verificarExportacion(carpeta)).toEqual(VALIDA);
    expect(disco.pedidos.length).toBeGreaterThan(60);
  });

  it("REQ-PLA-011: un cambio en el último byte de un archivo de varios trozos se detecta", async () => {
    const contenido = contenidoLargo(2 * MB + 4);
    const carpeta = await paquete({ "grande.csv": contenido });
    const cambiado = Buffer.from(contenido);
    cambiado[cambiado.length - 1] = 255;
    await writeFile(path.join(carpeta, "grande.csv"), cambiado);
    expect(await verificarExportacion(carpeta)).toEqual({ valida: false, alterados: ["grande.csv"], faltantes: [] });
  });
});

describe("verificarExportacion: lo que no se pudo leer no se da por bueno ni por faltante (T1-653)", () => {
  it("REQ-PLA-011: distingue el que falta, el que cambió y el que no se pudo leer", async () => {
    const carpeta = await paquete(
      { "bien.csv": "a", "cambiado.csv": "b", "falta.csv": "c", "ilegible.csv": "d" },
      { "cambiado.csv": huellaDe("otro") },
    );
    await rm(path.join(carpeta, "falta.csv"));
    disco.fallas.set("ilegible.csv", { operacion: "open", codigo: "EACCES" });
    expect(await verificarExportacion(carpeta)).toEqual({
      valida: false,
      alterados: ["cambiado.csv"],
      faltantes: ["falta.csv"],
      ilegibles: ["ilegible.csv"],
    });
  });

  it("REQ-PLA-011: una carpeta con el nombre del archivo no se pudo leer", async () => {
    const carpeta = await paquete({ "tabla.csv": "a" });
    await rm(path.join(carpeta, "tabla.csv"));
    await mkdir(path.join(carpeta, "tabla.csv"));
    expect(await verificarExportacion(carpeta)).toEqual({
      valida: false,
      alterados: [],
      faltantes: [],
      ilegibles: ["tabla.csv"],
    });
  });

  // El manifiesto lleva la huella de lo que se alcanza a leer antes del error: ni así vale.
  it.each(["EIO", "ENOENT"])(
    "REQ-PLA-011: un error %s a mitad de la lectura no da el archivo por bueno, aunque coincida lo leído",
    async (codigo) => {
      const contenido = contenidoLargo(8000);
      const carpeta = await paquete(
        { "cortado.csv": contenido },
        { "cortado.csv": huellaDe(contenido.subarray(0, 4000)) },
      );
      disco.porLectura = 4000;
      disco.fallas.set("cortado.csv", { operacion: "read", codigo });
      expect(await verificarExportacion(carpeta)).toEqual({
        valida: false,
        alterados: [],
        faltantes: [],
        ilegibles: ["cortado.csv"],
      });
      expect(disco.abiertos).toBe(0);
    },
  );

  it("REQ-PLA-011: un error al cerrar el archivo tampoco lo da por bueno, y los demás se comprueban igual", async () => {
    const carpeta = await paquete({ "a.csv": "a", "b.csv": "b" }, { "b.csv": huellaDe("otro") });
    disco.fallas.set("a.csv", { operacion: "close", codigo: "EIO" });
    expect(await verificarExportacion(carpeta)).toEqual({
      valida: false,
      alterados: ["b.csv"],
      faltantes: [],
      ilegibles: ["a.csv"],
    });
  });
});

describe("verificarExportacion: sin un manifiesto legible no hay resultado (T1-653)", () => {
  const RESERVADO = "Juana Pérez";
  const errorDe = async (carpeta: string): Promise<Error> => {
    const error = await verificarExportacion(carpeta).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ErrorDeExportacion);
    return error as Error;
  };

  it("REQ-PLA-011: dice si el manifiesto falta o si no se pudo leer", async () => {
    expect((await errorDe(await carpetaCon(null))).message).toBe("Falta manifiesto.json");
    const carpeta = await paquete({ "a.csv": "a" });
    disco.fallas.set("manifiesto.json", { operacion: "open", codigo: "EACCES" });
    expect((await errorDe(carpeta)).message).toBe("No se pudo leer manifiesto.json (EACCES)");
  });

  it.each([
    ["no es JSON", RESERVADO],
    ["está cortado", `{"tablas":[{"archivo":"${RESERVADO}`],
    ["es null", "null"],
    ["no tiene tablas", `{"esquema":"${RESERVADO}"}`],
    ["tiene una tabla nula", '{"tablas":[null]}'],
    ["tiene una tabla sin archivo", `{"tablas":[{"tabla":"${RESERVADO}","huella":"x"}]}`],
    ["tiene una tabla sin huella", `{"tablas":[{"archivo":"${RESERVADO}"}]}`],
    ["nombra un archivo de otra carpeta", `{"tablas":[{"archivo":"../${RESERVADO}","huella":"x"}]}`],
  ])("REQ-PLA-011: un manifiesto que %s falla, y el error no cita su contenido", async (_, manifiesto) => {
    const error = await errorDe(await carpetaCon(manifiesto));
    expect(error.message).toMatch(/manifiesto/);
    expect(`${error.message} ${error.stack} ${String(error.cause)}`).not.toMatch(/Juana|Pérez/);
  });
});
