// Integración contra un S3 real (MinIO con bloqueo de objetos y KMS en Docker, ver pruebas.ts), nunca un mock.
// El almacén de exportaciones comparte el bucket con el de evidencias, en el prefijo exportaciones/, sin bloqueo
// COMPLIANCE: sus objetos se pueden borrar, así que los tests borran lo que suben.
import { createHash, randomUUID } from "node:crypto";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import {
  CreateBucketCommand,
  GetBucketLifecycleConfigurationCommand,
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  GetObjectRetentionCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectVersionsCommand,
  PutBucketLifecycleConfigurationCommand,
  PutObjectLockConfigurationCommand,
} from "@aws-sdk/client-s3";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAlmacen, crearClienteS3 } from "./almacen.ts";
import { configuracionDeExportacionesDesdeEntorno, configuracionDesdeEntorno } from "./configuracion.ts";
import { crearAlmacenDeExportaciones, REGLA_DE_VENCIMIENTO } from "./exportaciones.ts";
import { KMS_DE_PRUEBA, levantarS3DePrueba } from "./pruebas.ts";

const s3DePrueba = await levantarS3DePrueba();
afterAll(() => s3DePrueba.detener());
const config = configuracionDesdeEntorno({
  ARCHIVOS_S3_ENDPOINT: s3DePrueba.endpoint,
  ARCHIVOS_S3_ACCESS_KEY_ID: s3DePrueba.accessKeyId,
  ARCHIVOS_S3_SECRET_ACCESS_KEY: s3DePrueba.secretAccessKey,
  ARCHIVOS_S3_BUCKET: "crm-pruebas-exportaciones",
  ARCHIVOS_RETENCION_DIAS: "1",
});
const exportaciones = crearAlmacenDeExportaciones(
  config,
  configuracionDeExportacionesDesdeEntorno({ ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "7" }),
);
const comun = crearAlmacen(config);
const s3 = crearClienteS3(config);
const Bucket = config.bucket;

const corrida = randomUUID();
const clave = (nombre: string) => `exportaciones/${corrida}/${nombre}`;
const MB = 1024 * 1024;

/** Un tar de `mb` megabytes generado de a 1 MB, como lo produciría un empaquetado en streaming. */
function tarDePrueba(mb: number) {
  const huella = createHash("sha256");
  async function* trozos() {
    for (let i = 0; i < mb; i++) {
      const trozo = Buffer.alloc(MB, i % 251);
      // Cabecera POSIX ustar: la firma "ustar" va en el desplazamiento 257 del primer bloque.
      if (i === 0) trozo.write("ustar\u000000", 257, "latin1");
      huella.update(trozo);
      yield trozo;
    }
  }
  return { trozos: trozos(), huella: () => huella.digest("hex") };
}

// El recolector de V8 sin --expose-gc en la línea de comandos: el flag se activa en caliente y `gc` se toma de un
// contexto nuevo, que ya nace con él.
setFlagsFromString("--expose-gc");
const recolectar = runInNewContext("gc") as () => void;

const zip = (texto: string) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(texto)]);
async function* deUnTrozo(contenido: Uint8Array) {
  yield contenido;
}

async function errorDe(promesa: Promise<unknown>): Promise<unknown> {
  try {
    await promesa;
  } catch (error) {
    return error;
  }
  throw new Error("se esperaba que la operación fallara");
}

async function versionesDe(Key: string) {
  const respuesta = await s3.send(new ListObjectVersionsCommand({ Bucket, Prefix: Key }));
  return [...(respuesta.Versions ?? []), ...(respuesta.DeleteMarkers ?? [])].filter((v) => v.Key === Key);
}

async function subidasPendientes(Key: string) {
  const respuesta = await s3.send(new ListMultipartUploadsCommand({ Bucket, Prefix: Key }));
  return (respuesta.Uploads ?? []).filter((subida) => subida.Key === Key);
}

beforeAll(async () => {
  await exportaciones.prepararBucket();
});

