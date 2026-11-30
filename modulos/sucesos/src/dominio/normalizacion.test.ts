import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  duracionEnMinutos,
  type EntradaDeNormalizacion,
  hayDanosEnLaVia,
  resolverPrecaucion,
  validarInicioDeTrabajos,
  validarNormalizacion,
} from "./normalizacion.ts";

const ar = (local: string) => new Date(`${local}-03:00`);
const suceso = ar("2027-07-06T10:00:00");
const conocido = ar("2027-07-06T10:10:00");
const ahora = ar("2027-07-08T12:00:00");

const errorDe = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("No lanzó");
};

describe("inicio de los trabajos de restitución", () => {
  it("REQ-SUC-004: acepta un inicio entre el conocimiento y ahora, y rechaza uno anterior al conocimiento o a futuro", () => {
    const inicio = ar("2027-07-06T13:00:00");
    expect(validarInicioDeTrabajos({ inicioTrabajos: inicio, horaConocimiento: conocido, ahora })).toEqual(inicio);

    const antes = errorDe(() =>
      validarInicioDeTrabajos({ inicioTrabajos: ar("2027-07-06T10:05:00"), horaConocimiento: conocido, ahora }),
    );
    expect(antes.estado).toBe(422);
    expect(antes.errores).toEqual([{ campo: "inicioTrabajos", mensaje: expect.stringContaining("conocimiento") }]);

    const futuro = errorDe(() =>
      validarInicioDeTrabajos({ inicioTrabajos: ar("2027-07-08T12:01:00"), horaConocimiento: conocido, ahora }),
    );
    expect(futuro.errores).toEqual([{ campo: "inicioTrabajos", mensaje: expect.stringContaining("futuro") }]);

    const invalido = errorDe(() =>
      validarInicioDeTrabajos({ inicioTrabajos: new Date("x"), horaConocimiento: conocido, ahora }),
    );
    expect(invalido.estado).toBe(422);
  });
});

describe("precaución de velocidad por daños en la vía", () => {
  it("REQ-SUC-033: hay daños en la vía cuando el dato 8 registra metros dañados", () => {
    expect(hayDanosEnLaVia(12.5)).toBe(true);
    expect(hayDanosEnLaVia(0)).toBe(false);
    expect(hayDanosEnLaVia(null)).toBe(false);
  });

  it("REQ-SUC-033: con daños en la vía exige el número del boletín de precaución o la constancia fundada de que no hace falta", () => {
    const sinNada = errorDe(() => resolverPrecaucion(true, {}));
    expect(sinNada.estado).toBe(422);
    expect(sinNada.codigo).toBe("precaucion-faltante");

    expect(resolverPrecaucion(true, { boletinDePrecaucion: "  BOL-C3-2027-118 " })).toEqual({
      boletin: "BOL-C3-2027-118",
      fundamento: null,
    });
    const fundamento = "La vía dañada está en un desvío fuera de servicio; la principal quedó intacta";
    expect(resolverPrecaucion(true, { sinPrecaucion: { fundamento: ` ${fundamento} ` } })).toEqual({
      boletin: null,
      fundamento,
    });

    const corto = errorDe(() => resolverPrecaucion(true, { sinPrecaucion: { fundamento: "no hace falta" } }));
    expect(corto.errores).toEqual([{ campo: "sinPrecaucion.fundamento", mensaje: expect.any(String) }]);
    const vacio = errorDe(() => resolverPrecaucion(true, { boletinDePrecaucion: "   " }));
    expect(vacio.codigo).toBe("precaucion-faltante");
    const ambos = errorDe(() =>
      resolverPrecaucion(true, { boletinDePrecaucion: "BOL-1", sinPrecaucion: { fundamento } }),
    );
    expect(ambos.errores).toEqual([{ campo: "sinPrecaucion", mensaje: expect.any(String) }]);
  });

  it("REQ-SUC-033: sin daños en la vía no la exige, pero guarda el boletín si se emitió", () => {
    expect(resolverPrecaucion(false, {})).toEqual({ boletin: null, fundamento: null });
    expect(resolverPrecaucion(false, { boletinDePrecaucion: "BOL-9" })).toEqual({ boletin: "BOL-9", fundamento: null });
  });
});

describe("normalización", () => {
  const base: EntradaDeNormalizacion = {
    normalizadoEn: ar("2027-07-06T20:40:00"),
    horaSuceso: suceso,
    horaConocimiento: conocido,
    inicioTrabajos: ar("2027-07-06T11:00:00"),
    exigeInicioDeTrabajos: true,
    interrumpe: true,
    danosEnLaVia: false,
    ahora,
  };

  it("REQ-SUC-005: guarda la hora real y la interrupción del suceso a la normalización, con su duración en minutos", () => {
    expect(validarNormalizacion(base)).toEqual({
      normalizadoEn: base.normalizadoEn,
      interrupcion: { desde: suceso, hasta: base.normalizadoEn, minutos: 640 },
      precaucion: { boletin: null, fundamento: null },
    });
    expect(validarNormalizacion({ ...base, interrumpe: false, exigeInicioDeTrabajos: false })).toMatchObject({
      interrupcion: null,
    });
    expect(duracionEnMinutos(suceso, ar("2027-07-06T10:59:59"))).toBe(59);
  });

  it("REQ-SUC-005: no normaliza antes del conocimiento ni del inicio de los trabajos, ni a futuro", () => {
    const antesDelInicio = errorDe(() => validarNormalizacion({ ...base, normalizadoEn: ar("2027-07-06T10:50:00") }));
    expect(antesDelInicio.errores).toEqual([
      { campo: "normalizadoEn", mensaje: expect.stringContaining("inicio de los trabajos") },
    ]);
    const antesDelConocimiento = errorDe(() =>
      validarNormalizacion({ ...base, inicioTrabajos: null, exigeInicioDeTrabajos: false, normalizadoEn: suceso }),
    );
    expect(antesDelConocimiento.errores).toEqual([
      { campo: "normalizadoEn", mensaje: expect.stringContaining("conocimiento") },
    ]);
    const futuro = errorDe(() => validarNormalizacion({ ...base, normalizadoEn: ar("2027-07-09T00:00:00") }));
    expect(futuro.estado).toBe(422);
  });

  it("REQ-SUC-004: un accidente que interrumpe no se normaliza sin registrar antes el inicio de los trabajos", () => {
    const sinInicio = errorDe(() => validarNormalizacion({ ...base, inicioTrabajos: null }));
    expect(sinInicio.estado).toBe(409);
    expect(sinInicio.codigo).toBe("inicio-de-trabajos-pendiente");
  });

  it("REQ-SUC-033: con daños en la vía la normalización resuelve la precaución", () => {
    expect(errorDe(() => validarNormalizacion({ ...base, danosEnLaVia: true })).codigo).toBe("precaucion-faltante");
    expect(validarNormalizacion({ ...base, danosEnLaVia: true, boletinDePrecaucion: "BOL-7" }).precaucion).toEqual({
      boletin: "BOL-7",
      fundamento: null,
    });
  });
});
