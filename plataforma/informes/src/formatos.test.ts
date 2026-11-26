import { describe, expect, it } from "vitest";
import { decimalArgentino, diaLargo, fechaArgentina, fechaHoraArgentina, horaArgentina } from "./formatos.ts";

describe("formatos de fecha y número (hora argentina, sin depender de Intl)", () => {
  it("expresa un instante en hora argentina (UTC-3)", () => {
    expect(fechaHoraArgentina("2027-03-02T02:30:00.000Z")).toBe("01/03/2027 23:30");
    expect(fechaHoraArgentina(new Date("2027-12-31T03:05:00Z"))).toBe("31/12/2027 00:05");
    expect(fechaArgentina("2027-03-02T02:30:00.000Z")).toBe("01/03/2027");
    expect(horaArgentina("2027-03-01T12:07:00.000Z")).toBe("09:07");
  });

  it("nombra el día con el día de la semana y el mes en castellano", () => {
    expect(diaLargo("2027-03-01")).toBe("lunes 1 de marzo de 2027");
    expect(diaLargo("2027-08-15")).toBe("domingo 15 de agosto de 2027");
    expect(diaLargo("2028-02-29")).toBe("martes 29 de febrero de 2028");
  });

  it("formatea números con coma decimal y punto de miles", () => {
    expect(decimalArgentino(2.5, 1)).toBe("2,5");
    expect(decimalArgentino(1234567.891, 2)).toBe("1.234.567,89");
    expect(decimalArgentino(12, 0)).toBe("12");
    expect(decimalArgentino(-1234.5, 1)).toBe("-1.234,5");
    expect(decimalArgentino(0.05, 1)).toBe("0,1");
  });

  it("rechaza fechas inválidas en lugar de imprimir NaN", () => {
    expect(() => fechaHoraArgentina("ayer")).toThrow(/Fecha inválida/);
    expect(() => diaLargo("2027-02-30")).toThrow(/Día inválido/);
    expect(() => diaLargo("1/3/2027")).toThrow(/Día inválido/);
    expect(() => decimalArgentino(Number.NaN, 1)).toThrow(/Número inválido/);
  });
});
