import { describe, expect, it } from "vitest";
import { validarDescarteDeHechoRelevante } from "./hechoRelevante.ts";
import { alertaDeRelojDe24Horas } from "./relojes.ts";

const VENCE = new Date("2027-07-07T10:10:00-03:00");

describe("alertas de los relojes de 24 h", () => {
  it("REQ-SUC-006: el reloj del hecho relevante avisa a la hora 18 y al vencer", () => {
    expect(alertaDeRelojDe24Horas({ vence: VENCE }, new Date("2027-07-07T04:09:59-03:00"))).toBeNull();
    expect(alertaDeRelojDe24Horas({ vence: VENCE }, new Date("2027-07-07T04:10:00-03:00"))).toBe("por_vencer");
    expect(alertaDeRelojDe24Horas({ vence: VENCE }, VENCE)).toBe("por_vencer");
    expect(alertaDeRelojDe24Horas({ vence: VENCE }, new Date("2027-07-07T10:10:01-03:00"))).toBe("vencido");
  });
});

describe("descarte del hecho relevante", () => {
  it("REQ-SUC-006: descartar exige un fundamento de al menos 20 caracteres, sin espacios de relleno", () => {
    expect(() => validarDescarteDeHechoRelevante("   no corresponde   ")).toThrow(/fundamento/);
    expect(
      validarDescarteDeHechoRelevante("  El herido fue un tercero ajeno al servicio, atendido en el lugar  "),
    ).toBe("El herido fue un tercero ajeno al servicio, atendido en el lugar");
  });
});
