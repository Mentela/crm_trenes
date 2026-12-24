import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { exigirMismoLadoDelLimite, exigirTramoDelMismoLado } from "./cargaInicial.ts";

const limite = (km: number, vigenteDesde = "2026-01-01", vigenteHasta: string | null = null) => ({
  ramal: "uc",
  km,
  vigenteDesde,
  vigenteHasta,
});
const codigoDe = (trabajo: () => void) => {
  try {
    trabajo();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error.codigo;
    throw error;
  }
  return null;
};
const km = (kmDesde: number, kmHasta: number) => ({ kmDesde, kmHasta });

describe("exigirTramoDelMismoLado", () => {
  const mover = (limites: ReturnType<typeof limite>[], antes: ReturnType<typeof km>, despues: ReturnType<typeof km>) =>
    codigoDe(() => exigirTramoDelMismoLado(limites, antes, { ...despues, vigenteDesde: "2026-06-01" }));

  it("REQ-RED-007: el tramo que pasa entero al otro lado de un límite, o lo cruza, cambia la extensión", () => {
    expect(mover([limite(598.199)], km(582.4, 598.199), km(598.199, 613.998))).toBe("cambio-de-extension");
    expect(mover([limite(598.199)], km(598.199, 582.4), km(613.998, 598.199))).toBe("cambio-de-extension");
    expect(mover([limite(598.199)], km(582.4, 598.199), km(590, 605.799))).toBe("cambio-de-extension");
    expect(mover([limite(598.199)], km(600, 610), km(580, 590))).toBe("cambio-de-extension");
    // Ya estaba más allá de un límite y pasa otro.
    expect(mover([limite(100), limite(200)], km(110, 120), km(210, 220))).toBe("cambio-de-extension");
  });

  it("REQ-RED-007: terminar justo en el límite, invertir el sentido o correrse del mismo lado no la cambia", () => {
    expect(mover([limite(598.199)], km(582.3, 598.099), km(582.4, 598.199))).toBeNull();
    expect(mover([limite(598.199)], km(582.4, 598.199), km(598.199, 582.4))).toBeNull();
    expect(mover([limite(598.199)], km(598.199, 613.998), km(600, 615.799))).toBeNull();
    expect(mover([], km(1, 2), km(5, 6))).toBeNull();
  });

  it("REQ-RED-007: cuenta el límite que empieza a regir después de la corrección, y no el que ya tenía su baja", () => {
    const [antes, despues] = [km(580, 590), km(600, 610)];
    expect(mover([limite(595, "2026-09-01")], antes, despues)).toBe("cambio-de-extension");
    expect(mover([limite(595, "2026-01-01", "2026-06-01")], antes, despues)).toBeNull();
  });
});

describe("exigirMismoLadoDelLimite", () => {
  it("REQ-RED-007: la estación tampoco pasa un límite que empieza a regir después de la corrección", () => {
    const mover = (limites: ReturnType<typeof limite>[]) =>
      codigoDe(() =>
        exigirMismoLadoDelLimite(limites, { ramal: "uc", kmAnterior: 590, km: 600, vigenteDesde: "2026-06-01" }),
      );
    expect(mover([limite(595, "2026-09-01")])).toBe("cambio-de-extension");
    expect(mover([limite(595, "2026-01-01", "2026-06-01")])).toBeNull();
  });

  it("REQ-RED-007: con dos límites, la que ya estaba más allá de uno tampoco pasa el otro, en ningún sentido", () => {
    const mover = (kmAnterior: number, km: number) =>
      codigoDe(() =>
        exigirMismoLadoDelLimite([limite(582.4), limite(598.199)], {
          ramal: "uc",
          kmAnterior,
          km,
          vigenteDesde: "2026-06-01",
        }),
      );
    expect(mover(590, 610)).toBe("cambio-de-extension");
    expect(mover(610, 590)).toBe("cambio-de-extension");
    expect(mover(590, 595)).toBeNull();
    // Justo en el límite sigue del lado de adentro.
    expect(mover(590, 598.199)).toBeNull();
    expect(mover(598.199, 598.2)).toBe("cambio-de-extension");
  });
});
