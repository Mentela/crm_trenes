// Lo que `@crm/sucesos/worker` le da al worker (T1-473): sus tareas y las listas de textos libres y de huellas que la
// exportación completa reserva (Ley 25.326). El test tiene la lista exacta: una exportación nueva del punto de entrada se
// decide acá.
import * as worker from "@crm/sucesos/worker";
import { describe, expect, it } from "vitest";
import { HUELLAS_DE_TEXTOS_RESERVADOS, TEXTOS_LIBRES } from "./dominio/exportacion.ts";

/** Qué es un valor exportado: distingue una función de una clase y una lista de un objeto. */
function queEs(valor: unknown) {
  if (typeof valor === "function") return valor.prototype instanceof Error ? "clase de error" : "función";
  return Array.isArray(valor) ? "lista" : typeof valor;
}

describe("punto de entrada del worker", () => {
  it("REQ-SUC-016: expone las listas de textos libres y de huellas reservadas, las mismas que usa el módulo, y nada más del dominio", () => {
    expect(worker.TEXTOS_LIBRES).toBe(TEXTOS_LIBRES);
    expect(worker.HUELLAS_DE_TEXTOS_RESERVADOS).toBe(HUELLAS_DE_TEXTOS_RESERVADOS);
    expect(Object.fromEntries(Object.entries(worker).map(([nombre, valor]) => [nombre, queEs(valor)]))).toEqual({
      HUELLAS_DE_TEXTOS_RESERVADOS: "object",
      TEXTOS_LIBRES: "object",
      // Los suscriptores y las tareas del módulo, con lo que las arma.
      suscriptores: "lista",
      tareas: "lista",
      crearTareasDeSucesos: "función",
      crearTareaDeRelojesDelSuceso: "función",
      crearTareaDeMedidasVencidas: "función",
      crearTareaDePartesSinEnviar: "función",
      crearTareaDeRemisionDelRegistro: "función",
      crearTareaDeConciliarCargasDeEvidencia: "función",
      ConfiguracionInvalida: "clase de error",
      // Los nombres de las tareas.
      RELOJES_DEL_PLAN: "string",
      RELOJES_DEL_SUCESO: "string",
      MEDIDAS_VENCIDAS: "string",
      PARTES_SIN_ENVIAR: "string",
      REMISION_DEL_REGISTRO: "string",
      CONCILIAR_CARGAS_DE_EVIDENCIA: "string",
    });
    // Las dos listas están vacías: por ahí no sale nada del dominio.
    expect({ suscriptores: worker.suscriptores, tareas: worker.tareas }).toEqual({ suscriptores: [], tareas: [] });
  });
});
