// Una falla de TLS del almacén deja su código (T1-557; REQ-PLA-003): con el certificado vencido no hay respuesta, así
// que tampoco hay estado ni id de pedido, y el código es lo único con que quien opera puede saber qué pasa. Con el
// cliente S3 y el `fetch` reales contra un servidor HTTPS local. El certificado se arma en cada corrida, con su clave en
// memoria: no se guarda ninguna en el repo ni en el disco, y no hace falta OpenSSL ni otra dependencia.
import { generateKeyPairSync, sign } from "node:crypto";
import { createServer, type Server, type ServerOptions } from "node:https";
import type { AddressInfo } from "node:net";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { inspect } from "node:util";
import { crearAlmacen } from "@crm/archivos";
import { afterEach, describe, expect, it } from "vitest";
import { detalleDelError, ErrorDelAlmacen } from "./errorDelAlmacen.ts";

const TITULAR = "juana.perez";
const CLAVE = "bienes/una/clave.pdf";

/** Un elemento DER: el tipo, el largo y lo que contiene. */
function der(tipo: number, ...partes: Uint8Array[]): Buffer {
  const contenido = Buffer.concat(partes);
  const { length } = contenido;
  const largo = length < 128 ? [length] : [0x82, length >> 8, length & 0xff];
  return Buffer.concat([Buffer.from([tipo, ...largo]), contenido]);
}
const SECUENCIA = 0x30;
const FECHA = 0x17;
const hex = (texto: string) => Buffer.from(texto, "hex");

type Vigencia = [desde: string, hasta: string];
const VIGENTE: Vigencia = ["200101000000Z", "491231235959Z"];
const VENCIDO: Vigencia = ["200101000000Z", "210101000000Z"];
const FUTURO: Vigencia = ["480101000000Z", "491231235959Z"];

/** Un certificado X.509 v3 autofirmado, para 127.0.0.1 (RFC 5280, 4.1). `debil`: con una clave RSA de 1024 bits. */
function certificado([desde, hasta]: Vigencia, { debil = false } = {}) {
  const { publicKey, privateKey } = debil
    ? generateKeyPairSync("rsa", { modulusLength: 1024 })
    : generateKeyPairSync("ec", { namedCurve: "P-256" });
  // sha256WithRSAEncryption o ecdsa-with-SHA256.
  const algoritmo = hex(debil ? "300d06092a864886f70d01010b0500" : "300a06082a8648ce3d040302");
  // commonName, y subjectAltName con la dirección IP.
  const nombre = der(SECUENCIA, der(0x31, der(SECUENCIA, hex("0603550403"), der(0x0c, Buffer.from(TITULAR)))));
  const direccion = der(0x04, der(SECUENCIA, der(0x87, Buffer.from([127, 0, 0, 1]))));
  const extensiones = der(0xa3, der(SECUENCIA, der(SECUENCIA, hex("0603551d11"), direccion)));
  const vigencia = der(SECUENCIA, der(FECHA, Buffer.from(desde)), der(FECHA, Buffer.from(hasta)));
  const publica = publicKey.export({ type: "spki", format: "der" });
  const versionYSerie = hex("a003020102020101");
  const datos = der(SECUENCIA, versionYSerie, algoritmo, nombre, vigencia, nombre, publica, extensiones);
  const firma = der(0x03, Buffer.from([0]), sign("sha256", datos, privateKey));
  return {
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
    cert: `-----BEGIN CERTIFICATE-----\n${der(SECUENCIA, datos, algoritmo, firma).toString("base64")}\n-----END CERTIFICATE-----\n`,
  };
}

const deFabrica = getCACertificates("default");
let servidor: Server | undefined;

async function cerrar() {
  const abierto = servidor;
  servidor = undefined;
  if (!abierto) return;
  abierto.closeAllConnections();
  await new Promise((listo) => abierto.close(listo));
}

afterEach(async () => {
  setDefaultCACertificates(deFabrica);
  await cerrar();
});

