// Integración contra un S3 real (MinIO con bloqueo de objetos en Docker, ver pruebas.ts), nunca un mock.
// El almacén de anclas no crea ni prepara su bucket (ADR 0021, punto 2): lo crea el test con la credencial de
// administración del MinIO de prueba, como haría el administrador del bucket (T1-289). Cada corrida usa un bucket
// nuevo, porque las claves de anclas son fijas (`auditoria/anclas/<secuencia>.json`) y sus versiones quedan en
// COMPLIANCE por la retención fija de la concesión: solo se pueden escribir en un S3 descartable.
import { randomBytes, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectRetentionCommand,
  ListObjectVersionsCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
  type S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearClienteS3 } from "./almacen.ts";
import {
  CODIGO_DE_ANCLAS_EXCEDIDAS,
  claveDeAncla,
  configuracionDeAnclasDesdeEntorno,
  crearAlmacenDeAnclas,
  esErrorDeAnclasExcedidas,
  MAXIMO_DE_PAGINAS_DE_ANCLAS,
  maximoDePaginasDeAnclas,
  RETENCION_DE_ANCLAS_DIAS,
  TAMANO_MAXIMO_DE_ANCLA,
} from "./anclas.ts";
import { RETENCION_PREDETERMINADA_DIAS } from "./configuracion.ts";
import { levantarS3DePrueba } from "./pruebas.ts";

const s3DePrueba = await levantarS3DePrueba();
afterAll(() => s3DePrueba.detener());

const sufijo = randomBytes(6).toString("hex");
const entornoDeAnclas = (bucket: string) => ({
  ARCHIVOS_S3_ENDPOINT: s3DePrueba.endpoint,
  ARCHIVOS_S3_BUCKET: "crm-pruebas-evidencias",
  // La retención del almacén común no cambia la de las anclas (ADR 0021, punto 7).
  ARCHIVOS_RETENCION_DIAS: "1",
  ARCHIVOS_ANCLAS_S3_BUCKET: bucket,
  ARCHIVOS_ANCLAS_S3_ACCESS_KEY_ID: s3DePrueba.accessKeyId,
  ARCHIVOS_ANCLAS_S3_SECRET_ACCESS_KEY: s3DePrueba.secretAccessKey,
});
const config = configuracionDeAnclasDesdeEntorno(entornoDeAnclas(`crm-pruebas-anclas-${sufijo}`));
const configSinBloqueo = configuracionDeAnclasDesdeEntorno(entornoDeAnclas(`crm-pruebas-anclas-sin-bloqueo-${sufijo}`));
const Bucket = config.bucket;

/** Cliente de administración: crea los buckets y hace lo que un cliente S3 directo puede hacer saltando al almacén. */
const admin = crearClienteS3(config);

/** Cliente real que anota el nombre de cada comando que manda (para probar qué operaciones usa el almacén). */
function clienteQueRegistra(): { cliente: S3Client; comandos: string[] } {
  const cliente = crearClienteS3(config);
  const comandos: string[] = [];
  cliente.middlewareStack.add(
    (siguiente, contexto) => async (argumentos) => {
      comandos.push(String(contexto.commandName));
      return siguiente(argumentos);
    },
    { step: "initialize", name: "registrarComandos" },
  );
  return { cliente, comandos };
}

const anclas = crearAlmacenDeAnclas(config);
const DIA_MS = 24 * 60 * 60 * 1000;
const huella = (n: number) => n.toString(16).padStart(64, "0");

async function errorDe(promesa: Promise<unknown>): Promise<unknown> {
  try {
    await promesa;
  } catch (error) {
    return error;
  }
  throw new Error("se esperaba que la operación fallara");
}

async function versionesDe(Key: string) {
  const respuesta = await admin.send(new ListObjectVersionsCommand({ Bucket, Prefix: Key }));
  return [...(respuesta.Versions ?? []), ...(respuesta.DeleteMarkers ?? [])].filter((v) => v.Key === Key);
}

beforeAll(async () => {
  await admin.send(new CreateBucketCommand({ Bucket, ObjectLockEnabledForBucket: true }));
  await admin.send(new CreateBucketCommand({ Bucket: configSinBloqueo.bucket }));
  await admin.send(
    new PutBucketVersioningCommand({
      Bucket: configSinBloqueo.bucket,
      VersioningConfiguration: { Status: "Enabled" },
    }),
  );
});

