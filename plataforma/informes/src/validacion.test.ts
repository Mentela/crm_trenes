import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { dia, instante, lista, numero, objeto, texto, textoONulo } from "./validacion.ts";

function errorDe(intento: () => unknown): ErrorDeDominio {
  try {
    intento();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un error");
}

describe("validación de datos de plantilla", () => {
  it("acepta valores válidos y los devuelve tal cual", () => {
    expect(objeto({ a: 1 }, "datos")).toEqual({ a: 1 });
    expect(texto("Belgrano", "linea")).toBe("Belgrano");
    expect(texto("", "nota", { vacio: true })).toBe("");
    expect(textoONulo(null, "fin")).toBeNull();
    expect(textoONulo("x", "fin")).toBe("x");
    expect(numero(2.5, "horas", { minimo: 0 })).toBe(2.5);
    expect(instante("2027-03-01T12:00:00.000Z", "hora")).toBe("2027-03-01T12:00:00.000Z");
    expect(instante("2027-03-01T09:00:00-03:00", "hora")).toBe("2027-03-01T09:00:00-03:00");
    expect(dia("2027-03-01", "dia")).toBe("2027-03-01");
    expect(lista([1, 2], "n", (v, campo) => numero(v, campo))).toEqual([1, 2]);
  });

  it("rechaza con código estable, estado 400 y la ruta del campo", () => {
    const casos: [() => unknown, string, RegExp][] = [
      [() => objeto([], "datos"), "datos", /objeto/],
      [() => objeto(null, "datos"), "datos", /objeto/],
      [() => texto(3, "linea"), "linea", /texto/],
      [() => texto("  ", "linea"), "linea", /vacío/],
      [() => textoONulo(undefined, "fin"), "fin", /texto o null/],
      [() => numero("2", "horas"), "horas", /número/],
      [() => numero(Number.POSITIVE_INFINITY, "horas"), "horas", /número/],
      [() => numero(-1, "horas", { minimo: 0 }), "horas", /mayor o igual a 0/],
      [() => instante("2027-03-01 12:00", "hora"), "hora", /ISO 8601/],
      [() => instante("2027-03-01T12:00:00", "hora"), "hora", /ISO 8601/],
      [() => instante("2027-02-30T12:00:00Z", "hora"), "hora", /ISO 8601/],
      [() => dia("2027-13-01", "dia"), "dia", /AAAA-MM-DD/],
      [() => lista("x", "filas", (v) => v), "filas", /lista/],
      [() => lista([1, "x"], "n", (v, campo) => numero(v, campo)), "n[1]", /número/],
    ];
    for (const [intento, campo, mensaje] of casos) {
      const error = errorDe(intento);
      expect(error).toMatchObject({ codigo: "datos-invalidos", estado: 400 });
      expect(error.errores?.[0]?.campo).toBe(campo);
      expect(error.errores?.[0]?.mensaje).toMatch(mensaje);
    }
  });
});
