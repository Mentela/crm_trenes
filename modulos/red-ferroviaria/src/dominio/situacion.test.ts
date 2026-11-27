import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { type DatosDeCambioDeSituacion, type SituacionAnterior, validarCambioDeSituacion } from "./situacion.ts";

const OPCIONES = { autor: "usuario:vyo-1", hoy: "2027-03-10" };
const CLAUSURADO: SituacionAnterior = {
  situacion: "clausurado-transitorio",
  causa: "Intrusiones",
  vigenteDesde: "2026-01-01",
};

const datos = (cambios: Partial<DatosDeCambioDeSituacion> = {}): DatosDeCambioDeSituacion => ({
  situacion: "sin-operacion",
  causa: "Vía cortada por crecida",
  acto: "Nota AC 3/2027",
  actoFecha: "2027-03-10",
  ...cambios,
});

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("validarCambioDeSituacion", () => {
  it("REQ-RED-005: la situación queda con fecha desde, causa y acto; rige desde la fecha del acto si no se dice otra", () => {
    expect(validarCambioDeSituacion(null, datos(), OPCIONES)).toEqual({
      situacion: "sin-operacion",
      causa: "Vía cortada por crecida",
      habilitacion: null,
      cambio: {
        vigenteDesde: "2027-03-10",
        acto: "Nota AC 3/2027",
        actoFecha: "2027-03-10",
        fundamento: null,
        autor: "usuario:vyo-1",
        retroactivo: false,
      },
    });
  });

  it("REQ-RED-005: sin situación conocida, causa, acto o su fecha se rechaza con todos los errores juntos", () => {
    const error = errorDe(() =>
      validarCambioDeSituacion(
        null,
        { situacion: "cerrado" as never, causa: " ", acto: "", actoFecha: undefined as never },
        OPCIONES,
      ),
    );
    expect(error).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(error.errores?.map((e) => e.campo).sort()).toEqual(["acto", "actoFecha", "causa", "situacion"]);
  });

  it("REQ-RED-005: un tramo no operativo solo pasa a «en operación» con la habilitación de la obra que lo rehabilita", () => {
    const sinObra = errorDe(() => validarCambioDeSituacion(CLAUSURADO, datos({ situacion: "en-operacion" }), OPCIONES));
    expect(sinObra.errores).toEqual([expect.objectContaining({ campo: "habilitacion" })]);
    const aLaDemanda = errorDe(() =>
      validarCambioDeSituacion(CLAUSURADO, datos({ situacion: "a-la-demanda" }), OPCIONES),
    );
    expect(aLaDemanda.errores).toEqual([expect.objectContaining({ campo: "habilitacion" })]);
    const habilitacion = { obra: "OA-2027-004", acto: "Acta de habilitación 4/2027", fecha: "2027-03-12" };
    const obraPosterior = errorDe(() =>
      validarCambioDeSituacion(CLAUSURADO, datos({ situacion: "en-operacion", habilitacion }), OPCIONES),
    );
    expect(obraPosterior.errores).toEqual([expect.objectContaining({ campo: "habilitacion.fecha" })]);

    const rehabilitado = validarCambioDeSituacion(
      CLAUSURADO,
      datos({ situacion: "en-operacion", habilitacion: { ...habilitacion, fecha: "2027-03-05" } }),
      OPCIONES,
    );
    expect(rehabilitado.habilitacion).toEqual({ ...habilitacion, fecha: "2027-03-05" });
  });

  it("REQ-RED-005: un tramo no operativo no entra en traspaso sin la obra, así no llega a operar en dos cambios", () => {
    for (const situacion of ["sin-operacion", "clausurado-definitivo"] as const) {
      const anterior: SituacionAnterior = { ...CLAUSURADO, situacion };
      const sinObra = errorDe(() => validarCambioDeSituacion(anterior, datos({ situacion: "en-traspaso" }), OPCIONES));
      expect(sinObra.errores).toEqual([expect.objectContaining({ campo: "habilitacion" })]);
    }
    const habilitacion = { obra: "OA-2027-004", acto: "Acta de habilitación 4/2027", fecha: "2027-03-05" };
    const conObra = validarCambioDeSituacion(
      { ...CLAUSURADO, situacion: "sin-operacion" },
      datos({ situacion: "en-traspaso", habilitacion }),
      OPCIONES,
    );
    expect(conObra.habilitacion).toEqual(habilitacion);
  });

  it("REQ-RED-005: pasar a no operativo, salir de un traspaso o una primera situación no piden obra", () => {
    const enOperacion: SituacionAnterior = { situacion: "en-operacion", causa: "Anexo I", vigenteDesde: "2026-01-01" };
    expect(validarCambioDeSituacion(enOperacion, datos(), OPCIONES).habilitacion).toBeNull();
    const enTraspaso: SituacionAnterior = { ...enOperacion, situacion: "en-traspaso" };
    expect(validarCambioDeSituacion(enTraspaso, datos({ situacion: "en-operacion" }), OPCIONES).situacion).toBe(
      "en-operacion",
    );
    expect(validarCambioDeSituacion(null, datos({ situacion: "en-operacion" }), OPCIONES).habilitacion).toBeNull();
  });

  it("REQ-RED-005: la nueva rige después del inicio de la vigente, no repite la misma y si es retroactiva pide fundamento", () => {
    const deHoy: SituacionAnterior = { ...CLAUSURADO, vigenteDesde: "2027-03-10" };
    const antes = errorDe(() => validarCambioDeSituacion(deHoy, datos(), OPCIONES));
    expect(antes.errores?.map((e) => e.campo)).toEqual(["vigenteDesde"]);
    const igual = errorDe(() =>
      validarCambioDeSituacion(
        CLAUSURADO,
        datos({ situacion: "clausurado-transitorio", causa: "Intrusiones" }),
        OPCIONES,
      ),
    );
    expect(igual.errores?.map((e) => e.campo)).toEqual(["situacion"]);
    const retroactivo = validarCambioDeSituacion(
      CLAUSURADO,
      datos({ vigenteDesde: "2027-02-01", fundamento: "Se registra tarde el corte del 1/2" }),
      OPCIONES,
    );
    expect(retroactivo.cambio).toMatchObject({ vigenteDesde: "2027-02-01", retroactivo: true });
  });
});
