// Lo que llega al log de un intento fallido, sin base ni red (T1-541; Ley 25.326, art. 4): el error con sus causas, sin
// los bytes ni los datos del pedido que Node cuelga de un error de red.
import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { codigoDeLaSalida, FallaDeTrabajo, IntentoFallido } from "./fallas.ts";

const falla = (error: unknown) => new FallaDeTrabajo({ cola: "cola", id: "1", datos: {} }, error);
const DATO = "DNI 20111222";
const deParseo = () =>
  Object.assign(new Error("Parse Error: Expected HTTP/"), {
    code: "HPE_INVALID_CONSTANT",
    reason: "Expected HTTP/",
    rawPacket: Buffer.from(DATO),
  });
const LIMPIO = { message: "Parse Error: Expected HTTP/", code: "HPE_INVALID_CONSTANT", reason: "Expected HTTP/" };

describe("FallaDeTrabajo", () => {
  it("REQ-PLA-003: rawPacket no llega al log, y el error original no cambia", () => {
    const error = Object.freeze(deParseo());
    const [copia] = falla(error).errors;
    expect(copia).toMatchObject(LIMPIO);
    expect(copia).toBeInstanceOf(Error);
    expect(copia.stack).toBe(error.stack);
    expect(copia).not.toHaveProperty("rawPacket");
    expect(error.rawPacket.toString()).toBe(DATO);
  });

  it("REQ-PLA-003: rawPacket tampoco llega desde una causa, a cualquier profundidad, ni desde un AggregateError", () => {
    const adentro = new Error("nivel 2", { cause: new AggregateError([deParseo()], "nivel 3") });
    const error = new Error("nivel 0", { cause: { message: "nivel 1", cause: adentro } });
    const { errors } = falla(error);
    expect(errors.map((e) => e.message)).toEqual(["nivel 0", "nivel 1", "nivel 2", "nivel 3"]);
    expect(errors[3].errors[0]).toMatchObject(LIMPIO);
    expect(errors[3].errors[0]).not.toHaveProperty("rawPacket");
    // Por la cadena de causas se llega a las mismas copias, no a los originales.
    expect(errors[0].cause.cause.cause).toBe(errors[3]);
    expect(adentro.cause).toHaveProperty("errors.0.rawPacket");
  });

  it("REQ-PLA-003: tampoco el texto crudo que fetch deja en data", async () => {
    const eco = createServer((s) => s.on("error", () => {}).on("data", (parte) => s.write(parte)));
    await new Promise<void>((listo) => eco.listen(0, "127.0.0.1", listo));
    const { port } = eco.address() as { port: number };
    const error = await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: DATO }).catch((e) => e);
    eco.close();
    expect(error.cause.data).toContain("POST / HTTP/1.1");

    const { errors } = falla(error);
    // El código depende de la versión: el fetch de Node 22 trae HPE_INVALID_CONSTANT y el de Node 24, ninguno.
    expect(errors).toMatchObject([{ message: "fetch failed" }, { name: "HTTPParserError", code: error.cause.code }]);
    expect(errors[1].message).toBe(error.cause.message);
    expect(errors[1]).not.toHaveProperty("data");
  });

  it.each(["HPE_INVALID_CONSTANT", undefined])(
    "REQ-PLA-003: data de un HTTPParserError con código %s no llega",
    (code) => {
      const cause = Object.assign(new Error("respuesta que no es HTTP"), { name: "HTTPParserError", code, data: DATO });
      const { errors } = falla(new TypeError("fetch failed", { cause }));
      expect(errors[1]).toMatchObject({ name: "HTTPParserError", message: "respuesta que no es HTTP" });
      expect(errors[1]).not.toHaveProperty("data");
    },
  );

  it("REQ-PLA-003: tampoco la dirección entera de una URL inválida, el certificado del receptor ni otros bytes", () => {
    const { error } = (() => {
      try {
        return { error: new URL(`http://usuario:${DATO}@[mal`) };
      } catch (e) {
        return { error: e as Error };
      }
    })();
    expect(error).toHaveProperty("input");
    expect(falla(error).errors[0]).not.toHaveProperty("input");
    const deTls = Object.assign(new Error("x"), {
      code: "ERR_TLS_CERT_ALTNAME_INVALID",
      host: "a.b",
      cert: { CN: "c" },
    });
    expect(falla(deTls).errors[0]).toMatchObject({ code: "ERR_TLS_CERT_ALTNAME_INVALID", host: "a.b" });
    expect(falla(deTls).errors[0]).not.toHaveProperty("cert");
    expect(falla(Object.assign(new Error("x"), { extra: { trozo: new Uint8Array(3) } })).errors[0].extra).toEqual({});
    expect(falla(Buffer.from(DATO)).errors).toEqual(["bytes que no se copian al log"]);
  });

  it("REQ-PLA-011: las causas en ciclo salen una sola vez cada una, con o sin bytes", () => {
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    a.cause = b;
    expect(falla(a).errors).toHaveLength(2);
    expect(falla(a).errors[1]).toBe(b);

    const cruda = Object.assign(b, { rawPacket: Buffer.from(DATO) });
    const { errors } = falla(a);
    expect(errors.map((e) => e.message)).toEqual(["a", "b"]);
    expect(errors[1].cause).toBe(errors[0]);
    expect(errors[1]).not.toHaveProperty("rawPacket");
    expect(cruda).toHaveProperty("rawPacket");
  });

  it("REQ-PLA-011: una cadena de causas sin fin no traba el proceso", () => {
    class SinFin extends Error {
      override get cause() {
        return new SinFin("otra");
      }
    }
    expect(falla(new SinFin("primera")).errors.length).toBeLessThanOrEqual(100);
  });

  it("REQ-PLA-011: de un error con propiedades que lanzan al leerlas queda en el log lo que se puede leer", () => {
    expect(falla(ilegible()).errors).toMatchObject([
      { message: "se pudo leer", code: "no se pudo leer" },
      "no se pudo leer",
    ]);
  });
});