describe("configuracionDeAnclasDesdeEntorno", () => {
  it("REQ-PLA-003: lee su propio bucket y su propia credencial, sin la retención ni la credencial de evidencias", () => {
    const leida = configuracionDeAnclasDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: "http://127.0.0.1:9000",
      ARCHIVOS_S3_REGION: "sa-east-1",
      ARCHIVOS_S3_BUCKET: "crm-evidencias",
      ARCHIVOS_S3_ACCESS_KEY_ID: "evidencias",
      ARCHIVOS_S3_SECRET_ACCESS_KEY: "secreto-de-evidencias",
      ARCHIVOS_RETENCION_DIAS: "1",
      ARCHIVOS_ANCLAS_S3_BUCKET: "crm-anclas",
    });
    expect(leida).toEqual({
      endpoint: "http://127.0.0.1:9000",
      region: "sa-east-1",
      bucket: "crm-anclas",
      credenciales: undefined,
    });
    expect(
      configuracionDeAnclasDesdeEntorno({
        ARCHIVOS_ANCLAS_S3_ENDPOINT: "https://s3.sa-east-1.amazonaws.com",
        ARCHIVOS_ANCLAS_S3_REGION: "us-east-1",
        ARCHIVOS_ANCLAS_S3_BUCKET: "crm-anclas",
        ARCHIVOS_ANCLAS_S3_ACCESS_KEY_ID: "worker",
        ARCHIVOS_ANCLAS_S3_SECRET_ACCESS_KEY: "secreto-del-worker",
      }),
    ).toEqual({
      endpoint: "https://s3.sa-east-1.amazonaws.com",
      region: "us-east-1",
      bucket: "crm-anclas",
      credenciales: { accessKeyId: "worker", secretAccessKey: "secreto-del-worker" },
    });
  });

  it("REQ-PLA-003: exige el bucket, distinto del de evidencias, y la credencial completa", () => {
    expect(() => configuracionDeAnclasDesdeEntorno({})).toThrow("ARCHIVOS_ANCLAS_S3_BUCKET");
    expect(() =>
      configuracionDeAnclasDesdeEntorno({
        ARCHIVOS_S3_BUCKET: "crm-evidencias",
        ARCHIVOS_ANCLAS_S3_BUCKET: "crm-evidencias",
      }),
    ).toThrow("distinto");
    expect(() =>
      configuracionDeAnclasDesdeEntorno({
        ARCHIVOS_ANCLAS_S3_BUCKET: "crm-anclas",
        ARCHIVOS_ANCLAS_S3_ACCESS_KEY_ID: "x",
      }),
    ).toThrow("van juntas");
  });
});

describe("retención", () => {
  it("REQ-PLA-003: la retención de las anclas es una constante de la concesión más 10 años, no menor que la común", () => {
    expect(RETENCION_DE_ANCLAS_DIAS).toBeGreaterThanOrEqual(RETENCION_PREDETERMINADA_DIAS);
  });
});