/** Los errores del cliente S3 y del `fetch` contra un servidor con esas opciones. */
async function fallasContra(opciones: ServerOptions, { confiar = false, host = "127.0.0.1" } = {}) {
  await cerrar();
  if (confiar) setDefaultCACertificates([...deFabrica, String(opciones.cert)]);
  const nuevo = createServer(opciones, (_, respuesta) => respuesta.end());
  servidor = nuevo;
  await new Promise<void>((listo) => nuevo.listen(0, "127.0.0.1", listo));
  const endpoint = `https://${host}:${(nuevo.address() as AddressInfo).port}`;
  const almacen = crearAlmacen({
    endpoint,
    region: "us-east-1",
    bucket: "bienes-prueba-tls",
    credenciales: { accessKeyId: "prueba", secretAccessKey: "prueba" },
    retencionDias: 1,
    tamanoMaximo: 1024,
    tiposPermitidos: ["application/pdf"],
  });
  const falla = (pedido: Promise<unknown>) =>
    pedido.then(
      () => expect.unreachable("el pedido no falló"),
      (error: unknown) => error,
    );
  return { s3: await falla(almacen.consultar(CLAVE)), porFetch: await falla(fetch(endpoint)) };
}

const solo = (codigo: string) => ({ codigo, estado: null, pedido: null });

describe("una falla de TLS del almacén, con el cliente S3 y el fetch reales (T1-557)", () => {
  it.each([
    { que: "autofirmado", codigo: "DEPTH_ZERO_SELF_SIGNED_CERT", vigencia: VIGENTE, confiar: false },
    { que: "vencido", codigo: "CERT_HAS_EXPIRED", vigencia: VENCIDO, confiar: true },
    { que: "que todavía no vale", codigo: "CERT_NOT_YET_VALID", vigencia: FUTURO, confiar: true },
  ])("REQ-PLA-003: un certificado $que deja $codigo", async ({ codigo, vigencia, confiar }) => {
    const { s3, porFetch } = await fallasContra(certificado(vigencia), { confiar });
    expect(detalleDelError(s3)).toEqual(solo(codigo));
    expect(detalleDelError(porFetch)).toEqual(solo(codigo));
    expect(new ErrorDelAlmacen(s3, CLAVE).message).toBe(`El almacén falló: ${codigo}`);
  });

  it("REQ-PLA-003: el que Node no sabe nombrar, como el de una clave débil, deja UNSPECIFIED", async () => {
    const opciones = { ...certificado(VIGENTE, { debil: true }), ciphers: "DEFAULT@SECLEVEL=0" };
    const { s3, porFetch } = await fallasContra(opciones, { confiar: true });
    expect(detalleDelError(s3)).toEqual(solo("UNSPECIFIED"));
    expect(detalleDelError(porFetch)).toEqual(solo("UNSPECIFIED"));
  });

  it("REQ-PLA-003: el de otro host deja solo el código, sin el certificado, su titular ni el host", async () => {
    const { s3, porFetch } = await fallasContra(certificado(VIGENTE), { confiar: true, host: "localhost" });
    // El original sí los trae: si dejara de traerlos, este test no probaría nada.
    expect(inspect(s3)).toContain(TITULAR);
    expect(inspect(s3)).toContain("localhost");
    for (const error of [s3, porFetch]) {
      expect(detalleDelError(error)).toEqual(solo("ERR_TLS_CERT_ALTNAME_INVALID"));
      const limpio = new ErrorDelAlmacen(error, CLAVE);
      expect({ ...limpio }).toEqual({
        name: "ErrorDelAlmacen",
        ...solo("ERR_TLS_CERT_ALTNAME_INVALID"),
        clave: CLAVE,
      });
      expect(limpio).not.toHaveProperty("cause");
      expect(limpio.message).toBe("El almacén falló: ERR_TLS_CERT_ALTNAME_INVALID");
    }
  });

  it("REQ-PLA-003: una versión de TLS que no se acepta y un cifrado que no coincide dejan el código de OpenSSL", async () => {
    const vieja = { minVersion: "TLSv1", maxVersion: "TLSv1.1", ciphers: "DEFAULT@SECLEVEL=0" } as const;
    const version = await fallasContra({ ...certificado(VIGENTE), ...vieja });
    expect(detalleDelError(version.porFetch)).toEqual(solo("ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION"));
    expect(detalleDelError(version.s3)).toEqual(solo("EPROTO"));
    // El certificado es EC y el servidor solo ofrece un cifrado que pide RSA.
    const cifrado = await fallasContra({ ...certificado(VIGENTE), maxVersion: "TLSv1.2", ciphers: "AES128-SHA" });
    // OpenSSL 3.5 lo escribe con la barra; antes era `SSLV3_ALERT_HANDSHAKE_FAILURE`.
    expect(detalleDelError(cifrado.porFetch).codigo).toMatch(/^ERR_SSL_(?:SSL\/TLS|SSLV3)_ALERT_HANDSHAKE_FAILURE$/);
  });
});
