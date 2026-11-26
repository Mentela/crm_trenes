import { describe, expect, it, vi } from "vitest";
import { fechaHoraOficialCorta, horaOficial } from "./hora.ts";

describe("hora oficial (Argentina, UTC−3)", () => {
  it("parte la hora en horas, minutos y segundos de Buenos Aires", () => {
    expect(horaOficial(new Date("2026-12-14T02:05:09Z"))).toEqual({ horas: "23", minutos: "05", segundos: "09" });
  });

  it("usa 00 a medianoche, no 24", () => {
    expect(horaOficial(new Date("2026-12-14T03:00:00Z")).horas).toBe("00");
  });

  it("formatea fecha y hora cortas como dd/mm hh:mm", () => {
    expect(fechaHoraOficialCorta(new Date("2026-01-02T12:07:00Z"))).toBe("02/01 09:07");
  });

  it("si el ICU ignora «2-digit» o no da una parte, completa con ceros", () => {
    const partes = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts").mockReturnValue([
      { type: "day", value: "2" },
      { type: "literal", value: "/" },
      { type: "month", value: "1" },
      { type: "hour", value: "9" },
    ]);
    try {
      expect(fechaHoraOficialCorta(new Date("2026-01-02T12:07:00Z"))).toBe("02/01 09:00");
      expect(horaOficial(new Date("2026-01-02T12:07:00Z"))).toEqual({ horas: "09", minutos: "00", segundos: "00" });
    } finally {
      partes.mockRestore();
    }
  });
});
