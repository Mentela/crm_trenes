// Limpieza al arrancar de los restos en claro de la exportación completa (T1-221; REQ-PLA-011; técnico 9.2.6; Ley
// 25.326, art. 9). Cada test usa su propia carpeta temporal: nunca la compartida del sistema.
import { lstat, lutimes, mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VENCIMIENTO_DEL_TRABAJO_SEGUNDOS } from "./exportacionCompleta.ts";
import { logDePrueba } from "./pruebas.test-utils.ts";
import { borrarRestosDeExportacion } from "./restos.ts";

const AHORA = new Date("2027-05-10T12:00:00Z");
const ANTIGUEDAD_MS = VENCIMIENTO_DEL_TRABAJO_SEGUNDOS * 1000;
const VIEJA = new Date(AHORA.getTime() - ANTIGUEDAD_MS - 60_000);

let temporales: string;

beforeEach(async () => {
  temporales = await mkdtemp(path.join(tmpdir(), "crm-t1-221-"));
});

afterEach(() => rm(temporales, { recursive: true, force: true }));

/** Una carpeta de un intento con un CSV en claro adentro, con la fecha pedida. */
async function carpetaDeIntento(ruta: string, fecha: Date) {
  const carpeta = path.join(temporales, ruta);
  await mkdir(path.join(carpeta, "datos"), { recursive: true });
  await writeFile(path.join(carpeta, "datos", "reclamos.csv"), "reclamante\nVecina\n");
  await utimes(carpeta, fecha, fecha);
  return carpeta;
}

async function limpiar(cambios: Partial<Parameters<typeof borrarRestosDeExportacion>[0]> = {}) {
  const { log, lineas } = logDePrueba();
  await borrarRestosDeExportacion({ temporales, antiguedadMs: ANTIGUEDAD_MS, ahora: AHORA, log, ...cambios });
  return lineas;
}

describe("restos en claro de una exportación cortada", () => {
  it("REQ-PLA-011: borra la carpeta más vieja que el vencimiento del trabajo y lo deja en el log con la ruta", async () => {
    const vieja = await carpetaDeIntento("crm-exportacion-vieja1", VIEJA);

    const lineas = await limpiar();

    expect(await readdir(temporales)).toEqual([]);
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toMatchObject({ carpeta: vieja, msg: "resto de una exportación cortada: carpeta borrada" });
    expect(JSON.stringify(lineas)).not.toContain("Vecina");
  });

  it("REQ-PLA-011: no borra la carpeta que puede ser de un trabajo vivo de otro proceso", async () => {
    await carpetaDeIntento("crm-exportacion-nueva1", new Date(AHORA.getTime() - 60_000));
    // Justo en el vencimiento, y una con la fecha adelantada: tampoco.
    await carpetaDeIntento("crm-exportacion-justa1", new Date(AHORA.getTime() - ANTIGUEDAD_MS));
    await carpetaDeIntento("crm-exportacion-futura", new Date(AHORA.getTime() + 60_000));

    expect(await limpiar()).toEqual([]);

    expect(await readdir(temporales)).toHaveLength(3);
  });

  it("REQ-PLA-011: no sigue ni borra un enlace simbólico con el prefijo", async () => {
    const destino = await carpetaDeIntento("destino-ajeno", VIEJA);
    const enlace = path.join(temporales, "crm-exportacion-enlace");
    await symlink(destino, enlace, "dir");
    await lutimes(enlace, VIEJA, VIEJA);

    expect(await limpiar()).toEqual([]);

    expect((await lstat(enlace)).isSymbolicLink()).toBe(true);
    expect(await readFile(path.join(destino, "datos", "reclamos.csv"), "utf8")).toContain("Vecina");
  });

  it("REQ-PLA-011: borrar un resto no toca el destino de un enlace que tenga adentro", async () => {
    const destino = await carpetaDeIntento("destino-ajeno", VIEJA);
    const vieja = await carpetaDeIntento("crm-exportacion-vieja1", VIEJA);
    await symlink(destino, path.join(vieja, "enlace"), "dir");
    await utimes(vieja, VIEJA, VIEJA);

    await limpiar();

    expect(await readdir(temporales)).toEqual(["destino-ajeno"]);
    expect(await readFile(path.join(destino, "datos", "reclamos.csv"), "utf8")).toContain("Vecina");
  });

  it("REQ-PLA-011: solo borra carpetas hijas directas con el prefijo", async () => {
    await carpetaDeIntento("otra-cosa", VIEJA);
    await carpetaDeIntento(path.join("contenedora", "crm-exportacion-nieta1"), VIEJA);
    const archivo = path.join(temporales, "crm-exportacion-archivo");
    await writeFile(archivo, "no es una carpeta");
    await utimes(archivo, VIEJA, VIEJA);

    expect(await limpiar()).toEqual([]);

    expect((await readdir(temporales)).sort()).toEqual(["contenedora", "crm-exportacion-archivo", "otra-cosa"]);
    expect(await readdir(path.join(temporales, "contenedora"))).toEqual(["crm-exportacion-nieta1"]);
  });

  it("REQ-PLA-011: no borra la carpeta de otro usuario del sistema", async () => {
    const vieja = await carpetaDeIntento("crm-exportacion-ajena1", VIEJA);

    expect(await limpiar({ usuario: (await lstat(vieja)).uid + 1 })).toEqual([]);

    expect(await readdir(temporales)).toEqual(["crm-exportacion-ajena1"]);
  });

  it("REQ-PLA-011: si la carpeta temporal no se puede leer, avisa en el log y no lanza", async () => {
    const lineas = await limpiar({ temporales: path.join(temporales, "no-existe") });

    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toMatchObject({ level: 40, msg: "no se pudieron buscar restos de exportaciones cortadas" });
    expect(lineas[0]).toMatchObject({ falla: { clase: "Error", codigo: "ENOENT" } });
    expect(lineas[0]).not.toHaveProperty("err");
  });

  it("REQ-PLA-003: si una carpeta no se puede borrar, en el log quedan la carpeta y el código, no el mensaje", async () => {
    const carpeta = await carpetaDeIntento("crm-exportacion-trabada", VIEJA);
    const borrar = async () => {
      throw Object.assign(new Error("EBUSY: reclamo de Juana Inventada.pdf"), { code: "EBUSY" });
    };
    const lineas = await limpiar({ borrar });

    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toMatchObject({ level: 50, carpeta, falla: { clase: "Error", codigo: "EBUSY" } });
    expect(JSON.stringify(lineas)).not.toContain("Juana");
  });
});
