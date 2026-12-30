// El id propio del disco de un worker (T1-427; ADR 0024, enmienda 2; Ley 25.326, art. 9): con él se decide qué avisos puede
// cerrar. Con archivos reales; el sistema de archivos de una carpeta se inyecta solo donde hacen falta dos.
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { crearIdentidadDelDisco, type OpcionesDeIdentidad } from "./identidadDelDisco.ts";

let raiz: string;
let temporales: string;
let carpeta: string;

beforeEach(async () => {
  raiz = await realpath(await mkdtemp(path.join(tmpdir(), "crm-t1-427-id-")));
  temporales = path.join(raiz, "restos");
  carpeta = path.join(raiz, "id");
  await mkdir(temporales);
});

afterEach(() => rm(raiz, { recursive: true, force: true }));

const identidad = (cambios: Partial<OpcionesDeIdentidad> = {}) =>
  crearIdentidadDelDisco({ maquina: "worker-1", carpeta, temporales, ...cambios });
const leer = (cambios?: Partial<OpcionesDeIdentidad>) => identidad(cambios).leer();

async function archivoDelId() {
  const [archivo = ""] = await readdir(carpeta);
  return path.join(carpeta, archivo);
}

describe("id propio del disco", () => {
  it("REQ-PLA-011: lo crea una vez, al azar, con su máquina, y otro proceso lee el mismo", async () => {
    const primero = await leer();

    expect(primero).toMatchObject({ seguro: true, disco: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(await leer()).toEqual(primero);
    expect(await readdir(carpeta)).toHaveLength(1);
    const guardado = JSON.parse(await readFile(await archivoDelId(), "utf8"));
    expect(guardado).toEqual({ disco: primero.disco, maquina: "worker-1" });
  });

  it("REQ-PLA-011: la carpeta queda 0700 y el archivo 0600", async () => {
    await leer();

    expect((await lstat(carpeta)).mode & 0o777).toBe(0o700);
    expect((await lstat(await archivoDelId())).mode & 0o777).toBe(0o600);
  });

  it("REQ-PLA-011: dos máquinas con nombres distintos en el mismo volumen tienen cada una el suyo", async () => {
    const [una, otra] = [await leer(), await leer({ maquina: "worker-2/../x" })];

    expect(una.disco).not.toBe(otra.disco);
    expect([una.seguro, otra.seguro]).toEqual([true, true]);
    expect(await readdir(carpeta)).toHaveLength(2);
    expect(await leer()).toEqual(una);
  });

  it("REQ-PLA-011: los que arrancan a la vez quedan con un solo id, y no queda ningún archivo a medio escribir", async () => {
    const leidas = await Promise.all(Array.from({ length: 16 }, () => leer()));

    expect(leidas.every((l) => l.seguro)).toBe(true);
    expect(new Set(leidas.map((l) => l.disco)).size).toBe(1);
    expect(await readdir(carpeta)).toHaveLength(1);
  });

  it("REQ-PLA-011: dos procesos que arrancan a la vez quedan con un solo id", async () => {
    const modulo = pathToFileURL(path.join(import.meta.dirname, "identidadDelDisco.ts")).href;
    // Los dos avisan que están listos y crean recién cuando se les dice.
    const codigo = `const { crearIdentidadDelDisco } = await import(${JSON.stringify(modulo)});
      const identidad = crearIdentidadDelDisco(${JSON.stringify({ maquina: "worker-1", carpeta, temporales })});
      process.stdout.write("listo\\n");
      process.stdin.once("data", async () => {
        process.stdout.write(JSON.stringify(await identidad.leer()));
        process.stdin.destroy();
      });`;
    const procesos = [0, 1].map(() => {
      const proceso = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", codigo], {
        cwd: import.meta.dirname,
        stdio: ["pipe", "pipe", "inherit"],
      });
      let salida = "";
      proceso.stdout.on("data", (parte: Buffer) => {
        salida += parte.toString("utf8");
      });
      const cierre = once(proceso, "close");
      return { proceso, cierre, listo: once(proceso.stdout, "data"), leida: () => JSON.parse(salida.slice(6)) };
    });
    await Promise.all(procesos.map((p) => p.listo));
    for (const { proceso } of procesos) proceso.stdin.write("ya\n");
    await Promise.all(procesos.map((p) => p.cierre));

    const [una, otra] = procesos.map((p) => p.leida());
    expect(una).toMatchObject({ seguro: true });
    expect(otra).toEqual(una);
    expect(await readdir(carpeta)).toHaveLength(1);
  });
});

