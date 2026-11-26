import { describe, expect, it } from "vitest";
import { quitarReservados, rutaReservadaValida } from "./reservados.ts";

describe("datos reservados", () => {
  const datos = {
    sucesoId: "suc_1",
    victima: { nombre: "Juan", dni: "20111222", edad: 40 },
    testigos: [
      { nombre: "Ana", dni: "30111222" },
      { nombre: "Luis", dni: "31111222" },
    ],
    ubicacion: { ramal: "CC", km: 120.5 },
  };

  it("REQ-PLA-004: saca una clave completa, una clave anidada y la misma clave en cada elemento de una lista", () => {
    expect(quitarReservados(datos, ["victima.dni", "testigos.dni", "ubicacion"])).toEqual({
      sucesoId: "suc_1",
      victima: { nombre: "Juan", edad: 40 },
      testigos: [{ nombre: "Ana" }, { nombre: "Luis" }],
    });
  });

  it("no modifica los datos originales, que siguen completos para los handlers internos", () => {
    const copia = structuredClone(datos);
    quitarReservados(datos, ["victima", "testigos.dni"]);
    expect(datos).toEqual(copia);
  });

  it("ignora rutas que no están y rutas que atraviesan valores simples", () => {
    expect(quitarReservados(datos, ["inexistente.algo", "sucesoId.algo", "ubicacion.km.x"])).toEqual(datos);
    expect(quitarReservados({ a: null, b: [1, "x"] }, ["a.b", "b.c"])).toEqual({ a: null, b: [1, "x"] });
  });

  it("una ruta que apunta a un prototipo no toca nada fuera de los datos", () => {
    const resultado = quitarReservados({ a: 1 }, ["__proto__.toString", "constructor.prototype"]);
    expect(resultado).toEqual({ a: 1 });
    expect(typeof Object.prototype.toString).toBe("function");
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it("sin rutas devuelve una copia igual", () => {
    const resultado = quitarReservados(datos, []);
    expect(resultado).toEqual(datos);
    expect(resultado).not.toBe(datos);
  });

  it("valida el formato de las rutas", () => {
    expect(rutaReservadaValida("victima.dni")).toBe(true);
    expect(rutaReservadaValida("datos_personales")).toBe(true);
    expect(rutaReservadaValida("")).toBe(false);
    expect(rutaReservadaValida("a..b")).toBe(false);
    expect(rutaReservadaValida(".a")).toBe(false);
    expect(rutaReservadaValida("a b")).toBe(false);
  });
});
