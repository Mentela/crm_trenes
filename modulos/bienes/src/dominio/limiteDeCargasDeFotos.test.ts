// El límite de frecuencia de las cargas de fotos por usuario (T1-273; REQ-BIE-005): lógica pura de la ventana.
import { describe, expect, it } from "vitest";
import {
  admitirCargaDeFotos,
  DemasiadasCargasDeFotos,
  LIMITE_DE_CARGAS_DE_FOTOS,
  type LimiteDeCargasDeFotos,
} from "./limiteDeCargasDeFotos.ts";

const ahora = new Date("2027-03-10T15:00:00Z");
const hace = (minutos: number, segundos = 0) => new Date(ahora.getTime() - (minutos * 60 + segundos) * 1000);
const limite: LimiteDeCargasDeFotos = { fotos: 3, ventanaMs: 10 * 60 * 1000 };

describe("límite de cargas de fotos por usuario (T1-273)", () => {
  it("REQ-BIE-005: por debajo y justo en el tope admite; una foto más no, con los segundos hasta que se libera", () => {
    expect(admitirCargaDeFotos([hace(1)], 1, ahora, limite)).toEqual({ admitida: true, contadas: 1 });
    expect(admitirCargaDeFotos([hace(1)], 2, ahora, limite)).toEqual({ admitida: true, contadas: 1 });
    // La más vieja sale de la ventana a los 10 minutos de registrada: en 2 minutos.
    expect(admitirCargaDeFotos([hace(1), hace(8), hace(3)], 1, ahora, limite)).toEqual({
      admitida: false,
      contadas: 3,
      reintentarEnSegundos: 120,
    });
    // Dos de más: hay que esperar a la segunda más vieja.
    expect(admitirCargaDeFotos([hace(1), hace(8), hace(3)], 2, ahora, limite)).toEqual({
      admitida: false,
      contadas: 3,
      reintentarEnSegundos: 420,
    });
  });

  it("REQ-BIE-005: lo registrado antes de la ventana no cuenta, y un pedido sin fotos siempre pasa", () => {
    expect(admitirCargaDeFotos([hace(10), hace(11), hace(9, 59)], 2, ahora, limite)).toEqual({
      admitida: true,
      contadas: 1,
    });
    expect(admitirCargaDeFotos([hace(1), hace(2), hace(3)], 0, ahora, limite)).toEqual({
      admitida: true,
      contadas: 3,
    });
  });

  it("REQ-BIE-005: si el pedido solo ya pasa el tope, la espera es la ventana entera; nunca menos de un segundo", () => {
    expect(admitirCargaDeFotos([], 4, ahora, limite)).toEqual({
      admitida: false,
      contadas: 0,
      reintentarEnSegundos: 600,
    });
    expect(admitirCargaDeFotos([hace(9, 59.9), hace(1), hace(1)], 1, ahora, limite)).toMatchObject({
      reintentarEnSegundos: 1,
    });
  });

  it("REQ-BIE-005: el 429 lleva su código, los segundos del Retry-After y no nombra fotos; el tope por omisión es de 100 por hora", () => {
    const error = new DemasiadasCargasDeFotos(2, 3, limite, 120);
    expect(error).toMatchObject({ codigo: "demasiadas-cargas-de-fotos", estado: 429, reintentarEnSegundos: 120 });
    expect(error.message).toContain("hasta 3 por usuario");
    expect(LIMITE_DE_CARGAS_DE_FOTOS).toEqual({ fotos: 100, ventanaMs: 3_600_000 });
  });
});