describe("un id por carpeta de restos", () => {
  /** Alguien renombra la carpeta de restos y crea otra vacía en su lugar. Devuelve cómo volver atrás. */
  async function reemplazar() {
    await rename(temporales, `${temporales}-anterior`);
    await mkdir(temporales);
    return async () => {
      await rm(temporales, { recursive: true });
      await rename(`${temporales}-anterior`, temporales);
    };
  }

  it("REQ-PLA-011: si la reemplaza otra con la misma ruta, el id es otro, y con la primera vuelve el suyo", async () => {
    const propia = identidad();
    const primero = await propia.leer();
    const archivo = await archivoDelId();
    const contenido = await readFile(archivo, "utf8");

    const deshacer = await reemplazar();
    const segundo = await propia.leer();
    expect(segundo).toMatchObject({ seguro: true, temporales });
    expect(segundo.disco).not.toBe(primero.disco);
    // Lo mismo entre un arranque y otro.
    expect(await leer()).toEqual(segundo);
    // El archivo de la primera no se tocó.
    expect(await readFile(archivo, "utf8")).toBe(contenido);

    await deshacer();
    expect(await propia.leer()).toEqual(primero);
    expect(await leer()).toEqual(primero);
  });

  it("REQ-PLA-011: por un enlace es el de la carpeta real, y otro si el enlace pasa a apuntar a otra", async () => {
    const enlace = path.join(raiz, "enlace");
    const otra = path.join(raiz, "otra");
    await mkdir(otra);
    await symlink(temporales, enlace);
    const directo = await leer();
    const porEnlace = identidad({ temporales: enlace });
    expect(await porEnlace.leer()).toEqual(directo);
    expect(directo).toMatchObject({ seguro: true, temporales });

    await rm(enlace);
    await symlink(otra, enlace);
    const cambiado = await porEnlace.leer();
    expect(cambiado).toMatchObject({ seguro: true, temporales: otra });
    expect(cambiado.disco).not.toBe(directo.disco);
  });

  it("REQ-PLA-011: la misma carpeta con otra ruta tiene otro id: los avisos llevan la ruta anterior", async () => {
    const primero = await leer();
    const movida = path.join(raiz, "movida");
    await rename(temporales, movida);

    const segundo = await leer({ temporales: movida });
    expect(segundo).toMatchObject({ seguro: true, temporales: movida });
    expect(segundo.disco).not.toBe(primero.disco);
  });

  it("REQ-PLA-011: con el archivo de la anterior roto, el proceso no estrena un id, y no lo reemplaza", async () => {
    const propia = identidad();
    await propia.leer();
    const archivo = await archivoDelId();
    await writeFile(archivo, "");
    await reemplazar();

    expect(await propia.leer()).toMatchObject({ seguro: false });
    expect(await readdir(carpeta)).toHaveLength(1);
    expect(await readFile(archivo, "utf8")).toBe("");
  });
});