/** Un error que falla, citando el dato, cuando se le lee la causa o el código. */
function ilegible() {
  const lanzar = () => {
    throw new Error(DATO);
  };
  return Object.defineProperties(new Error("se pudo leer"), {
    cause: { get: lanzar },
    code: { get: lanzar, enumerable: true },
  });
}

describe("IntentoFallido", () => {
  it("REQ-PLA-003: un error que falla al leerlo deja un texto fijo", () => {
    expect(new IntentoFallido("a.b", ilegible()).message).toBe(
      "Falló a.b: error ilegible. En el log del worker quedó dónde falló, sin el mensaje del error",
    );
  });
});

describe("codigoDeLaSalida", () => {
  const salidaDe = (error: unknown, que = "red.baja") => {
    const { name, message } = new IntentoFallido(que, error);
    return { name, message };
  };

  it("REQ-PLA-003: lee la clase y el código que dejó el despachador, y dice si el trabajo venció", () => {
    const deLaBase = Object.assign(new Error(DATO), { code: "ECONNREFUSED" });
    expect(codigoDeLaSalida(salidaDe(deLaBase))).toBe("Error ECONNREFUSED");
    expect(codigoDeLaSalida(salidaDe(new TypeError(DATO), "la entrega ent_1"))).toBe("TypeError");
    expect(codigoDeLaSalida({ value: { message: "job timed out" } })).toBe("VENCIDO");
    expect(codigoDeLaSalida({ value: { message: "job heartbeat timeout" } })).toBe("VENCIDO");
    expect(codigoDeLaSalida({ name: "Error", message: "handler execution exceeded 900s" })).toBe("VENCIDO");
  });

  it("REQ-PLA-003: un texto que no escribió el despachador no se copia", () => {
    expect(codigoDeLaSalida(null)).toBeUndefined();
    expect(codigoDeLaSalida({ name: "Error", message: DATO })).toBeUndefined();
    expect(codigoDeLaSalida({ value: { message: `Falló x: ${DATO}. En el log del worker` } })).toBeUndefined();
    expect(codigoDeLaSalida({ name: "IntentoFallido", message: `Falló x: Pérez, ${DATO}. En el log del worker` })).toBe(
      undefined,
    );
  });
});