describe("subir", () => {
  it("REQ-PLA-011: un tar de más de 50 MB sube en streaming sin superar un tope de memoria", async () => {
    const tar = tarDePrueba(96);
    // Se mide la memoria viva: sin recolectar antes de cada muestra, la basura de los trozos ya enviados se suma
    // al pico según cuándo decida correr el recolector.
    recolectar();
    const base = process.memoryUsage();
    let pico = 0;
    const medir = () => {
      recolectar();
      const ahora = process.memoryUsage();
      pico = Math.max(pico, ahora.heapUsed + ahora.arrayBuffers - base.heapUsed - base.arrayBuffers);
    };
    const muestreo = setInterval(medir, 5);

    const guardado = await exportaciones.subir({
      clave: clave("entrega.tar"),
      tipo: "application/x-tar",
      contenido: tar.trozos,
    });
    clearInterval(muestreo);
    medir();

    // Tope: un tercio del archivo (unas cuatro partes de 8 MB). Cargarlo entero en memoria lo supera de lejos.
    expect(pico).toBeLessThan(32 * MB);
    expect(guardado).toMatchObject({ clave: clave("entrega.tar"), tipo: "application/x-tar", tamano: 96 * MB });
    expect(guardado.huella).toBe(tar.huella());
    const cabecera = await s3.send(new HeadObjectCommand({ Bucket, Key: guardado.clave, VersionId: guardado.version }));
    expect(cabecera.ContentLength).toBe(96 * MB);
    expect(cabecera.ContentType).toBe("application/x-tar");
    await exportaciones.borrar(guardado);
  });

  it("REQ-PLA-011: el objeto queda cifrado del lado del servidor y sin retención; uno común la conserva", async () => {
    const guardado = await exportaciones.subir({
      clave: clave("cifrada.zip"),
      tipo: "application/zip",
      contenido: deUnTrozo(zip("datos reservados")),
    });
    const evidencia = await comun.subir({
      clave: `pruebas/${corrida}/orden.pdf`,
      tipo: "application/pdf",
      contenido: new TextEncoder().encode("%PDF-1.7\norden\n"),
    });

    expect(guardado.cifrado).toBe("AES256");
    const cabecera = await s3.send(new HeadObjectCommand({ Bucket, Key: guardado.clave, VersionId: guardado.version }));
    expect(cabecera.ServerSideEncryption).toBe("AES256");
    expect(cabecera.ObjectLockMode).toBeUndefined();
    const sinRetencion = await errorDe(
      s3.send(new GetObjectRetentionCommand({ Bucket, Key: guardado.clave, VersionId: guardado.version })),
    );
    expect((sinRetencion as Error).name).toBe("NoSuchObjectLockConfiguration");
    const retencion = await s3.send(
      new GetObjectRetentionCommand({ Bucket, Key: evidencia.clave, VersionId: evidencia.version }),
    );
    expect(retencion.Retention?.Mode).toBe("COMPLIANCE");
    await exportaciones.borrar(guardado);
  });

  it("REQ-PLA-011: con una clave de KMS, cifra con aws:kms y esa clave", async () => {
    const conKms = crearAlmacenDeExportaciones(
      config,
      configuracionDeExportacionesDesdeEntorno({ ARCHIVOS_S3_KMS_KEY_ID: KMS_DE_PRUEBA }),
    );

    const guardado = await conKms.subir({
      clave: clave("kms.zip"),
      tipo: "application/zip",
      contenido: deUnTrozo(zip("con kms")),
    });

    expect(guardado.cifrado).toBe("aws:kms");
    const cabecera = await s3.send(new HeadObjectCommand({ Bucket, Key: guardado.clave, VersionId: guardado.version }));
    expect(cabecera.ServerSideEncryption).toBe("aws:kms");
    expect(cabecera.SSEKMSKeyId).toContain(KMS_DE_PRUEBA);
    await conKms.borrar(guardado);
  });

  it("REQ-PLA-011: verifica el tipo por su firma y no deja nada en S3 si no coincide", async () => {
    const casos = [
      { nombre: "pdf.tar", tipo: "application/pdf", contenido: zip("x"), codigo: "tipo-no-permitido", estado: 415 },
      {
        nombre: "falso.zip",
        tipo: "application/zip",
        contenido: Buffer.from("MZ ejecutable"),
        codigo: "contenido-no-coincide",
        estado: 415,
      },
      {
        nombre: "falso.tar",
        tipo: "application/x-tar",
        contenido: zip("no es tar"),
        codigo: "contenido-no-coincide",
        estado: 415,
      },
      {
        nombre: "vacio.zip",
        tipo: "application/zip",
        contenido: new Uint8Array(),
        codigo: "archivo-vacio",
        estado: 400,
      },
    ];
    for (const caso of casos) {
      const error = await errorDe(
        exportaciones.subir({ clave: clave(caso.nombre), tipo: caso.tipo, contenido: deUnTrozo(caso.contenido) }),
      );
      expect(error, caso.nombre).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).codigo, caso.nombre).toBe(caso.codigo);
      expect((error as ErrorDeDominio).estado, caso.nombre).toBe(caso.estado);
      expect(await versionesDe(clave(caso.nombre)), caso.nombre).toEqual([]);
      expect(await subidasPendientes(clave(caso.nombre)), caso.nombre).toEqual([]);
    }
  });

  it("REQ-PLA-011: si el origen falla a mitad de la subida, la aborta y no queda objeto ni partes", async () => {
    async function* rotoALaMitad() {
      const primero = Buffer.alloc(9 * MB, 1);
      primero.write("ustar", 257, "latin1");
      yield primero;
      throw new Error("se cortó el empaquetado");
    }

    const error = await errorDe(
      exportaciones.subir({ clave: clave("rota.tar"), tipo: "application/x-tar", contenido: rotoALaMitad() }),
    );

    expect((error as Error).message).toBe("se cortó el empaquetado");
    expect(await versionesDe(clave("rota.tar"))).toEqual([]);
    expect(await subidasPendientes(clave("rota.tar"))).toEqual([]);
  });

  it("REQ-PLA-011: no apila otra versión sobre una exportación existente", async () => {
    const original = await exportaciones.subir({
      clave: clave("unica.zip"),
      tipo: "application/zip",
      contenido: deUnTrozo(zip("v1")),
    });

    const error = await errorDe(
      exportaciones.subir({ clave: clave("unica.zip"), tipo: "application/zip", contenido: deUnTrozo(zip("v2")) }),
    );

    expect((error as ErrorDeDominio).estado).toBe(409);
    expect((await versionesDe(clave("unica.zip"))).map((v) => v.VersionId)).toEqual([original.version]);
    expect(await subidasPendientes(clave("unica.zip"))).toEqual([]);
    await exportaciones.borrar(original);
  });
});

