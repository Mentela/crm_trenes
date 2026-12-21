// Integración contra un S3 real (MinIO con bloqueo de objetos en Docker, ver pruebas.ts), nunca un mock.
// Los objetos quedan en modo compliance y no se pueden borrar: los tests usan un bucket propio, claves nuevas en cada
// corrida y una retención de 1 día.
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  GetObjectLockConfigurationCommand,
  GetObjectRetentionCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  PutObjectRetentionCommand,
  type S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CODIGO_DE_VERSIONES_EXCEDIDAS,
  crearAlmacen,
  crearClienteS3,
  esErrorDeVersionesExcedidas,
  MAXIMO_DE_VERSIONES_POR_CLAVE,
} from "./almacen.ts";
import { CODIGO_DE_ANCLAS_EXCEDIDAS } from "./anclas.ts";
import { configuracionDesdeEntorno } from "./configuracion.ts";
import { levantarS3DePrueba } from "./pruebas.ts";
import { huellaSha256 } from "./validacion.ts";

// Endpoint y credenciales: un MinIO propio de esta corrida (pruebas.ts), o el S3 de ARCHIVOS_S3_ENDPOINT y
// ARCHIVOS_S3_*_KEY* si el entorno lo define. El bucket y la retención son siempre los de prueba, aunque el entorno
// traiga otros: un test nunca debe dejar objetos bloqueados por 60 años en un bucket real.
const s3DePrueba = await levantarS3DePrueba();
afterAll(() => s3DePrueba.detener());
const config = configuracionDesdeEntorno({
  ARCHIVOS_S3_ENDPOINT: s3DePrueba.endpoint,
  ARCHIVOS_S3_ACCESS_KEY_ID: s3DePrueba.accessKeyId,
  ARCHIVOS_S3_SECRET_ACCESS_KEY: s3DePrueba.secretAccessKey,
  ARCHIVOS_S3_BUCKET: "crm-pruebas-archivos",
  ARCHIVOS_RETENCION_DIAS: "1",
  ARCHIVOS_TAMANO_MAXIMO_MB: "1",
});
const almacen = crearAlmacen(config);
const s3 = crearClienteS3(config);

const corrida = randomUUID();
const clave = (nombre: string) => `pruebas/${corrida}/${nombre}`;
const pdf = (texto: string) => new TextEncoder().encode(`%PDF-1.7\n${texto}\n`);
const UN_DIA = 24 * 60 * 60 * 1000;
/**
 * Cuánto puede correrse el reloj del servidor S3 respecto del de este proceso al comparar `modificadoEn`: el
 * `LastModified` lo pone S3, no el test. Con el MinIO que levanta `levantarS3DePrueba` en Docker son la misma máquina,
 * pero con Docker Desktop o WSL2 el reloj de la VM puede correrse unos segundos respecto del anfitrión. Con un S3
 * externo (ARCHIVOS_S3_ENDPOINT) el desfase no tiene cota: si supera este margen, el test falla diciendo que el reloj
 * de ese S3 está corrido, y no se agranda el margen para que pase.
 */
const MARGEN_DEL_RELOJ_DE_S3_MS = 5_000;

/**
 * Cómo rechaza S3 una operación sobre una versión en compliance: AWS responde 403 AccessDenied y MinIO
 * 400 InvalidRequest ("Object is WORM protected"). Cualquiera de los dos vale; el test verifica además que
 * la versión sigue intacta.
 */
function rechazoPorBloqueo(error: unknown): boolean {
  const s3Error = error as { $metadata?: { httpStatusCode?: number }; message?: string; name?: string };
  const estado = s3Error.$metadata?.httpStatusCode;
  return (
    (estado === 403 && s3Error.name === "AccessDenied") ||
    (estado === 400 && /WORM protected/.test(s3Error.message ?? ""))
  );
}

/**
 * Todas las versiones y marcas de borrado de una clave exacta. Leer la versión "null" no alcanza para probar que no
 * hubo escritura: en un bucket versionado da 404 aunque la clave tenga otras versiones.
 */
async function versionesDe(Key: string): Promise<string[]> {
  const respuesta = await s3.send(new ListObjectVersionsCommand({ Bucket: config.bucket, Prefix: Key }));
  return [...(respuesta.Versions ?? []), ...(respuesta.DeleteMarkers ?? [])]
    .filter((version) => version.Key === Key)
    .map((version) => version.VersionId ?? "");
}

async function errorDe(promesa: Promise<unknown>): Promise<unknown> {
  try {
    await promesa;
  } catch (error) {
    return error;
  }
  throw new Error("se esperaba que la operación fallara");
}

beforeAll(async () => {
  await almacen.prepararBucket();
});

