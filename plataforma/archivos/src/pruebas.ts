// S3 real para tests (ADR 0002 y 0006: integración contra el servicio real, nunca mocks). Cada corrida levanta su
// propio MinIO en Docker, en un puerto libre, así los tests corren igual en CI (que solo trae PostgreSQL) y en
// cualquier worktree, sin depender de un MinIO levantado a mano en 127.0.0.1:9000. Con ARCHIVOS_S3_ENDPOINT en el
// entorno se usa ese S3. Uso típico (top-level await: los describe arman clientes con la configuración):
//
//   const s3DePrueba = await levantarS3DePrueba();
//   afterAll(() => s3DePrueba.detener());
//
// Corridas cortadas (T1-335): si la corrida se corta antes de `detener()`, el MinIO sigue vivo. Cada contenedor lleva
// las etiquetas `crm.pruebas=archivos`, `crm.pruebas.inicio=<ISO>` y `crm.pruebas.pid=<pid>@<host>`, y una vez por
// proceso, antes de levantar el primero, `limpiarMiniosHuerfanos` (limpieza.ts) borra los de este host con más de 2 h
// cuyo proceso dueño ya no existe. Los que no tienen las etiquetas nuevas o son de otro host no se tocan; se borran a
// mano, cuando ninguna corrida esté usando ese Docker, con
//
//   docker rm -f $(docker ps -aq --filter label=crm.pruebas=archivos)
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as esperar } from "node:timers/promises";
import { promisify } from "node:util";
import { ListBucketsCommand, S3Client } from "@aws-sdk/client-s3";
import { etiquetasDeCorrida, limpiarUnaVezPorProceso } from "./limpieza.ts";
import { type Azar, elegirPuerto, primerPuertoDeSalida } from "./puertos.ts";

const ejecutar = promisify(execFile);

/**
 * MinIO RELEASE.2026-11-23 de Chainguard, fijada por digest (índice multiplataforma amd64/arm64): minio/minio dejó
 * de publicarse en Docker Hub. Corre como root dentro del contenedor porque /data es del usuario root.
 */
export const IMAGEN_MINIO =
  "cgr.dev/chainguard/minio@sha256:b9b1cce81a4a6cc9bf250e68d621cc0b9fb8ed15aefe18fcd1840525eab6a81a";

/**
 * Nombre de la clave del KMS estático del MinIO de prueba: sin KMS, MinIO no acepta cifrado del lado del servidor
 * (SSE-S3 ni SSE-KMS), que el almacén de exportaciones exige (ADR 0015).
 */
export const KMS_DE_PRUEBA = "crm-pruebas";

export type S3DePrueba = {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Id del contenedor levantado; undefined si se usa el S3 de ARCHIVOS_S3_ENDPOINT. */
  contenedor: string | undefined;
  /** Borra el contenedor (y con él los objetos bloqueados de la corrida). */
  detener(): Promise<void>;
};

// Entre que se elige el puerto y Docker lo abre, otro proceso lo puede tomar, y `docker run` falla con «address already
// in use». El puerto sale de abajo del rango de las conexiones salientes, que es donde más pasaba (T1-630, puertos.ts).
// Espera antes de cada reintento para no agotarlos en la misma ráfaga (T1-542). En total son 7,5 s, que entran en los
// `beforeAll` que levantan MinIO (el más corto, 60 s).
const ESPERAS_ENTRE_INTENTOS_MS = [500, 1_000, 2_000, 4_000];

/**
 * `docker run` con el 9000 del contenedor publicado en un puerto al azar: si otro proceso se lo gana, espera y prueba
 * con otro, cinco veces en total. Los demás errores salen tal cual, sin esperar.
 */
async function correrEnUnPuertoLibre(
  docker: string,
  opciones: Opciones,
  argumentos: readonly string[],
): Promise<string> {
  const pausar = opciones.esperar ?? esperar;
  const primeroDeSalida = await primerPuertoDeSalida(opciones.rangoDeSalida);
  const yaProbados = new Set<number>();
  for (let intento = 0; ; intento++) {
    const puerto = await elegirPuerto({ primeroDeSalida, yaProbados, azar: opciones.azar });
    if (puerto !== undefined) yaProbados.add(puerto);
    try {
      // Sin puerto (no hay lugar debajo del rango de salida) lo elige Docker.
      const publicar = ["--publish", `127.0.0.1:${puerto ?? ""}:9000`];
      const { stdout } = await ejecutar(docker, ["run", ...publicar, ...argumentos]);
      return stdout.trim();
    } catch (error) {
      const espera = ESPERAS_ENTRE_INTENTOS_MS[intento];
      if (espera === undefined || !(error as Error).message.includes("address already in use")) throw error;
      await pausar(espera);
    }
  }
}

