// Traducción de los campos reservados de un módulo a lo que recibe la exportación (T1-469; REQ-PLA-011; Ley 25.326). Que
// se apliquen a cada tabla de sucesos lo prueba textosDeSucesos.test.ts contra la base.
import { HUELLAS_DE_TEXTOS_RESERVADOS, TEXTOS_LIBRES } from "@crm/sucesos/worker";
import { describe, expect, it } from "vitest";
import { reservarCampos, reservarManifiestoConReservados } from "./reservadosDeTextos.ts";

const R = "[reservado]";

/** Lo que sale en la columna `c` de una tabla con esos campos reservados. */
function sale(campos: string[], texto: string | null) {
  const regla = reservarCampos({ t: campos }).reglas["t.c"];
  if (!regla) throw new Error("la columna no tiene regla");
  return regla({ c: texto, otra: "x" });
}
const saleDe = (campos: string[], valor: unknown) => JSON.parse(sale(campos, JSON.stringify(valor)) ?? "");

describe("qué columnas no salen y cuáles salen en parte", () => {
  it("REQ-PLA-011: la columna entera no sale y la ruta de un jsonb tiene su regla, juntando las dos listas", () => {
    const { columnas, reglas } = reservarCampos(
      { a: ["motivo", "c.detalle", "c.otro"], b: ["d[]"] },
      { a: ["huella"] },
    );
    expect(columnas).toEqual(["a.motivo", "a.huella"]);
    expect(Object.keys(reglas)).toEqual(["a.c", "b.d"]);
  });

  it("REQ-PLA-011: si un campo pide la columna entera y otro una parte, no sale nada de la columna", () => {
    const { columnas, reglas } = reservarCampos({ a: ["c.detalle"] }, { a: ["c"] });
    expect(columnas).toEqual(["a.c"]);
    expect(reglas).toEqual({});
  });

  it("REQ-PLA-011: una ruta que no se entiende reserva la columna entera", () => {
    for (const campo of ["c[0]", "c.", "c..x", "c[].con espacio", "c[", "c.x[1]"]) {
      expect(reservarCampos({ t: [campo] }), campo).toEqual({ columnas: ["t.c"], reglas: {} });
    }
  });

  it("REQ-PLA-011: cada campo de las listas de sucesos cae en una columna que no sale o en una con regla", () => {
    const { columnas, reglas } = reservarCampos(TEXTOS_LIBRES, HUELLAS_DE_TEXTOS_RESERVADOS);
    const cubiertas: string[] = [...columnas, ...Object.keys(reglas)];
    const pedidas = [TEXTOS_LIBRES, HUELLAS_DE_TEXTOS_RESERVADOS].flatMap((lista) =>
      Object.entries(lista).flatMap(([tabla, campos]) => campos.map((c) => `${tabla}.${c.split(/[.[]/)[0]}`)),
    );
    expect(cubiertas.sort()).toEqual([...new Set(pedidas)].sort());
  });
});

describe("la parte reservada de un jsonb", () => {
  it("REQ-PLA-011: pone la marca en cada lugar de la ruta y deja el resto igual", () => {
    expect(saleDe(["c.detalle"], { vagones: [1], detalle: "x" })).toEqual({ vagones: [1], detalle: R });
    expect(saleDe(["c[]"], ["x", { y: 1 }, 3])).toEqual([R, R, R]);
    expect(saleDe(["c[].a", "c[].b.d"], [{ a: "x", b: { d: "y", e: 1 }, f: 2 }])).toEqual([
      { a: R, b: { d: R, e: 1 }, f: 2 },
    ]);
  });

  it("REQ-PLA-011: un nulo sigue nulo, en la columna y adentro, y no se agrega una clave que no estaba", () => {
    expect(sale(["c.detalle"], null)).toBeNull();
    expect(saleDe(["c.detalle"], { detalle: null })).toEqual({ detalle: null });
    expect(saleDe(["c[].b.d"], [{ b: null }, null, {}])).toEqual([{ b: null }, null, {}]);
    expect(saleDe(["c.detalle"], { vagones: [] })).toEqual({ vagones: [] });
  });

  it("REQ-PLA-011: si no tiene la forma de la ruta se reserva entero, y con un texto que no es JSON no lanza", () => {
    expect(saleDe(["c.detalle"], ["Ana"])).toBe(R);
    expect(saleDe(["c.detalle"], "Ana")).toBe(R);
    expect(saleDe(["c[].a"], { a: "Ana" })).toBe(R);
    expect(saleDe(["c[].b.d"], [{ b: "Ana" }, { b: ["Ana"] }])).toEqual([{ b: R }, { b: R }]);
    expect(sale(["c.detalle"], "{Ana")).toBe(JSON.stringify(R));
  });
});

describe("el manifiesto que guarda cada pedido", () => {
  it("REQ-PLA-011: sale solo el de un pedido sin los datos reservados", () => {
    const manifiesto = '{"archivos": []}';
    expect(reservarManifiestoConReservados({ manifiesto, incluye_reservados: "false" })).toBe(manifiesto);
    for (const incluye_reservados of ["true", "t", null]) {
      expect(reservarManifiestoConReservados({ manifiesto, incluye_reservados })).toBe(JSON.stringify(R));
    }
    expect(reservarManifiestoConReservados({ manifiesto: null, incluye_reservados: "true" })).toBeNull();
  });
});
