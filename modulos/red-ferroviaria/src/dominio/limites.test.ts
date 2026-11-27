import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { buscarLimiteCruzado, cruzaElLimite, type DatosDeLimite, validarLimite } from "./limites.ts";
import type { ExtensionDeTramo } from "./tramos.ts";

const datos = (cambios: Partial<DatosDeLimite> = {}): DatosDeLimite => ({
  ramal: "u-troncal",
  km: "582,400",
  tipo: "fin-de-concesion",
  fuente: "PBCP Urquiza anexo 1, p. 22",
  descripcion: "Garupá",
  vigenteDesde: "2026-01-01",
  ...cambios,
});

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const tramo = (kmDesde: number, kmHasta: number, cambios: Partial<ExtensionDeTramo> = {}): ExtensionDeTramo => ({
  ramal: "u-troncal",
  kmDesde,
  kmHasta,
  vigenteDesde: "2026-01-01",
  vigenteHasta: null,
  ...cambios,
});

describe("validarLimite", () => {
  it("REQ-RED-007: un límite es un punto ramal + km con su tipo y su fuente (Garupá km 582,400)", () => {
    expect(validarLimite(datos())).toEqual({
      ramal: "u-troncal",
      km: 582.4,
      tipo: "fin-de-concesion",
      fuente: "PBCP Urquiza anexo 1, p. 22",
      descripcion: "Garupá",
      vigenteDesde: "2026-01-01",
      vigenteHasta: null,
    });
    expect(validarLimite(datos({ tipo: "frontera", descripcion: "  " })).descripcion).toBeNull();
    expect(validarLimite(datos({ tipo: "empalme" })).tipo).toBe("empalme");
  });

  it("REQ-RED-007: rechaza un límite sin fuente, con un tipo desconocido o sin km, con todos los campos juntos", () => {
    const error = errorDe(() =>
      validarLimite(datos({ fuente: " ", tipo: "otro" as never, km: "1.200", ramal: "U", vigenteDesde: "ayer" })),
    );
    expect(error.codigo).toBe("limite-invalido");
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo).sort()).toEqual(["fuente", "km", "ramal", "tipo", "vigenteDesde"]);
  });

  it("rechaza una baja que no es posterior al inicio", () => {
    const error = errorDe(() => validarLimite(datos({ vigenteHasta: "2026-01-01" })));
    expect(error.errores?.map((e) => e.campo)).toEqual(["vigenteHasta"]);
  });
});

describe("cruzaElLimite", () => {
  const garupa = { ramal: "u-troncal", km: 582.4, vigenteDesde: "2026-01-01", vigenteHasta: null };

  it("REQ-RED-007: un tramo que sigue del otro lado del límite lo cruza; uno que termina en el límite, no", () => {
    expect(cruzaElLimite(tramo(500, 598.199), garupa)).toBe(true);
    expect(cruzaElLimite(tramo(500, 582.4), garupa)).toBe(false);
    expect(cruzaElLimite(tramo(582.4, 598.199), garupa)).toBe(false);
    expect(cruzaElLimite(tramo(582.401, 598.199), garupa)).toBe(false);
  });

  it("REQ-RED-007: vale igual con progresivas descendentes", () => {
    expect(cruzaElLimite(tramo(598.199, 500), garupa)).toBe(true);
    expect(cruzaElLimite(tramo(582.4, 500), garupa)).toBe(false);
  });

  it("solo cuenta el mismo ramal y vigencias que se tocan", () => {
    expect(cruzaElLimite(tramo(500, 600, { ramal: "otro" }), garupa)).toBe(false);
    expect(cruzaElLimite(tramo(500, 600, { vigenteHasta: "2026-01-01", vigenteDesde: "2025-01-01" }), garupa)).toBe(
      false,
    );
    expect(cruzaElLimite(tramo(500, 600), { ...garupa, vigenteDesde: "2030-01-01" })).toBe(true);
    expect(buscarLimiteCruzado([garupa], tramo(0, 100))).toBeUndefined();
    expect(buscarLimiteCruzado([garupa], tramo(0, 600))).toBe(garupa);
  });
});