describe("borrar", () => {
  // Un DeleteObject sin VersionId dejaría una marca de borrado sobre la clave en vez de eliminar la versión (ADR 0015).
  it.each(["", "  "])(
    "REQ-PLA-011: con la versión %j, lanza version-invalida y no toca la clave: ni borra ni deja marca de borrado",
    async (version) => {
      const guardado = await exportaciones.subir({
        clave: clave(`borrar-version-vacia-${version.length}.zip`),
        tipo: "application/zip",
        contenido: deUnTrozo(zip("sigue ahí")),
      });

      const error = await errorDe(exportaciones.borrar({ clave: guardado.clave, version }));

      expect((error as ErrorDeDominio).codigo).toBe("version-invalida");
      expect((error as ErrorDeDominio).estado).toBe(400);
      const versiones = await versionesDe(guardado.clave);
      expect(versiones.map((v) => v.VersionId)).toEqual([guardado.version]);
      await exportaciones.borrar(guardado);
    },
  );

  it("REQ-PLA-011: elimina la versión, no solo agrega una marca de borrado: GetObject con la versión da 404", async () => {
    const guardado = await exportaciones.subir({
      clave: clave("entregada.zip"),
      tipo: "application/zip",
      contenido: deUnTrozo(zip("ya entregada")),
    });

    await exportaciones.borrar({ clave: guardado.clave, version: guardado.version });

    const error = await errorDe(
      s3.send(new GetObjectCommand({ Bucket, Key: guardado.clave, VersionId: guardado.version })),
    );
    expect((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode).toBe(404);
    expect(await versionesDe(guardado.clave)).toEqual([]);
  });
});

describe("existe", () => {
  // La misma regla que el check de version en modulos/exportacion (btrim(version) <> ''): una versión vacía es un dato
  // roto del llamador. Sin VersionId, HeadObject consultaría la última versión de la clave y daría true.
  it.each(["", "  "])(
    "REQ-PLA-011: con una clave subida y la versión %j, lanza version-invalida y no devuelve true",
    async (version) => {
      const guardado = await exportaciones.subir({
        clave: clave(`existe-version-vacia-${version.length}.zip`),
        tipo: "application/zip",
        contenido: deUnTrozo(zip("con versión real")),
      });

      const error = await errorDe(exportaciones.existe({ clave: guardado.clave, version }));

      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).codigo).toBe("version-invalida");
      expect((error as ErrorDeDominio).estado).toBe(400);
      await exportaciones.borrar(guardado);
    },
  );

  it("REQ-PLA-011: una versión recién subida existe y, después de borrarla, no", async () => {
    const guardado = await exportaciones.subir({
      clave: clave("existe.zip"),
      tipo: "application/zip",
      contenido: deUnTrozo(zip("por entregar")),
    });

    expect(await exportaciones.existe({ clave: guardado.clave, version: guardado.version })).toBe(true);

    await exportaciones.borrar(guardado);

    expect(await exportaciones.existe({ clave: guardado.clave, version: guardado.version })).toBe(false);
  });

  it("REQ-PLA-011: una versión inventada de una clave existente no existe", async () => {
    const guardado = await exportaciones.subir({
      clave: clave("con-otra-version.zip"),
      tipo: "application/zip",
      contenido: deUnTrozo(zip("la real")),
    });
    // Con el formato de los ids de versión de MinIO (un UUID), para que la respuesta sea «no existe» y no
    // «id mal formado».
    const inventada = randomUUID();

    expect(await exportaciones.existe({ clave: guardado.clave, version: inventada })).toBe(false);
    await exportaciones.borrar(guardado);
  });

  it("REQ-PLA-011: una clave que nunca se subió no existe", async () => {
    expect(await exportaciones.existe({ clave: clave("nunca-subida.zip"), version: randomUUID() })).toBe(false);
  });

  it("REQ-PLA-011: un error del almacén que no es «no existe» se propaga", async () => {
    // Credenciales equivocadas: S3 responde 403. No debe confundirse con un archivo borrado.
    const sinPermiso = crearAlmacenDeExportaciones(
      { ...config, credenciales: { accessKeyId: s3DePrueba.accessKeyId, secretAccessKey: "no-es-la-clave" } },
      configuracionDeExportacionesDesdeEntorno({}),
    );
    const guardado = await exportaciones.subir({
      clave: clave("sin-permiso.zip"),
      tipo: "application/zip",
      contenido: deUnTrozo(zip("reservada")),
    });

    const error = await errorDe(sinPermiso.existe({ clave: guardado.clave, version: guardado.version }));
    expect((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode).toBe(403);
    await exportaciones.borrar(guardado);
  });

  it("REQ-PLA-011: con un bucket que no existe, lanza un error que lo nombra y no devuelve false", async () => {
    // Un bucket mal configurado (o borrado) también da 404 al HeadObject: la descarga no debe decir «archivo no
    // disponible» (410) por un problema de configuración.
    const inexistente = `crm-pruebas-no-existe-${corrida.slice(0, 8)}`;
    const sinBucket = crearAlmacenDeExportaciones(
      { ...config, bucket: inexistente },
      configuracionDeExportacionesDesdeEntorno({}),
    );

    const error = await errorDe(sinBucket.existe({ clave: clave("cualquiera.zip"), version: randomUUID() }));

    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as Error).message).toContain(inexistente);
    expect((error as Error).message).toContain("no existe");
  });
});