describe("subir", () => {
  it("REQ-PLA-008: un archivo subido devuelve su huella SHA-256 y queda en modo compliance", async () => {
    const contenido = pdf("orden de servicio 1");
    const antes = Date.now();

    const guardado = await almacen.subir({ clave: clave("orden-1.pdf"), tipo: "application/pdf", contenido });

    expect(guardado.huella).toBe(huellaSha256(contenido));
    expect(guardado).toMatchObject({
      clave: clave("orden-1.pdf"),
      tipo: "application/pdf",
      tamano: contenido.length,
      modoBloqueo: "COMPLIANCE",
    });
    expect(guardado.version).toMatch(/\S+/);
    expect(guardado.bloqueadoHasta.getTime()).toBeGreaterThanOrEqual(antes + UN_DIA - 1000);

    const retencion = await s3.send(
      new GetObjectRetentionCommand({ Bucket: config.bucket, Key: guardado.clave, VersionId: guardado.version }),
    );
    expect(retencion.Retention?.Mode).toBe("COMPLIANCE");
    expect(retencion.Retention?.RetainUntilDate?.getTime()).toBeGreaterThanOrEqual(antes + UN_DIA - 1000);
  });

  it("REQ-PLA-008: sobrescribir un archivo existente por el almacén falla con conflicto y el original sigue igual", async () => {
    const original = await almacen.subir({
      clave: clave("orden-2.pdf"),
      tipo: "application/pdf",
      contenido: pdf("v1"),
    });

    const error = await errorDe(
      almacen.subir({ clave: clave("orden-2.pdf"), tipo: "application/pdf", contenido: pdf("v2 adulterada") }),
    );

    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect((error as ErrorDeDominio).estado).toBe(409);
    const leido = await almacen.leer({ clave: original.clave, version: original.version });
    expect(leido.huella).toBe(original.huella);
  });

  it("REQ-PLA-008: borrar una versión bloqueada directo en S3 falla", async () => {
    const guardado = await almacen.subir({ clave: clave("orden-3.pdf"), tipo: "application/pdf", contenido: pdf("3") });

    const error = await errorDe(
      s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: guardado.clave, VersionId: guardado.version })),
    );

    expect(rechazoPorBloqueo(error), String(error)).toBe(true);
    const leido = await almacen.leer({ clave: guardado.clave, version: guardado.version });
    expect(leido.huella).toBe(guardado.huella);
  });

  it("REQ-PLA-008: acortar la retención o pasarla a modo governance falla", async () => {
    const guardado = await almacen.subir({ clave: clave("orden-4.pdf"), tipo: "application/pdf", contenido: pdf("4") });

    const cambiarRetencion = (Mode: "GOVERNANCE" | "COMPLIANCE") =>
      errorDe(
        s3.send(
          new PutObjectRetentionCommand({
            Bucket: config.bucket,
            Key: guardado.clave,
            VersionId: guardado.version,
            BypassGovernanceRetention: true,
            Retention: { Mode, RetainUntilDate: new Date(Date.now() + 60_000) },
          }),
        ),
      );

    const aGovernance = await cambiarRetencion("GOVERNANCE");
    const acortada = await cambiarRetencion("COMPLIANCE");

    expect(rechazoPorBloqueo(aGovernance), String(aGovernance)).toBe(true);
    expect(rechazoPorBloqueo(acortada), String(acortada)).toBe(true);
    const retencion = await s3.send(
      new GetObjectRetentionCommand({ Bucket: config.bucket, Key: guardado.clave, VersionId: guardado.version }),
    );
    expect(retencion.Retention?.Mode).toBe("COMPLIANCE");
    expect(retencion.Retention?.RetainUntilDate?.getTime()).toBe(guardado.bloqueadoHasta.getTime());
  });

  it("REQ-PLA-008: una escritura directa sobre la misma clave no altera la versión bloqueada", async () => {
    const guardado = await almacen.subir({ clave: clave("orden-5.pdf"), tipo: "application/pdf", contenido: pdf("5") });

    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: guardado.clave,
        Body: pdf("5 adulterada"),
        ContentType: "application/pdf",
      }),
    );

    const leido = await almacen.leer({ clave: guardado.clave, version: guardado.version });
    expect(leido.huella).toBe(guardado.huella);
    expect(new TextDecoder().decode(leido.contenido)).toContain("5\n");
  });

  it("REQ-PLA-008: rechaza tipos no permitidos y tamaños sobre el límite sin escribir en S3", async () => {
    const ejecutable = await errorDe(
      almacen.subir({
        clave: clave("virus.exe"),
        tipo: "application/x-msdownload",
        contenido: Uint8Array.from([0x4d, 0x5a]),
      }),
    );
    expect((ejecutable as ErrorDeDominio).codigo).toBe("tipo-no-permitido");

    const grande = new Uint8Array(1024 * 1024 + 1);
    grande.set(pdf("grande"));
    const demasiado = await errorDe(
      almacen.subir({ clave: clave("grande.pdf"), tipo: "application/pdf", contenido: grande }),
    );
    expect((demasiado as ErrorDeDominio).codigo).toBe("archivo-demasiado-grande");

    expect(await versionesDe(clave("virus.exe"))).toEqual([]);
    expect(await versionesDe(clave("grande.pdf"))).toEqual([]);
    // Control: la misma consulta sí ve la versión de un archivo aceptado, así que la lista vacía no es vacua.
    const aceptado = await almacen.subir({
      clave: clave("chico.pdf"),
      tipo: "application/pdf",
      contenido: pdf("chico"),
    });
    expect(await versionesDe(clave("chico.pdf"))).toEqual([aceptado.version]);
  });

  it("rechaza una clave inválida", async () => {
    const error = await errorDe(almacen.subir({ clave: "../fuera.pdf", tipo: "application/pdf", contenido: pdf("x") }));
    expect((error as ErrorDeDominio).codigo).toBe("clave-invalida");
  });
});

