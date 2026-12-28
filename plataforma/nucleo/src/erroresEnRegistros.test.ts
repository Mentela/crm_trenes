// El código de un error, sin su mensaje (T1-512 y T1-537; Ley 25.326, art. 4): REQ-PLA-003 y REQ-PLA-011.
// Entra por la entrada del paquete, que es la que usan los demás (T1-540 y T1-541).
import { conflicto } from "@crm/nucleo";
import { codigoDelError } from "@crm/nucleo/errores-en-registros";
import { describe, expect, it } from "vitest";

const PERSONA = "Juana Pérez, DNI 20111222";

class DatabaseError extends Error {}
class S3ServiceException extends Error {}

describe("codigoDelError", () => {
  it.each([
    ["un error común", new Error(PERSONA), "Error"],
    [
      "un error de la base",
      Object.assign(new DatabaseError(PERSONA), { code: "23505", detail: PERSONA }),
      "DatabaseError 23505",
    ],
    ["un corte de red", Object.assign(new Error(PERSONA), { code: "ECONNREFUSED" }), "Error ECONNREFUSED"],
    ["un nombre que no resuelve", Object.assign(new Error(PERSONA), { code: "ENOTFOUND" }), "Error ENOTFOUND"],
    [
      "un error de Node",
      Object.assign(new TypeError(PERSONA), { code: "ERR_STREAM_PREMATURE_CLOSE" }),
      "TypeError ERR_STREAM_PREMATURE_CLOSE",
    ],
    [
      "un error del almacén",
      Object.assign(new S3ServiceException(PERSONA), { $metadata: { httpStatusCode: 503 } }),
      "S3ServiceException HTTP 503",
    ],
    ["un error de dominio", conflicto(PERSONA), "ErrorDeDominio conflicto"],
  ])("REQ-PLA-003 y REQ-PLA-011: %s da su tipo y su código", (_, error, codigo) => {
    expect(codigoDelError(error)).toBe(codigo);
  });

  it.each([
    ["el nombre", Object.assign(new Error(PERSONA), { name: PERSONA }), "Error"],
    ["un código que no es de Node", Object.assign(new Error(PERSONA), { code: "ESTEBAN" }), "Error"],
    ["un código que no es un SQLSTATE", Object.assign(new DatabaseError(PERSONA), { code: PERSONA }), "DatabaseError"],
    [
      "un estado HTTP que no es un número",
      Object.assign(new Error(PERSONA), { $metadata: { httpStatusCode: PERSONA } }),
      "Error",
    ],
    ["un constructor propio", Object.assign(new Error(PERSONA), { constructor: { name: PERSONA } }), "Error"],
    ["un texto lanzado", PERSONA, "string"],
    ["null", null, "null"],
    ["un objeto sin clase", Object.assign(Object.create(null), { code: PERSONA }), "object"],
  ])("REQ-PLA-003 y REQ-PLA-011: no copia %s", (_, error, codigo) => {
    expect(codigoDelError(error)).toBe(codigo);
  });
});
