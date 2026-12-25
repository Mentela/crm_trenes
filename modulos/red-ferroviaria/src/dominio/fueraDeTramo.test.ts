import { describe, expect, it } from "vitest";
import { type ElementoEnLaVia, fueraDeLosTramos } from "./fueraDeTramo.ts";
import { primerDiaFueraDeLaConcesion } from "./responsables.ts";

const FECHA = "2026-06-15";
const tramo = (kmDesde: number, kmHasta: number, vigenteDesde = "2026-01-01", vigenteHasta: string | null = null) => ({
  ramal: "r1",
  kmDesde,
  kmHasta,
  vigenteDesde,
  vigenteHasta,
});
const elemento = (tipo: ElementoEnLaVia["tipo"], kmDesde: number, kmHasta = kmDesde): ElementoEnLaVia => ({
  ...{ tipo, id: "7", ramal: "r1", kmDesde, kmHasta },
});
const km = (
  elementos: ElementoEnLaVia[],
  tramos = [tramo(10, 20), tramo(40, 30)],
  limites: { ramal: string; km: number }[] = [],
) =>
  fueraDeLosTramos(elementos, { linea: "urquiza", fecha: FECHA }, tramos, limites).map((f) => [
    f.kmDesde,
    f.kmHasta,
    f.masAllaDeUnLimite,
  ]);

describe("fueraDeLosTramos", () => {
  it("REQ-RED-003: un punto en el extremo de un tramo, también descendente, está en el tramo", () => {
    expect(km([10, 20, 30, 40].map((k) => elemento("estacion", k)))).toEqual([]);
    expect(km([9.999, 20.001, 25].map((k) => elemento("estacion", k)))).toEqual([
      [9.999, 9.999, false],
      [20.001, 20.001, false],
      [25, 25, false],
    ]);
  });

  it("REQ-RED-006: de un segmento van solo los pedazos sin tramo, en cualquier sentido", () => {
    for (const [a, b] of [
      [5, 45],
      [45, 5],
    ] as const) {
      expect(km([elemento("responsable", a, b)])).toEqual([
        [5, 10, false],
        [20, 30, false],
        [40, 45, false],
      ]);
    }
    expect(km([elemento("segmento-de-capa", 12, 20)])).toEqual([]);
  });

  it("REQ-RED-003: el tramo de otro ramal con los mismos km no cuenta", () => {
    expect(km([elemento("paso-a-nivel", 15)], [{ ...tramo(10, 20), ramal: "r2" }])).toEqual([[15, 15, false]]);
  });

  it("REQ-RED-007: más allá de un límite, lo dice; el pedazo que empieza en el límite también está más allá", () => {
    expect(
      km([elemento("obra-de-arte", 45), elemento("responsable", 38, 45)], undefined, [{ ramal: "r1", km: 40 }]),
    ).toEqual([
      [45, 45, true],
      [40, 45, true],
    ]);
  });
});

describe("primerDiaFueraDeLaConcesion", () => {
  const asignacion = (vigenteDesde: string, vigenteHasta: string | null = null) => ({
    ...{ ramal: "r1", kmDesde: 12, kmHasta: 18, vigenteDesde, vigenteHasta },
  });

  it("REQ-RED-006: el primer día sin tramo dentro de la vigencia; el día en que termina ya no rige", () => {
    const tramos = [tramo(10, 20, "2026-01-01", "2026-03-01"), tramo(15, 20, "2026-03-01", "2026-05-01")];
    expect(primerDiaFueraDeLaConcesion(asignacion("2026-01-01"), tramos)).toEqual({
      desde: "2026-03-01",
      fuera: [{ kmDesde: 12, kmHasta: 15 }],
    });
    expect(primerDiaFueraDeLaConcesion(asignacion("2026-01-01", "2026-03-01"), tramos)).toBeNull();
    expect(primerDiaFueraDeLaConcesion(asignacion("2025-12-31"), tramos)?.desde).toBe("2025-12-31");
  });

  it("REQ-RED-006: un cambio que no deja huecos no cuenta", () => {
    const tramos = [tramo(10, 20, "2026-01-01", "2026-03-01"), tramo(0, 30, "2026-03-01")];
    expect(primerDiaFueraDeLaConcesion(asignacion("2026-01-01"), tramos)).toBeNull();
  });
});