describe("urlFirmada", () => {
  it("REQ-PLA-011: firma una URL de la versión exacta que descarga la exportación", async () => {
    const contenido = zip("para la CNRT");
    const guardado = await exportaciones.subir({
      clave: clave("descarga.zip"),
      tipo: "application/zip",
      contenido: deUnTrozo(contenido),
    });

    const url = await exportaciones.urlFirmada({ ...guardado, expiraEnSegundos: 60 });

    expect(url).toContain("X-Amz-Expires=60");
    const respuesta = await fetch(url);
    expect(respuesta.status).toBe(200);
    expect(Buffer.from(await respuesta.arrayBuffer())).toEqual(contenido);
    await exportaciones.borrar(guardado);
  });

  it.each(["", "  "])("REQ-PLA-011: con la versión %j, lanza version-invalida y no firma", async (version) => {
    const error = await errorDe(exportaciones.urlFirmada({ clave: clave("descarga.zip"), version }));

    expect((error as ErrorDeDominio).codigo).toBe("version-invalida");
    expect((error as ErrorDeDominio).estado).toBe(400);
  });

  it.each([0, 3601])("rechaza una expiración de %s segundos", async (expiraEnSegundos) => {
    const error = await errorDe(exportaciones.urlFirmada({ clave: clave("x.zip"), version: "v", expiraEnSegundos }));
    expect((error as ErrorDeDominio).codigo).toBe("expiracion-invalida");
  });
});

