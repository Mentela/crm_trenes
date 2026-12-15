// La línea de base de los dos primeros años (REQ-BIE-007; contrato 9.6.7) en sus bordes (T1-168): la fecha del reclamo
// se lleva a fecha argentina antes de compararla con la ventana y con la fecha del acta, y un bien que faltaba en el
// inventario de inicio tiene escudo solo mientras siga faltando.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { aFechaArgentina } from "./bienes.ts";
import {
  CITA_DEL_9_6_7,
  calificarReclamo,
  compararConElInicio,
  dentroDeLaLineaDeBase,
  finDeLaLineaDeBase,
  validarReclamo,
} from "./lineaDeBase.ts";

const ACTA = "2027-05-31";

describe("fecha del reclamo normalizada a fecha argentina", () => {
  it("REQ-BIE-007: una fecha AAAA-MM-DD queda igual; con hora y zona pasa al día argentino; sin zona se toma como hora argentina", () => {
    expect(aFechaArgentina("2027-05-31")).toBe("2027-05-31");
    expect(aFechaArgentina("2027-05-31T02:00:00Z")).toBe("2027-05-30");
    expect(aFechaArgentina("2027-05-31T02:00:00.000Z")).toBe("2027-05-30");
    expect(aFechaArgentina("2027-05-31T03:00:00Z")).toBe("2027-05-31");
    expect(aFechaArgentina("2027-05-31T23:30:00-03:00")).toBe("2027-05-31");
    expect(aFechaArgentina("2027-06-01T01:00:00+00:00")).toBe("2027-05-31");
    expect(aFechaArgentina("2027-05-31T23:30:00")).toBe("2027-05-31");
    expect(aFechaArgentina("2027-05-31 23:30")).toBe("2027-05-31");
    // Lo que no es una fecha válida no se adivina.
    for (const invalida of ["31/05/2027", "2027-02-30", "2027-02-30T10:00:00Z", "2027-05-31T25:00:00Z", "mañana", ""]) {
      expect(aFechaArgentina(invalida), invalida).toBeNull();
    }
  });

  it("REQ-BIE-007: en el borde de la ventana de 2 años (el día del acta, el anterior, el aniversario y el anterior al aniversario), con y sin hora, ninguna fecha cae del lado equivocado", () => {
    expect(finDeLaLineaDeBase(ACTA)).toBe("2029-05-31");
    const casos: [string, boolean][] = [
      // El día del acta, inclusive.
      ["2027-05-31", true],
      ["2027-05-31T00:00:00-03:00", true],
      ["2027-05-31T23:59:59-03:00", true],
      ["2027-06-01T02:59:59Z", true],
      ["2027-05-31T12:00:00", true],
      // El día anterior al acta: en UTC ya es el 31, pero en la Argentina todavía es el 30.
      ["2027-05-30", false],
      ["2027-05-31T02:00:00Z", false],
      ["2027-05-30T23:59:59-03:00", false],
      ["2027-05-30T23:00:00", false],
      // El día anterior al aniversario, todavía adentro.
      ["2029-05-30", true],
      ["2029-05-31T02:59:00Z", true],
      ["2029-05-30T23:59:00-03:00", true],
      ["2029-05-30T08:00:00", true],
      // El aniversario, exclusive.
      ["2029-05-31", false],
      ["2029-05-31T03:00:00Z", false],
      ["2029-06-01T01:00:00Z", false],
      ["2029-05-31T00:00:00-03:00", false],
      ["2029-05-31T08:00:00", false],
    ];
    for (const [fecha, dentro] of casos) {
      expect(dentroDeLaLineaDeBase(ACTA, fecha), fecha).toBe(dentro);
    }
    // La fecha del acta también se normaliza antes de comparar.
    expect(dentroDeLaLineaDeBase("2027-05-31T10:00:00-03:00", "2027-05-31")).toBe(true);
    expect(dentroDeLaLineaDeBase("2027-06-01T01:00:00Z", "2027-05-31")).toBe(true);
    expect(finDeLaLineaDeBase("2027-06-01T01:00:00Z")).toBe("2029-05-31");
    // Una fecha inválida no cae adentro.
    expect(dentroDeLaLineaDeBase(ACTA, "31/05/2028")).toBe(false);
  });

  it("REQ-BIE-007: la calificación del reclamo compara la fecha argentina: el reclamo de la madrugada UTC del día del acta queda fuera, el del día anterior al aniversario adentro", () => {
    const lineaDeBase = {
      fechaDelActa: ACTA,
      inicial: { existencia: "verificada" as const, estado: "regular" as const },
    };
    const calificar = (fecha: string) =>
      calificarReclamo({
        fecha,
        lineaDeBase,
        actual: "regular",
        constatado: "regular",
        // T1-175: el escudo pide el acta de constatación adjunta y confirmada por otra persona.
        respaldo: { huellaDelActa: "a".repeat(64), confirmada: true },
      });
    expect(calificar("2027-05-31T02:00:00Z")).toMatchObject({
      calificacion: "fuera_de_la_linea_de_base",
      detalle: expect.stringContaining("2027-05-30"),
    });
    expect(calificar("2027-05-31T12:00:00-03:00")).toMatchObject({
      calificacion: "no_sancionable",
      cita: CITA_DEL_9_6_7,
    });
    expect(calificar("2029-05-31T02:59:00Z")).toMatchObject({ calificacion: "no_sancionable" });
    expect(calificar("2029-05-31T03:00:00Z")).toMatchObject({ calificacion: "fuera_de_la_linea_de_base" });
  });

  it("REQ-BIE-007: el reclamo se guarda con la fecha argentina, y la fecha no futura se mide sobre ella", () => {
    const base = { referencia: "Nota CNRT 12/28", descripcion: "Durmientes" };
    expect(validarReclamo({ ...base, fecha: "2028-01-10T01:00:00Z" }, "2028-01-09")).toEqual({
      ...base,
      fecha: "2028-01-09",
    });
    expect(validarReclamo({ ...base, fecha: "2028-01-09T22:00:00-03:00" }, "2028-01-09")).toMatchObject({
      fecha: "2028-01-09",
    });
    for (const fecha of ["2028-01-10T03:00:00Z", "10/01/2028", "2028-02-30T10:00:00Z"]) {
      let error: unknown;
      try {
        validarReclamo({ ...base, fecha }, "2028-01-09");
      } catch (e) {
        error = e;
      }
      expect(error, fecha).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).errores?.map((e) => e.campo)).toEqual(["fecha"]);
    }
  });
});

