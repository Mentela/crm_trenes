// Lo que el worker deja de un error en el log (T1-540 y T1-582; REQ-PLA-003; Ley 25.326, arts. 4 y 9): el resumen, sin el
// mensaje ni el detalle, y del almacén el código, el estado y el número del pedido, esté donde esté. Datos inventados.
import { afterEach, describe, expect, it, vi } from "vitest";
import { logDePrueba } from "./exportacion/pruebas.test-utils.ts";
import { avisoDelDespachador, dejarEnElLog, fallaDePgBoss, paraElLog } from "./fallas.ts";
import type { Log } from "./log.ts";

const CLAVE = "exportaciones/pedidos/uno/intento-1.tar";
const ACCESO = "IDDEACCESO540";
const PEDIDO = "17E1A2B3C4D5E6F7";
const NOMBRE = "Juana Inventada";

class S3ServiceException extends Error {}
class DatabaseError extends Error {}

/** El de un permiso negado: S3 nombra el usuario y el objeto en el mensaje. */
const delAlmacen = () =>
  Object.assign(new S3ServiceException(`User ${ACCESO} is not authorized on ${CLAVE}`), {
    name: "AccessDenied",
    $fault: "client",
    $metadata: { httpStatusCode: 403, requestId: PEDIDO },
    Key: CLAVE,
    AWSAccessKeyId: ACCESO,
  });

/** Con la forma de los de `pg`: el nombre está en el mensaje, en el detalle, en el contexto y en la ayuda. */
const deLaBase = () =>
  Object.assign(new DatabaseError(`duplicate key: ${NOMBRE}`), {
    name: "error",
    severity: "ERROR",
    code: "23505",
    detail: `Key (nombre)=(${NOMBRE}) already exists.`,
    where: NOMBRE,
    hint: NOMBRE,
    table: "personas",
    constraint: "personas_nombre_unico",
  });

type Linea = Record<string, unknown> & { falla: Record<string, unknown> & { pila: string[] } };

function lineaDe(error: unknown) {
  const { log, lineas } = logDePrueba();
  dejarEnElLog(log, { cola: "prueba.cola", id: "t1" }, error, { intento: 1 }, "falló");
  expect(lineas).toHaveLength(1);
  return lineas[0] as Linea;
}

afterEach(() => vi.restoreAllMocks());

describe("un error del almacén en el log", () => {
  it.each([
    ["solo", delAlmacen],
    ["como causa de otro", () => new Error("no se pudo subir", { cause: delAlmacen() })],
    ["dos causas adentro", () => new Error("a", { cause: new Error("b", { cause: delAlmacen() }) })],
    ["dentro de un AggregateError", () => new AggregateError([new Error("otro"), delAlmacen()], "fallaron dos")],
  ])("REQ-PLA-003: %s, no lleva la clave del objeto ni la de acceso, y sí el código y el pedido", (_caso, crear) => {
    const linea = lineaDe(crear());
    expect(JSON.stringify(linea)).not.toContain(CLAVE);
    expect(JSON.stringify(linea)).not.toContain(ACCESO);
    expect(linea.falla.almacen).toEqual([{ codigo: "AccessDenied", estado: 403, pedido: PEDIDO }]);
    expect(linea.falla.pila[0]).toContain("fallas.test.ts:");
  });

  it("REQ-PLA-003: el original no se toca", () => {
    const causa = delAlmacen();
    const error = new Error("no se pudo subir", { cause: causa });
    paraElLog(error);
    expect(error.cause).toBe(causa);
    expect(causa.message).toContain(CLAVE);
    expect(causa.Key).toBe(CLAVE);
  });

  it.each([
    ["una ruta", `PUT /${CLAVE}`],
    ["una clave de acceso", ACCESO],
  ])("REQ-PLA-003: un código que no parece de S3 no se copia: %s", (_caso, name) => {
    const error = Object.assign(delAlmacen(), { name });
    expect(lineaDe(error).falla.almacen).toEqual([{ estado: 403, pedido: PEDIDO }]);
  });

  it.each([
    ACCESO,
    "JUANA_PEREZ",
    "CERT_JUANA_PEREZ",
    "CERT_HAS_EXPIRED\n",
    `CERT_HAS_EXPIRED ${NOMBRE}`,
    "Z_JUANA_PEREZ",
  ])("REQ-PLA-003: un `code` con forma ajena no se copia, ni del almacén ni de otro error: %j", (code) => {
    const { falla } = lineaDe(Object.assign(delAlmacen(), { code, name: code }));
    expect(falla.almacen).toEqual([{ estado: 403, pedido: PEDIDO }]);
    expect(falla.codigo).toBe("HTTP 403");
    const deLaRed = Object.assign(new Error(ACCESO), { code });
    const conCausa = new Error("a", { cause: new AggregateError([deLaRed], "b") });
    for (const error of [deLaRed, conCausa]) expect(JSON.stringify(lineaDe(error))).not.toContain("codigo");
  });

  it("REQ-PLA-003: un número de pedido o un estado con otra forma no se copian", () => {
    const $metadata = { httpStatusCode: NOMBRE, requestId: `pedido de ${NOMBRE}` };
    expect(lineaDe(Object.assign(delAlmacen(), { $metadata })).falla.almacen).toEqual([{ codigo: "AccessDenied" }]);
  });

  it("REQ-PLA-003: de una respuesta que no es HTTP queda el código de Node", () => {
    const error = Object.assign(new Error(`Parse Error: ${CLAVE}`), {
      code: "HPE_INVALID_CONSTANT",
      rawPacket: Buffer.from(CLAVE),
      $metadata: { attempts: 3 },
    });
    expect(lineaDe(error).falla.almacen).toEqual([{ codigo: "HPE_INVALID_CONSTANT" }]);
  });
});

