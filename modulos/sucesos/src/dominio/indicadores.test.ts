import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { GRAVEDADES, TIPOS_DE_ACCIDENTE } from "./catalogos.ts";
import { type FilaDeIndicadores, indicadoresDeSucesos, mesesDelPeriodo } from "./indicadores.ts";

const fila = (cambios: Partial<FilaDeIndicadores> = {}): FilaDeIndicadores => ({
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  linea: "belgrano",
  ramal: "c3",
  mes: "2027-05",
  cantidad: 1,
  ...cambios,
});

describe("indicadores de sucesos", () => {
  it("REQ-SUC-035: cuenta los sucesos por tipo, gravedad, línea, ramal y mes del período", () => {
    const filas = [
      fila({ cantidad: 2 }),
      fila({ ramal: "c14", mes: "2027-06" }),
      fila({ clase: "incidente", categoria: "incidencia", subtipo: "otro", gravedad: "incidente", mes: "2027-06" }),
      fila({
        linea: "urquiza",
        ramal: "u1",
        categoria: "colision",
        subtipo: "paso_nivel",
        gravedad: "accidente_grave",
      }),
    ];
    const i = indicadoresDeSucesos(filas, { desde: "2027-04-15", hasta: "2027-07-02" });

    expect(i.total).toBe(5);
    expect(i.porClase).toEqual([
      { id: "accidente", nombre: "Accidente", cantidad: 4 },
      { id: "incidente", nombre: "Incidente", cantidad: 1 },
    ]);
    // Todas las categorías del catálogo, en su orden, aunque no tengan sucesos.
    expect(i.porCategoria.map((c) => c.id)).toEqual([...TIPOS_DE_ACCIDENTE, "incidencia"]);
    expect(i.porCategoria.find((c) => c.id === "descarrilamiento")?.cantidad).toBe(3);
    expect(i.porCategoria.find((c) => c.id === "colision")?.cantidad).toBe(1);
    expect(i.porCategoria.find((c) => c.id === "suicida")?.cantidad).toBe(0);
    // Las tipologías con sucesos, en el orden del catálogo.
    expect(i.porTipologia).toEqual([
      {
        categoria: "colision",
        subtipo: "paso_nivel",
        nombre: "Colisiones y choques · Con vehículo en paso a nivel",
        cantidad: 1,
      },
      {
        categoria: "descarrilamiento",
        subtipo: "falla_tecnica",
        nombre: expect.stringMatching(/falla técnica/),
        cantidad: 3,
      },
      { categoria: "incidencia", subtipo: "otro", nombre: expect.stringMatching(/Otro$/), cantidad: 1 },
    ]);
    expect(i.porGravedad.map((g) => [g.id, g.cantidad])).toEqual([
      ["accidente_grave", 1],
      ["accidente_leve", 3],
      ["incidente_grave", 0],
      ["incidente", 1],
    ]);
    expect(i.porGravedad.map((g) => g.id)).toEqual(GRAVEDADES.map((g) => g.id));
    expect(i.porLinea).toEqual([
      { linea: "belgrano", cantidad: 4 },
      { linea: "urquiza", cantidad: 1 },
    ]);
    expect(i.porRamal).toEqual([
      { linea: "belgrano", ramal: "c14", cantidad: 1 },
      { linea: "belgrano", ramal: "c3", cantidad: 3 },
      { linea: "urquiza", ramal: "u1", cantidad: 1 },
    ]);
    // Todos los meses del período, con cero los que no tienen sucesos.
    expect(i.porMes).toEqual([
      { mes: "2027-04", cantidad: 0 },
      { mes: "2027-05", cantidad: 3 },
      { mes: "2027-06", cantidad: 2 },
      { mes: "2027-07", cantidad: 0 },
    ]);
  });

  it("REQ-SUC-035: sin sucesos, los indicadores dan cero en cada categoría y cada mes", () => {
    const i = indicadoresDeSucesos([], { desde: "2027-12-01", hasta: "2028-01-31" });
    expect(i.total).toBe(0);
    expect(i.porCategoria.every((c) => c.cantidad === 0)).toBe(true);
    expect(i.porTipologia).toEqual([]);
    expect(i.porLinea).toEqual([]);
    expect(i.porMes).toEqual([
      { mes: "2027-12", cantidad: 0 },
      { mes: "2028-01", cantidad: 0 },
    ]);
  });

  it("REQ-SUC-035: el mismo conjunto en otro orden da los mismos indicadores", () => {
    const filas = [fila(), fila({ ramal: "c14" }), fila({ linea: "urquiza", ramal: "u1" })];
    const periodo = { desde: "2027-05-01", hasta: "2027-05-31" };
    expect(indicadoresDeSucesos([...filas].reverse(), periodo)).toEqual(indicadoresDeSucesos(filas, periodo));
  });

  it("REQ-SUC-035: el período va de un mes a diez años; al revés o más largo se rechaza", () => {
    expect(mesesDelPeriodo({ desde: "2027-01-31", hasta: "2027-01-31" })).toEqual(["2027-01"]);
    expect(mesesDelPeriodo({ desde: "2027-01-01", hasta: "2036-12-31" })).toHaveLength(120);
    expect(() => mesesDelPeriodo({ desde: "2027-02-01", hasta: "2027-01-31" })).toThrow(ErrorDeDominio);
    expect(() => mesesDelPeriodo({ desde: "2027-01-01", hasta: "2037-01-01" })).toThrow(ErrorDeDominio);
  });
});