describe("bien faltante en el inventario de inicio", () => {
  const faltante = { existencia: "faltante" as const, estado: null };
  const lineaDeBase = { fechaDelActa: ACTA, inicial: faltante };

  it("REQ-BIE-007: mientras sigue faltando, la condición es la relevada: sin deterioro; si aparece con un estado, no hay estado inicial con qué compararlo", () => {
    expect(compararConElInicio(faltante, null)).toEqual({ comparable: true, deterioro: false });
    for (const estado of ["bueno", "regular", "malo", "fuera_de_servicio"] as const) {
      expect(compararConElInicio(faltante, estado), estado).toEqual({ comparable: false, deterioro: false });
    }
  });

  it("REQ-BIE-007: el reclamo sobre un bien que faltaba al inicio y sigue faltando no se sanciona por su estado (cita del 9.6.7); si apareció con un estado cargado o constatado por la AC queda sin línea de base, sin escudo", () => {
    // Sigue faltando: la condición relevada, con la cita del 9.6.7; sin constatación de la AC, pendiente (opción A).
    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: null })).toMatchObject({
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
      cita: CITA_DEL_9_6_7,
    });
    // Apareció con un estado cargado en el maestro.
    const cargado = calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "bueno" });
    expect(cargado).toMatchObject({ calificacion: "sin_linea_de_base", noSancionable: false, cita: null });
    expect(cargado.detalle).toContain("faltante");
    // Apareció y la AC constató su estado: tampoco hay escudo.
    for (const constatado of ["bueno", "malo"] as const) {
      expect(
        calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: null, constatado }),
        constatado,
      ).toMatchObject({ calificacion: "sin_linea_de_base", noSancionable: false, cita: null });
    }
    expect(
      calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "regular", constatado: "regular" }),
    ).toMatchObject({ calificacion: "sin_linea_de_base", noSancionable: false });
  });
});