describe("subir con señal (T1-309)", () => {
  /**
   * Un S3 que responde 503 a todo y cuenta cada pedido HTTP que le llega. El cliente es el de `crearClienteS3`, con su
   * manejador HTTP y su estrategia de reintentos reales: lo que se cuenta son los intentos que de verdad salen.
   */
  async function s3QueFallaYCuenta(alResponder?: (intento: number) => void) {
    let intentos = 0;
    const servidor = createServer((pedido, respuesta) => {
      intentos += 1;
      const intento = intentos;
      pedido.resume();
      pedido.on("end", () => {
        // 503 es transitorio para el SDK: lo reintenta hasta maxAttempts.
        respuesta.writeHead(503, { "content-type": "application/xml" });
        respuesta.end("<Error><Code>ServiceUnavailable</Code><Message>no disponible</Message></Error>", () =>
          alResponder?.(intento),
        );
      });
    });
    await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
    const { port } = servidor.address() as AddressInfo;
    const almacenFalso = crearAlmacen({
      ...config,
      endpoint: `http://127.0.0.1:${port}`,
      credenciales: { accessKeyId: "prueba", secretAccessKey: "prueba" },
    });
    return {
      almacen: almacenFalso,
      intentos: () => intentos,
      cerrar: () => new Promise<void>((listo) => servidor.close(() => listo())),
    };
  }

  it("REQ-PLA-003: con la señal ya abortada, subir lanza sin mandar ningún pedido y no deja objeto", async () => {
    const cliente = crearClienteS3(config);
    const comandos: string[] = [];
    cliente.middlewareStack.add(
      (siguiente, contexto) => async (argumentos) => {
        comandos.push(String(contexto.commandName));
        return siguiente(argumentos);
      },
      { step: "initialize", name: "registrarComandos" },
    );
    const conCliente = crearAlmacen(config, undefined, cliente);
    const vencida = AbortSignal.abort(new Error("plazo vencido"));

    const error = await errorDe(
      conCliente.subir(
        { clave: clave("abortada.pdf"), tipo: "application/pdf", contenido: pdf("abortada") },
        {
          signal: vencida,
        },
      ),
    );

    expect((error as Error).message).toBe("plazo vencido");
    expect(comandos).toEqual([]);
    expect(await versionesDe(clave("abortada.pdf"))).toEqual([]);
  });

  it("REQ-PLA-003: abortar después del primer intento corta los reintentos del cliente: un solo intento y subir rechaza con el aborto", async () => {
    const plazo = new AbortController();
    const s3Falso = await s3QueFallaYCuenta((intento) => {
      if (intento === 1) plazo.abort(new Error("plazo vencido"));
    });
    try {
      const error = await errorDe(
        s3Falso.almacen.subir(
          { clave: clave("cortada.pdf"), tipo: "application/pdf", contenido: pdf("cortada") },
          {
            signal: plazo.signal,
          },
        ),
      );

      expect(plazo.signal.aborted).toBe(true);
      expect((error as Error).name).toMatch(/Abort/);
      // Margen para que un reintento tardío llegue al servidor si el corte no funcionara.
      await new Promise((listo) => setTimeout(listo, 1_000));
      expect(s3Falso.intentos()).toBe(1);
    } finally {
      await s3Falso.cerrar();
    }
  });

  it("REQ-PLA-003: sin señal, el mismo cliente hace los maxAttempts intentos de siempre", async () => {
    const s3Falso = await s3QueFallaYCuenta();
    try {
      const error = await errorDe(
        s3Falso.almacen.subir({ clave: clave("reintentada.pdf"), tipo: "application/pdf", contenido: pdf("r") }),
      );

      expect((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode).toBe(503);
      expect(s3Falso.intentos()).toBe(await crearClienteS3(config).config.maxAttempts());
      expect(s3Falso.intentos()).toBe(3);
    } finally {
      await s3Falso.cerrar();
    }
  });
});

describe("leer", () => {
  it("REQ-PLA-008: devuelve el contenido de la versión pedida con su huella verificada", async () => {
    const contenido = pdf("acta de descargo");
    const guardado = await almacen.subir({ clave: clave("acta.pdf"), tipo: "application/pdf", contenido });

    const leido = await almacen.leer({ clave: guardado.clave, version: guardado.version });

    expect(Buffer.from(leido.contenido).equals(Buffer.from(contenido))).toBe(true);
    expect(leido).toMatchObject({ huella: guardado.huella, tipo: "application/pdf", tamano: contenido.length });
  });

  it("un archivo o versión que no existe es 404", async () => {
    const error = await errorDe(
      almacen.leer({ clave: clave("no-existe.pdf"), version: "00000000-0000-0000-0000-000000000000" }),
    );
    expect((error as ErrorDeDominio).estado).toBe(404);
    expect((error as ErrorDeDominio).codigo).toBe("no-encontrado");
  });

  // Una versión vacía es un dato roto del llamador, no un archivo que no está: sin la validación, GetObject recibiría
  // un VersionId vacío.
  it.each(["", "  "])("REQ-PLA-011: con la versión %j, lanza version-invalida y no lee", async (version) => {
    const guardado = await almacen.subir({
      clave: clave(`leer-version-vacia-${version.length}.pdf`),
      tipo: "application/pdf",
      contenido: pdf("con versión real"),
    });

    const error = await errorDe(almacen.leer({ clave: guardado.clave, version }));

    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect((error as ErrorDeDominio).codigo).toBe("version-invalida");
    expect((error as ErrorDeDominio).estado).toBe(400);
  });

  it("un id de versión con formato inválido también es 404", async () => {
    const error = await errorDe(almacen.leer({ clave: clave("no-existe.pdf"), version: "v" }));
    expect((error as ErrorDeDominio).codigo).toBe("no-encontrado");
  });

  it("REQ-PLA-008: un objeto cuyo contenido no coincide con su huella registrada se rechaza", async () => {
    const respuesta = await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: clave("huella-falsa.pdf"),
        Body: pdf("otro contenido"),
        ContentType: "application/pdf",
        Metadata: { sha256: huellaSha256(pdf("contenido original")) },
      }),
    );

    const error = await errorDe(almacen.leer({ clave: clave("huella-falsa.pdf"), version: respuesta.VersionId ?? "" }));

    expect((error as ErrorDeDominio).codigo).toBe("huella-no-coincide");
    expect((error as ErrorDeDominio).estado).toBe(500);
  });

  it("un objeto sin huella registrada no se acepta como evidencia", async () => {
    const respuesta = await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: clave("sin-huella.pdf"),
        Body: pdf("x"),
        ContentType: "application/pdf",
      }),
    );
    const error = await errorDe(almacen.leer({ clave: clave("sin-huella.pdf"), version: respuesta.VersionId ?? "" }));
    expect((error as ErrorDeDominio).codigo).toBe("huella-no-coincide");
  });
});

