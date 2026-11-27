// Reglas puras de los retiros de residuos (REQ-AMB-011): datos obligatorios del retiro y cierre con certificado de
// disposición final si el residuo es peligroso.
import { describe, expect, it } from "vitest";
import { type DatosDeRetiro, erroresDeCierreDeRetiro, erroresDeRetiro, periodoDe, retiroCerrable } from "./residuos.ts";

const retiro = (cambios: Partial<DatosDeRetiro> = {}): DatosDeRetiro => ({
  linea: "belgrano",
  ramal: "c3",
  km: 2.5,
  obra: "Renovación de vía km 2 a 4",
  tipo: "chatarra",
  cantidad: 1.5,
  unidad: "t",
  retiradoEl: "2027-04-10",
  transportista: "Transportes del Norte SA",
  destino: "Planta de reciclado San Miguel",
  manifiesto: null,
  ...cambios,
});

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);
const HOY = "2027-05-10";

describe("retiro de residuos", () => {
  it("REQ-AMB-011: registra tipo, cantidad y unidad, origen (obra, ramal y km), transportista y destino", () => {
    expect(erroresDeRetiro(retiro(), { hoy: HOY })).toEqual([]);
    expect(
      campos(
        erroresDeRetiro(
          retiro({
            obra: " ",
            cantidad: 0,
            km: -1,
            transportista: "",
            destino: " ",
            retiradoEl: "2027-05-11",
            unidad: "barriles" as DatosDeRetiro["unidad"],
          }),
          { hoy: HOY },
        ),
      ),
    ).toEqual(["retiradoEl", "km", "obra", "cantidad", "unidad", "transportista", "destino"]);
  });

  it("REQ-AMB-011: la cantidad es positiva, finita y con hasta tres decimales", () => {
    expect(campos(erroresDeRetiro(retiro({ cantidad: -2 }), { hoy: HOY }))).toEqual(["cantidad"]);
    expect(campos(erroresDeRetiro(retiro({ cantidad: Number.NaN }), { hoy: HOY }))).toEqual(["cantidad"]);
    expect(campos(erroresDeRetiro(retiro({ cantidad: 1.2345 }), { hoy: HOY }))).toEqual(["cantidad"]);
    expect(erroresDeRetiro(retiro({ cantidad: 1.234 }), { hoy: HOY })).toEqual([]);
  });

  it("REQ-AMB-011: un retiro de residuo peligroso no se cierra sin el certificado de disposición final", () => {
    const contexto = { peligroso: true, retiradoEl: "2027-04-10", hoy: HOY };
    expect(campos(erroresDeCierreDeRetiro({ dispuestoEl: "2027-04-20", certificado: null }, contexto))).toEqual([
      "certificado",
    ]);
    expect(
      erroresDeCierreDeRetiro({ dispuestoEl: "2027-04-20", certificado: { tipo: "application/pdf" } }, contexto),
    ).toEqual([]);
    expect(retiroCerrable({ peligroso: true, conCertificado: false })).toBe(false);
    expect(retiroCerrable({ peligroso: true, conCertificado: true })).toBe(true);
  });

  it("REQ-AMB-011: uno no peligroso se cierra con o sin certificado; la disposición no es anterior al retiro ni futura", () => {
    const contexto = { peligroso: false, retiradoEl: "2027-04-10", hoy: HOY };
    expect(erroresDeCierreDeRetiro({ dispuestoEl: "2027-04-10", certificado: null }, contexto)).toEqual([]);
    expect(retiroCerrable({ peligroso: false, conCertificado: false })).toBe(true);
    expect(campos(erroresDeCierreDeRetiro({ dispuestoEl: "2027-04-09", certificado: null }, contexto))).toEqual([
      "dispuestoEl",
    ]);
    expect(campos(erroresDeCierreDeRetiro({ dispuestoEl: "2027-05-11", certificado: null }, contexto))).toEqual([
      "dispuestoEl",
    ]);
    expect(
      campos(erroresDeCierreDeRetiro({ dispuestoEl: "2027-04-20", certificado: { tipo: "text/plain" } }, contexto)),
    ).toEqual(["certificado.tipo"]);
  });

  it("REQ-AMB-011: el período de los totales es el mes o el año del retiro", () => {
    expect(periodoDe("2027-04-10", "mes")).toBe("2027-04");
    expect(periodoDe("2027-04-10", "anio")).toBe("2027");
  });
});