describe("publicar", () => {
  it("REQ-PLA-003: publicar(7) escribe auditoria/anclas/7.json en COMPLIANCE con la retención fija aunque ARCHIVOS_RETENCION_DIAS sea 1", async () => {
    const antes = Date.now();
    const publicada = await anclas.publicar({ secuencia: 7, huella: huella(7) });

    expect(publicada).toMatchObject({ clave: "auditoria/anclas/7.json", secuencia: 7, modoBloqueo: "COMPLIANCE" });
    expect(claveDeAncla(7)).toBe("auditoria/anclas/7.json");
    const minimo = antes + RETENCION_DE_ANCLAS_DIAS * DIA_MS - 1000;
    expect(publicada.bloqueadoHasta.getTime()).toBeGreaterThanOrEqual(minimo);
    const retencion = await admin.send(
      new GetObjectRetentionCommand({ Bucket, Key: publicada.clave, VersionId: publicada.version }),
    );
    expect(retencion.Retention?.Mode).toBe("COMPLIANCE");
    expect(retencion.Retention?.RetainUntilDate?.getTime()).toBeGreaterThanOrEqual(minimo);

    const leida = await anclas.leer({ clave: publicada.clave, version: publicada.version });
    expect(JSON.parse(new TextDecoder().decode(leida.contenido))).toEqual({ secuencia: 7, huella: huella(7) });
  });

  it("REQ-PLA-003: publicar dos veces la misma secuencia falla la segunda con ancla-ya-publicada (409) sin segunda versión", async () => {
    const primera = await anclas.publicar({ secuencia: 8, huella: huella(8) });

    const error = await errorDe(anclas.publicar({ secuencia: 8, huella: huella(80) }));

    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect((error as ErrorDeDominio).codigo).toBe("ancla-ya-publicada");
    expect((error as ErrorDeDominio).estado).toBe(409);
    const versiones = await versionesDe(primera.clave);
    expect(versiones.map((v) => v.VersionId)).toEqual([primera.version]);
  });

  it("REQ-PLA-003: el bucket no exige la condición: un PutObject directo sin If-None-Match apila una segunda versión y el listado devuelve las dos", async () => {
    const publicada = await anclas.publicar({ secuencia: 9, huella: huella(9) });

    const directa = await admin.send(
      new PutObjectCommand({
        Bucket,
        Key: publicada.clave,
        Body: JSON.stringify({ secuencia: 9, huella: huella(9) }),
        ContentType: "application/json",
      }),
    );

    const listado = await anclas.listar();
    const deLaClave = listado.filter((v) => v.clave === publicada.clave);
    expect(deLaClave.map((v) => v.version).sort()).toEqual([publicada.version, directa.VersionId].sort());
    expect(deLaClave.every((v) => !v.marcaDeBorrado)).toBe(true);
  });

  it("REQ-PLA-003: en un bucket versionado sin bloqueo de objetos publicar falla y no deja objeto", async () => {
    const sinBloqueo = crearAlmacenDeAnclas(configSinBloqueo);

    const error = (await errorDe(sinBloqueo.publicar({ secuencia: 1, huella: huella(1) }))) as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };

    // S3 (y MinIO) rechazan los encabezados de bloqueo en un bucket sin bloqueo: 400 InvalidRequest.
    expect({ estado: error.$metadata?.httpStatusCode, nombre: error.name }).toEqual({
      estado: 400,
      nombre: "InvalidRequest",
    });

    const respuesta = await admin.send(
      new ListObjectVersionsCommand({ Bucket: configSinBloqueo.bucket, Prefix: "auditoria/anclas/" }),
    );
    expect([...(respuesta.Versions ?? []), ...(respuesta.DeleteMarkers ?? [])]).toEqual([]);
  });

  it.each([
    ["una huella en mayúsculas", { secuencia: 10, huella: huella(10).toUpperCase().replace(/^0/, "A") }],
    ["una huella de 63 caracteres", { secuencia: 10, huella: huella(10).slice(1) }],
    ["una huella con caracteres que no son hex", { secuencia: 10, huella: `${huella(10).slice(1)}g` }],
    ["una secuencia negativa", { secuencia: -1, huella: huella(10) }],
    ["una secuencia no entera", { secuencia: 1.5, huella: huella(10) }],
    ["una secuencia que no es un entero seguro", { secuencia: Number.MAX_SAFE_INTEGER + 1, huella: huella(10) }],
    ["una secuencia que no es un número", { secuencia: "10" as unknown as number, huella: huella(10) }],
  ])("REQ-PLA-003: publicar con %s lanza ancla-invalida sin mandar ningún comando a S3", async (_caso, ancla) => {
    const { cliente, comandos } = clienteQueRegistra();
    const almacen = crearAlmacenDeAnclas(config, { cliente });

    const error = await errorDe(almacen.publicar(ancla));

    expect((error as ErrorDeDominio).codigo).toBe("ancla-invalida");
    expect((error as ErrorDeDominio).estado).toBe(400);
    expect(comandos).toEqual([]);
  });
});

describe("listar", () => {
  it("REQ-PLA-003: devuelve todas las versiones y las marcas de borrado, con clave, VersionId y LastModified del servidor", async () => {
    const publicada = await anclas.publicar({ secuencia: 20, huella: huella(20) });
    const marca = await admin.send(new DeleteObjectCommand({ Bucket, Key: publicada.clave }));

    const listado = await anclas.listar();

    const deLaClave = listado.filter((v) => v.clave === publicada.clave);
    expect(deLaClave).toHaveLength(2);
    expect(deLaClave).toContainEqual(
      expect.objectContaining({ version: publicada.version, marcaDeBorrado: false, modificado: expect.any(Date) }),
    );
    expect(deLaClave).toContainEqual(
      expect.objectContaining({ version: marca.VersionId, marcaDeBorrado: true, modificado: expect.any(Date) }),
    );
  });

  it("REQ-PLA-003: devuelve también las claves no canónicas escritas con un cliente S3 directo", async () => {
    await admin.send(new PutObjectCommand({ Bucket, Key: "auditoria/anclas/007.json", Body: "{}" }));
    await admin.send(new PutObjectCommand({ Bucket, Key: "auditoria/anclas/sub/7.json", Body: "{}" }));
    await admin.send(new PutObjectCommand({ Bucket, Key: "otro-prefijo/7.json", Body: "{}" }));

    const claves = (await anclas.listar()).map((v) => v.clave);

    expect(claves).toContain("auditoria/anclas/007.json");
    expect(claves).toContain("auditoria/anclas/sub/7.json");
    expect(claves).not.toContain("otro-prefijo/7.json");
  });

  it("REQ-PLA-003: pagina hasta el final", async () => {
    const { cliente, comandos } = clienteQueRegistra();
    const almacen = crearAlmacenDeAnclas(config, { cliente, versionesPorPagina: 2 });

    const paginado = await almacen.listar();
    const completo = await anclas.listar();

    expect(comandos.filter((c) => c === "ListObjectVersionsCommand").length).toBeGreaterThan(1);
    expect(paginado.map((v) => `${v.clave}@${v.version}`).sort()).toEqual(
      completo.map((v) => `${v.clave}@${v.version}`).sort(),
    );
  });
});

