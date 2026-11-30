import { describe, expect, it } from "vitest";
import { evaluarArranque, type SistemaParaArranque } from "./arranque.ts";

const vigente = (linea: string, cambios: Partial<SistemaParaArranque> = {}): SistemaParaArranque => ({
  linea,
  tipo: "stc_bcyl",
  instrumento: { tipo: "licencia", referencia: `LIC-${linea}`, vigenteDesde: "2027-01-01", venceEl: "2028-12-31" },
  rigeDesde: "2027-03-01",
  ...cambios,
});

const TRES = [vigente("belgrano"), vigente("san-martin"), vigente("urquiza")];
const ahora = new Date("2027-06-01T12:00:00-03:00");

describe("configuración del STC para arrancar en producción", () => {
  it("REQ-STC-002: con las tres líneas en un sistema real y su instrumento vigente, permite arrancar", () => {
    expect(evaluarArranque(TRES, ahora)).toEqual({ permite: true, problemas: [] });
  });

  it("REQ-STC-002: una línea con el simulador impide arrancar y dice cuál", () => {
    const resultado = evaluarArranque(
      [vigente("belgrano"), vigente("san-martin"), vigente("urquiza", { tipo: "simulador", instrumento: null })],
      ahora,
    );
    expect(resultado.permite).toBe(false);
    expect(resultado.problemas).toEqual([
      { linea: "urquiza", motivo: "simulador", detalle: expect.stringContaining("simulador") },
    ]);
  });

  it("REQ-STC-002: una licencia vencida impide arrancar (contrato 7.7.2: licencias vigentes)", () => {
    const vencida = vigente("belgrano", {
      instrumento: { tipo: "licencia", referencia: "LIC-1", vigenteDesde: "2026-01-01", venceEl: "2027-05-31" },
    });
    const resultado = evaluarArranque([vencida, vigente("san-martin"), vigente("urquiza")], ahora);
    expect(resultado.permite).toBe(false);
    expect(resultado.problemas).toEqual([
      { linea: "belgrano", motivo: "instrumento-vencido", detalle: expect.stringContaining("2027-05-31") },
    ]);
    // El último día de vigencia todavía sirve.
    expect(evaluarArranque([vencida, ...TRES.slice(1)], new Date("2027-05-31T23:00:00-03:00")).permite).toBe(true);
  });

  it("REQ-STC-002: una línea sin sistema, con uno que todavía no rige o con un instrumento que no empezó, tampoco", () => {
    const resultado = evaluarArranque(
      [
        vigente("san-martin", { rigeDesde: "2027-07-01" }),
        vigente("urquiza", {
          tipo: "alternativo",
          instrumento: { tipo: "contrato", referencia: "C-1", vigenteDesde: "2027-06-02", venceEl: "2030-01-01" },
        }),
      ],
      ahora,
    );
    expect(resultado.problemas.map((p) => [p.linea, p.motivo])).toEqual([
      ["belgrano", "sin-sistema"],
      ["san-martin", "sin-sistema"],
      ["urquiza", "instrumento-no-vigente"],
    ]);
  });

  it("REQ-STC-002: con dos configuraciones de una línea manda la que rige más recientemente", () => {
    const simuladorViejo = vigente("belgrano", { tipo: "simulador", instrumento: null, rigeDesde: "2026-01-01" });
    const futuro = vigente("belgrano", { tipo: "simulador", instrumento: null, rigeDesde: "2027-07-01" });
    expect(evaluarArranque([simuladorViejo, vigente("belgrano"), futuro], ahora, ["belgrano"]).permite).toBe(true);
    expect(evaluarArranque([vigente("belgrano"), futuro], new Date("2027-07-01T09:00:00-03:00"), ["belgrano"])).toEqual(
      {
        permite: false,
        problemas: [expect.objectContaining({ linea: "belgrano", motivo: "simulador" })],
      },
    );
  });

  it("las líneas que se exigen se pueden indicar", () => {
    expect(evaluarArranque([vigente("belgrano")], ahora, ["belgrano"]).permite).toBe(true);
  });
});
