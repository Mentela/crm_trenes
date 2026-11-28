// Reglas puras de los otros activos de la infraestructura (REQ-RED-019): la taxonomía del técnico 26.1.1, el alta
// puntual o lineal con su vínculo y el tablero de la carga.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { armarTablero, CATEGORIAS_DE_ACTIVO, TAXONOMIA_DE_ACTIVOS, validarActivo } from "./activos.ts";

function errorDe(accion: () => unknown): ErrorDeDominio {
  try {
    accion();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const ALTA = {
  ramal: "c",
  descripcion: "Barrera del PaN Ruta 9",
  fuente: "Relevamiento 2026",
  vigenteDesde: "2026-01-01",
};

describe("validarActivo", () => {
  it("REQ-RED-019: un activo puntual lleva clase, ramal y km; uno lineal, km desde y hasta; el vínculo es opcional", () => {
    expect(
      validarActivo({
        ...ALTA,
        clase: "barrera-automatica",
        km: "974,500",
        vinculo: { tipo: "paso-a-nivel", id: "7" },
      }),
    ).toEqual({
      ...ALTA,
      clase: "barrera-automatica",
      ubicacion: { tipo: "puntual", km: 974.5 },
      vinculo: { tipo: "paso-a-nivel", id: "7" },
    });
    expect(validarActivo({ ...ALTA, clase: "drenaje", kmDesde: 12, kmHasta: 10 }).ubicacion).toEqual({
      tipo: "lineal",
      kmDesde: 10,
      kmHasta: 12,
    });
  });

  it("REQ-RED-019: rechaza una clase fuera de la taxonomía o con inventario propio, la ubicación doble o ausente y el vínculo mal formado", () => {
    expect(errorDe(() => validarActivo({ ...ALTA, clase: "obra-de-arte", km: 1 })).errores?.[0]?.campo).toBe("clase");
    const error = errorDe(() =>
      validarActivo({
        ...ALTA,
        clase: "cohete" as never,
        km: 1,
        kmDesde: 1,
        kmHasta: 2,
        descripcion: "",
        fuente: " ",
        vinculo: { tipo: "galpon" as never, id: "x" },
        vigenteDesde: "ayer",
      }),
    );
    expect(error.codigo).toBe("activo-invalido");
    expect(error.errores?.map((e) => e.campo)).toEqual([
      "clase",
      "km",
      "descripcion",
      "fuente",
      "vinculo",
      "vigenteDesde",
    ]);
    expect(errorDe(() => validarActivo({ ...ALTA, clase: "senal" })).errores?.[0]?.campo).toBe("km");
    expect(
      errorDe(() => validarActivo({ ...ALTA, clase: "drenaje", kmDesde: 3, kmHasta: 3 })).errores?.[0]?.campo,
    ).toBe("kmHasta");
  });
});

describe("armarTablero", () => {
  it("REQ-RED-019: cada clase de la taxonomía del 26.1.1 sale en el tablero; la que no tiene listado y está vacía, «pendiente de relevamiento»", () => {
    const tablero = armarTablero({ "obra-de-arte": 3, "aparato-de-via": 2 });
    expect(tablero).toHaveLength(Object.keys(TAXONOMIA_DE_ACTIVOS).length);
    expect(new Set(tablero.map((f) => f.categoria))).toEqual(new Set(CATEGORIAS_DE_ACTIVO));
    const porClase = Object.fromEntries(tablero.map((f) => [f.clase, f]));
    expect(porClase["aparato-de-via"]).toMatchObject({
      cantidad: 2,
      conListado: false,
      pendienteDeRelevamiento: false,
    });
    expect(porClase["obra-de-arte"]).toMatchObject({ cantidad: 3, conListado: true, pendienteDeRelevamiento: false });
    expect(porClase["paso-a-nivel"]).toMatchObject({ cantidad: 0, conListado: true, pendienteDeRelevamiento: false });
    expect(porClase.enclavamiento).toMatchObject({ cantidad: 0, conListado: false, pendienteDeRelevamiento: true });
  });
});
