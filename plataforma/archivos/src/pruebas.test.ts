// El S3 de los tests no puede depender de un MinIO levantado a mano en 127.0.0.1:9000: CI solo tiene PostgreSQL
// y la imagen minio/minio de docker-compose.yml ya no se puede descargar. Por eso cada corrida levanta el suyo.
import { execFile } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { ListBucketsCommand, S3Client } from "@aws-sdk/client-s3";
import { describe, expect, it } from "vitest";
import { levantarS3DePrueba } from "./pruebas.ts";
import { elegirPuerto } from "./puertos.ts";

const ejecutar = promisify(execFile);
const DOCKER_INEXISTENTE = "docker-que-no-existe-crm";

async function existeContenedor(id: string): Promise<boolean> {
  const { stdout } = await ejecutar("docker", ["ps", "-aq", "--no-trunc", "--filter", `id=${id}`]);
  return stdout.trim() !== "";
}

async function errorDe(promesa: Promise<unknown>): Promise<Error> {
  try {
    await promesa;
  } catch (error) {
    return error as Error;
  }
  throw new Error("se esperaba que la operación fallara");
}

const PUERTO_OCUPADO =
  "docker: Error response from daemon: failed to set up container networking: driver failed programming external " +
  "connectivity on endpoint x: failed to bind host port 127.0.0.1:32831/tcp: address already in use";

/**
 * Un `docker` que falla los primeros `fallos` `run` con `mensaje` y después llama al de verdad, o falla con
 * `mensajeSiguiente` si se lo pasa; `corridas` los cuenta.
 */
async function dockerQueFalla(fallos: number, mensaje: string, mensajeSiguiente?: string) {
  const carpeta = await mkdtemp(path.join(tmpdir(), "crm-docker-"));
  const [cuenta, docker] = [path.join(carpeta, "corridas"), path.join(carpeta, "docker")];
  await writeFile(cuenta, "");
  await writeFile(
    docker,
    `#!/bin/sh
if [ "$1" = run ]; then
  echo >> "${cuenta}"
  if [ "$(wc -l < "${cuenta}")" -le ${fallos} ]; then echo "${mensaje}" >&2; exit 125; fi
  ${mensajeSiguiente === undefined ? "" : `echo "${mensajeSiguiente}" >&2; exit 125`}
fi
exec docker "$@"
`,
  );
  await chmod(docker, 0o755);
  return {
    docker,
    corridas: async () => (await readFile(cuenta, "utf8")).length,
    borrar: () => rm(carpeta, { recursive: true }),
  };
}

/** Una espera que no tarda: anota cuánto le pidieron. */
function esperaAnotada() {
  const esperas: number[] = [];
  return {
    esperas,
    esperar: async (ms: number) => {
      esperas.push(ms);
    },
  };
}