describe("leer", () => {
  it("REQ-PLA-003: lee una versión por su VersionId aunque haya otra más nueva", async () => {
    const Key = claveDeAncla(30);
    const vieja = await admin.send(new PutObjectCommand({ Bucket, Key, Body: '{"v":1}' }));
    await admin.send(new PutObjectCommand({ Bucket, Key, Body: '{"v":2}' }));

    const leida = await anclas.leer({ clave: Key, version: vieja.VersionId ?? "" });

    expect(new TextDecoder().decode(leida.contenido)).toBe('{"v":1}');
    expect(leida).toMatchObject({ clave: Key, version: vieja.VersionId, modificado: expect.any(Date) });
  });

  it("REQ-PLA-003: rechaza un objeto más grande que el tope sin leerlo entero", async () => {
    const Key = claveDeAncla(31);
    const grande = await admin.send(new PutObjectCommand({ Bucket, Key, Body: Buffer.alloc(1024 * 1024, 0x20) }));

    const error = await errorDe(anclas.leer({ clave: Key, version: grande.VersionId ?? "" }));

    expect(TAMANO_MAXIMO_DE_ANCLA).toBeLessThan(64 * 1024);
    expect((error as ErrorDeDominio).codigo).toBe("ancla-demasiado-grande");
  });

  it("REQ-PLA-003: sin Content-Length, corta el cuerpo al pasar el tope y no lo junta entero", async () => {
    const Key = claveDeAncla(32);
    const grande = await admin.send(new PutObjectCommand({ Bucket, Key, Body: Buffer.alloc(1024 * 1024, 0x20) }));
    // Un servidor o un proxy que responde sin Content-Length: el único corte que queda es el de los trozos.
    const cliente = crearClienteS3(config);
    let entregados = 0;
    cliente.middlewareStack.add(
      (siguiente) => async (argumentos) => {
        const resultado = await siguiente(argumentos);
        const salida = resultado.output as { ContentLength?: number; Body?: AsyncIterable<Uint8Array> };
        if (salida.Body) {
          const original = salida.Body;
          salida.ContentLength = undefined;
          salida.Body = (async function* () {
            for await (const trozo of original) {
              // De a 64 bytes, para que el tope se pase a mitad del flujo.
              for (let i = 0; i < trozo.length; i += 64) {
                entregados += Math.min(64, trozo.length - i);
                yield trozo.subarray(i, i + 64);
              }
            }
          })();
        }
        return resultado;
      },
      { step: "initialize", name: "sinContentLength" },
    );

    const error = await errorDe(
      crearAlmacenDeAnclas(config, { cliente }).leer({ clave: Key, version: grande.VersionId ?? "" }),
    );

    expect((error as ErrorDeDominio).codigo).toBe("ancla-demasiado-grande");
    expect(entregados).toBeLessThanOrEqual(TAMANO_MAXIMO_DE_ANCLA + 64);
  });

  it("REQ-PLA-003: leer el VersionId de una marca de borrado da no-encontrado, no el 405 crudo de S3", async () => {
    const Key = claveDeAncla(33);
    await admin.send(new PutObjectCommand({ Bucket, Key, Body: '{"v":1}' }));
    const marca = await admin.send(new DeleteObjectCommand({ Bucket, Key }));

    const error = await errorDe(anclas.leer({ clave: Key, version: marca.VersionId ?? "" }));

    expect(marca.DeleteMarker).toBe(true);
    expect((error as ErrorDeDominio).codigo).toBe("no-encontrado");
  });

  it.each([
    "auditoria/anclas/007.json",
    "auditoria/anclas/-1.json",
    "auditoria/anclas/+7.json",
    "auditoria/anclas/7.JSON",
    "auditoria/anclas/7.json.bak",
    "auditoria/anclas/sub/7.json",
    "auditoria/anclas/99999999999999999999.json",
    "sucesos/7.json",
  ])("REQ-PLA-003: rechaza leer la clave %s, fuera del prefijo o no canónica, sin llamar a S3", async (clave) => {
    const { cliente, comandos } = clienteQueRegistra();
    const almacen = crearAlmacenDeAnclas(config, { cliente });

    const error = await errorDe(almacen.leer({ clave, version: "una-version" }));

    expect((error as ErrorDeDominio).codigo).toBe("clave-de-ancla-invalida");
    expect(comandos).toEqual([]);
  });

  it.each([
    ["una clave que no existe", () => claveDeAncla(34), randomUUID],
    ["una versión que no existe de una clave que sí", () => claveDeAncla(7), randomUUID],
  ])("REQ-PLA-003: leer %s da no-encontrado (404)", async (_caso, clave, version) => {
    const error = await errorDe(anclas.leer({ clave: clave(), version: version() }));

    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect((error as ErrorDeDominio).codigo).toBe("no-encontrado");
    expect((error as ErrorDeDominio).estado).toBe(404);
  });

  it("REQ-PLA-003: rechaza una versión vacía", async () => {
    const error = await errorDe(anclas.leer({ clave: claveDeAncla(7), version: " " }));
    expect((error as ErrorDeDominio).codigo).toBe("version-invalida");
  });
});

