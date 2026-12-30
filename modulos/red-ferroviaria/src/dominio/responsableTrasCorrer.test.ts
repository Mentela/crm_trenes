// Asignar un responsable desde antes de un corrimiento (T1-422; técnico 24.1.3; contrato 7.2.10.2 y 21.1). Por las rutas:
// `src/http/cambiosDeLaRed.test.ts`.
import { describe, expect, it } from "vitest";
import { numeracionesDe, type VersionDeProgresivas } from "./numeraciones.ts";
import { otraViaAlCorrer, responsableEnOtraVia } from "./responsableTrasCorrer.ts";

const ENERO = "2026-01-01";
const MAYO = "2026-05-01";
const JUNIO = "2026-06-01";
const version = (
  tramoId: string,
  [kmDesde, kmHasta]: [number, number],
  vigenteDesde = ENERO,
  vigenteHasta: string | null = null,
): VersionDeProgresivas => ({ tramoId, kmDesde, kmHasta, vigenteDesde, vigenteHasta });
const asignacion = (kmDesde: number, kmHasta: number, vigenteDesde = ENERO, vigenteHasta: string | null = null) => ({
  ...{ ramal: "uc", kmDesde, kmHasta, vigenteDesde, vigenteHasta },
});
const INVERTIDO = numeracionesDe([version("1", [10, 20], ENERO, MAYO), version("1", [20, 10], MAYO)]);

describe("asignar un responsable desde antes de un corrimiento", () => {
  it("REQ-RED-006: dice desde qué día es otra vía y con qué asignaciones se cubre la misma, hasta el fin pedido", () => {
    const pedida = asignacion(10, 13, ENERO, "2026-12-31");
    const otra = otraViaAlCorrer(INVERTIDO, pedida);
    expect(otra).toEqual({
      desde: MAYO,
      asignaciones: [asignacion(10, 13, ENERO, MAYO), asignacion(20, 17, MAYO, "2026-12-31")].map(
        ({ ramal: _ramal, ...a }) => a,
      ),
    });
    expect(responsableEnOtraVia(pedida, otra as NonNullable<typeof otra>)).toMatchObject({
      ...{ codigo: "responsable-cambia-de-via", estado: 422 },
      message:
        "El 2026-05-01 se corrió un tramo del ramal uc, y desde ese día los km 10,000 a 13,000 son otra vía que antes. " +
        "Cargalo en dos asignaciones, una hasta ese día y otra desde ahí: km 10,000 a 13,000 con `vigenteDesde` 2026-01-01 " +
        "y `vigenteHasta` 2026-05-01; km 20,000 a 17,000 con `vigenteDesde` 2026-05-01 y `vigenteHasta` 2026-12-31",
    });
  });

  it("REQ-RED-006: no hay nada que partir si no cruza el corrimiento o si es la misma vía", () => {
    expect(otraViaAlCorrer(INVERTIDO, asignacion(10, 13, ENERO, MAYO))).toBeNull();
    expect(otraViaAlCorrer(INVERTIDO, asignacion(10, 13, MAYO))).toBeNull();
    expect(otraViaAlCorrer(INVERTIDO, asignacion(10, 20))).toBeNull();
    expect(otraViaAlCorrer(INVERTIDO, asignacion(12, 18))).toBeNull();
  });

  it("REQ-RED-006: si esa vía sale de la concesión más adelante, la última asignación termina ese día", () => {
    const seFue = numeracionesDe([version("1", [10, 20], ENERO, MAYO), version("1", [20, 10], MAYO, JUNIO)]);
    expect(otraViaAlCorrer(seFue, asignacion(10, 13))?.asignaciones).toMatchObject([
      { kmDesde: 10, kmHasta: 13, vigenteHasta: MAYO },
      { kmDesde: 20, kmHasta: 17, vigenteDesde: MAYO, vigenteHasta: JUNIO },
    ]);
  });

  it("REQ-RED-006: si otro tramo se corrió hasta esos km, no inventa en qué km va la vía de antes", () => {
    const ocupado = numeracionesDe([
      version("1", [10, 20], ENERO, MAYO),
      version("2", [30, 40], ENERO, MAYO),
      version("2", [10, 20], MAYO),
    ]);
    const pedida = asignacion(10, 15);
    const otra = otraViaAlCorrer(ocupado, pedida);
    expect(otra).toEqual({ desde: MAYO, asignaciones: [] });
    expect(responsableEnOtraVia(pedida, otra as NonNullable<typeof otra>).message).toMatch(
      /una hasta ese día y otra desde ahí, con los km que esa vía tiene desde entonces$/,
    );
  });
});