describe("consultar", () => {
  it("REQ-PLA-008: un archivo recién subido se encuentra por su clave con su versión, su huella, su tipo, su tamaño, su retención COMPLIANCE y su fecha de escritura en S3", async () => {
    const contenido = pdf("foto que llegó");
    // LastModified viene truncado al segundo: el piso es la hora de antes truncada.
    const antes = Math.floor(Date.now() / 1000) * 1000;
    const guardado = await almacen.subir({ clave: clave("consultar/llego.pdf"), tipo: "application/pdf", contenido });
    const despues = Date.now();

    const consultado = await almacen.consultar(guardado.clave);

    expect(consultado).toEqual({
      clave: guardado.clave,
      version: guardado.version,
      huella: guardado.huella,
      tipo: "application/pdf",
      tamano: contenido.length,
      modoBloqueo: "COMPLIANCE",
      bloqueadoHasta: guardado.bloqueadoHasta,
      modificadoEn: expect.any(Date),
    });
    const modificadoEn = consultado?.modificadoEn.getTime() ?? Number.NaN;
    expect(
      modificadoEn >= antes - MARGEN_DEL_RELOJ_DE_S3_MS && modificadoEn <= despues + MARGEN_DEL_RELOJ_DE_S3_MS,
      `modificadoEn (${consultado?.modificadoEn.toISOString()}) está a más de ${MARGEN_DEL_RELOJ_DE_S3_MS} ms de la ` +
        `subida (${new Date(antes).toISOString()} a ${new Date(despues).toISOString()}): el reloj del S3 ` +
        `${process.env.ARCHIVOS_S3_ENDPOINT ? `externo (${process.env.ARCHIVOS_S3_ENDPOINT}) ` : ""}está corrido`,
    ).toBe(true);
  });

  it("REQ-PLA-008: un objeto escrito directo en S3 sin retención da modoBloqueo y bloqueadoHasta null, no se confunde con uno bloqueado", async () => {
    const contenido = pdf("sin retención");
    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: clave("consultar/sin-retencion.pdf"),
        Body: contenido,
        ContentType: "application/pdf",
        Metadata: { sha256: huellaSha256(contenido) },
      }),
    );

    const consultado = await almacen.consultar(clave("consultar/sin-retencion.pdf"));

    expect(consultado).toMatchObject({
      huella: huellaSha256(contenido),
      modoBloqueo: null,
      bloqueadoHasta: null,
    });
    expect(consultado?.modificadoEn).toBeInstanceOf(Date);
  });

  it("REQ-PLA-008: un objeto escrito directo con retención GOVERNANCE da ese modo y su fecha", async () => {
    const contenido = pdf("governance");
    const hasta = new Date(Math.ceil((Date.now() + UN_DIA) / 1000) * 1000);
    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: clave("consultar/governance.pdf"),
        Body: contenido,
        ContentType: "application/pdf",
        Metadata: { sha256: huellaSha256(contenido) },
        ChecksumSHA256: createHash("sha256").update(contenido).digest("base64"),
        ObjectLockMode: "GOVERNANCE",
        ObjectLockRetainUntilDate: hasta,
      }),
    );

    const consultado = await almacen.consultar(clave("consultar/governance.pdf"));

    expect(consultado).toMatchObject({ modoBloqueo: "GOVERNANCE", bloqueadoHasta: hasta });
  });

  it("REQ-PLA-008: el tipo es el ContentType que guardó S3, tal cual, aunque no coincida con la extensión", async () => {
    const contenido = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: clave("consultar/foto.jpg"),
        Body: contenido,
        ContentType: "application/octet-stream",
        Metadata: { sha256: huellaSha256(contenido) },
      }),
    );

    const consultado = await almacen.consultar(clave("consultar/foto.jpg"));

    expect(consultado?.tipo).toBe("application/octet-stream");
  });

  it("REQ-PLA-008: una falla al leer la retención que no es «sin retención» se propaga y no da null", async () => {
    const guardado = await almacen.subir({
      clave: clave("consultar/retencion-prohibida.pdf"),
      tipo: "application/pdf",
      contenido: pdf("retención sin permiso"),
    });
    // Cliente real contra MinIO salvo GetObjectRetention, que responde como S3 a una credencial sin
    // s3:GetObjectRetention (403 AccessDenied): el root de MinIO no admite quitarse un permiso.
    const cliente = crearClienteS3(config);
    cliente.middlewareStack.add(
      (siguiente, contexto) => async (argumentos) => {
        if (contexto.commandName === "GetObjectRetentionCommand") {
          throw new S3ServiceException({
            name: "AccessDenied",
            $fault: "client",
            $metadata: { httpStatusCode: 403 },
            message: "Access Denied.",
          });
        }
        return siguiente(argumentos);
      },
      { step: "initialize", name: "negarRetencion" },
    );

    const error = await errorDe(crearAlmacen(config, undefined, cliente).consultar(guardado.clave));

    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as { name?: string }).name).toBe("AccessDenied");
    expect((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode).toBe(403);
  });

  it("REQ-PLA-008: si la cabecera viene sin LastModified, lanza un error del almacén y no inventa una fecha", async () => {
    const guardado = await almacen.subir({
      clave: clave("consultar/sin-fecha.pdf"),
      tipo: "application/pdf",
      contenido: pdf("sin fecha"),
    });
    const cliente = crearClienteS3(config);
    cliente.middlewareStack.add(
      (siguiente, contexto) => async (argumentos) => {
        const resultado = await siguiente(argumentos);
        if (contexto.commandName === "HeadObjectCommand")
          delete (resultado.output as { LastModified?: Date }).LastModified;
        return resultado;
      },
      { step: "initialize", name: "quitarLastModified" },
    );

    const error = await errorDe(crearAlmacen(config, undefined, cliente).consultar(guardado.clave));

    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as Error).message).toContain("LastModified");
  });

  it("REQ-PLA-008: una clave que nunca se subió da null", async () => {
    expect(await almacen.consultar(clave("consultar/nunca-subida.pdf"))).toBeNull();
  });

  it("REQ-PLA-008: un objeto sin la huella que guarda subir es un error, no un archivo válido", async () => {
    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: clave("consultar/sin-huella.pdf"),
        Body: pdf("x"),
        ContentType: "application/pdf",
      }),
    );

    const error = await errorDe(almacen.consultar(clave("consultar/sin-huella.pdf")));

    expect((error as ErrorDeDominio).codigo).toBe("archivo-sin-huella");
  });

  it("REQ-PLA-008: un error de credenciales se propaga y no se confunde con un archivo que no llegó", async () => {
    const guardado = await almacen.subir({
      clave: clave("consultar/sin-permiso.pdf"),
      tipo: "application/pdf",
      contenido: pdf("reservada"),
    });
    const ajeno = crearAlmacen({
      ...config,
      credenciales: { accessKeyId: config.credenciales?.accessKeyId ?? "crm", secretAccessKey: "otra-clave" },
    });

    const error = await errorDe(ajeno.consultar(guardado.clave));

    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode).toBe(403);
  });

  it("REQ-PLA-008: con un bucket que no existe, lanza un error que lo nombra y no devuelve null", async () => {
    const inexistente = `crm-pruebas-no-existe-${corrida.slice(0, 8)}`;

    const error = await errorDe(
      crearAlmacen({ ...config, bucket: inexistente }).consultar(clave("consultar/cualquiera.pdf")),
    );

    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as Error).message).toContain(inexistente);
    expect((error as Error).message).toContain("no existe");
  });

  it("rechaza una clave inválida como subir", async () => {
    const error = await errorDe(almacen.consultar("../fuera.pdf"));
    expect((error as ErrorDeDominio).codigo).toBe("clave-invalida");
  });
});