describe("aislamiento entre almacenes", () => {
  it("REQ-PLA-011: el almacén de exportaciones acepta solo claves exportaciones/*", async () => {
    const ajena = `pruebas/${corrida}/fuera.zip`;
    const errores = [
      await errorDe(exportaciones.subir({ clave: ajena, tipo: "application/zip", contenido: deUnTrozo(zip("x")) })),
      await errorDe(exportaciones.urlFirmada({ clave: ajena, version: "v" })),
      await errorDe(exportaciones.borrar({ clave: ajena, version: "v" })),
      await errorDe(exportaciones.existe({ clave: ajena, version: "v" })),
      await errorDe(
        exportaciones.subir({ clave: "exportaciones", tipo: "application/zip", contenido: deUnTrozo(zip("x")) }),
      ),
    ];
    for (const error of errores) {
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).codigo).toBe("clave-de-otro-almacen");
    }
    expect(await versionesDe(ajena)).toEqual([]);
  });

  it("REQ-PLA-011: el almacén común no sube, lee ni firma una clave de exportaciones", async () => {
    const guardado = await exportaciones.subir({
      clave: clave("reservada.zip"),
      tipo: "application/zip",
      contenido: deUnTrozo(zip("reservada")),
    });

    const errores = [
      await errorDe(
        comun.subir({
          clave: clave("otra.pdf"),
          tipo: "application/pdf",
          contenido: new TextEncoder().encode("%PDF-"),
        }),
      ),
      await errorDe(comun.leer(guardado)),
      await errorDe(comun.urlFirmada(guardado)),
    ];

    for (const error of errores) {
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).codigo).toBe("clave-de-otro-almacen");
    }
    expect(await versionesDe(clave("otra.pdf"))).toEqual([]);
    await exportaciones.borrar(guardado);
  });
});

