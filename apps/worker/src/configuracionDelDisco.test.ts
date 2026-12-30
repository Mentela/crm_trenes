import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ErrorDeConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDelDisco } from "./configuracionDelDisco.ts";

const COMPLETA = { WORKER_MAQUINA: "worker-1", WORKER_CARPETA_DEL_DISCO: "/datos/worker/id" };

const problemasDe = (entorno: Record<string, string | undefined>, temporales?: string) => {
  try {
    leerConfiguracionDelDisco(entorno, temporales);
  } catch (error) {
    if (error instanceof ErrorDeConfiguracion) return error.problemas;
    throw error;
  }
  return [];
};

describe("configuración del disco del worker (ADR 0024, enmiendas 1 y 2)", () => {
  it("REQ-PLA-011: toma el nombre de la máquina y la carpeta del entorno", () => {
    const leida = { maquina: "worker-1", carpeta: "/datos/worker/id" };
    expect(leerConfiguracionDelDisco({ NODE_ENV: "production", ...COMPLETA })).toEqual(leida);
    expect(leerConfiguracionDelDisco(COMPLETA)).toEqual(leida);
  });

  it("REQ-PLA-011: en producción las dos son obligatorias, y nombra cada una que falta", () => {
    const [maquina, carpeta] = [/^WORKER_MAQUINA: obligatoria/, /^WORKER_CARPETA_DEL_DISCO: obligatoria/];
    const falta = (forma: RegExp) => expect.stringMatching(forma);
    expect(problemasDe({ NODE_ENV: "production" })).toEqual([falta(maquina), falta(carpeta)]);
    expect(problemasDe({ NODE_ENV: "production", ...COMPLETA, WORKER_MAQUINA: " " })).toEqual([falta(maquina)]);
    expect(problemasDe({ NODE_ENV: "production", ...COMPLETA, WORKER_CARPETA_DEL_DISCO: "" })).toEqual([
      falta(carpeta),
    ]);
  });

  it("REQ-PLA-011: en producción nombra la que falta aunque el usuario del proceso no tenga carpeta personal", () => {
    const sinCarpetaPersonal = () => {
      throw new Error("uv_os_homedir returned ENOENT");
    };
    expect(() => leerConfiguracionDelDisco({ NODE_ENV: "production" }, tmpdir(), sinCarpetaPersonal)).toThrow(
      ErrorDeConfiguracion,
    );
  });

  it("REQ-PLA-011: en desarrollo, sin ellas, usa el hostname y una carpeta fuera de la temporal", () => {
    const { maquina, carpeta } = leerConfiguracionDelDisco({});
    expect(maquina).toBe(hostname());
    expect(path.isAbsolute(carpeta)).toBe(true);
    expect(path.dirname(carpeta)).not.toBe(tmpdir());
  });

  it("REQ-PLA-011: rechaza una ruta relativa, una adentro de la carpeta de restos y un nombre que no entra en el aviso", () => {
    expect(problemasDe({ ...COMPLETA, WORKER_CARPETA_DEL_DISCO: "worker/id" })).toEqual([
      expect.stringMatching(/^WORKER_CARPETA_DEL_DISCO: .*absoluta/),
    ]);
    for (const adentro of ["/datos/tmp", "/datos/tmp/id", "/datos/otra/../tmp/id"]) {
      expect(problemasDe({ ...COMPLETA, WORKER_CARPETA_DEL_DISCO: adentro }, "/datos/tmp")).toEqual([
        expect.stringMatching(/^WORKER_CARPETA_DEL_DISCO: .*fuera de la carpeta temporal/),
      ]);
    }
    expect(problemasDe({ ...COMPLETA, WORKER_CARPETA_DEL_DISCO: "/datos/tmp-id" }, "/datos/tmp")).toEqual([]);
    for (const nombre of ["a".repeat(256), "worker\n1"]) {
      expect(problemasDe({ ...COMPLETA, WORKER_MAQUINA: nombre })).toEqual([
        expect.stringMatching(/^WORKER_MAQUINA: /),
      ]);
    }
  });
});