describe("versionesDe", () => {
  /** Cliente real que anota cada comando que manda: para probar que una clave rechazada no llega a S3. */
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

  it("REQ-BIE-006: una clave con una sola versión la lista con su VersionId, su LastModified y su retención COMPLIANCE", async () => {
    const guardado = await almacen.subir({
      clave: clave("versiones/acta-1.pdf"),
      tipo: "application/pdf",
      contenido: pdf("acta 1"),
    });

    const versiones = await almacen.versionesDe(guardado.clave);

    expect(versiones).toHaveLength(1);
    expect(versiones[0]).toMatchObject({
      clave: guardado.clave,
      version: guardado.version,
      marcaDeBorrado: false,
      ultima: true,
      retencion: { estado: "bloqueada", modo: "COMPLIANCE", hasta: guardado.bloqueadoHasta },
    });
    expect(versiones[0]?.modificado).toBeInstanceOf(Date);
  });

  it("REQ-BIE-006: con una marca de borrado encima (DeleteObject directo) aparecen la marca, que es la última, y la versión retenida", async () => {
    const guardado = await almacen.subir({
      clave: clave("versiones/acta-borrada.pdf"),
      tipo: "application/pdf",
      contenido: pdf("acta borrada"),
    });
    // Sin VersionId, S3 no borra nada en un bucket versionado: apila una marca de borrado encima (aun en COMPLIANCE).
    const borrado = await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: guardado.clave }));
    expect(borrado.DeleteMarker).toBe(true);
    // Para HeadObject la clave ya «no existe»: es lo que confundía la conciliación del acta (T1-217, T1-299).
    expect(await almacen.consultar(guardado.clave)).toBeNull();

    const versiones = await almacen.versionesDe(guardado.clave);

    expect(versiones).toHaveLength(2);
    const marca = versiones.find((v) => v.marcaDeBorrado);
    const retenida = versiones.find((v) => !v.marcaDeBorrado);
    expect(marca).toMatchObject({ clave: guardado.clave, version: borrado.VersionId, ultima: true });
    // Una marca no tiene contenido ni retención: solo estos campos.
    expect(Object.keys(marca ?? {}).sort()).toEqual(["clave", "marcaDeBorrado", "modificado", "ultima", "version"]);
    expect(marca?.modificado).toBeInstanceOf(Date);
    expect(retenida).toMatchObject({
      clave: guardado.clave,
      version: guardado.version,
      ultima: false,
      retencion: { estado: "bloqueada", modo: "COMPLIANCE", hasta: guardado.bloqueadoHasta },
    });
  });

  it("REQ-BIE-006: una clave que nunca existió da una lista vacía", async () => {
    expect(await almacen.versionesDe(clave("versiones/nunca-subida.pdf"))).toEqual([]);
  });

  it("REQ-BIE-006: solo lista la clave exacta, no las que la tienen de prefijo", async () => {
    const guardado = await almacen.subir({
      clave: clave("versiones/acta-2.pdf"),
      tipo: "application/pdf",
      contenido: pdf("acta 2"),
    });
    await almacen.subir({
      clave: clave("versiones/acta-2.pdf.firmado"),
      tipo: "application/pdf",
      contenido: pdf("otra clave con el mismo prefijo"),
    });

    const versiones = await almacen.versionesDe(guardado.clave);

    expect(versiones.map((v) => v.clave)).toEqual([guardado.clave]);
  });

  it("REQ-BIE-006: una versión escrita directo sin retención lo dice, y no se confunde con una bloqueada", async () => {
    const Key = clave("versiones/sin-retencion.pdf");
    await s3.send(new PutObjectCommand({ Bucket: config.bucket, Key, Body: pdf("x"), ContentType: "application/pdf" }));

    const versiones = await almacen.versionesDe(Key);

    expect(versiones).toHaveLength(1);
    expect(versiones[0]).toMatchObject({ marcaDeBorrado: false, retencion: { estado: "sin-retencion" } });
  });

  it("REQ-BIE-006: sin permiso para leer la retención (403), la versión sale igual y dice que la retención no está disponible", async () => {
    const guardado = await almacen.subir({
      clave: clave("versiones/retencion-prohibida.pdf"),
      tipo: "application/pdf",
      contenido: pdf("retención sin permiso"),
    });
    // Cliente real contra MinIO salvo GetObjectRetention, que responde como S3 a una credencial sin
    // s3:GetObjectRetention (403 AccessDenied): el root de MinIO no admite quitarse un permiso.
    const cliente = crearClienteS3(config);
    cliente.middlewareStack.add(
      (siguiente, contexto) => async (argumentos) => {
        if (contexto.commandName === "GetObjectRetentionCommand") {
          throw new S3ServiceException({
            name: "AccessDenied",
            $fault: "client",
            $metadata: { httpStatusCode: 403 },
            message: "Access Denied.",
          });
        }
        return siguiente(argumentos);
      },
      { step: "initialize", name: "negarRetencion" },
    );

    const versiones = await crearAlmacen(config, undefined, cliente).versionesDe(guardado.clave);

    expect(versiones).toHaveLength(1);
    expect(versiones[0]).toMatchObject({ version: guardado.version, retencion: { estado: "sin-permiso" } });
  });

  it("REQ-BIE-006: otra falla al leer la retención (no 403 ni «sin retención») se propaga", async () => {
    const guardado = await almacen.subir({
      clave: clave("versiones/retencion-falla.pdf"),
      tipo: "application/pdf",
      contenido: pdf("retención con falla"),
    });
    const cliente = crearClienteS3(config);
    cliente.middlewareStack.add(
      (siguiente, contexto) => async (argumentos) => {
        if (contexto.commandName === "GetObjectRetentionCommand") throw new Error("se cortó la red");
        return siguiente(argumentos);
      },
      { step: "initialize", name: "fallarRetencion" },
    );

    const error = await errorDe(crearAlmacen(config, undefined, cliente).versionesDe(guardado.clave));

    expect((error as Error).message).toBe("se cortó la red");
  });

  it("REQ-BIE-006: una entrada del listado sin clave es un error y no corta el listado en silencio", async () => {
    const Key = clave("versiones/sin-clave.pdf");
    const fecha = new Date("2026-12-15T12:00:00Z");
    // Cliente que responde el listado como un servidor roto: la primera página, truncada, trae una entrada sin Key;
    // la segunda, otra versión de la misma clave. Sin el error, esa segunda versión se perdería sin aviso.
    const cliente = crearClienteS3(config);
    const pedidos: unknown[] = [];
    cliente.middlewareStack.add(
      (siguiente, contexto) => async (argumentos) => {
        if (contexto.commandName === "GetObjectRetentionCommand") {
          return { output: { $metadata: {} }, response: {} } as never;
        }
        if (contexto.commandName !== "ListObjectVersionsCommand") return siguiente(argumentos);
        pedidos.push(argumentos.input);
        const output =
          pedidos.length === 1
            ? {
                IsTruncated: true,
                NextKeyMarker: Key,
                NextVersionIdMarker: "zz",
                Versions: [
                  { Key, VersionId: "v1", LastModified: fecha, IsLatest: false },
                  { VersionId: "zz", LastModified: fecha },
                ],
              }
            : { IsTruncated: false, Versions: [{ Key, VersionId: "v2", LastModified: fecha, IsLatest: true }] };
        return { output: { ...output, $metadata: {} }, response: {} } as never;
      },
      { step: "initialize", name: "listadoSinClave" },
    );

    const error = await errorDe(crearAlmacen(config, undefined, cliente).versionesDe(Key));

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("sin clave");
    expect(pedidos).toHaveLength(1);
  });

  it("REQ-BIE-006: pagina hasta el final y no pierde versiones ni marcas", async () => {
    const Key = clave("versiones/muchas.pdf");
    for (let i = 0; i < 3; i++) {
      await s3.send(new PutObjectCommand({ Bucket: config.bucket, Key, Body: pdf(`v${i}`) }));
      await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key }));
    }
    // Claves vecinas con el mismo prefijo: el listado sigue de largo por ellas si no corta.
    await s3.send(new PutObjectCommand({ Bucket: config.bucket, Key: `${Key}.1`, Body: pdf("vecina") }));
    const { cliente, comandos } = clienteQueRegistra();

    const versiones = await crearAlmacen(config, undefined, cliente, { versionesPorPagina: 2 }).versionesDe(Key);

    expect(versiones).toHaveLength(6);
    expect(versiones.filter((v) => v.marcaDeBorrado)).toHaveLength(3);
    expect(versiones.filter((v) => v.ultima)).toHaveLength(1);
    expect(new Set(versiones.map((v) => v.version)).size).toBe(6);
    expect(comandos.filter((c) => c === "ListObjectVersionsCommand").length).toBeGreaterThan(1);
  });

  it("REQ-BIE-006: se corta con error si el servidor alterna entre dos marcadores, en una cantidad acotada de pedidos", async () => {
    let pedidos = 0;
    const Key = clave("versiones/alterna.pdf");
    const marcadores = [
      { NextKeyMarker: Key, NextVersionIdMarker: "v1" },
      { NextKeyMarker: Key, NextVersionIdMarker: "v2" },
    ];
    const cliente = {
      send: async () => {
        pedidos += 1;
        if (pedidos > 10) throw new Error("el listado siguió pidiendo páginas");
        return { IsTruncated: true, ...marcadores[(pedidos - 1) % 2], Versions: [] };
      },
    } as unknown as S3Client;

    await expect(crearAlmacen(config, undefined, cliente).versionesDe(Key)).rejects.toThrow(/sin avanzar/);
    expect(pedidos).toBe(3);
  });

  it("REQ-BIE-006: con un plazo vencido no manda nada y lanza", async () => {
    const { cliente, comandos } = clienteQueRegistra();
    const vencido = AbortSignal.abort(new Error("plazo vencido"));

    await expect(
      crearAlmacen(config, undefined, cliente).versionesDe(clave("versiones/acta-1.pdf"), { signal: vencido }),
    ).rejects.toThrow("plazo vencido");
    expect(comandos).toEqual([]);
  });

  it("REQ-BIE-006: con un bucket que no existe, lanza un error que lo nombra y no da lista vacía", async () => {
    const inexistente = `crm-pruebas-no-existe-${corrida.slice(0, 8)}`;

    const error = await errorDe(
      crearAlmacen({ ...config, bucket: inexistente }).versionesDe(clave("versiones/cualquiera.pdf")),
    );

    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as Error).message).toContain(inexistente);
    expect((error as Error).message).toContain("ARCHIVOS_S3_BUCKET");
  });

  it("REQ-BIE-006: una clave fuera del almacén común se rechaza sin llamar a S3", async () => {
    const { cliente, comandos } = clienteQueRegistra();
    const conRegistro = crearAlmacen(config, undefined, cliente);

    for (const ajena of ["auditoria/anclas/7.json", "exportaciones/2026/completa.zip"]) {
      const error = await errorDe(conRegistro.versionesDe(ajena));
      expect((error as ErrorDeDominio).codigo).toBe("clave-de-otro-almacen");
    }
    expect(((await errorDe(conRegistro.versionesDe("../fuera.pdf"))) as ErrorDeDominio).codigo).toBe("clave-invalida");
    expect(comandos).toEqual([]);
  });
});

