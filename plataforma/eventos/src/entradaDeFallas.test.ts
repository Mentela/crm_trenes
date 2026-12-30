// La entrada `@crm/eventos/fallas`, por su nombre público, como la importa el worker (T1-549; Ley 25.326, art. 4;
// contrato 24.3.3): ni el log ni la consola reciben lo que contestó otro sistema, que puede repetir lo que se le mandó.
import { get } from "node:http";
import { type AddressInfo, createServer } from "node:net";
import { format, inspect } from "node:util";
import * as entrada from "@crm/eventos/fallas";
import { codigoSeguro, FallaDeTrabajo, registrarFalla, sinBytes } from "@crm/eventos/fallas";
import { afterEach, describe, expect, it, vi } from "vitest";

const DATO = "DNI 20111222";
const TRABAJO = { cola: "tareas.vencimientos", id: "trabajo-1", datos: {} };
const PREFIJO = "Tareas programadas";

afterEach(() => {
  vi.restoreAllMocks();
});

/** El dato como texto, y como la consola (hexadecimal) y JSON (lista de números) escriben un Buffer. */
const FORMAS = [
  DATO,
  Buffer.from(DATO)
    .toString("hex")
    .replace(/(..)(?=.)/g, "$1 "),
  [...Buffer.from(DATO)].join(","),
];
const formasEn = (texto: string) => FORMAS.filter((forma) => texto.includes(forma));
const entero = (valor: unknown) => inspect(valor, { depth: null, showHidden: true });

/** El error de pedirle algo a un servidor que contesta el dato en crudo, sin HTTP. */
async function errorDe(pedir: (url: string) => Promise<unknown>): Promise<unknown> {
  const servidor = createServer((s) => s.on("error", () => {}).once("data", () => s.end(DATO)));
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  try {
    return await pedir(`http://127.0.0.1:${(servidor.address() as AddressInfo).port}/`);
  } finally {
    servidor.close();
  }
}

const deHttp = () => errorDe((url) => new Promise((listo) => get(url, listo).on("error", listo)));
const deFetch = () => errorDe((url) => fetch(url).catch((error) => error));
/** El de `fetch` en Node 24, fijo para que no dependa de la versión: sin código. */
const deFetchSinCodigo = async () =>
  new TypeError("fetch failed", {
    cause: Object.assign(new Error("Response does not match the HTTP/1.1 protocol"), {
      name: "HTTPParserError",
      code: undefined,
      data: DATO,
    }),
  });

/** Un error que falla, citando el dato, al leerle el código, la causa o el tipo. */
const ilegible = () =>
  new Proxy(new Error(DATO), {
    get: () => {
      throw new Error(DATO);
    },
    getPrototypeOf: () => {
      throw new Error(DATO);
    },
  });

/** Lo que `registrarFalla` manda al log y lo que escribe en la consola. */
function registrar(error: unknown, { fallaElLog = false, prefijo }: { fallaElLog?: boolean; prefijo?: string } = {}) {
  const consola = vi.spyOn(console, "error").mockImplementation(() => {});
  const log = vi.fn((_falla: unknown) => {
    if (fallaElLog) throw new Error("no se pudo escribir");
  });
  registrarFalla(log, TRABAJO, error, prefijo);
  return { log: log.mock.calls.map(([falla]) => falla), consola: consola.mock.calls };
}