type Opciones = {
  entorno?: Record<string, string | undefined>;
  /** Ejecutable de Docker (para probar el error sin Docker). */
  docker?: string;
  /** Cuánto esperar a que MinIO responda /minio/health/ready y acepte un pedido firmado, sin contar la descarga de la imagen. */
  esperaMs?: number;
  /** Cómo esperar entre un puerto ocupado y el siguiente (para probarlo sin tardar). */
  esperar?: (ms: number) => Promise<unknown>;
  /** Archivo con el rango de las conexiones salientes (para probar otros rangos). */
  rangoDeSalida?: string;
  /** Cómo sortear el puerto (para probar uno en particular). */
  azar?: Azar;
};

// /minio/health/ready puede responder 200 antes de que MinIO termine de cargar las credenciales del root: en un
// runner cargado (CI corre muchas suites a la vez) el primer pedido firmado falla con un error que el SDK no
// reconoce (UnknownError). Por eso MinIO queda listo recién cuando, además, acepta un pedido firmado.
async function listo(endpoint: string, accessKeyId: string, secretAccessKey: string): Promise<boolean> {
  try {
    const respuesta = await fetch(`${endpoint}/minio/health/ready`);
    if (!respuesta.ok) return false;
  } catch {
    return false;
  }
  const s3 = new S3Client({
    endpoint,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 1,
  });
  try {
    await s3.send(new ListBucketsCommand({}));
    return true;
  } catch {
    return false;
  } finally {
    s3.destroy();
  }
}

export async function levantarS3DePrueba(opciones: Opciones = {}): Promise<S3DePrueba> {
  const entorno = opciones.entorno ?? process.env;
  const docker = opciones.docker ?? "docker";
  const esperaMs = opciones.esperaMs ?? 60_000;

  if (entorno.ARCHIVOS_S3_ENDPOINT) {
    const { ARCHIVOS_S3_ENDPOINT, ARCHIVOS_S3_ACCESS_KEY_ID, ARCHIVOS_S3_SECRET_ACCESS_KEY } = entorno;
    if (!ARCHIVOS_S3_ACCESS_KEY_ID || !ARCHIVOS_S3_SECRET_ACCESS_KEY) {
      throw new Error(
        "Con ARCHIVOS_S3_ENDPOINT, los tests necesitan ARCHIVOS_S3_ACCESS_KEY_ID y ARCHIVOS_S3_SECRET_ACCESS_KEY",
      );
    }
    return {
      endpoint: ARCHIVOS_S3_ENDPOINT,
      accessKeyId: ARCHIVOS_S3_ACCESS_KEY_ID,
      secretAccessKey: ARCHIVOS_S3_SECRET_ACCESS_KEY,
      contenedor: undefined,
      async detener() {},
    };
  }

  // Credenciales de un solo uso: el contenedor solo escucha en 127.0.0.1 y se borra al terminar.
  const accessKeyId = "crm-pruebas";
  const secretAccessKey = randomBytes(16).toString("hex");
  await limpiarUnaVezPorProceso(docker);
  let contenedor: string;
  try {
    contenedor = await correrEnUnPuertoLibre(docker, opciones, [
      "--detach",
      "--rm",
      ...etiquetasDeCorrida(),
      "--user",
      "0:0",
      "--env",
      `MINIO_ROOT_USER=${accessKeyId}`,
      "--env",
      `MINIO_ROOT_PASSWORD=${secretAccessKey}`,
      "--env",
      `MINIO_KMS_SECRET_KEY=${KMS_DE_PRUEBA}:${randomBytes(32).toString("base64")}`,
      IMAGEN_MINIO,
      "server",
      "/data",
    ]);
  } catch (error) {
    throw new Error(
      `No se pudo levantar MinIO con Docker para los tests de @crm/archivos (${(error as Error).message.trim()}). ` +
        "Levantá Docker o definí ARCHIVOS_S3_ENDPOINT y sus credenciales.",
    );
  }

  const detener = async () => {
    await ejecutar(docker, ["rm", "--force", "--volumes", contenedor]);
  };

  const { stdout: puerto } = await ejecutar(docker, ["port", contenedor, "9000/tcp"]);
  const endpoint = `http://${puerto.trim().split(/\r?\n/)[0]}`;
  const limite = Date.now() + esperaMs;
  while (Date.now() < limite) {
    if (await listo(endpoint, accessKeyId, secretAccessKey))
      return { endpoint, accessKeyId, secretAccessKey, contenedor, detener };
    await esperar(250);
  }

  await detener();
  throw new Error(`MinIO no quedó listo en ${esperaMs} ms (contenedor ${contenedor}, ${endpoint})`);
}
