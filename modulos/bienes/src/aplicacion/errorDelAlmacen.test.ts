// Lo que queda de un error del almacén: el código, el estado HTTP y el id del pedido, y solo si tienen la forma de uno
// (T1-557; REQ-PLA-003; Ley 25.326, arts. 4 y 9). Los tres los pone quien contesta.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { codigoDelErrorDelAlmacen, detalleDelError, ErrorDelAlmacen } from "./errorDelAlmacen.ts";

const ACCESO = "AKIAIOSFODNN7EXAMPLE";
const PEDIDO = "4442587FB7D0A2F9";
const conNombre = (name: string, $metadata: object = {}) => Object.assign(new Error(ACCESO), { name, $metadata });
const NADA = { codigo: null, estado: null, pedido: null };

describe("lo que queda de un error del almacén (T1-557)", () => {
  it.each([
    "AccessDenied",
    "NoSuchBucket",
    "SignatureDoesNotMatch",
    "XAmzContentSHA256Mismatch",
    "KMS.DisabledException",
    "S3ServiceException",
    "XMinioServerNotInitialized",
    "403",
  ])("REQ-PLA-003: el código %s queda, con el estado y el pedido", (codigo) => {
    const error = conNombre(codigo, { httpStatusCode: 403, requestId: PEDIDO });
    expect(detalleDelError(error)).toEqual({ codigo, estado: 403, pedido: PEDIDO });
    expect(codigoDelErrorDelAlmacen(error)).toBe(codigo);
  });

  it.each([
    ACCESO,
    "juana.perez",
    `AccessDenied ${ACCESO}`,
    `AccessDenied\n${ACCESO}`,
    "AccessDenied\n",
    "Usuario20111222",
    "",
    `A${"a".repeat(80)}`,
  ])("REQ-PLA-003: un código que no tiene la forma de uno no queda: %j", (codigo) => {
    expect(detalleDelError(Object.assign(conNombre(codigo), { code: codigo, codigo }))).toEqual(NADA);
  });

  it.each([ACCESO, "403", 0, 40_300, Number.NaN, 403.5, { valor: 403 }])(
    "REQ-PLA-003: un estado que no es de HTTP no queda: %j",
    (httpStatusCode) => {
      expect(detalleDelError(conNombre("", { httpStatusCode }))).toEqual(NADA);
    },
  );

  it.each([ACCESO, "juana.perez@tren", `${PEDIDO}\n`, `${PEDIDO} ${ACCESO}`, 20111222, { id: PEDIDO }])(
    "REQ-PLA-003: un id de pedido que no tiene la forma de uno no queda: %j",
    (requestId) => {
      expect(detalleDelError(conNombre("", { requestId }))).toEqual(NADA);
    },
  );

  it("REQ-PLA-003: los códigos de red, los del dominio y el de demasiadas versiones quedan", () => {
    const red = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error(ACCESO), { code: "ECONNREFUSED" }),
    });
    expect(codigoDelErrorDelAlmacen(red)).toBe("ECONNREFUSED");
    expect(codigoDelErrorDelAlmacen(Object.assign(new Error(), { code: "HPE_INVALID_CONSTANT" }))).toBe(
      "HPE_INVALID_CONSTANT",
    );
    expect(codigoDelErrorDelAlmacen(new ErrorDeDominio({ codigo: "clave-invalida", titulo: ACCESO }))).toBe(
      "clave-invalida",
    );
    expect(codigoDelErrorDelAlmacen(Object.assign(new Error(ACCESO), { codigo: "versiones-excedidas" }))).toBe(
      "versiones-excedidas",
    );
  });

  // Los de «X509 certificate error codes» de la documentación de tls de Node 24, más el que pone si no lo reconoce.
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
    // De OpenSSL, con el nombre de la versión.
    "ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE",
    "ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE",
    "ERR_SSL_SSL3_EXT_INVALID_SERVERNAME",
    "ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION",
    "ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED",
    "ERR_SSL_X509_VERIFICATION_SETUP_PROBLEMS",
    "ERR_SSL_WRONG_VERSION_NUMBER",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    // De un cuerpo comprimido que no se puede abrir, por `fetch`.
    "Z_DATA_ERROR",
    "Z_BUF_ERROR",
    "ZSTD_error_prefix_unknown",
    "ERR__ERROR_FORMAT_PADDING_1",
  ])("REQ-PLA-003: el código %s queda, directo, como causa y en un AggregateError", (code) => {
    const error = Object.assign(new Error(ACCESO), { code, reason: "juana.perez", host: "almacen.interno", cert: {} });
    const esperado = { codigo: code, estado: null, pedido: null };
    expect(detalleDelError(error)).toEqual(esperado);
    expect(detalleDelError(new TypeError("fetch failed", { cause: error }))).toEqual(esperado);
    expect(detalleDelError(new AggregateError([new Error("juana.perez"), error], ACCESO))).toEqual(esperado);
  });

  it.each([
    "JUANA_PEREZ",
    "CERT_JUANA_PEREZ",
    "CERT_HAS_EXPIRED\n",
    "CERT_HAS_EXPIRED juana.perez",
    "cert_has_expired",
    // Claves de acceso: la de AWS, de 20, y las de 16 que puede tener un MinIO.
    ACCESO,
    "MINIOACCESSKEY01",
    "ABCDEFGHIJKLMNOP",
    `ERR_SSL_${ACCESO}`,
    "ERR_SSL_MINIOACCESSKEY01",
    `ERR_SSL_TLSV1_${ACCESO}`,
    `ERR_SSL_TLSV13_${ACCESO}`,
    `ERR_SSL_SSL/TLS_${ACCESO}`,
    "ERR_SSL_TLSV20111222_ALERT",
    "ERR_SSL_/juana",
    `Z_${ACCESO}`,
    "Z_JUANA_PEREZ",
    `ZSTD_error_${ACCESO}`,
    "ZSTD_error_juana.perez",
    `ERR__ERROR_${ACCESO}`,
    "ERR__ERROR_FORMAT_20111222",
  ])("REQ-PLA-003: un dato con parecido a un código de Node no queda: %j", (code) => {
    const error = Object.assign(new Error(ACCESO), { code, name: code });
    expect(detalleDelError(error)).toEqual(NADA);
    expect(detalleDelError(new TypeError("fetch failed", { cause: error }))).toEqual({ ...NADA, codigo: "TypeError" });
  });

  it("REQ-PLA-003: uno en ciclo, uno que no es un Error y uno que no se deja leer no lanzan otro", () => {
    const ciclo: Error = new Error(ACCESO);
    ciclo.cause = new AggregateError([ciclo], ACCESO);
    expect(detalleDelError(ciclo)).toEqual({ codigo: "Error", estado: null, pedido: null });
    for (const nada of [ACCESO, null, undefined, 403]) expect(detalleDelError(nada)).toEqual(NADA);
    const lanzar = () => {
      throw new Error(ACCESO);
    };
    const opaco = new Proxy(new Error(ACCESO), { get: lanzar, has: lanzar, getPrototypeOf: lanzar });
    expect(detalleDelError(opaco)).toEqual(NADA);
  });

  it("REQ-PLA-003: el error que sale del módulo no lleva el original, ni como causa; la clave la pone el módulo", () => {
    const original = Object.assign(conNombre("AccessDenied", { httpStatusCode: 403 }), { Key: ACCESO });
    const limpio = new ErrorDelAlmacen(original, "bienes/una/clave.pdf");
    expect(limpio.message).toBe("El almacén falló: AccessDenied (HTTP 403)");
    expect(limpio).not.toHaveProperty("cause");
    expect({ ...limpio }).toEqual({
      name: "ErrorDelAlmacen",
      codigo: "AccessDenied",
      estado: 403,
      pedido: null,
      clave: "bienes/una/clave.pdf",
    });
    expect(limpio.stack).not.toContain(ACCESO);
  });
});
