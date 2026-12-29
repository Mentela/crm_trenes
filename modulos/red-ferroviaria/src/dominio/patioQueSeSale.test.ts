// Cuándo un límite de patio frena el corrimiento de un tramo (T1-420; reglamento operativo art. 14; técnico 24.1.3).
import { describe, expect, it } from "vitest";
import { patioQueSeSale } from "./elementosEncima.ts";

const tramo = (kmDesde: number, kmHasta: number) => ({ kmDesde, kmHasta });
const patio = (km: number, kmDesde: number, kmHasta: number) => ({ km, limites: { kmDesde, kmHasta } });

describe("un patio y el tramo que se corre", () => {
  const corrimiento = { vigente: tramo(20, 30), nueva: tramo(25, 35) };

  it("REQ-RED-003: sin otro tramo, el límite que queda afuera frena; el que sigue adentro, no", () => {
    expect(patioQueSeSale(patio(27, 22, 29), { ...corrimiento, otros: [] })).toBe(true);
    expect(patioQueSeSale(patio(27, 25, 29), { ...corrimiento, otros: [] })).toBe(false);
  });

  it("REQ-RED-003: si su km está en otro tramo no frena, aunque los dos no se toquen", () => {
    const otros = [tramo(10, 19)];
    expect(patioQueSeSale(patio(18, 17, 22), { ...corrimiento, otros })).toBe(false);
    // Con el km en el que se corre, un tramo que no está pegado no lo explica.
    expect(patioQueSeSale(patio(27, 22, 29), { ...corrimiento, otros })).toBe(true);
  });

  it("REQ-RED-003: no frena por el lado de la unión, y sí por el otro, también en un tramo descendente", () => {
    const otros = [tramo(20, 10)];
    expect(patioQueSeSale(patio(26, 23, 27), { ...corrimiento, otros })).toBe(false);
    expect(patioQueSeSale(patio(26, 23, 27), { vigente: tramo(30, 20), nueva: tramo(35, 25), otros })).toBe(false);
    // Corrido e invertido, la unión queda en el km 35 y el límite sale por el 25.
    expect(patioQueSeSale(patio(26, 23, 27), { vigente: tramo(20, 30), nueva: tramo(35, 25), otros })).toBe(true);
  });
});