describe("tope de versiones por clave (T1-315)", () => {
  const fecha = new Date("2026-12-15T12:00:00Z");
  type Entrada = { Key: string; VersionId: string; LastModified: Date; IsLatest: boolean };

  /**
   * S3 falso: lista las entradas que le da el test, en páginas de `porPagina` (versiones antes que marcas, como S3), y
   * cuenta cada pedido. Responde la retención como COMPLIANCE. Sin S3 real: crear 101 versiones retenidas en MinIO por
   * test no prueba nada más que esto y deja basura bloqueada. `vecinas` suma versiones de `<clave>.1` después de las de
   * la clave, como las lista S3 con el mismo prefijo.
   */
  function s3QueLista(Key: string, versiones: number, marcas: number, porPagina = 1000, vecinas = 0) {
    const entradas: (Entrada & { marca: boolean })[] = [
      ...Array.from({ length: versiones }, (_, i) => ({
        Key,
        VersionId: `v${i}`,
        LastModified: fecha,
        IsLatest: marcas === 0 && i === 0,
        marca: false,
      })),
      ...Array.from({ length: marcas }, (_, i) => ({
        Key,
        VersionId: `m${i}`,
        LastModified: fecha,
        IsLatest: i === 0,
        marca: true,
      })),
      ...Array.from({ length: vecinas }, (_, i) => ({
        Key: `${Key}.1`,
        VersionId: `w${i}`,
        LastModified: fecha,
        IsLatest: i === 0,
        marca: false,
      })),
    ];
    const pedidos = { listados: 0, retenciones: 0 };
    const cliente = {
      send: async (comando: { constructor: { name: string } }) => {
        if (comando instanceof GetObjectRetentionCommand) {
          pedidos.retenciones += 1;
          return { Retention: { Mode: "COMPLIANCE", RetainUntilDate: fecha } };
        }
        if (!(comando instanceof ListObjectVersionsCommand))
          throw new Error(`comando inesperado ${comando.constructor.name}`);
        const pagina = entradas.slice(pedidos.listados * porPagina, (pedidos.listados + 1) * porPagina);
        pedidos.listados += 1;
        const truncada = pedidos.listados * porPagina < entradas.length;
        const ultima = pagina.at(-1);
        return {
          IsTruncated: truncada,
          ...(truncada && ultima ? { NextKeyMarker: Key, NextVersionIdMarker: ultima.VersionId } : {}),
          Versions: pagina.filter((e) => !e.marca).map(({ marca: _, ...e }) => e),
          DeleteMarkers: pagina.filter((e) => e.marca).map(({ marca: _, ...e }) => e),
        };
      },
    } as unknown as S3Client;
    return { cliente, pedidos };
  }

  it("REQ-BIE-006: el tope es de 100 entradas por clave", () => {
    expect(MAXIMO_DE_VERSIONES_POR_CLAVE).toBe(100);
  });

  it("REQ-BIE-006: con más versiones que el tope rechaza con un error que nombra la clave y el tope, sin leer ninguna retención", async () => {
    const Key = clave("tope/101-versiones.pdf");
    const { cliente, pedidos } = s3QueLista(Key, 101, 0);

    const error = await errorDe(crearAlmacen(config, undefined, cliente).versionesDe(Key));

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as Error).message).toContain(Key);
    expect((error as Error).message).toContain("100");
    expect(pedidos.retenciones).toBe(0);
  });

  it("REQ-BIE-006: las marcas de borrado cuentan: 100 versiones y 1 marca (101 entradas) rechaza sin leer ninguna retención", async () => {
    const Key = clave("tope/100-versiones-1-marca.pdf");
    const { cliente, pedidos } = s3QueLista(Key, 100, 1);

    const error = await errorDe(crearAlmacen(config, undefined, cliente).versionesDe(Key));

    expect((error as Error).message).toContain(Key);
    expect((error as Error).message).toContain("100");
    expect(pedidos.retenciones).toBe(0);
  });

  it("REQ-BIE-006: 99 versiones y 1 marca (100 entradas, justo el tope) no lanza y devuelve todas", async () => {
    const Key = clave("tope/99-versiones-1-marca.pdf");
    const { cliente, pedidos } = s3QueLista(Key, 99, 1);

    const versiones = await crearAlmacen(config, undefined, cliente).versionesDe(Key);

    expect(versiones).toHaveLength(100);
    expect(versiones.filter((v) => v.marcaDeBorrado)).toHaveLength(1);
    expect(pedidos.retenciones).toBe(99);
  });

  it("REQ-BIE-006: al pasar el tope deja de paginar: no pide la página siguiente ni devuelve una lista truncada", async () => {
    const Key = clave("tope/paginado.pdf");
    const { cliente, pedidos } = s3QueLista(Key, 300, 0, 60);

    const error = await errorDe(crearAlmacen(config, undefined, cliente, { versionesPorPagina: 60 }).versionesDe(Key));

    expect((error as Error).message).toContain(Key);
    // 60 + 60 entradas: la segunda página pasa el tope y la tercera no se pide.
    expect(pedidos.listados).toBe(2);
    expect(pedidos.retenciones).toBe(0);
  });
  it("REQ-BIE-006: las marcas de borrado cuentan aunque haya pocas versiones: 1 versión y 100 marcas (101 entradas) rechaza sin leer ninguna retención", async () => {
    // El falso lista las versiones antes que las marcas: con muchas versiones el tope se pasa antes de llegar a las
    // marcas, así que solo un caso con pocas versiones fija que las marcas suman al tope.
    const Key = clave("tope/1-version-100-marcas.pdf");
    const { cliente, pedidos } = s3QueLista(Key, 1, 100);

    const error = await errorDe(crearAlmacen(config, undefined, cliente).versionesDe(Key));

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(Key);
    expect((error as Error).message).toContain("100");
    expect(pedidos.retenciones).toBe(0);
  });

  it("REQ-BIE-006: en el borde entre páginas (100 entradas que cierran la segunda página y la 101.ª en la tercera) rechaza sin leer ninguna retención", async () => {
    const Key = clave("tope/borde-de-pagina.pdf");
    const { cliente, pedidos } = s3QueLista(Key, 101, 0, 50);

    const error = await errorDe(crearAlmacen(config, undefined, cliente, { versionesPorPagina: 50 }).versionesDe(Key));

    expect((error as Error).message).toContain(Key);
    // 50 + 50 entradas justas en el tope: hace falta la tercera página para ver la 101.ª.
    expect(pedidos.listados).toBe(3);
    expect(pedidos.retenciones).toBe(0);
  });

  it("REQ-BIE-006: una clave con justo 100 entradas seguida de una clave vecina en la misma página no lanza: las vecinas no cuentan", async () => {
    const Key = clave("tope/100-con-vecina.pdf");
    const { cliente, pedidos } = s3QueLista(Key, 100, 0, 1000, 3);

    const versiones = await crearAlmacen(config, undefined, cliente).versionesDe(Key);

    expect(versiones).toHaveLength(100);
    expect(versiones.every((v) => v.clave === Key)).toBe(true);
    expect(pedidos.retenciones).toBe(100);
  });

  it("REQ-BIE-006: al pasar el tope lanza un Error común con el código versiones-excedidas, que esErrorDeVersionesExcedidas reconoce (T1-357)", async () => {
    const Key = clave("tope/codigo.pdf");
    const { cliente } = s3QueLista(Key, 101, 0);

    const error = await errorDe(crearAlmacen(config, undefined, cliente).versionesDe(Key));

    expect(CODIGO_DE_VERSIONES_EXCEDIDAS).toBe("versiones-excedidas");
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect((error as { codigo?: unknown }).codigo).toBe(CODIGO_DE_VERSIONES_EXCEDIDAS);
    expect(esErrorDeVersionesExcedidas(error)).toBe(true);
    expect((error as Error).message).toContain(Key);
    expect((error as Error).message).toContain(config.bucket);
    expect((error as Error).message).toContain(String(MAXIMO_DE_VERSIONES_POR_CLAVE));
  });

  it("REQ-BIE-006: un error cualquiera de S3 al listar (503) sale sin el código versiones-excedidas (T1-357)", async () => {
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

    const error = await errorDe(crearAlmacen(config, undefined, cliente).versionesDe(clave("tope/caido.pdf")));

    expect(error).toBe(caido);
    expect((error as { codigo?: unknown }).codigo).toBeUndefined();
    expect(esErrorDeVersionesExcedidas(error)).toBe(false);
  });

  it("REQ-BIE-006: el error de un bucket inexistente sale sin el código versiones-excedidas (T1-357)", async () => {
    const sinBucket = new S3ServiceException({
      name: "NoSuchBucket",
      $fault: "client",
      $metadata: { httpStatusCode: 404 },
      message: "The specified bucket does not exist",
    });
    const cliente = {
      send: async () => {
        throw sinBucket;
      },
    } as unknown as S3Client;

    const error = await errorDe(crearAlmacen(config, undefined, cliente).versionesDe(clave("tope/sin-bucket.pdf")));

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("no existe");
    expect((error as { codigo?: unknown }).codigo).toBeUndefined();
    expect(esErrorDeVersionesExcedidas(error)).toBe(false);
  });

  it("REQ-BIE-006: esErrorDeVersionesExcedidas reconoce la marca y nada más; no se confunde con anclas-excedidas (T1-357)", () => {
    expect(esErrorDeVersionesExcedidas(Object.assign(new Error("x"), { codigo: CODIGO_DE_VERSIONES_EXCEDIDAS }))).toBe(
      true,
    );
    expect(esErrorDeVersionesExcedidas(new Error("tiene más de 100 versiones y marcas de borrado"))).toBe(false);
    expect(esErrorDeVersionesExcedidas({ codigo: CODIGO_DE_VERSIONES_EXCEDIDAS })).toBe(false);
    expect(esErrorDeVersionesExcedidas(undefined)).toBe(false);
    expect(
      esErrorDeVersionesExcedidas(new ErrorDeDominio({ codigo: CODIGO_DE_VERSIONES_EXCEDIDAS, titulo: "x" })),
    ).toBe(false);
    expect(esErrorDeVersionesExcedidas(Object.assign(new Error("x"), { codigo: CODIGO_DE_ANCLAS_EXCEDIDAS }))).toBe(
      false,
    );
    expect(CODIGO_DE_VERSIONES_EXCEDIDAS).not.toBe(CODIGO_DE_ANCLAS_EXCEDIDAS);
  });
});

