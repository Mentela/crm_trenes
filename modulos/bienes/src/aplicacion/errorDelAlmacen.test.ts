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
