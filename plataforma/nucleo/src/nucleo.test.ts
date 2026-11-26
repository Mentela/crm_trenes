import { describe, expect, it } from "vitest";
import {
  aProblema,
  conflicto,
  ErrorDeDominio,
  esIdDe,
  noEncontrado,
  nuevoId,
  prohibido,
  relojDelSistema,
  relojFijo,
} from "./index.ts";

describe("errores", () => {
  it("REQ-PLA-001: un error de dominio se convierte en problem+json con su estado", () => {
    const problema = aProblema(noEncontrado("Suceso", "suc_1"), { traceId: "t-1" });
    expect(problema).toEqual({
      type: "https://crm-ferroviario.ar/problemas/no-encontrado",
      title: "Suceso no encontrado",
      status: 404,
      detail: "suc_1",
      codigo: "no-encontrado",
      traceId: "t-1",
    });
  });

  it("REQ-PLA-001: un error inesperado devuelve 500 genérico sin filtrar el mensaje interno", () => {
    const problema = aProblema(new Error("password=secreto en la cadena de conexión"));
    expect(problema.status).toBe(500);
    expect(problema.codigo).toBe("error-interno");
    expect(JSON.stringify(problema)).not.toContain("secreto");
  });

  it("REQ-PLA-001: conserva los errores de validación por campo", () => {
    const error = new ErrorDeDominio({
      codigo: "validacion",
      titulo: "Datos inválidos",
      estado: 400,
      errores: [{ campo: "km", mensaje: "Debe estar dentro del ramal" }],
    });
    expect(aProblema(error).errores).toEqual([{ campo: "km", mensaje: "Debe estar dentro del ramal" }]);
  });
});

describe("errores frecuentes", () => {
  it("prohibido y conflicto llevan su estado HTTP", () => {
    expect(aProblema(prohibido())).toMatchObject({ status: 403, codigo: "prohibido" });
    expect(aProblema(conflicto("El suceso cambió"))).toMatchObject({ status: 409, detail: "El suceso cambió" });
  });
});

describe("ids", () => {
  it("genera ids con prefijo reconocible", () => {
    const id = nuevoId("suc");
    expect(esIdDe("suc", id)).toBe(true);
    expect(esIdDe("ope", id)).toBe(false);
  });
});

describe("reloj", () => {
  it("un reloj fijo avanza solo cuando se le pide", () => {
    const reloj = relojFijo("2027-06-01T09:00:00-03:00");
    expect(reloj.ahora().toISOString()).toBe("2027-06-01T12:00:00.000Z");
    reloj.avanzar(24 * 60 * 60 * 1000);
    expect(reloj.ahora().toISOString()).toBe("2027-06-02T12:00:00.000Z");
  });

  it("el reloj del sistema devuelve la hora actual", () => {
    const antes = Date.now();
    const ahora = relojDelSistema.ahora().getTime();
    expect(ahora).toBeGreaterThanOrEqual(antes);
    expect(ahora - antes).toBeLessThan(1000);
  });
});