describe("@crm/eventos/fallas", () => {
  it("ofrece solo lo que usa el worker, y el índice del paquete no lo suma", async () => {
    const nombres = ["FallaDeTrabajo", "codigoSeguro", "registrarFalla", "sinBytes"];
    expect(Object.keys(entrada).sort()).toEqual(nombres);
    const indice = Object.keys(await import("@crm/eventos"));
    expect(indice.filter((nombre) => [...nombres, "IntentoFallido"].includes(nombre))).toEqual([]);
  });

  it.each([
    ["http, con rawPacket y código HPE_*", deHttp, "Error", "HPE_INVALID_CONSTANT"],
    ["fetch, con data", deFetch, "TypeError", undefined],
    ["fetch en Node 24, con data y sin código", deFetchSinCodigo, "TypeError", undefined],
  ])("REQ-PLA-003: los bytes de una respuesta no salen (%s)", async (_caso, pedir, clase, code) => {
    const error = await pedir();
    expect(formasEn(entero(error))).not.toEqual([]);

    expect(formasEn(entero(sinBytes(error)))).toEqual([]);
    expect(formasEn(entero(new FallaDeTrabajo(TRABAJO, error)))).toEqual([]);
    // Los códigos HPE_* no están en el vocabulario de `codigoDelError`: quedan en el log, no en la cola.
    expect(codigoSeguro(error)).toBe(clase);

    const { log } = registrar(error);
    expect(log).toHaveLength(1);
    expect(log[0]).toBeInstanceOf(FallaDeTrabajo);
    expect(log[0]).toMatchObject({ cola: TRABAJO.cola, trabajoId: TRABAJO.id });
    const [primero] = (log[0] as FallaDeTrabajo).errors;
    expect([primero.message, primero.code]).toEqual([(error as Error).message, code]);
    expect(formasEn(entero(log[0]))).toEqual([]);
    expect(formasEn(JSON.stringify((log[0] as FallaDeTrabajo).errors))).toEqual([]);

    const { consola } = registrar(error, { fallaElLog: true, prefijo: PREFIJO });
    expect(consola).toHaveLength(1);
    // Lo que contestó el otro sistema puede estar también en el mensaje: queda la clase (T1-632).
    expect(format(...(consola[0] as [unknown]))).toContain(`"clase":"${clase}"`);
    expect(format(...(consola[0] as [unknown]))).not.toContain((error as Error).message);
    expect(formasEn(entero(consola))).toEqual([]);
  });

  it("REQ-PLA-003: un error que falla al leerlo deja un texto fijo y no lanza", () => {
    expect(codigoSeguro(ilegible())).toBe("error ilegible");
    const { log, consola } = registrar(ilegible());
    expect(log).toMatchObject([{ name: "FallaDeTrabajo", errors: ["error ilegible"] }]);
    expect(consola).toEqual([]);
    expect(formasEn(entero(log))).toEqual([]);
  });

  it.each([
    [PREFIJO, PREFIJO],
    [undefined, "Despachador de eventos"],
  ])("REQ-PLA-011: si falla el log, la consola dice de quién es la falla (prefijo %s)", (prefijo, esperado) => {
    const { consola } = registrar(new RangeError("falla"), { fallaElLog: true, prefijo });
    expect(consola).toEqual([
      [`${esperado}: Falló un intento del trabajo trabajo-1 de la cola tareas.vencimientos`, expect.any(String)],
    ]);
    expect(JSON.parse(consola[0]?.[1])).toEqual({
      cola: TRABAJO.cola,
      trabajoId: TRABAJO.id,
      falla: {
        clase: "RangeError",
        pila: expect.arrayContaining([expect.stringContaining("entradaDeFallas.test.ts")]),
      },
      falloDelLog: { clase: "Error", pila: expect.any(Array) },
    });
  });

  it("REQ-PLA-003: si falla el log, la consola no lleva el nombre que citan el error, su causa, los datos del trabajo ni el error del log", () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    class DatabaseError extends Error {}
    const cause = Object.assign(new DatabaseError(`Key (nombre)=(${DATO}) already exists.`), {
      code: "23505",
      detail: DATO,
      table: "personas",
      constraint: "personas_nombre_unico",
    });
    registrarFalla(
      (falla) => {
        throw new Error(`no se pudo escribir ${inspect(falla)}`, { cause });
      },
      { ...TRABAJO, datos: { motivo: DATO } },
      new Error(`no se pudo avisar a ${DATO}`, { cause }),
    );
    expect(consola).toHaveBeenCalledTimes(1);
    expect(formasEn(entero(consola.mock.calls))).toEqual([]);
    // Con lo que queda se encuentra la falla.
    expect(JSON.parse(consola.mock.calls[0]?.[1])).toMatchObject({
      trabajoId: TRABAJO.id,
      falla: { causa: { codigo: "23505", tabla: "personas", restriccion: "personas_nombre_unico" } },
    });
  });

  it("REQ-PLA-003: si falla el log y el error no se puede leer, la consola dice que es ilegible", () => {
    const { consola } = registrar(ilegible(), { fallaElLog: true });
    expect(consola).toHaveLength(1);
    expect(JSON.parse(consola[0]?.[1])).toMatchObject({ trabajoId: TRABAJO.id, falla: { clase: "ilegible" } });
    expect(formasEn(entero(consola))).toEqual([]);
  });

  it.each([
    [PREFIJO, "Tareas programadas: falló un trabajo y no se pudo escribir su error"],
    [undefined, "Despachador de eventos: falló un trabajo y no se pudo escribir su error"],
  ])("REQ-PLA-011: si la consola no puede escribir el error, sale un texto fijo (prefijo %s)", (prefijo, texto) => {
    const consola = vi.spyOn(console, "error").mockImplementationOnce(() => {
      throw new Error(DATO);
    });
    const log = () => {
      throw new Error("no se pudo escribir");
    };
    expect(() => registrarFalla(log, TRABAJO, new Error("falla"), prefijo)).not.toThrow();
    expect(consola.mock.calls.slice(1)).toEqual([[texto]]);
  });
});