describe("cuándo el id no es seguro", () => {
  /** Lo que se lee después de cambiar algo en el disco, con otro proceso. */
  async function trasCambiar(cambiar: () => Promise<unknown>) {
    const antes = await leer();
    await cambiar();
    const otra = identidad();
    const lectura = await otra.leer();
    // Provisorio: no es el guardado, y es uno solo por proceso.
    expect(lectura).toMatchObject({ seguro: false, motivo: expect.any(String) });
    expect(lectura.disco).not.toBe(antes.disco);
    expect((await otra.leer()).disco).toBe(lectura.disco);
    expect((await leer()).disco).not.toBe(lectura.disco);
  }

  it.each([
    ["vacío", () => ""],
    ["cortado", (texto: string) => texto.slice(0, 20)],
    ["con otro contenido", () => "null"],
    ["con un id que no lo es", (texto: string) => texto.replace(/"disco":"[^"]+"/, '"disco":"worker-1"')],
    ["de otra máquina", (texto: string) => texto.replace("worker-1", "worker-2")],
    ["demasiado largo", (texto: string) => texto + " ".repeat(5000)],
  ])("REQ-PLA-011: con el archivo %s, y no lo reemplaza", async (_, cambiar) => {
    let cambiado = "";
    await trasCambiar(async () => {
      const archivo = await archivoDelId();
      cambiado = cambiar(await readFile(archivo, "utf8"));
      await writeFile(archivo, cambiado);
    });
    expect(await readFile(await archivoDelId(), "utf8")).toBe(cambiado);
  });

  it("REQ-PLA-011: no sigue un enlace simbólico, ni en el archivo ni en la carpeta", async () => {
    await trasCambiar(async () => {
      const archivo = await archivoDelId();
      await rename(archivo, path.join(raiz, "afuera.json"));
      await symlink(path.join(raiz, "afuera.json"), archivo);
    });
    await rm(carpeta, { recursive: true });
    await trasCambiar(async () => {
      await rename(carpeta, path.join(raiz, "id-afuera"));
      await symlink(path.join(raiz, "id-afuera"), carpeta);
    });
  });

  it("REQ-PLA-011: si otros usuarios pueden entrar a la carpeta o leer el archivo", async () => {
    await trasCambiar(() => chmod(carpeta, 0o755));
    await chmod(carpeta, 0o700);
    await trasCambiar(async () => chmod(await archivoDelId(), 0o644));
  });

  it("REQ-PLA-011: si la carpeta está en otro sistema de archivos que la de restos, y ahí no lo crea", async () => {
    const dispositivoDe = async (ruta: string) => (ruta === temporales ? 1 : 2);

    expect(await leer({ dispositivoDe })).toMatchObject({ seguro: false });
    expect(await readdir(carpeta)).toEqual([]);
  });

  it("REQ-PLA-011: si la de restos no está, porque no se sabe en qué sistema de archivos estaría", async () => {
    await trasCambiar(() => rm(temporales, { recursive: true }));
    expect(await leer()).toMatchObject({ seguro: false, codigo: "ENOENT" });
  });

  it("REQ-PLA-011: el proceso que ya tuvo uno no crea otro si desaparece, y lo vuelve a tomar si reaparece", async () => {
    const propia = identidad();
    const antes = await propia.leer();
    await rename(carpeta, path.join(raiz, "id-afuera"));

    expect(await propia.leer()).toMatchObject({ seguro: false, codigo: "ENOENT" });
    await mkdir(carpeta, { mode: 0o700 });
    expect(await propia.leer()).toMatchObject({ seguro: false, codigo: "ENOENT" });
    expect(await readdir(carpeta)).toEqual([]);

    await rm(carpeta, { recursive: true });
    await rename(path.join(raiz, "id-afuera"), carpeta);
    expect(await propia.leer()).toEqual(antes);
  });

  it("REQ-PLA-011: si no puede crearlo al arrancar, lo intenta en la vuelta siguiente", async () => {
    const adentro = path.join(raiz, "volumen", "id");
    const tardia = identidad({ carpeta: adentro });
    expect(await tardia.leer()).toMatchObject({ seguro: false, codigo: "ENOENT" });

    await mkdir(path.dirname(adentro));
    expect(await tardia.leer()).toMatchObject({ seguro: true });
  });
});
