// Lo que queda de la última línea de un proceso (T1-636; T1-654; REQ-PLA-003; Ley 25.326, arts. 4 y 9). Datos inventados.
import { afterEach, expect, it, vi } from "vitest";
import { ultimaLinea } from "./index.ts";

const QUEDA = { falla: { clase: "RangeError", pila: [] } };
const consola = () => vi.spyOn(console, "error").mockImplementation(() => {});
afterEach(() => vi.restoreAllMocks());

it("REQ-PLA-003: con el log sano va ahí, y nada a la salida de error", () => {
  const deError = consola();
  const escribir = vi.fn();
  ultimaLinea("Worker", escribir, QUEDA, "se cierra");
  expect(escribir.mock.calls).toEqual([[QUEDA, "se cierra"]]);
  expect(deError).not.toHaveBeenCalled();
});

it("REQ-PLA-003: si el log falla, va a la salida de error con el resumen de esa falla, sin su mensaje ni su detalle", () => {
  const deError = consola();
  const delLog = Object.assign(new Error("Juana Inventada"), { code: "ENOSPC", detail: "Key (dni)=(99111222)" });
  const escribir = () => {
    throw delLog;
  };
  ultimaLinea("Worker", escribir, QUEDA, "se cierra");
  expect(deError).toHaveBeenCalledTimes(1);
  const [texto, objeto] = deError.mock.calls[0] ?? [];
  expect(texto).toBe("Worker: se cierra");
  expect(JSON.parse(objeto)).toEqual({
    ...QUEDA,
    falloDelLog: { clase: "Error", codigo: "ENOSPC", pila: expect.any(Array) },
  });
  for (const dato of ["Juana", "99111222"]) expect(objeto).not.toContain(dato);
});
