// Seguir a cada extremo de un segmento entre dos numeraciones (T1-517; técnico 24.1.3). Por la ruta:
// `src/http/extremosDespuesDeCorrer.test.ts`.
import { describe, expect, it } from "vitest";
import { type Correccion, moverComoLaDeAlLado, puntasDe } from "./extremosDeSegmentos.ts";
import { type Numeraciones, numeracionesDe } from "./numeraciones.ts";

const [ENERO, MARZO, MAYO] = ["2026-01-01", "2026-03-01", "2026-05-01"] as const;
const tramo = (tramoId: string, kmDesde: number, kmHasta: number, desde: string, hasta: string | null = null) => ({
  ...{ tramoId, kmDesde, kmHasta },
  ...{ vigenteDesde: desde, vigenteHasta: hasta },
});
const version = (kmDesde: number, kmHasta: number, vigenteDesde: string, vigenteHasta: string | null = null) => ({
  ...{ kmDesde, kmHasta, vigenteDesde, vigenteHasta },
});
const km = (kmDesde: number, kmHasta: number) => ({ kmDesde, kmHasta });

/** El primero se invierte en mayo en el lugar; entre los dos hay un hueco que no es vía. */
const CON_HUECO = numeracionesDe([
  tramo("1", 10, 20, ENERO, MAYO),
  tramo("1", 20, 10, MAYO),
  tramo("2", 22, 32, ENERO),
]);

describe("seguir a un extremo", () => {
  it("REQ-RED-009: es el mismo si es el mismo punto de la vía, aunque su número sea otro", () => {
    const versiones = [version(10, 30, ENERO, MARZO), version(10, 20, MARZO)];
    const [enero, marzo] = puntasDe(CON_HUECO, versiones, 1, MAYO);
    // El `kmHasta` de hoy (20) es el km 10 de antes.
    expect(enero?.ids.kmHasta).toBe(marzo?.ids.kmHasta);
    expect(enero?.ids.kmDesde).not.toBe(marzo?.ids.kmDesde);
    expect(marzo?.bajoEn).toEqual([
      { desde: MARZO, campo: "kmHasta" },
      { desde: MAYO, campo: "kmDesde" },
    ]);
  });

  it("REQ-RED-009: donde termina uno y empieza el otro no es el mismo extremo", () => {
    const [una, otra] = puntasDe(CON_HUECO, [version(10, 15, ENERO, MARZO), version(15, 20, MARZO)], 1, MAYO);
    const ids = [...Object.values(una?.ids ?? {}), ...Object.values(otra?.ids ?? {})];
    expect(new Set(ids).size).toBe(4);
  });
});

/** Sin mirar en qué campo está cada extremo: acá las versiones se comparan con una leída en otra numeración. */
function moverComo(n: Numeraciones, v: ReturnType<typeof version>, correccion: Correccion) {
  const derecho = moverComoLaDeAlLado(n, v, correccion);
  if (derecho !== undefined) return derecho;
  const alReves = moverComoLaDeAlLado(n, { ...v, kmDesde: v.kmHasta, kmHasta: v.kmDesde }, correccion);
  return alReves ? km(alReves.kmHasta, alReves.kmDesde) : null;
}

describe("mover una versión como la que se leyó", () => {
  it("REQ-RED-010: le saca la misma vía, y el hueco entre los tramos no queda suelto", () => {
    // Hoy del 12 al 20 en vez del 10 al 20: salen los km 18 a 20 de antes.
    const mover = { de: km(10, 20), a: km(12, 20), dia: MAYO };
    expect(moverComo(CON_HUECO, version(10, 20, ENERO, MARZO), mover)).toEqual(km(10, 18));
    expect(moverComo(CON_HUECO, version(20, 15, ENERO, MARZO), mover)).toEqual(km(18, 15));
    // Sale todo el segundo tramo: lo que queda termina en el primero, no en el hueco.
    const elPrimero = { de: km(10, 32), a: km(10, 20), dia: ENERO };
    expect(moverComo(CON_HUECO, version(15, 32, ENERO, MARZO), elPrimero)).toEqual(km(15, 20));
  });

  it("REQ-RED-010: correrla entera a otros km no deja nada de donde estaba", () => {
    const n = numeracionesDe([tramo("1", 0, 100, ENERO, MAYO), tramo("1", 100, 200, MAYO)]);
    const v = version(10, 20, ENERO, MARZO);
    expect(moverComo(n, v, { de: km(110, 120), a: km(130, 140), dia: MAYO })).toEqual(km(30, 40));
    expect(moverComo(n, v, { de: km(110, 120), a: km(102, 105), dia: MAYO })).toEqual(km(2, 5));
  });

  it("REQ-RED-008: `null` si no le queda vía, o si la que le queda está separada", () => {
    expect(
      moverComo(CON_HUECO, version(10, 12, ENERO, MARZO), { de: km(10, 20), a: km(10, 15), dia: MAYO }),
    ).toBeNull();
    expect(
      moverComo(CON_HUECO, version(10, 32, ENERO, MARZO), { de: km(10, 20), a: km(12, 20), dia: MAYO }),
    ).toBeNull();
  });
});
