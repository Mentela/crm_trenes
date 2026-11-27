// Entradas del informe de carga (REQ-RED-004): reglas puras, sin base.
import { describe, expect, it } from "vitest";
import { observacion, ordenarEntradas, rechazo } from "./informeDeCarga.ts";

const ubicacion = (lineaDelArchivo: number) => ({ lineaDelArchivo, pagina: 22, fila: lineaDelArchivo, texto: "x" });

describe("informe de carga", () => {
  it("REQ-RED-004: una entrada lleva solo la ubicación, el estado, el motivo, el detalle y el texto original", () => {
    const fila = { ...ubicacion(3), celdas: { ramal: "UC" } };
    expect(rechazo(fila, "sin-ramal", "Sin ramal")).toEqual({
      lineaDelArchivo: 3,
      pagina: 22,
      fila: 3,
      texto: "x",
      estado: "rechazada",
      motivo: "sin-ramal",
      detalle: "Sin ramal",
    });
  });

  it("REQ-RED-004: ordena por línea del archivo y, en la misma fila, por el orden de los motivos", () => {
    const entradas = [
      observacion(ubicacion(5), "longitud-distinta", "b"),
      observacion(ubicacion(5), "fuera-de-la-concesion", "a"),
      rechazo(ubicacion(2), "duplicado", "c"),
    ];
    expect(ordenarEntradas(entradas).map((e) => [e.lineaDelArchivo, e.motivo])).toEqual([
      [2, "duplicado"],
      [5, "longitud-distinta"],
      [5, "fuera-de-la-concesion"],
    ]);
  });
});