describe("los demás errores", () => {
  it("REQ-PLA-003: de uno de la base quedan la clase, el código, la restricción, la tabla y la pila, con la cola y el trabajo", () => {
    const linea = lineaDe(new Error(`no se pudo avisar a ${NOMBRE}`, { cause: deLaBase() }));
    const { level: _, time: __, pid: ___, hostname: ____, falla, ...resto } = linea;
    expect(resto).toEqual({ msg: "falló", cola: "prueba.cola", trabajoId: "t1", intento: 1 });
    expect(falla).toEqual({
      clase: "Error",
      pila: expect.any(Array),
      causa: {
        clase: "DatabaseError",
        codigo: "23505",
        restriccion: "personas_nombre_unico",
        tabla: "personas",
        pila: expect.any(Array),
      },
    });
    expect(falla.pila[0]).toContain("apps/worker/src/fallas.test.ts:");
    expect(JSON.stringify(linea)).not.toContain(NOMBRE);
  });

  it("REQ-PLA-003: con causas en ciclo, cada error sale una vez", () => {
    const [a, b]: Error[] = [new Error("a"), new RangeError("b")];
    Object.assign(a as Error, { cause: b });
    Object.assign(b as Error, { cause: a });
    expect(lineaDe(a).falla).toMatchObject({ clase: "Error", causa: { clase: "RangeError", sinMostrar: 1 } });
  });

  it("REQ-PLA-003: uno del que no se puede leer nada deja un texto fijo", () => {
    const lanzar = () => {
      throw new Error(ACCESO);
    };
    const opaco = new Proxy(new Error(ACCESO), { get: lanzar, ownKeys: lanzar, getPrototypeOf: lanzar });
    expect(lineaDe(opaco).falla).toMatchObject({ clase: "ilegible", pila: [] });
  });

  it("REQ-PLA-003: con el log caído, por la consola sale el mismo resumen, también del error del log", () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const caido = {
      error: () => {
        throw new RangeError(`no se pudo escribir ${NOMBRE}`);
      },
    } as unknown as Log;
    dejarEnElLog(caido, { cola: "prueba.cola", id: "t1" }, deLaBase(), {}, "falló");

    expect(consola).toHaveBeenCalledTimes(1);
    const escrito = consola.mock.calls[0]?.join(" ") ?? "";
    for (const parte of ["Worker: falló", "personas_nombre_unico", "prueba.cola", "t1", "RangeError"]) {
      expect(escrito).toContain(parte);
    }
    expect(escrito).not.toContain(NOMBRE);
  });
});

describe("un error que avisa pg-boss", () => {
  it("REQ-PLA-003: es una copia sin clase, y quedan igual la clase, el código, la tabla y la cola", () => {
    const error = deLaBase();
    const { message, stack } = error;
    const { falla, ...resto } = fallaDePgBoss({ ...error, message, stack, queue: "plazos.aviso", worker: "w1" });
    expect(resto).toEqual({ cola: "plazos.aviso" });
    expect(falla).toMatchObject({
      clase: "DatabaseError",
      codigo: "23505",
      restriccion: "personas_nombre_unico",
      tabla: "personas",
    });
    expect(falla.pila[0]).toContain("fallas.test.ts:");
    expect(JSON.stringify(falla)).not.toContain(NOMBRE);
  });

  it("REQ-PLA-003: uno que no es de la base queda como es, sin su mensaje", () => {
    expect(fallaDePgBoss(Object.assign(new Error(NOMBRE), { code: "ECONNREFUSED" }))).toEqual({
      falla: { clase: "Error", codigo: "ECONNREFUSED", pila: expect.any(Array) },
    });
  });
});

describe("los avisos del despachador", () => {
  const RETENIDAS = "Las entregas quedan retenidas y salen cuando la marca vuelva a decir produccion";

  it.each([
    "la marca de la base existe y no se puede leer (42501)",
    "la marca de la base no está y hay entregas que estuvieron retenidas",
    "la base estaba marcada entorno=pruebas y la marca cambió (la marca de la base tiene más de una fila)",
  ])("REQ-PLA-003: el de la marca queda entero, porque no cita a nadie: %s", (motivo) => {
    const aviso = `Los webhooks no se envían: ${motivo}. ${RETENIDAS}`;
    expect(avisoDelDespachador(new Error(aviso))).toBe(aviso);
  });

  it.each([
    ["con un texto delante", `${NOMBRE}. Los webhooks no se envían: la marca de la base está vacía. ${RETENIDAS}`],
    ["con otro motivo", `Los webhooks no se envían: ${NOMBRE}. ${RETENIDAS}`],
    ["con un texto citado", `Los webhooks no se envían: la marca de la base "${NOMBRE}". ${RETENIDAS}`],
    [
      "con otro tipo",
      `La suscripción sus_1 pide ${NOMBRE}: un evento de ese tipo se guardó sin estar declarado externo`,
    ],
    ["de la base", `duplicate key: ${NOMBRE}`],
  ])("REQ-PLA-003: el mensaje de otro error no pasa por un aviso: %s", (_caso, mensaje) => {
    expect(avisoDelDespachador(new Error(mensaje))).toBeUndefined();
  });
});