describe("prepararBucket", () => {
  it("REQ-PLA-011: configura el vencimiento del prefijo: la versión actual vence y la anterior se elimina", async () => {
    const reglas = (await s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket }))).Rules ?? [];
    const regla = reglas.find((r) => r.ID === REGLA_DE_VENCIMIENTO);

    expect(regla).toMatchObject({
      Status: "Enabled",
      Filter: { Prefix: "exportaciones/" },
      Expiration: { Days: 7 },
      NoncurrentVersionExpiration: { NoncurrentDays: 1 },
    });
  });

  it("REQ-PLA-011: con una regla ajena cargada antes, después de prepararBucket siguen la ajena y la de vencimiento", async () => {
    const ajena = {
      ID: "otra-regla",
      Status: "Enabled" as const,
      Filter: { Prefix: "temporales/" },
      Expiration: { Days: 3 },
    };
    const actuales = (await s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket }))).Rules ?? [];
    await s3.send(
      new PutBucketLifecycleConfigurationCommand({ Bucket, LifecycleConfiguration: { Rules: [...actuales, ajena] } }),
    );

    await exportaciones.prepararBucket();
    await exportaciones.prepararBucket();

    const reglas = (await s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket }))).Rules ?? [];
    expect(reglas.map((r) => r.ID).sort()).toEqual([REGLA_DE_VENCIMIENTO, "otra-regla"].sort());
    expect(reglas.find((r) => r.ID === "otra-regla")).toMatchObject({
      Status: "Enabled",
      Filter: { Prefix: "temporales/" },
      Expiration: { Days: 3 },
    });
  });

  describe.each(["COMPLIANCE", "GOVERNANCE"] as const)("sobre un bucket con retención %s por defecto", (Mode) => {
    const conRetencion = { ...config, bucket: `crm-pruebas-ret-${Mode.toLowerCase()}-${corrida.slice(0, 8)}` };
    const almacen = crearAlmacenDeExportaciones(
      conRetencion,
      configuracionDeExportacionesDesdeEntorno({ ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "7" }),
    );

    beforeAll(async () => {
      await s3.send(new CreateBucketCommand({ Bucket: conRetencion.bucket, ObjectLockEnabledForBucket: true }));
      await s3.send(
        new PutObjectLockConfigurationCommand({
          Bucket: conRetencion.bucket,
          ObjectLockConfiguration: {
            ObjectLockEnabled: "Enabled",
            Rule: { DefaultRetention: { Mode, Days: 1 } },
          },
        }),
      );
    });

    it(`REQ-PLA-011: prepararBucket se niega, nombra la retención ${Mode} y no escribe reglas de ciclo de vida`, async () => {
      const error = await errorDe(almacen.prepararBucket());

      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      expect((error as Error).message).toContain(conRetencion.bucket);
      expect((error as Error).message).toContain(`retención por defecto ${Mode}`);
      expect((error as Error).message).toContain(JSON.stringify({ Mode, Days: 1 }));
      expect((error as Error).message).toContain("no se podrían borrar");
      const ciclo = await errorDe(s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket: conRetencion.bucket })));
      expect((ciclo as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode).toBe(404);
      // No toca la configuración de bloqueo del bucket.
      const bloqueo = await s3.send(new GetObjectLockConfigurationCommand({ Bucket: conRetencion.bucket }));
      expect(bloqueo.ObjectLockConfiguration?.Rule?.DefaultRetention).toEqual({ Mode, Days: 1 });
    });
  });

  it("REQ-PLA-011: el vencimiento se configura por entorno, 30 días por omisión", () => {
    expect(configuracionDeExportacionesDesdeEntorno({})).toEqual({ vencimientoDias: 30, kmsKeyId: undefined });
    expect(
      configuracionDeExportacionesDesdeEntorno({
        ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "3",
        ARCHIVOS_S3_KMS_KEY_ID: "clave-kms",
      }),
    ).toEqual({ vencimientoDias: 3, kmsKeyId: "clave-kms" });
    expect(() => configuracionDeExportacionesDesdeEntorno({ ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "0" })).toThrow(
      "ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS",
    );
  });
});
