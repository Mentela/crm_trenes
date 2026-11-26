import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  calendarioAdministrativo,
  calendarioBancario,
  calendarioCorrido,
  diaSemana,
  esFechaCivil,
  fechaCivilAR,
  feriadosNacionales,
  finDelDiaAR,
  inicioDelDiaAR,
  pascua,
  sumarDias,
} from "./index.ts";

const fechas = (anio: number, carga?: Parameters<typeof feriadosNacionales>[1]) =>
  feriadosNacionales(anio, carga).map((f) => f.fecha);

describe("fechas en hora argentina", () => {
  it("la fecha civil argentina cambia a las 03:00 UTC", () => {
    expect(fechaCivilAR(new Date("2026-11-17T02:30:00.000Z"))).toBe("2026-11-16");
    expect(fechaCivilAR(new Date("2026-11-17T03:00:00.000Z"))).toBe("2026-11-17");
  });

  it("suma días, da el día de la semana y los bordes del día", () => {
    expect(sumarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(sumarDias("2026-03-01", -1)).toBe("2026-02-28");
    expect(diaSemana("2026-11-16")).toBe(1);
    expect(inicioDelDiaAR("2026-11-16").toISOString()).toBe("2026-11-16T03:00:00.000Z");
    expect(finDelDiaAR("2026-11-16").toISOString()).toBe("2026-11-17T02:59:59.999Z");
  });

  it("reconoce fechas civiles válidas", () => {
    expect(esFechaCivil("2026-02-28")).toBe(true);
    expect(esFechaCivil("2026-02-30")).toBe(false);
    expect(esFechaCivil("2026-2-3")).toBe(false);
    expect(esFechaCivil("hoy")).toBe(false);
  });

  it("rechaza una fecha civil inválida o un instante inválido", () => {
    expect(() => sumarDias("2026-02-30", 1)).toThrow(ErrorDeDominio);
    expect(() => fechaCivilAR(new Date("no es fecha"))).toThrow(ErrorDeDominio);
  });
});

describe("feriados nacionales (Ley 27.399)", () => {
  it("calcula Pascua", () => {
    expect(pascua(2026)).toBe("2026-04-05");
    expect(pascua(2027)).toBe("2027-03-28");
  });

  it("REQ-PLA-005: trasladables 2026 según la regla de la Ley 27.399, Carnaval y Viernes Santo", () => {
    const f2026 = fechas(2026);
    expect(f2026).toContain("2026-11-23"); // 20/11 cae viernes: lunes siguiente
    expect(f2026).not.toContain("2026-11-20");
    expect(f2026).toContain("2026-06-15"); // Güemes 17/06 cae miércoles: lunes anterior
    expect(f2026).toContain("2026-08-17"); // cae lunes: queda
    expect(f2026).toContain("2026-10-12"); // cae lunes: queda
    expect(f2026).toEqual(expect.arrayContaining(["2026-02-16", "2026-02-17", "2026-04-03"]));
    expect(f2026).toHaveLength(16);
    expect([...f2026].sort()).toEqual(f2026);
  });

  it("REQ-PLA-005: traslada martes y miércoles al lunes anterior; jueves y viernes al siguiente", () => {
    expect(fechas(2025)).toContain("2025-08-17"); // 17/08/2025 domingo: queda
    expect(fechas(2027)).toContain("2027-08-16"); // 17/08/2027 martes: lunes 16
    expect(fechas(2024)).toContain("2024-11-18"); // 20/11/2024 miércoles: lunes 18
    expect(fechas(2025)).toContain("2025-11-24"); // 20/11/2025 jueves: lunes 24
    expect(fechas(2028)).toContain("2028-10-16"); // 12/10/2028 jueves: lunes 16
    expect(fechas(2027)).toContain("2027-06-21"); // Güemes 17/06/2027 jueves: lunes 21
    expect(fechas(2026)).toContain("2026-06-20"); // Belgrano: inamovible, aunque caiga sábado
  });

  it("REQ-PLA-005: los trasladables y los puentes se cargan por año y reemplazan al cálculo", () => {
    // 20/11/2027 cae sábado: la regla lo deja ahí; el decreto del año puede moverlo.
    expect(fechas(2027)).toContain("2027-11-20");
    const conCarga = fechas(2027, {
      anio: 2027,
      trasladables: { soberania: "2027-11-22" },
      puentes: [{ fecha: "2027-11-19", nombre: "Feriado con fines turísticos" }],
    });
    expect(conCarga).toContain("2027-11-22");
    expect(conCarga).toContain("2027-11-19");
    expect(conCarga).not.toContain("2027-11-20");
  });

  it("rechaza una carga con fechas de otro año o inválidas", () => {
    expect(() => feriadosNacionales(2026, { anio: 2027 })).toThrow(ErrorDeDominio);
    expect(() => feriadosNacionales(2026, { anio: 2026, trasladables: { guemes: "2027-06-14" } })).toThrow(
      ErrorDeDominio,
    );
    expect(() =>
      feriadosNacionales(2026, { anio: 2026, puentes: [{ fecha: "2026-13-01", nombre: "Puente" }] }),
    ).toThrow(ErrorDeDominio);
    expect(() => feriadosNacionales(1.5)).toThrow(ErrorDeDominio);
  });
});

describe("calendarios", () => {
  it("REQ-PLA-005: hábiles administrativos saltean fines de semana y feriados", () => {
    const adm = calendarioAdministrativo();
    expect(adm.esHabil("2026-11-21")).toBe(false); // sábado
    expect(adm.esHabil("2026-11-22")).toBe(false); // domingo
    expect(adm.esHabil("2026-11-23")).toBe(false); // feriado trasladado
    expect(adm.esHabil("2026-11-24")).toBe(true);
    expect(adm.motivoInhabil("2026-11-21")).toBe("Sábado");
    expect(adm.motivoInhabil("2026-11-22")).toBe("Domingo");
    expect(adm.motivoInhabil("2026-11-23")).toBe("Día de la Soberanía Nacional");
    expect(adm.motivoInhabil("2026-11-24")).toBeNull();
  });

  it("REQ-PLA-005: hábiles bancarios usan su propio calendario (Jueves Santo y Día del Bancario)", () => {
    const adm = calendarioAdministrativo();
    const ban = calendarioBancario();
    expect(adm.esHabil("2026-11-06")).toBe(true);
    expect(ban.esHabil("2026-11-06")).toBe(false);
    expect(ban.motivoInhabil("2026-11-06")).toBe("Día del Bancario");
    expect(adm.esHabil("2027-03-25")).toBe(true);
    expect(ban.esHabil("2027-03-25")).toBe(false);
    expect(ban.esHabil("2026-11-23")).toBe(false); // los feriados nacionales también
    expect(ban.esHabil("2026-11-24")).toBe(true);
  });

  it("REQ-PLA-005: los inhábiles extra de cada calendario se cargan por año y no se mezclan", () => {
    const carga = {
      anio: 2026,
      puentes: [{ fecha: "2026-07-10", nombre: "Feriado con fines turísticos" }],
      inhabilesAdministrativos: [{ fecha: "2026-12-24", nombre: "Asueto administrativo" }],
      inhabilesBancarios: [{ fecha: "2026-12-31", nombre: "Sin atención bancaria (BCRA)" }],
    };
    const adm = calendarioAdministrativo([carga]);
    const ban = calendarioBancario([carga]);
    expect(adm.esHabil("2026-07-10")).toBe(false);
    expect(ban.esHabil("2026-07-10")).toBe(false);
    expect(adm.esHabil("2026-12-24")).toBe(false);
    expect(ban.esHabil("2026-12-24")).toBe(true);
    expect(adm.esHabil("2026-12-31")).toBe(true);
    expect(ban.esHabil("2026-12-31")).toBe(false);
    expect(ban.motivoInhabil("2026-12-31")).toBe("Sin atención bancaria (BCRA)");
  });

  it("rechaza dos cargas para el mismo año", () => {
    expect(() => calendarioAdministrativo([{ anio: 2026 }, { anio: 2026 }])).toThrow(ErrorDeDominio);
  });

  it("valida las cargas al crear el calendario, no al primer cómputo de ese año", () => {
    const mala = { anio: 2030, inhabilesBancarios: [{ fecha: "2031-01-02", nombre: "Mal cargado" }] };
    expect(() => calendarioBancario([mala])).toThrow(ErrorDeDominio);
  });

  it("el calendario corrido no tiene días inhábiles", () => {
    const corrido = calendarioCorrido();
    expect(corrido.tipo).toBe("corrido");
    expect(corrido.esHabil("2026-11-22")).toBe(true);
    expect(corrido.motivoInhabil("2026-11-22")).toBeNull();
  });
});