describe("S3 de prueba", () => {
  it("sin ARCHIVOS_S3_ENDPOINT levanta un MinIO propio en un puerto libre, listo para usar, y lo borra al detener", async () => {
    const s3 = await levantarS3DePrueba({ entorno: {} });
    try {
      expect(s3.contenedor).toMatch(/^[0-9a-f]{64}$/);
      expect(s3.endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(s3.endpoint).not.toBe("http://127.0.0.1:9000");
      expect(s3.accessKeyId).not.toBe("");
      expect(s3.secretAccessKey.length).toBeGreaterThanOrEqual(8);
      const salud = await fetch(`${s3.endpoint}/minio/health/ready`);
      expect(salud.status).toBe(200);
    } finally {
      await s3.detener();
    }

    expect(await existeContenedor(s3.contenedor ?? "")).toBe(false);
  }, 120_000);

  it("queda listo recién cuando acepta pedidos firmados: el primer pedido con sus credenciales no falla", async () => {
    const s3DePrueba = await levantarS3DePrueba({ entorno: {} });
    const cliente = new S3Client({
      endpoint: s3DePrueba.endpoint,
      region: "us-east-1",
      forcePathStyle: true,
      credentials: { accessKeyId: s3DePrueba.accessKeyId, secretAccessKey: s3DePrueba.secretAccessKey },
      maxAttempts: 1,
    });
    try {
      const respuesta = await cliente.send(new ListBucketsCommand({}));
      expect(respuesta.$metadata.httpStatusCode).toBe(200);
    } finally {
      cliente.destroy();
      await s3DePrueba.detener();
    }
  }, 120_000);

  it("si MinIO no queda listo a tiempo, borra el contenedor y falla diciendo por qué", async () => {
    const error = await errorDe(levantarS3DePrueba({ entorno: {}, esperaMs: 0 }));

    expect(error.message).toContain("MinIO no quedó listo");
    const id = /contenedor ([0-9a-f]{64})/.exec(error.message)?.[1];
    expect(id).toBeDefined();
    expect(await existeContenedor(id ?? "")).toBe(false);
  }, 120_000);

  it("con ARCHIVOS_S3_ENDPOINT usa ese S3 con sus credenciales y no levanta nada", async () => {
    const s3 = await levantarS3DePrueba({
      entorno: {
        ARCHIVOS_S3_ENDPOINT: "http://s3.ejemplo:9000",
        ARCHIVOS_S3_ACCESS_KEY_ID: "clave",
        ARCHIVOS_S3_SECRET_ACCESS_KEY: "secreto",
      },
      docker: DOCKER_INEXISTENTE,
    });

    expect(s3).toMatchObject({
      endpoint: "http://s3.ejemplo:9000",
      accessKeyId: "clave",
      secretAccessKey: "secreto",
      contenedor: undefined,
    });
    await expect(s3.detener()).resolves.toBeUndefined();
  });

  it("con ARCHIVOS_S3_ENDPOINT sin credenciales falla en vez de usar otras", async () => {
    const error = await errorDe(
      levantarS3DePrueba({ entorno: { ARCHIVOS_S3_ENDPOINT: "http://s3.ejemplo:9000" }, docker: DOCKER_INEXISTENTE }),
    );

    expect(error.message).toContain("ARCHIVOS_S3_ACCESS_KEY_ID");
  });

  it("sin Docker falla con un mensaje que dice qué falta", async () => {
    const error = await errorDe(levantarS3DePrueba({ entorno: {}, docker: DOCKER_INEXISTENTE }));

    expect(error.message).toContain("Docker");
    expect(error.message).toContain("ARCHIVOS_S3_ENDPOINT");
  });

  it("si otro proceso toma el puerto que eligió Docker, prueba con otro", async () => {
    const falso = await dockerQueFalla(2, PUERTO_OCUPADO);
    try {
      const s3 = await levantarS3DePrueba({ entorno: {}, docker: falso.docker });
      await s3.detener();

      expect(s3.contenedor).toMatch(/^[0-9a-f]{64}$/);
      expect(await falso.corridas()).toBe(3);
    } finally {
      await falso.borrar();
    }
  }, 120_000);

  it("con el puerto elegido ya ocupado por otro proceso, prueba con otro y MinIO arranca", async () => {
    const elegido = (await elegirPuerto({ primeroDeSalida: 32_768 })) as number;
    const ocupante = createServer();
    await new Promise<void>((resolver, rechazar) => {
      ocupante.once("error", rechazar).listen(elegido, "127.0.0.1", resolver);
    });
    try {
      const s3 = await levantarS3DePrueba({ entorno: {}, azar: () => elegido });
      await s3.detener();

      expect(s3.contenedor).toMatch(/^[0-9a-f]{64}$/);
      expect(s3.endpoint).not.toBe(`http://127.0.0.1:${elegido}`);
    } finally {
      await new Promise((resolver) => ocupante.close(resolver));
    }
  }, 120_000);

  it("si el puerto sigue ocupado cinco veces, falla con el error de Docker", async () => {
    const falso = await dockerQueFalla(99, PUERTO_OCUPADO);
    try {
      const error = await errorDe(levantarS3DePrueba({ entorno: {}, docker: falso.docker, esperar: async () => {} }));

      expect(error.message).toContain("address already in use");
      expect(await falso.corridas()).toBe(5);
    } finally {
      await falso.borrar();
    }
  });

  it("ante otro error de Docker no reintenta", async () => {
    const falso = await dockerQueFalla(99, "docker: Error response from daemon: no space left on device");
    try {
      const error = await errorDe(levantarS3DePrueba({ entorno: {}, docker: falso.docker }));

      expect(error.message).toContain("no space left on device");
      expect(await falso.corridas()).toBe(1);
    } finally {
      await falso.borrar();
    }
  });

  it("con el puerto ocupado espera el doble cada vez antes de probar otro, y no espera después del último intento", async () => {
    const falso = await dockerQueFalla(99, PUERTO_OCUPADO);
    const { esperas, esperar } = esperaAnotada();
    try {
      const error = await errorDe(levantarS3DePrueba({ entorno: {}, docker: falso.docker, esperar }));

      expect(error.message).toContain("address already in use");
      expect(await falso.corridas()).toBe(5);
      expect(esperas).toEqual([500, 1_000, 2_000, 4_000]);
    } finally {
      await falso.borrar();
    }
  });

  it("si después de un puerto ocupado aparece otro error de Docker, falla con ese error sin esperar ni reintentar más", async () => {
    const falso = await dockerQueFalla(
      1,
      PUERTO_OCUPADO,
      "docker: Error response from daemon: no space left on device",
    );
    const { esperas, esperar } = esperaAnotada();
    try {
      const error = await errorDe(levantarS3DePrueba({ entorno: {}, docker: falso.docker, esperar }));

      expect(error.message).toContain("no space left on device");
      expect(await falso.corridas()).toBe(2);
      expect(esperas).toEqual([500]);
    } finally {
      await falso.borrar();
    }
  });
});
