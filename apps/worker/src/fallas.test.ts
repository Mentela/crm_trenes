// Lo que el worker deja de un error en el log (T1-540; Ley 25.326, art. 4): el del almacén no lleva lo que contestó, esté
// donde esté, y los demás van enteros.
import { describe, expect, it } from "vitest";
import { logDePrueba } from "./exportacion/pruebas.test-utils.ts";
import { dejarEnElLog, paraElLog } from "./fallas.ts";

const CLAVE = "exportaciones/pedidos/uno/intento-1.tar";
const ACCESO = "IDDEACCESO540";

class S3ServiceException extends Error {}
/** El de un permiso negado: S3 nombra el usuario y el objeto en el mensaje. */
const delAlmacen = () =>
  Object.assign(new S3ServiceException(`User ${ACCESO} is not authorized on ${CLAVE}`), {
    name: "AccessDenied",
    $fault: "client",
    $metadata: { httpStatusCode: 403, requestId: "pedido-1" },
    Key: CLAVE,
    AWSAccessKeyId: ACCESO,
  });

function lineaDe(error: unknown) {
  const { log, lineas } = logDePrueba();
  dejarEnElLog(log, { cola: "prueba.cola", id: "t1" }, error, { trabajoId: "t1" }, "falló");
  expect(lineas).toHaveLength(1);
  return lineas[0] as Record<string, unknown> & { err: Record<string, unknown>; causas?: unknown[] };
}

describe("un error del almacén en el log", () => {
  it.each([
    ["solo", delAlmacen],
    ["como causa de otro", () => new Error("no se pudo subir", { cause: delAlmacen() })],
    ["dos causas adentro", () => new Error("a", { cause: new Error("b", { cause: delAlmacen() }) })],
    ["dentro de un AggregateError", () => new AggregateError([new Error("otro"), delAlmacen()], "fallaron dos")],
  ])("REQ-PLA-003: %s, no lleva la clave del objeto ni la de acceso, y sí el código y el pedido", (_caso, crear) => {
    const error = crear();
    const linea = JSON.stringify(lineaDe(error));
    expect(linea).not.toContain(CLAVE);
    expect(linea).not.toContain(ACCESO);
    expect(linea).toContain("El almacén contestó AccessDenied (HTTP 403)");
    expect(linea).toContain("pedido-1");
    expect(linea).toContain("fallas.test.ts");
  });

  it("REQ-PLA-003: el original no se toca", () => {
    const causa = delAlmacen();
    const error = new Error("no se pudo subir", { cause: causa });
    paraElLog(error);
    expect(error.cause).toBe(causa);
    expect(causa.message).toContain(CLAVE);
    expect(causa.Key).toBe(CLAVE);
  });

  it("REQ-PLA-003: un código que no parece de S3 no se copia", () => {
    const error = Object.assign(delAlmacen(), { name: `PUT /${CLAVE}` });
    expect(lineaDe(error).err).toMatchObject({
      name: "sin código",
      message: "El almacén contestó sin código (HTTP 403)",
    });
  });
});

describe("los demás errores", () => {
  it("REQ-PLA-003: van como son, también con causas en ciclo", () => {
    const [a, b]: Error[] = [new Error("a"), new Error("b")];
    Object.assign(a as Error, { cause: b });
    Object.assign(b as Error, { cause: a });
    expect(paraElLog(a)).toBe(a);
    expect(lineaDe(a).causas).toHaveLength(1);
  });

  it("REQ-PLA-003: uno del que no se puede leer nada deja un texto fijo", () => {
    const lanzar = () => {
      throw new Error(ACCESO);
    };
    const opaco = new Proxy(new Error(ACCESO), { get: lanzar, ownKeys: lanzar, getPrototypeOf: lanzar });
    expect(lineaDe(opaco).err).toBe("error ilegible");
  });
});
