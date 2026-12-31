// Con qué reconoce la cola del modo degradado un error que ya escribió en el log (T1-658; REQ-PLA-003; técnico 9.1.4).
import { resumenDelError } from "@crm/nucleo/errores-en-registros";
import { describe, expect, it } from "vitest";
import { claveDeLaFalla } from "./modoDegradado.ts";

describe("con qué se reconoce un error que ya está en el log (T1-658)", () => {
  const claveDe = (error: unknown) => claveDeLaFalla(resumenDelError(error));
  const enUnLugar = (mensaje: string, causa?: unknown) => new Error(mensaje, { cause: causa });
  const enOtroLugar = (mensaje: string) => new Error(mensaje);
  const conCodigo = (code: string) => Object.assign(enUnLugar("x"), { code });

  it("REQ-PLA-003: es la misma en cada intento del mismo error, y no lleva nada de su mensaje", () => {
    const clave = claveDe(enUnLugar("falló"));
    for (const mensaje of [
      "falló",
      "el dato 1234 de Juana Pérez",
      "Juana Pérez\n    at leer (/srv/crm/apps/api/src/juana.ts:1:2)",
    ]) {
      expect(claveDe(enUnLugar(mensaje))).toBe(clave);
    }
    const causada = claveDe(enUnLugar("a", new TypeError("Juana Pérez")));
    expect(claveDe(enUnLugar("b", new TypeError("otro dato")))).toBe(causada);
    expect(causada).not.toMatch(/Juana|juana/);
  });

  it("REQ-PLA-003: cambia con el código, con el lugar donde falló y con la clase o el código de la causa", () => {
    const errores = [
      enUnLugar("x"),
      enOtroLugar("x"),
      conCodigo("ECONNREFUSED"),
      conCodigo("ECONNRESET"),
      enUnLugar("x", enOtroLugar("x")),
      enUnLugar("x", new TypeError("x")),
      enUnLugar("x", conCodigo("ECONNREFUSED")),
      enUnLugar("x", conCodigo("ECONNRESET")),
    ];
    expect(new Set(errores.map(claveDe)).size).toBe(errores.length);
  });
});
