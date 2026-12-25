// Lo que acceso espera de la regla común (T1-521): la función es de `@crm/nucleo`, el módulo no tiene una propia.
import { camposNoAdmitidos, textoNoAdmitido } from "@crm/nucleo";
import { describe, expect, it } from "vitest";

const texto = { type: "string" };
const esquema = {
  type: "object",
  properties: {
    nombre: texto,
    datos: { type: "object", properties: { acto: texto } },
    notas: { type: "array", items: texto },
    firmas: { type: "array", items: { type: "object", properties: { quien: texto } } },
  },
};
const NULO = "No puede contener el carácter nulo (U+0000)";
const SUELTO = "No puede contener un surrogate UTF-16 sin pareja";

describe("textos que la base no admite", () => {
  it("REQ-ACC-001: nombra cada campo, también en objetos anidados y en listas", () => {
    const entrada = {
      nombre: "a\u0000",
      datos: { acto: "\udc00b" },
      notas: ["bien", "mal\u0000"],
      firmas: [{ quien: "bien" }, { quien: "mal\ud800" }],
    };
    expect(camposNoAdmitidos(entrada, esquema)).toEqual([
      { campo: "nombre", mensaje: NULO },
      { campo: "datos.acto", mensaje: SUELTO },
      { campo: "notas[1]", mensaje: NULO },
      { campo: "firmas[1].quien", mensaje: SUELTO },
    ]);
  });

  it("REQ-ACC-001: no marca un texto bien formado, un valor ausente ni lo que el esquema no declara", () => {
    expect(camposNoAdmitidos({ nombre: "Ñandú 🚂", datos: null, notas: [1, true], otra: "\u0000" }, esquema)).toEqual(
      [],
    );
    expect(camposNoAdmitidos(undefined, esquema)).toEqual([]);
    expect(camposNoAdmitidos({ nombre: "a\u0000" }, undefined)).toEqual([]);
    // El cuerpo entero como texto no es ningún campo: lo rechaza la validación de la forma.
    for (const entero of ["a\u0000", ["a\u0000"]]) expect(camposNoAdmitidos(entero, esquema)).toEqual([]);
  });

  it("REQ-ACC-001: el error es un 422 con los campos y sin el texto recibido", () => {
    const error = textoNoAdmitido(camposNoAdmitidos({ nombre: "Rosa Razón\u0000" }, esquema));
    expect(error).toMatchObject({
      codigo: "texto-no-admitido",
      estado: 422,
      errores: [{ campo: "nombre", mensaje: NULO }],
    });
    expect(error.message).toBe(`nombre: ${NULO}`);
  });
});