describe("operaciones de S3", () => {
  it("REQ-PLA-003: listar se corta con error si el servidor alterna entre dos marcadores, en una cantidad acotada de pedidos", async () => {
    let pedidos = 0;
    const marcadores = [
      { NextKeyMarker: claveDeAncla(1), NextVersionIdMarker: "v1" },
      { NextKeyMarker: claveDeAncla(2), NextVersionIdMarker: "v2" },
    ];
    const cliente = {
      send: async () => {
        pedidos += 1;
        if (pedidos > 10) throw new Error("el listado siguió pidiendo páginas");
        return { IsTruncated: true, ...marcadores[(pedidos - 1) % 2], Versions: [] };
      },
    } as unknown as S3Client;

    await expect(crearAlmacenDeAnclas(config, { cliente }).listar()).rejects.toThrow(/sin avanzar/);
    // Pide la página de A, la de B y, al recibir A otra vez, corta: no hay un cuarto pedido.
    expect(pedidos).toBe(3);
  });

  it("REQ-PLA-003: listar se corta si el servidor repite el marcador sin avanzar", async () => {
    let pedidos = 0;
    const cliente = {
      send: async () => {
        pedidos += 1;
        return { IsTruncated: true, NextKeyMarker: claveDeAncla(1), NextVersionIdMarker: "v1", Versions: [] };
      },
    } as unknown as S3Client;

    await expect(crearAlmacenDeAnclas(config, { cliente }).listar()).rejects.toThrow(/sin avanzar/);
    expect(pedidos).toBe(2);
  });

  it.each([
    ["con las páginas de S3", undefined, MAXIMO_DE_PAGINAS_DE_ANCLAS],
    ["con versionesPorPagina chico", 500, maximoDePaginasDeAnclas(500)],
  ])(
    "REQ-PLA-003: listar %s se corta con error al llegar al tope de páginas si el servidor inventa un marcador nuevo en cada una",
    async (_caso, versionesPorPagina, tope) => {
      let pedidos = 0;
      const cliente = {
        send: async () => {
          pedidos += 1;
          // Un marcador distinto en cada página: el conjunto de marcadores vistos no lo corta nunca.
          return {
            IsTruncated: true,
            NextKeyMarker: claveDeAncla(pedidos),
            NextVersionIdMarker: `v${pedidos}`,
            Versions: [],
          };
        },
      } as unknown as S3Client;

      // Sin signal: lo único que corta el listado es el tope.
      const error = await errorDe(crearAlmacenDeAnclas(config, { cliente, versionesPorPagina }).listar());

      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      expect((error as Error).message).toMatch(/tope de \d+ páginas/);
      expect(pedidos).toBe(tope);
    },
  );

  it.each([
    ["con las páginas de S3", undefined, MAXIMO_DE_PAGINAS_DE_ANCLAS],
    ["con versionesPorPagina chico", 500, maximoDePaginasDeAnclas(500)],
  ])(
    "REQ-PLA-003: listar %s, al pasar el tope de páginas, lanza un Error común con el código anclas-excedidas (T1-325)",
    async (_caso, versionesPorPagina, tope) => {
      let pedidos = 0;
      const cliente = {
        send: async () => {
          pedidos += 1;
          if (pedidos > tope) throw new Error("el listado pidió una página después del tope");
          // Un marcador distinto en cada página: lo único que corta el listado es el tope.
          return {
            IsTruncated: true,
            NextKeyMarker: claveDeAncla(pedidos),
            NextVersionIdMarker: `v${pedidos}`,
            Versions: [{ Key: claveDeAncla(pedidos), VersionId: `v${pedidos}`, LastModified: new Date() }],
          };
        },
      } as unknown as S3Client;

      const error = await errorDe(crearAlmacenDeAnclas(config, { cliente, versionesPorPagina }).listar());

      expect(CODIGO_DE_ANCLAS_EXCEDIDAS).toBe("anclas-excedidas");
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      expect((error as { codigo?: unknown }).codigo).toBe(CODIGO_DE_ANCLAS_EXCEDIDAS);
      expect(esErrorDeAnclasExcedidas(error)).toBe(true);
      expect((error as Error).message).toContain(Bucket);
      expect((error as Error).message).toMatch(new RegExp(`tope de ${tope} páginas`));
      // Fail-closed: ni una página más que el tope.
      expect(pedidos).toBe(tope);
    },
  );

  it("REQ-PLA-003: un error cualquiera de S3 al listar (503) sale sin el código anclas-excedidas (T1-325)", async () => {
    const caido = new S3ServiceException({
      name: "ServiceUnavailable",
      $fault: "server",
      $metadata: { httpStatusCode: 503 },
      message: "Service Unavailable",
    });
    const cliente = {
      send: async () => {
        throw caido;
      },
    } as unknown as S3Client;

    const error = await errorDe(crearAlmacenDeAnclas(config, { cliente }).listar());

    expect(error).toBe(caido);
    expect((error as { codigo?: unknown }).codigo).toBeUndefined();
    expect(esErrorDeAnclasExcedidas(error)).toBe(false);
  });

  it("REQ-PLA-003: los otros cortes del listado (marcador repetido, página cortada sin marcador) no llevan el código anclas-excedidas (T1-325)", async () => {
    const repetido = {
      send: async () => ({
        IsTruncated: true,
        NextKeyMarker: claveDeAncla(1),
        NextVersionIdMarker: "v1",
        Versions: [],
      }),
    } as unknown as S3Client;
    const sinMarcador = { send: async () => ({ IsTruncated: true, Versions: [] }) } as unknown as S3Client;

    for (const cliente of [repetido, sinMarcador]) {
      const error = await errorDe(crearAlmacenDeAnclas(config, { cliente }).listar());
      expect(error).toBeInstanceOf(Error);
      expect(esErrorDeAnclasExcedidas(error)).toBe(false);
    }
  });

  it("REQ-PLA-003: esErrorDeAnclasExcedidas reconoce la marca y nada más (T1-325)", () => {
    expect(esErrorDeAnclasExcedidas(Object.assign(new Error("x"), { codigo: CODIGO_DE_ANCLAS_EXCEDIDAS }))).toBe(true);
    expect(esErrorDeAnclasExcedidas(new Error("tope de 88 páginas"))).toBe(false);
    expect(esErrorDeAnclasExcedidas({ codigo: CODIGO_DE_ANCLAS_EXCEDIDAS })).toBe(false);
    expect(esErrorDeAnclasExcedidas(undefined)).toBe(false);
    expect(esErrorDeAnclasExcedidas(new ErrorDeDominio({ codigo: CODIGO_DE_ANCLAS_EXCEDIDAS, titulo: "x" }))).toBe(
      false,
    );
  });

  it.each([
    ["con las páginas de S3", undefined, MAXIMO_DE_PAGINAS_DE_ANCLAS],
    ["con versionesPorPagina chico", 500, maximoDePaginasDeAnclas(500)],
  ])(
    "REQ-PLA-003: listar %s termina bien si la última página sin truncar es justo la del tope",
    async (_caso, versionesPorPagina, tope) => {
      let pedidos = 0;
      const cliente = {
        send: async () => {
          pedidos += 1;
          if (pedidos > tope) throw new Error("el listado pidió una página después de la última");
          // Truncadas hasta la anterior al tope; la del tope es la última y ya no está truncada.
          return pedidos < tope
            ? {
                IsTruncated: true,
                NextKeyMarker: claveDeAncla(pedidos),
                NextVersionIdMarker: `v${pedidos}`,
                Versions: [],
              }
            : { IsTruncated: false, Versions: [] };
        },
      } as unknown as S3Client;

      await expect(crearAlmacenDeAnclas(config, { cliente, versionesPorPagina }).listar()).resolves.toEqual([]);
      expect(pedidos).toBe(tope);
    },
  );

  it("REQ-PLA-003: el tope de páginas cubre al menos 4 veces un anclaje por día durante toda la retención", () => {
    // Margen de 4 (marcas de borrado, segundas versiones, claves no canónicas y anclajes más seguidos que uno por
    // día) sobre un anclaje por día durante RETENCION_DE_ANCLAS_DIAS, con las 1000 versiones por página de S3.
    expect(MAXIMO_DE_PAGINAS_DE_ANCLAS * 1000).toBeGreaterThanOrEqual(4 * RETENCION_DE_ANCLAS_DIAS);
    // Con páginas de una versión, el tope es directamente la cantidad de versiones esperables.
    expect(maximoDePaginasDeAnclas(1)).toBeGreaterThanOrEqual(4 * RETENCION_DE_ANCLAS_DIAS);
  });

  it("REQ-PLA-003: el tope de páginas sale de un anclaje por día durante la retención, con margen, y crece si las páginas son más chicas", () => {
    // Un anclaje por día (PERIODO_DE_ANCLAJE_MS de @crm/auditoria) durante la concesión más 10 años.
    expect(MAXIMO_DE_PAGINAS_DE_ANCLAS * 1000).toBeGreaterThanOrEqual(RETENCION_DE_ANCLAS_DIAS);
    expect(MAXIMO_DE_PAGINAS_DE_ANCLAS).toBe(maximoDePaginasDeAnclas(1000));
    // S3 no da más de 1000 por página: pedir más no achica el tope.
    expect(maximoDePaginasDeAnclas(5000)).toBe(MAXIMO_DE_PAGINAS_DE_ANCLAS);
    expect(maximoDePaginasDeAnclas(2)).toBeGreaterThan(MAXIMO_DE_PAGINAS_DE_ANCLAS);
    expect(maximoDePaginasDeAnclas(2) * 2).toBeGreaterThanOrEqual(RETENCION_DE_ANCLAS_DIAS);
  });

  it("REQ-PLA-003: la paginación de siempre no llega al tope: un listado real de varias páginas termina bien", async () => {
    const { cliente, comandos } = clienteQueRegistra();

    await crearAlmacenDeAnclas(config, { cliente, versionesPorPagina: 1 }).listar();

    const pedidos = comandos.filter((c) => c === "ListObjectVersionsCommand").length;
    expect(pedidos).toBeGreaterThan(1);
    expect(pedidos).toBeLessThan(maximoDePaginasDeAnclas(1));
  });

  it("REQ-PLA-003: publicar con un NoSuchBucket 404 de S3 lanza el error que nombra el bucket, no ancla-ya-publicada", async () => {
    const noExiste = new S3ServiceException({
      name: "NoSuchBucket",
      $fault: "client",
      $metadata: { httpStatusCode: 404 },
      message: "The specified bucket does not exist",
    });
    const comandos: string[] = [];
    const cliente = {
      send: async (comando: { constructor: { name: string } }) => {
        comandos.push(comando.constructor.name);
        throw noExiste;
      },
    } as unknown as S3Client;

    const error = await errorDe(
      crearAlmacenDeAnclas(config, { cliente }).publicar({ secuencia: 1, huella: huella(1) }),
    );

    expect(comandos).toEqual(["PutObjectCommand"]);
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as Error).message).toContain(Bucket);
    expect((error as Error).message).toContain("ARCHIVOS_ANCLAS_S3_BUCKET");
    expect((error as Error).cause).toBe(noExiste);
    expect(((error as Error).cause as Error).name).toBe("NoSuchBucket");
  });

  it("REQ-PLA-003: publicar con un AccessDenied 403 de S3 lo deja salir tal cual, sin envolverlo como bucket inexistente ni ancla-ya-publicada", async () => {
    const sinPermiso = new S3ServiceException({
      name: "AccessDenied",
      $fault: "client",
      $metadata: { httpStatusCode: 403 },
      message: "Access Denied",
    });
    const cliente = {
      send: async () => {
        throw sinPermiso;
      },
    } as unknown as S3Client;

    const error = await errorDe(
      crearAlmacenDeAnclas(config, { cliente }).publicar({ secuencia: 1, huella: huella(1) }),
    );

    expect(error).toBe(sinPermiso);
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
  });

  it("REQ-PLA-003: el almacén solo manda ListObjectVersions, GetObject y PutObject: nunca prepara el bucket", async () => {
    const { cliente, comandos } = clienteQueRegistra();
    const almacen = crearAlmacenDeAnclas(config, { cliente });

    const publicada = await almacen.publicar({ secuencia: 40, huella: huella(40) });
    await errorDe(almacen.publicar({ secuencia: 40, huella: huella(40) }));
    await almacen.listar();
    await almacen.leer({ clave: publicada.clave, version: publicada.version });

    expect(new Set(comandos)).toEqual(new Set(["PutObjectCommand", "ListObjectVersionsCommand", "GetObjectCommand"]));
    expect(comandos).not.toContain("HeadBucketCommand");
    expect(comandos).not.toContain("CreateBucketCommand");
    expect(comandos).not.toContain("GetObjectLockConfigurationCommand");
  });

  it("REQ-PLA-003: con un plazo vencido antes de mandar el pedido, listar, leer y publicar se cortan y lanzan; publicar no deja objeto", async () => {
    const publicada = await anclas.publicar({ secuencia: 41, huella: huella(41) });
    const vencido = AbortSignal.abort(new Error("plazo vencido"));

    await expect(anclas.listar({ signal: vencido })).rejects.toThrow();
    await expect(
      anclas.leer({ clave: publicada.clave, version: publicada.version }, { signal: vencido }),
    ).rejects.toThrow();
    await expect(anclas.publicar({ secuencia: 42, huella: huella(42) }, { signal: vencido })).rejects.toThrow();

    // Un plazo que vence después de llamar, pero antes de que el pedido salga (lo de un pedido que ya salió lo
    // prueba el test siguiente).
    const plazo = new AbortController();
    const enCurso = anclas.publicar({ secuencia: 43, huella: huella(43) }, { signal: plazo.signal });
    plazo.abort(new Error("plazo vencido"));
    await expect(enCurso).rejects.toThrow();
    expect(await versionesDe(claveDeAncla(42))).toEqual([]);
    expect(await versionesDe(claveDeAncla(43))).toEqual([]);
  });

  it("REQ-PLA-003: un plazo que vence con el PutObject ya enviado corta el pedido y publicar no deja objeto", async () => {
    const plazo = new AbortController();
    let bytesEnviados = 0;
    const cliente = crearClienteS3(config);
    // Después de firmar: el cuerpo sale a medias por la conexión y el plazo vence con el resto sin mandar.
    cliente.middlewareStack.add(
      (siguiente) => async (argumentos) => {
        const pedido = argumentos.request as { body?: unknown };
        const original = Buffer.from(pedido.body as Uint8Array);
        const mitad = Math.floor(original.length / 2);
        let leido = false;
        pedido.body = new Readable({
          read() {
            if (!leido) {
              leido = true;
              bytesEnviados = mitad;
              this.push(original.subarray(0, mitad));
              return;
            }
            // El servidor ya recibió la primera mitad: vence el plazo y el resto no se manda nunca.
            setTimeout(() => plazo.abort(new Error("plazo vencido")), 50);
          },
        });
        return siguiente(argumentos);
      },
      { step: "deserialize", name: "cuerpoLento" },
    );

    const error = await errorDe(
      crearAlmacenDeAnclas(config, { cliente }).publicar(
        { secuencia: 44, huella: huella(44) },
        { signal: plazo.signal },
      ),
    );

    expect(bytesEnviados).toBeGreaterThan(0);
    expect(plazo.signal.aborted).toBe(true);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toMatch(/Abort/);
    expect(await versionesDe(claveDeAncla(44))).toEqual([]);
  });
});

