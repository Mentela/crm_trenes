// Lo que `@crm/sucesos/worker` le da al worker además de sus tareas (T1-473): las listas de textos libres y de huellas que
// la exportación completa reserva (Ley 25.326). Una exportación nueva del punto de entrada se decide acá.
import * as worker from "@crm/sucesos/worker";
import { describe, expect, it } from "vitest";
import { HUELLAS_DE_TEXTOS_RESERVADOS, TEXTOS_LIBRES } from "./dominio/exportacion.ts";

describe("punto de entrada del worker", () => {
  it("REQ-SUC-016: expone las listas de textos libres y de huellas reservadas, las mismas que usa el módulo, y nada más del dominio", () => {
    expect(worker.TEXTOS_LIBRES).toBe(TEXTOS_LIBRES);
    expect(worker.HUELLAS_DE_TEXTOS_RESERVADOS).toBe(HUELLAS_DE_TEXTOS_RESERVADOS);
    const deLasTareas = /^(crearTarea|ConfiguracionInvalida$|suscriptores$|tareas$|[A-Z_]+$)/;
    expect(Object.keys(worker).filter((nombre) => !deLasTareas.test(nombre))).toEqual([]);
    expect(
      Object.entries(worker)
        .filter(([, valor]) => typeof valor === "object" && !Array.isArray(valor))
        .map(([nombre]) => nombre)
        .sort(),
    ).toEqual(["HUELLAS_DE_TEXTOS_RESERVADOS", "TEXTOS_LIBRES"]);
  });
});
