// El puerto del MinIO de prueba sale de abajo del rango de las conexiones salientes (T1-630). Se prueba con un `docker`
// falso que anota qué puerto le piden y sin ningún contenedor: MinIO de verdad lo levantan pruebas.test.ts y las suites.
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { levantarS3DePrueba } from "./pruebas.ts";
import { elegirPuerto, primerPuertoDeSalida, RANGO_DE_SALIDA } from "./puertos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const PUERTO_OCUPADO = "failed to bind host port 127.0.0.1:12345/tcp: address already in use";

let carpeta: string;
beforeAll(async () => {
  carpeta = await mkdtemp(path.join(tmpdir(), "crm-puertos-"));
});
afterAll(() => rm(carpeta, { recursive: true }));

let archivos = 0;
async function archivoCon(contenido: string): Promise<string> {
  const ruta = path.join(carpeta, `archivo-${archivos++}`);
  await writeFile(ruta, contenido);
  return ruta;
}

/** Un `docker` que anota cada `--publish`, falla los primeros `fallos` `run` por puerto ocupado y después «arranca». */
async function dockerQueAnota(fallos: number) {
  const pedidos = await archivoCon("");
  const docker = await archivoCon(`#!/bin/sh
case "$1" in
  run)
    while [ "$1" != --publish ]; do shift; done
    echo "$2" >> "${pedidos}"
    if [ "$(wc -l < "${pedidos}")" -le ${fallos} ]; then echo "${PUERTO_OCUPADO}" >&2; exit 125; fi
    echo contenedor-falso;;
  port) tail -n 1 "${pedidos}" | sed 's/:9000$//';;
esac
`);
  await chmod(docker, 0o755);
  return {
    docker,
    publicados: async () => (await readFile(pedidos, "utf8")).trim().split("\n"),
  };
}

const puertoDe = (publicado: string | undefined) =>
  Number(/^127\.0\.0\.1:(\d+):9000$/.exec(publicado ?? "")?.[1] ?? Number.NaN);

/** Levanta con el docker falso. No hay MinIO detrás, así que con `esperaMs: 0` termina en «no quedó listo». */
async function levantar(docker: string, opciones: Parameters<typeof levantarS3DePrueba>[0] = {}): Promise<string> {
  try {
    await levantarS3DePrueba({ entorno: {}, docker, esperaMs: 0, esperar: async () => {}, ...opciones });
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("se esperaba que MinIO no quedara listo");
}

async function ocupar(puerto: number) {
  const servidor = createServer();
  await new Promise<void>((resolver, rechazar) => {
    servidor.once("error", rechazar).listen(puerto, "127.0.0.1", resolver);
  });
  return () => new Promise((resolver) => servidor.close(resolver));
}

/** Los puertos fijos del repo, leídos de donde se fijan: si uno cambia o se suma, el test lo ve. */
async function puertosFijosDelRepo(): Promise<number[]> {
  const leer = (ruta: string) => readFile(path.join(RAIZ, ruta), "utf8");
  const numeros = (texto: string, patron: RegExp) => [...texto.matchAll(patron)].map((m) => Number(m[1]));
  const e2e = numeros(await leer("apps/web/playwright.config.ts"), /PUERTO_E2E \?\? (\d+)/g);
  return [
    ...numeros(await leer("docker-compose.yml"), /^\s*- "(?:[\d.]+:)?(\d+):\d+"/gm),
    ...numeros(await leer("apps/api/src/configuracion.ts"), /PUERTO_API \?\? (\d+)/g),
    ...numeros(await leer("apps/web/vite.config.ts"), /(?:127\.0\.0\.1:|port: )(\d+)/g),
    ...e2e,
    ...e2e.map((puerto) => puerto + 1), // el de la PWA es el siguiente (playwright.config.ts)
  ];
}

describe("puerto del MinIO de prueba (T1-630)", () => {
  it("el rango de salida se lee del sistema", async () => {
    expect(RANGO_DE_SALIDA).toBe("/proc/sys/net/ipv4/ip_local_port_range");
    expect(await primerPuertoDeSalida(await archivoCon("20000\t60999\n"))).toBe(20_000);
  });

  it("donde el archivo del rango no existe, como en Windows, o no se entiende, usa 32768", async () => {
    expect(await primerPuertoDeSalida(path.join(carpeta, "no-existe"))).toBe(32_768);
    expect(await primerPuertoDeSalida(await archivoCon("nada\n"))).toBe(32_768);
  });

  it("le pide a Docker un puerto por debajo del rango de salida, hasta el último libre", async () => {
    const falso = await dockerQueAnota(0);
    const rangoDeSalida = await archivoCon("20000\t60999\n");

    const error = await levantar(falso.docker, { rangoDeSalida, azar: (_desde, hasta) => hasta - 1 });

    const puerto = puertoDe((await falso.publicados())[0]);
    expect(puerto).toBeLessThan(20_000);
    expect(puerto).toBeGreaterThan(19_900);
    expect(error).toContain(`http://127.0.0.1:${puerto}`);
  });

  it("no usa los puertos fijos del repo: el más bajo que puede salir está por encima de todos", async () => {
    const fijos = await puertosFijosDelRepo();
    expect(fijos).toEqual(expect.arrayContaining([5432, 8080, 9000, 9001, 4100, 5173, 5741, 5742]));

    const masBajo = await elegirPuerto({ primeroDeSalida: 32_768, azar: (desde) => desde });

    expect(masBajo).toBeGreaterThan(Math.max(...fijos));
  });

  it("lo elige al azar: varias elecciones no dan siempre el mismo", async () => {
    const elegidos = new Set<number | undefined>();
    for (let i = 0; i < 10; i++) elegidos.add(await elegirPuerto({ primeroDeSalida: 32_768 }));

    expect(elegidos.size).toBeGreaterThan(1);
  });

  it("si Docker dice que el puerto está ocupado, cada reintento pide otro, aunque el azar repita", async () => {
    const falso = await dockerQueAnota(4);

    const error = await levantar(falso.docker, { azar: () => 15_000 });

    const puertos = (await falso.publicados()).map(puertoDe);
    expect(puertos).toHaveLength(5);
    expect(new Set(puertos).size).toBe(5);
    for (const puerto of puertos) expect(puerto).toBeLessThan(32_768);
    expect(error).toContain("contenedor contenedor-falso");
  });

  it("si el puerto elegido ya está ocupado, a Docker le pide otro", async () => {
    const elegido = (await elegirPuerto({ primeroDeSalida: 32_768 })) as number;
    const liberar = await ocupar(elegido);
    const falso = await dockerQueAnota(0);
    try {
      const error = await levantar(falso.docker, { azar: () => elegido });

      const puertos = (await falso.publicados()).map(puertoDe);
      expect(puertos).toHaveLength(1);
      expect(puertos[0]).toBeGreaterThan(0);
      expect(puertos[0]).not.toBe(elegido);
      expect(error).toContain("contenedor contenedor-falso");
    } finally {
      await liberar();
    }
  });

  it("si el rango de salida empieza tan abajo que no deja lugar, elige Docker, como antes", async () => {
    const falso = await dockerQueAnota(0);

    await levantar(falso.docker, { rangoDeSalida: await archivoCon("1024\t65535\n") });

    expect(await falso.publicados()).toEqual(["127.0.0.1::9000"]);
  });
});
