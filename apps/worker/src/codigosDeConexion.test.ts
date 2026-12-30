// Un certificado que se rechaza deja su código (T1-582; REQ-PLA-003; Ley 25.326, arts. 4 y 9): no hay respuesta, así que el
// código es lo único que dice qué pasó, con el almacén y con un webhook. El cliente S3 y el pedido HTTPS son reales, contra
// un servidor local. El certificado se arma en cada corrida, con su clave en memoria. Datos inventados.
import { generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import { crearAlmacen } from "@crm/archivos";
import { FallaDeTrabajo } from "@crm/eventos/fallas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { paraElLog } from "./fallas.ts";

const CLAVE = "bienes/una/clave.pdf";
const DATO = "juana.perez";

/** Un elemento DER: el tipo, el largo y lo que contiene. */
function der(tipo: number, ...partes: Uint8Array[]): Buffer {
  const contenido = Buffer.concat(partes);
  const { length } = contenido;
  return Buffer.concat([
    Buffer.from(length < 128 ? [tipo, length] : [tipo, 0x82, length >> 8, length & 0xff]),
    contenido,
  ]);
}
const SECUENCIA = 0x30;
const hex = (texto: string) => Buffer.from(texto, "hex");

/** Un certificado X.509 autofirmado (RFC 5280, 4.1), firmado con ecdsa-with-SHA256. */
function certificado() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const algoritmo = hex("300a06082a8648ce3d040302");
  const nombre = der(SECUENCIA, der(0x31, der(SECUENCIA, hex("0603550403"), der(0x0c, Buffer.from(DATO)))));
  const [desde, hasta] = ["200101000000Z", "491231235959Z"].map((fecha) => der(0x17, Buffer.from(fecha)));
  const vigencia = der(SECUENCIA, desde as Buffer, hasta as Buffer);
  const publica = publicKey.export({ type: "spki", format: "der" });
  const datos = der(SECUENCIA, hex("a003020102020101"), algoritmo, nombre, vigencia, nombre, publica);
  const firma = der(0x03, Buffer.from([0]), sign("sha256", datos, privateKey));
  const enBase64 = der(SECUENCIA, datos, algoritmo, firma).toString("base64");
  return {
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
    cert: `-----BEGIN CERTIFICATE-----\n${enBase64}\n-----END CERTIFICATE-----\n`,
  };
}

const falla = (pedido: Promise<unknown>) =>
  pedido.then(
    () => expect.unreachable("el pedido no falló"),
    (error: unknown) => error,
  );

describe("un certificado propio, con pedidos reales", () => {
  let servidor: https.Server;
  let url: string;

  beforeAll(async () => {
    servidor = https.createServer(certificado(), (_, respuesta) => respuesta.end());
    servidor.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    url = `https://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    servidor.closeAllConnections();
    await new Promise((listo) => servidor.close(listo));
  });

  it("REQ-PLA-003: el del almacén queda con el código del certificado", async () => {
    const almacen = crearAlmacen({
      endpoint: url,
      region: "us-east-1",
      bucket: "worker-prueba-tls",
      credenciales: { accessKeyId: "prueba", secretAccessKey: "prueba" },
      retencionDias: 1,
      tamanoMaximo: 1024,
      tiposPermitidos: ["application/pdf"],
    });
    const queda = paraElLog(await falla(almacen.consultar(CLAVE)));
    expect(queda.almacen).toEqual([{ codigo: "DEPTH_ZERO_SELF_SIGNED_CERT" }]);
    expect(inspect(queda, { depth: 12 })).not.toContain(CLAVE);
  });

  it("REQ-PLA-003: el de un webhook, también", async () => {
    // Como lo pide el despachador (enviarPost de @crm/eventos), que llega al worker adentro de una `FallaDeTrabajo`.
    const pedido = https.request(url, { method: "POST", agent: false });
    pedido.end("{}");
    const error = await falla(once(pedido, "response"));
    const trabajo = new FallaDeTrabajo({ cola: "eventos-webhooks", id: "t1", datos: {} }, error);
    expect(paraElLog(trabajo.errors[0])).toEqual({
      clase: "Error",
      codigo: "DEPTH_ZERO_SELF_SIGNED_CERT",
      pila: expect.any(Array),
    });
  });
});

describe("los códigos que quedan", () => {
  // Los mismos que reconoce `errorDelAlmacen.ts` de bienes (T1-557).
  it.each([
    "UNABLE_TO_GET_ISSUER_CERT",
    "UNABLE_TO_GET_CRL",
    "UNABLE_TO_DECRYPT_CERT_SIGNATURE",
    "UNABLE_TO_DECRYPT_CRL_SIGNATURE",
    "UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY",
    "CERT_SIGNATURE_FAILURE",
    "CRL_SIGNATURE_FAILURE",
    "CERT_NOT_YET_VALID",
    "CERT_HAS_EXPIRED",
    "CRL_NOT_YET_VALID",
    "CRL_HAS_EXPIRED",
    "ERROR_IN_CERT_NOT_BEFORE_FIELD",
    "ERROR_IN_CERT_NOT_AFTER_FIELD",
    "ERROR_IN_CRL_LAST_UPDATE_FIELD",
    "ERROR_IN_CRL_NEXT_UPDATE_FIELD",
    "OUT_OF_MEM",
    "DEPTH_ZERO_SELF_SIGNED_CERT",
    "SELF_SIGNED_CERT_IN_CHAIN",
    "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "CERT_CHAIN_TOO_LONG",
    "CERT_REVOKED",
    "INVALID_CA",
    "PATH_LENGTH_EXCEEDED",
    "INVALID_PURPOSE",
    "CERT_UNTRUSTED",
    "CERT_REJECTED",
    "HOSTNAME_MISMATCH",
    "UNSPECIFIED",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    "ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE",
    "ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION",
    "HPE_INVALID_CONSTANT",
    "ECONNREFUSED",
    "ENOTFOUND",
    "Z_DATA_ERROR",
    "ZSTD_error_prefix_unknown",
    "ERR__ERROR_FORMAT_PADDING_1",
  ])("REQ-PLA-003: %s queda, del almacén y de otro pedido, directo, como causa y en un AggregateError", (code) => {
    const delPedido = Object.assign(new Error(DATO), { code, reason: DATO, host: "almacen.interno" });
    expect(paraElLog(delPedido)).toMatchObject({ clase: "Error", codigo: code });
    expect(paraElLog(new TypeError(DATO, { cause: delPedido }))).toMatchObject({ causa: { codigo: code } });
    const varios = paraElLog(new AggregateError([new RangeError(DATO), delPedido], DATO));
    expect(varios.errores?.map((uno) => uno.codigo)).toEqual([undefined, code]);
    expect(inspect(varios, { depth: 12 })).not.toContain(DATO);

    const delAlmacen = Object.assign(delPedido, { $metadata: { attempts: 1 } });
    expect(paraElLog(new Error(DATO, { cause: delAlmacen })).almacen).toEqual([{ codigo: code }]);
  });
});
