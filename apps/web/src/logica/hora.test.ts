import { describe, expect, it } from "vitest";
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
});