describe("bucket inexistente", () => {
  // Un bucket que no existe es un error de configuración del almacén (ADR 0021, punto 3: 503 de anclajes no
  // disponibles), nunca «anclaje no encontrado» ni «ya publicado».
  const inexistente = crearAlmacenDeAnclas(
    configuracionDeAnclasDesdeEntorno(entornoDeAnclas(`crm-pruebas-anclas-inexistente-${sufijo}`)),
  );
  const esErrorDelAlmacen = (error: unknown) => {
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as Error).message).toContain(`crm-pruebas-anclas-inexistente-${sufijo}`);
    expect((error as Error).message).toContain("ARCHIVOS_ANCLAS_S3_BUCKET");
    expect(((error as Error).cause as Error | undefined)?.name).toBe("NoSuchBucket");
  };

  it("REQ-PLA-003: leer en un bucket que no existe da error del almacén, no no-encontrado", async () => {
    esErrorDelAlmacen(await errorDe(inexistente.leer({ clave: claveDeAncla(7), version: randomUUID() })));
  });

  it("REQ-PLA-003: listar en un bucket que no existe da error del almacén", async () => {
    esErrorDelAlmacen(await errorDe(inexistente.listar()));
  });

  it("REQ-PLA-003: publicar en un bucket que no existe da error del almacén, no ancla-ya-publicada", async () => {
    const error = await errorDe(inexistente.publicar({ secuencia: 1, huella: huella(1) }));

    // MinIO rechaza los encabezados de bloqueo (400 InvalidRequest) antes de mirar si el bucket existe; S3 responde
    // 404 NoSuchBucket, que el almacén envuelve como en leer y listar. En los dos casos sale la falla de S3, sin código
    // de dominio.
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    const s3 = (error as { cause?: unknown }).cause ?? error;
    expect((s3 as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode).toBeGreaterThanOrEqual(400);
  });
});
