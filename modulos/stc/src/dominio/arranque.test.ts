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

  it("REQ-STC-002: una línea con el simulador no puede operar y dice cuál (ADR 0019: la API arranca y esa línea responde 503 stc-no-habilitado)", () => {
    const resultado = evaluarArranque(
      [vigente("belgrano"), vigente("san-martin"), vigente("urquiza", { tipo: "simulador", instrumento: null })],
      ahora,
    );
    expect(resultado.permite).toBe(false);
    expect(resultado.problemas).toEqual([
      { linea: "urquiza", motivo: "simulador", detalle: expect.stringContaining("simulador") },
    ]);
  });

  it("REQ-STC-002: una línea con la licencia vencida no puede operar (contrato 7.7.2: licencias vigentes; ADR 0019: responde 503 stc-no-habilitado)", () => {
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

  it("REQ-STC-002: la renovación cargada un mes antes del vencimiento no traba el arranque y rige al vencer la vigente", () => {
    const vigenteHastaJunio = vigente("belgrano", {
      instrumento: { tipo: "licencia", referencia: "LIC-1", vigenteDesde: "2027-01-01", venceEl: "2027-06-30" },
      renovaciones: [{ tipo: "licencia", referencia: "LIC-2", vigenteDesde: "2027-07-01", venceEl: "2029-06-30" }],
    });
    expect(evaluarArranque([vigenteHastaJunio], ahora, ["belgrano"]).permite).toBe(true);
    expect(evaluarArranque([vigenteHastaJunio], new Date("2027-07-01T00:30:00-03:00"), ["belgrano"]).permite).toBe(
      true,
    );
    expect(evaluarArranque([vigenteHastaJunio], new Date("2029-07-01T12:00:00-03:00"), ["belgrano"])).toEqual({
      permite: false,
      problemas: [
        { linea: "belgrano", motivo: "instrumento-vencido", detalle: expect.stringContaining("LIC-2 de la línea") },
      ],
    });
  });

  it("REQ-STC-002: una renovación con hueco deja la línea con el instrumento vencido hasta que empieza", () => {
    const conHueco = vigente("belgrano", {
      instrumento: { tipo: "licencia", referencia: "LIC-1", vigenteDesde: "2027-01-01", venceEl: "2027-05-31" },
      renovaciones: [{ tipo: "licencia", referencia: "LIC-2", vigenteDesde: "2027-06-15", venceEl: "2029-06-30" }],
    });
    expect(evaluarArranque([conHueco], ahora, ["belgrano"]).problemas).toEqual([
      expect.objectContaining({ motivo: "instrumento-vencido", detalle: expect.stringContaining("LIC-1") }),
    ]);
    expect(evaluarArranque([conHueco], new Date("2027-06-15T12:00:00-03:00"), ["belgrano"]).permite).toBe(true);
  });

  it("REQ-STC-002: al cambiar la configuración de la línea, la renovación cargada en la anterior no pasa a la nueva: se pide de nuevo, y el arranque no dice «instrumento vencido»", () => {
    // T1-121: el pliego no dice si se heredan; se elige lo conservador (contrato 7.7.2: cada sistema, sus licencias).
    const anterior = vigente("belgrano", {
      instrumento: { tipo: "licencia", referencia: "LIC-1", vigenteDesde: "2027-01-01", venceEl: "2027-06-30" },
      renovaciones: [{ tipo: "licencia", referencia: "LIC-2", vigenteDesde: "2027-07-01", venceEl: "2029-06-30" }],
    });
    const nueva = vigente("belgrano", {
      instrumento: { tipo: "licencia", referencia: "LIC-1", vigenteDesde: "2027-01-01", venceEl: "2027-06-30" },
      rigeDesde: "2027-05-01",
    });
    const julio = new Date("2027-07-02T12:00:00-03:00");
    expect(evaluarArranque([anterior, nueva], julio, ["belgrano"])).toEqual({
      permite: false,
      problemas: [
        {
          linea: "belgrano",
          motivo: "renovacion-en-otra-configuracion",
          detalle: expect.stringMatching(/LIC-2 .*2027-03-01.*2027-05-01/),
        },
      ],
    });
    // Cargada también en la configuración que rige, la línea queda cubierta.
    const renovada = { ...nueva, renovaciones: anterior.renovaciones ?? [] };
    expect(evaluarArranque([anterior, renovada], julio, ["belgrano"]).permite).toBe(true);
    // Sin ninguna renovación cargada, sí es el instrumento vencido.
    const { renovaciones: _, ...sinRenovar } = anterior;
    expect(evaluarArranque([sinRenovar, nueva], julio, ["belgrano"]).problemas).toEqual([
      expect.objectContaining({ motivo: "instrumento-vencido", detalle: expect.stringContaining("LIC-1") }),
    ]);
  });

  it("las líneas que se exigen se pueden indicar", () => {
    expect(evaluarArranque([vigente("belgrano")], ahora, ["belgrano"]).permite).toBe(true);
  });
});
