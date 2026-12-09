import { describe, expect, it } from "vitest";
import { estadoDePlazo, formatearDuracion, gruposDeCifra } from "./plazo.ts";

const H = 3_600_000;
const MIN = 60_000;
// 14/12/2026 09:00 en Buenos Aires (UTC−3) = 12:00 UTC.
const inicio = new Date("2026-12-14T12:00:00Z");
const vence = new Date(inicio.getTime() + 24 * H);

describe("formatearDuracion", () => {
  it("muestra minutos solos por debajo de la hora", () => {
    expect(formatearDuracion(45 * MIN)).toBe("45 min");
  });
  it("muestra horas y minutos por debajo del día", () => {
    expect(formatearDuracion(3 * H + 20 * MIN)).toBe("3 h 20 min");
    expect(formatearDuracion(5 * H)).toBe("5 h");
  });
  it("muestra días y horas desde las 24 h", () => {
    expect(formatearDuracion(2 * 24 * H + 4 * H + 59 * MIN)).toBe("2 d 4 h");
  });
  it("redondea hacia abajo y nunca muestra negativos", () => {
    expect(formatearDuracion(59_999)).toBe("0 min");
    expect(formatearDuracion(-5 * MIN)).toBe("0 min");
  });
});

describe("estadoDePlazo", () => {
  it("corre con lo que resta y el avance proporcional", () => {
    const r = estadoDePlazo({ inicio, vence }, new Date(inicio.getTime() + 6 * H));
    expect(r).toEqual({ estado: "corriendo", avance: 0.25, figura: "18 h", leyenda: "restan" });
  });

  it("pasa a por vencer en el último cuarto del plazo", () => {
    const justoAntes = estadoDePlazo({ inicio, vence }, new Date(vence.getTime() - 6 * H - MIN));
    expect(justoAntes.estado).toBe("corriendo");
    const r = estadoDePlazo({ inicio, vence }, new Date(vence.getTime() - 6 * H));
    expect(r).toEqual({ estado: "por-vencer", avance: 0.75, figura: "6 h", leyenda: "restan" });
  });

  it("vence en el instante exacto y cuenta el atraso", () => {
    expect(estadoDePlazo({ inicio, vence }, vence)).toEqual({
      estado: "vencido",
      avance: 1,
      figura: "0 min",
      leyenda: "vencido hace",
    });
    const r = estadoDePlazo({ inicio, vence }, new Date(vence.getTime() + 2 * H + 10 * MIN));
    expect(r).toEqual({ estado: "vencido", avance: 1, figura: "2 h 10 min", leyenda: "vencido hace" });
  });

  it("cumplido a tiempo muestra la hora oficial del cumplimiento", () => {
    const cumplido = new Date(inicio.getTime() + 5 * H + 30 * MIN); // 14:30 en Buenos Aires
    const r = estadoDePlazo({ inicio, vence, cumplido }, new Date(vence.getTime() + 48 * H));
    expect(r.estado).toBe("cumplido");
    expect(r.figura).toBe("14/12 14:30");
    expect(r.leyenda).toBe("cumplido");
    expect(r.avance).toBeCloseTo(5.5 / 24);
  });

  it("cumplido después del vencimiento muestra el atraso", () => {
    const cumplido = new Date(vence.getTime() + 3 * H);
    const r = estadoDePlazo({ inicio, vence, cumplido }, new Date(cumplido.getTime() + H));
    expect(r).toEqual({ estado: "cumplido-tarde", avance: 1, figura: "3 h", leyenda: "cumplido con atraso" });
  });

  it("antes del inicio no avanza", () => {
    const r = estadoDePlazo({ inicio, vence }, new Date(inicio.getTime() - H));
    expect(r).toEqual({ estado: "corriendo", avance: 0, figura: "1 d 1 h", leyenda: "restan" });
  });

  describe("con avisoDesde (el instante en que el módulo da el reloj por vencer)", () => {
    const avisoDesde = new Date(inicio.getTime() + 20 * H);

    it("pasa a por vencer en ese instante exacto y no antes, aunque no sea el último cuarto", () => {
      const justoAntes = estadoDePlazo({ inicio, vence, avisoDesde }, new Date(avisoDesde.getTime() - 1));
      expect(justoAntes.estado).toBe("corriendo");
      const r = estadoDePlazo({ inicio, vence, avisoDesde }, avisoDesde);
      expect(r).toEqual({ estado: "por-vencer", avance: 20 / 24, figura: "4 h", leyenda: "restan" });
    });

    it("manda sobre la fracción fija: en el último cuarto sigue corriendo si el aviso es más tarde", () => {
      const tarde = new Date(vence.getTime() - H);
      const r = estadoDePlazo({ inicio, vence, avisoDesde: tarde }, new Date(vence.getTime() - 6 * H));
      expect(r.estado).toBe("corriendo");
    });

    it("un aviso anterior al inicio se acota al inicio: por vencer desde que empieza, no antes", () => {
      const plazo = { inicio, vence, avisoDesde: new Date(inicio.getTime() - 48 * H) };
      expect(estadoDePlazo(plazo, new Date(inicio.getTime() - MIN)).estado).toBe("corriendo");
      expect(estadoDePlazo(plazo, inicio).estado).toBe("por-vencer");
    });

    it("un aviso posterior al vencimiento se acota al vencimiento: corre hasta vencer", () => {
      const plazo = { inicio, vence, avisoDesde: new Date(vence.getTime() + 48 * H) };
      expect(estadoDePlazo(plazo, new Date(vence.getTime() - MIN)).estado).toBe("corriendo");
      expect(estadoDePlazo(plazo, vence).estado).toBe("vencido");
    });

    it("un aviso nulo o inválido vuelve a la fracción fija", () => {
      const ultimoCuarto = new Date(vence.getTime() - 6 * H);
      expect(estadoDePlazo({ inicio, vence, avisoDesde: null }, ultimoCuarto).estado).toBe("por-vencer");
      expect(estadoDePlazo({ inicio, vence, avisoDesde: new Date("no es fecha") }, ultimoCuarto).estado).toBe(
        "por-vencer",
      );
    });

    it("no cambia el estado de un plazo cumplido ni vencido", () => {
      const cumplido = new Date(inicio.getTime() + 21 * H);
      expect(estadoDePlazo({ inicio, vence, avisoDesde, cumplido }, vence).estado).toBe("cumplido");
      expect(estadoDePlazo({ inicio, vence, avisoDesde }, vence).estado).toBe("vencido");
    });
  });

  it("rechaza un plazo que vence antes de empezar", () => {
    expect(() => estadoDePlazo({ inicio: vence, vence: inicio }, inicio)).toThrow(/vence antes de empezar/);
  });
});

// T1-215: la cifra parte entre grupos en el reloj compacto, nunca entre el número y su unidad.
describe("gruposDeCifra", () => {
  it("junta cada número con su unidad", () => {
    expect(gruposDeCifra("2 h 15 min")).toEqual(["2 h", "15 min"]);
    expect(gruposDeCifra("2 d 4 h")).toEqual(["2 d", "4 h"]);
    expect(gruposDeCifra("45 min")).toEqual(["45 min"]);
  });
  it("deja la fecha y la hora de un plazo cumplido como dos grupos", () => {
    expect(gruposDeCifra("02/01 09:07")).toEqual(["02/01", "09:07"]);
  });
  it("unidos con un espacio común devuelven la cifra tal cual", () => {
    for (const cifra of ["3 h", "2 h 15 min", "2 d 4 h", "02/01 09:07"]) {
      expect(gruposDeCifra(cifra).join(" ")).toBe(cifra);
    }
  });
});
