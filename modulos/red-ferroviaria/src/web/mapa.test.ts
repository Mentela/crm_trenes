import { describe, expect, it } from "vitest";
import { capa, tramoDeLaCapa } from "./datosDelMapa.test-utils.ts";
import { descripcionDeLaCapa, dibujoDeLaCapa, filasDeLaCapa, MOTIVO_SIN_GEOMETRIA } from "./mapa.ts";

describe("el mapa de la red: de la capa a la pantalla", () => {
  const datos = capa({
    features: [
      tramoDeLaCapa({ tramoId: "2", ramal: "c3", kmDesde: 50, kmHasta: 90, operativo: false }, [
        [-60, -27],
        [-60, -28],
      ]),
      tramoDeLaCapa({ tramoId: "1", ramal: "c3", kmDesde: 0, kmHasta: 50 }, [
        [-61, -26],
        [-60, -27],
      ]),
    ],
    sinGeometria: [
      { tramoId: "3", linea: "belgrano", ramal: "c14", kmDesde: 0, kmHasta: 20, operativo: true, motivo: "sin-eje" },
    ],
  });

  it("REQ-RED-024: la tabla lleva cada tramo, con y sin geometría, por ramal y km", () => {
    const filas = filasDeLaCapa(datos);
    expect(filas.map((f) => [f.tramoId, f.motivo, f.longitudM])).toEqual([
      ["3", "sin-eje", null],
      ["1", null, 50_000],
      ["2", null, 50_000],
    ]);
    expect(filasDeLaCapa(datos, "c14").map((f) => f.tramoId)).toEqual(["3"]);
    expect(MOTIVO_SIN_GEOMETRIA["sin-calibrar"]).toBe("Eje sin calibrar");
  });

  it("REQ-RED-005: describe en palabras cuántos tramos operan y cuántos no tienen geometría", () => {
    expect(descripcionDeLaCapa(filasDeLaCapa(datos), "2027-03-01")).toBe(
      "3 tramos concesionados al 01/03/2027: 2 operativos y 1 no operativo; 2 dibujados sobre el eje y 1 sin geometría.",
    );
    expect(descripcionDeLaCapa(filasDeLaCapa(datos, "c3"), "2027-03-01")).toBe(
      "2 tramos concesionados al 01/03/2027: 1 operativo y 1 no operativo; todos dibujados sobre el eje.",
    );
    expect(descripcionDeLaCapa([], "2027-03-01")).toBe("Sin tramos concesionados al 01/03/2027.");
  });

  it("REQ-RED-024: proyecta la capa a un SVG con el norte arriba y una caja con margen", () => {
    const dibujo = dibujoDeLaCapa(datos);
    expect(dibujo?.trazos.map((t) => t.tramoId)).toEqual(["2", "1"]);
    const [norte, sur] = dibujo?.trazos[0]?.d.split(" L").map((p) => Number(p.split(" ").at(-1))) ?? [];
    // Más al sur, más abajo: la y del SVG crece hacia el sur.
    expect(sur).toBeGreaterThan(norte as number);
    const [x, y, ancho, alto] = (dibujo?.vista ?? "").split(" ").map(Number);
    expect(y).toBeLessThan(26);
    expect((y as number) + (alto as number)).toBeGreaterThan(28);
    expect(ancho).toBeGreaterThan(0);
    expect(x).toBeLessThan(-61 * Math.cos((27 * Math.PI) / 180));
    expect(dibujo?.trazos[0]?.etiqueta).toBe("Ramal C3, km 50,000 a 90,000, no operativo: ver la ficha");
    expect(dibujo?.trazos[0]?.km).toBe(70);
  });

  it("sin tramos con geometría no hay dibujo; un solo punto da una caja no nula", () => {
    expect(dibujoDeLaCapa(datos, "c14")).toBeNull();
    const punto = dibujoDeLaCapa(capa({ features: [tramoDeLaCapa({}, [[-60, -30]])], sinGeometria: [] }));
    const [, , ancho, alto] = (punto?.vista ?? "").split(" ").map(Number);
    expect(ancho).toBeGreaterThan(0);
    expect(alto).toBeGreaterThan(0);
  });
});