describe("retencionMinimaDesde", () => {
  it("REQ-PLA-008: da la misma fecha de retención que subir pone en esa hora, redondeada al segundo hacia arriba", async () => {
    // Aritmética pura, sin subir nada: una fecha fija acá no vence nunca.
    const ahora = new Date("2026-12-14T10:00:00.250Z");
    const conReloj = crearAlmacen(config, relojFijo(ahora));

    expect(conReloj.retencionMinimaDesde(ahora)).toEqual(new Date("2026-12-15T10:00:01.000Z"));
    expect(conReloj.retencionMinimaDesde(new Date("2026-12-14T10:00:00.000Z"))).toEqual(
      new Date("2026-12-15T10:00:00.000Z"),
    );
  });

  it("REQ-PLA-008: subir con el reloj en una hora con milisegundos bloquea hasta retencionMinimaDesde de esa hora, sin depender de la fecha en que corre el test", async () => {
    // S3 rechaza un retain-until en el pasado: el reloj fijo sale de la hora actual, con 250 ms para probar el redondeo.
    const ahora = new Date(Math.floor(Date.now() / 1000) * 1000 + 250);
    const conReloj = crearAlmacen(config, relojFijo(ahora));

    const guardado = await conReloj.subir({
      clave: clave("retencion-minima.pdf"),
      tipo: "application/pdf",
      contenido: pdf("retención mínima"),
    });

    expect(guardado.bloqueadoHasta).toEqual(conReloj.retencionMinimaDesde(ahora));
    expect(guardado.bloqueadoHasta?.getTime()).toBe(Math.ceil(ahora.getTime() / 1000) * 1000 + 24 * 60 * 60 * 1000);
  });
});

