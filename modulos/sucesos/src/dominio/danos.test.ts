import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  AREAS_DE_LA_PLANILLA,
  abreArrollamiento,
  totalDelCosto,
  validarAvanceDeReconstruccion,
  validarBienAfectado,
  validarCosto,
  validarDanoDeTerceros,
  validarFirmaDeLaPlanilla,
} from "./danos.ts";

const ar = (local: string) => new Date(`${local}-03:00`);
const horaSuceso = ar("2027-07-06T10:00:00");

const errorDe = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("No lanzó");
};

const campos = (error: ErrorDeDominio) => (error.errores ?? []).map((e) => e.campo);

describe("daños de terceros", () => {
  it("REQ-SUC-027: solo un suceso con terceros registra un daño por terceros (contrato 9.3.3)", () => {
    expect(() => validarDanoDeTerceros({ conTerceros: true, descripcion: "Robo de cable de señales" })).not.toThrow();
    const sinTerceros = errorDe(() => validarDanoDeTerceros({ conTerceros: false, descripcion: "Robo" }));
    expect(sinTerceros.estado).toBe(422);
    expect(sinTerceros.codigo).toBe("dano-sin-terceros");
    expect(campos(errorDe(() => validarDanoDeTerceros({ conTerceros: true, descripcion: "  " })))).toEqual([
      "descripcion",
    ]);
  });

  it("REQ-SUC-027: cada bien afectado se ubica por ramal y km, con su tipo y descripción", () => {
    expect(() =>
      validarBienAfectado({ tipo: "senalamiento", descripcion: "Cable de la señal 14", ramal: "c3", km: 210.5 }),
    ).not.toThrow();
    const sinUbicacion = errorDe(() => validarBienAfectado({ tipo: "via", descripcion: " ", ramal: "", km: -1 }));
    expect(sinUbicacion.estado).toBe(422);
    expect(campos(sinUbicacion)).toEqual(["descripcion", "ramal", "km"]);
  });

  it("REQ-SUC-027: los costos de la planilla /04 van por área, con cantidad, unidad y precio unitario", () => {
    expect(AREAS_DE_LA_PLANILLA).toEqual([
      "infraestructura",
      "transporte_y_up",
      "material_rodante",
      "personal",
      "costos_indirectos",
    ]);
    expect(() =>
      validarCosto({ area: "infraestructura", rubro: "Rieles", cantidad: 12, unidad: "m", precioUnitario: "15000.50" }),
    ).not.toThrow();
    const malo = errorDe(() =>
      validarCosto({ area: "personal", rubro: "", cantidad: 0, unidad: " ", precioUnitario: "1.234" }),
    );
    expect(campos(malo)).toEqual(["rubro", "cantidad", "unidad", "precioUnitario"]);
    const enorme = errorDe(() =>
      validarCosto({ area: "personal", rubro: "x", cantidad: 999999999, unidad: "u", precioUnitario: "999999999999" }),
    );
    expect(campos(enorme)).toEqual(["cantidad"]);
  });

  it("REQ-SUC-027: el total de un costo se calcula en centavos, sin errores de coma flotante", () => {
    expect(totalDelCosto(12, "15000.50")).toBe("180006.00");
    expect(totalDelCosto(0.1, "0.30")).toBe("0.03");
    expect(totalDelCosto(1.005, "1000")).toBe("1005.00");
    expect(totalDelCosto(0.333, "0.05")).toBe("0.02");
  });

  it("REQ-SUC-027: la planilla se firma con al menos un costo y el inicio y fin de los trabajos, en ese orden", () => {
    const ahora = ar("2027-07-08T12:00:00");
    expect(() =>
      validarFirmaDeLaPlanilla(
        { costos: 1, inicio: ar("2027-07-06T11:00:00"), fin: ar("2027-07-07T18:00:00") },
        { horaSuceso, ahora },
      ),
    ).not.toThrow();
    const vacia = errorDe(() =>
      validarFirmaDeLaPlanilla(
        { costos: 0, inicio: ar("2027-07-07T18:00:00"), fin: ar("2027-07-06T11:00:00") },
        { horaSuceso, ahora },
      ),
    );
    expect(vacia.codigo).toBe("planilla-incompleta");
    expect(campos(vacia)).toEqual(["costos", "fin"]);
    const fueraDeRango = errorDe(() =>
      validarFirmaDeLaPlanilla(
        { costos: 1, inicio: ar("2027-07-05T11:00:00"), fin: ar("2027-07-09T18:00:00") },
        { horaSuceso, ahora },
      ),
    );
    expect(campos(fueraDeRango)).toEqual(["inicio", "fin"]);
  });

  it("REQ-SUC-027: la reconstrucción solo avanza y se cierra con los bienes cargados y la planilla firmada", () => {
    const listo = { bienes: 1, planillaFirmada: true };
    expect(() => validarAvanceDeReconstruccion("pendiente", "en_curso", listo)).not.toThrow();
    expect(() => validarAvanceDeReconstruccion("en_curso", "cerrada", listo)).not.toThrow();
    expect(() => validarAvanceDeReconstruccion("pendiente", "cerrada", listo)).not.toThrow();
    expect(errorDe(() => validarAvanceDeReconstruccion("en_curso", "en_curso", listo)).estado).toBe(409);
    expect(errorDe(() => validarAvanceDeReconstruccion("cerrada", "en_curso", listo)).estado).toBe(409);
    const sinNada = errorDe(() =>
      validarAvanceDeReconstruccion("en_curso", "cerrada", { bienes: 0, planillaFirmada: false }),
    );
    expect(sinNada.estado).toBe(422);
    expect(campos(sinNada)).toEqual(["bienes", "planilla"]);
  });
});

describe("arrollamientos", () => {
  it("REQ-SUC-026: una colisión con persona con el conductor identificado por legajo abre el seguimiento", () => {
    expect(abreArrollamiento({ categoria: "colision", subtipo: "arrollamiento", legajoDelConductor: "L-1" })).toBe(
      true,
    );
    expect(abreArrollamiento({ categoria: "suicida", subtipo: "zona_via", legajoDelConductor: "L-1" })).toBe(true);
    expect(abreArrollamiento({ categoria: "colision", subtipo: "arrollamiento", legajoDelConductor: null })).toBe(
      false,
    );
    expect(abreArrollamiento({ categoria: "colision", subtipo: "arrollamiento", legajoDelConductor: "  " })).toBe(
      false,
    );
    expect(abreArrollamiento({ categoria: "colision", subtipo: "paso_nivel", legajoDelConductor: "L-1" })).toBe(false);
    expect(abreArrollamiento({ categoria: "suicida", subtipo: "arrojo", legajoDelConductor: "L-1" })).toBe(false);
  });
});