describe("urlFirmada", () => {
  it("REQ-PLA-008: firma una URL de lectura de la versión exacta, que descarga el mismo contenido", async () => {
    const contenido = pdf("plano firmado");
    const guardado = await almacen.subir({ clave: clave("plano.pdf"), tipo: "application/pdf", contenido });

    const url = await almacen.urlFirmada({ clave: guardado.clave, version: guardado.version, expiraEnSegundos: 60 });

    expect(url).toContain(`versionId=${encodeURIComponent(guardado.version)}`);
    expect(url).toContain("X-Amz-Expires=60");
    const respuesta = await fetch(url);
    expect(respuesta.status).toBe(200);
    expect(huellaSha256(new Uint8Array(await respuesta.arrayBuffer()))).toBe(guardado.huella);
  });

  it("una URL adulterada no descarga nada", async () => {
    const guardado = await almacen.subir({ clave: clave("plano-2.pdf"), tipo: "application/pdf", contenido: pdf("2") });
    const url = await almacen.urlFirmada({ clave: guardado.clave, version: guardado.version });

    const respuesta = await fetch(url.replace("plano-2.pdf", "plano.pdf"));

    expect(respuesta.status).toBe(403);
  });

  it.each(["", "  "])("REQ-PLA-011: con la versión %j, lanza version-invalida y no firma", async (version) => {
    const error = await errorDe(almacen.urlFirmada({ clave: clave("plano.pdf"), version }));

    expect((error as ErrorDeDominio).codigo).toBe("version-invalida");
    expect((error as ErrorDeDominio).estado).toBe(400);
  });

  it.each([0, 3601, 1.5])("rechaza una expiración de %s segundos", async (expiraEnSegundos) => {
    const error = await errorDe(almacen.urlFirmada({ clave: clave("plano.pdf"), version: "v", expiraEnSegundos }));
    expect((error as ErrorDeDominio).codigo).toBe("expiracion-invalida");
  });

  it("rechaza una clave inválida", async () => {
    const error = await errorDe(almacen.urlFirmada({ clave: "Mal/Clave", version: "v" }));
    expect((error as ErrorDeDominio).codigo).toBe("clave-invalida");
  });
});

describe("prepararBucket", () => {
  it("es idempotente sobre un bucket que ya tiene bloqueo de objetos", async () => {
    await expect(almacen.prepararBucket()).resolves.toBeUndefined();
  });

  it("crea el bucket con bloqueo de objetos si no existe", async () => {
    const nuevo = { ...config, bucket: `crm-pruebas-${corrida.slice(0, 8)}` };

    await crearAlmacen(nuevo).prepararBucket();

    const bloqueo = await s3.send(new GetObjectLockConfigurationCommand({ Bucket: nuevo.bucket }));
    expect(bloqueo.ObjectLockConfiguration?.ObjectLockEnabled).toBe("Enabled");
    await s3.send(new DeleteBucketCommand({ Bucket: nuevo.bucket }));
  });

  describe("sobre un bucket sin bloqueo de objetos", () => {
    const sinBloqueo = { ...config, bucket: "crm-pruebas-sin-bloqueo" };

    beforeAll(async () => {
      const existe = await s3.send(new HeadBucketCommand({ Bucket: sinBloqueo.bucket })).then(
        () => true,
        () => false,
      );
      if (!existe) await s3.send(new CreateBucketCommand({ Bucket: sinBloqueo.bucket }));
    });

    it("REQ-PLA-008: se niega a prepararlo", async () => {
      const error = await errorDe(crearAlmacen(sinBloqueo).prepararBucket());

      expect((error as Error).message).toContain("no tiene bloqueo de objetos");
    });

    it("REQ-PLA-008: no guarda un archivo sin bloqueo", async () => {
      const error = await errorDe(
        crearAlmacen(sinBloqueo).subir({ clave: clave("suelto.pdf"), tipo: "application/pdf", contenido: pdf("x") }),
      );

      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      const existe = await s3.send(new HeadObjectCommand({ Bucket: sinBloqueo.bucket, Key: clave("suelto.pdf") })).then(
        () => true,
        () => false,
      );
      expect(existe).toBe(false);
    });
  });
});

describe("con credenciales inválidas", () => {
  const ajeno = crearAlmacen({
    ...config,
    credenciales: { accessKeyId: config.credenciales?.accessKeyId ?? "crm", secretAccessKey: "otra-clave" },
  });

  it("los errores de S3 que no son del cliente se propagan sin disfrazarse de 404 o 409", async () => {
    const errores = [
      await errorDe(ajeno.prepararBucket()),
      await errorDe(ajeno.subir({ clave: clave("ajeno.pdf"), tipo: "application/pdf", contenido: pdf("x") })),
      await errorDe(ajeno.leer({ clave: clave("ajeno.pdf"), version: "00000000-0000-0000-0000-000000000000" })),
    ];

    for (const error of errores) {
      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      expect((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode).toBe(403);
    }
  });
});
