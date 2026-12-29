// La constatación de la AC en el reclamo (REQ-BIE-007; contrato 9.6.7; ADR 0017, A + D; T1-175): el escudo del 9.6.7
// solo con el acta de constatación adjunta con su huella y confirmada por otra persona; el estado constatado que cuenta
// es el que figura en el acta, cargado con ella.
import { describe, expect, it } from "vitest";
import {
  anteriorALaTdp,
  apoyoDeLaConstatacion,
  faltaPorFechaAnterior,
  tdpDeLaMarcaVigente,
  tdpQueRige,
  validarConstatacion,
} from "./constatacion.ts";
import { CITA_DEL_9_6_7, calificarReclamo } from "./lineaDeBase.ts";

const lineaDeBase = {
  fechaDelActa: "2027-05-31",
  inicial: { existencia: "verificada" as const, estado: "regular" as const },
};
const HUELLA = "b".repeat(64);

describe("escudo del 9.6.7 con el acta de constatación (REQ-BIE-007)", () => {
  it("REQ-BIE-007: un estado constatado igual al del maestro, sin deterioro y sin acta de constatación, queda pendiente de constatación y lo dice", () => {
    const sinActa = calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "regular", constatado: "regular" });
    expect(sinActa).toMatchObject({
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
      cita: CITA_DEL_9_6_7,
    });
    expect(sinActa.detalle).toContain("sin acta de constatación");
    // Uno mejor que el del maestro, tampoco.
    expect(
      calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "regular", constatado: "bueno", respaldo: null }),
    ).toMatchObject({ calificacion: "pendiente_de_constatacion", noSancionable: false });
  });

  it("REQ-BIE-007: con el acta adjunta pero sin la confirmación de otra persona sigue pendiente de constatación", () => {
    const sinConfirmar = calificarReclamo({
      fecha: "2028-01-10",
      lineaDeBase,
      actual: "regular",
      constatado: "regular",
      respaldo: { huellaDelActa: HUELLA, confirmada: false },
    });
    expect(sinConfirmar).toMatchObject({ calificacion: "pendiente_de_constatacion", noSancionable: false });
    expect(sinConfirmar.detalle).toContain(HUELLA);
    expect(sinConfirmar.detalle).toContain("confirm");
  });

  it("REQ-BIE-007: con el acta adjunta con su huella y confirmada por otra persona, no sancionable con la cita del 9.6.7, y el detalle dice en qué se apoya", () => {
    const confirmada = calificarReclamo({
      fecha: "2028-01-10",
      lineaDeBase,
      actual: "regular",
      constatado: "regular",
      respaldo: { huellaDelActa: HUELLA, confirmada: true },
    });
    expect(confirmada).toMatchObject({ calificacion: "no_sancionable", noSancionable: true, cita: CITA_DEL_9_6_7 });
    expect(confirmada.detalle).toContain(`acta de constatación adjunta (huella ${HUELLA})`);
    // No afirma una constatación que el sistema no comprobó.
    expect(confirmada.detalle).not.toMatch(/constatado por la AC/);
  });

  it("REQ-BIE-007: un estado peor declarado sin acta no tapa nada: marca el deterioro, y el acta no da escudo si figura un estado peor", () => {
    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "regular", constatado: "malo" })).toMatchObject(
      { calificacion: "deterioro_respecto_del_inicio", noSancionable: false },
    );
    expect(
      calificarReclamo({
        fecha: "2028-01-10",
        lineaDeBase,
        actual: "regular",
        constatado: "malo",
        respaldo: { huellaDelActa: HUELLA, confirmada: true },
      }),
    ).toMatchObject({ calificacion: "deterioro_respecto_del_inicio", noSancionable: false });
  });

  it("REQ-BIE-007: el apoyo de la constatación dice si hay acta, con su huella, y si está confirmada", () => {
    expect(apoyoDeLaConstatacion(null)).toEqual({
      apoyo: "sin_acta",
      huellaDelActa: null,
      detalle: expect.stringContaining("sin acta de constatación"),
    });
    expect(apoyoDeLaConstatacion({ huellaDelActa: HUELLA, confirmada: false })).toEqual({
      apoyo: "acta_sin_confirmar",
      huellaDelActa: HUELLA,
      detalle: expect.stringContaining(HUELLA),
    });
    const confirmada = apoyoDeLaConstatacion({ huellaDelActa: HUELLA, confirmada: true });
    expect(confirmada).toMatchObject({ apoyo: "acta_confirmada", huellaDelActa: HUELLA });
    // Quién constató lo verifica una persona mirando el PDF.
    expect(confirmada.detalle).toContain("mirando el PDF");
  });
});

describe("lo que se carga con el acta de constatación (REQ-BIE-007)", () => {
  const HOY = "2028-01-10";
  const completa = {
    estadoConstatado: "regular",
    constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
    fechaDeConstatacion: "2028-01-09",
  };

  it("REQ-BIE-007: el estado constatado va con el acta: sin él, o sin quién constató según el acta, 422 con todas las faltas", () => {
    expect(validarConstatacion(completa, HOY)).toEqual({
      datos: {
        estadoConstatado: "regular",
        constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
        fechaDeConstatacion: "2028-01-09",
      },
      errores: [],
    });
    const { datos, errores } = validarConstatacion(
      { estadoConstatado: null, constatadaPor: { nombre: " ", cargo: null }, fechaDeConstatacion: "2028-01-11" },
      HOY,
    );
    expect(datos).toBeNull();
    expect(errores.map((e) => e.campo)).toEqual([
      "estadoConstatado",
      "constatadaPor/nombre",
      "constatadaPor/cargo",
      "fechaDeConstatacion",
    ]);
    expect(validarConstatacion({ ...completa, estadoConstatado: "pesimo" }, HOY).errores.map((e) => e.campo)).toEqual([
      "estadoConstatado",
    ]);
    expect(validarConstatacion({}, HOY).errores.map((e) => e.campo)).toEqual([
      "estadoConstatado",
      "constatadaPor/nombre",
      "constatadaPor/cargo",
      "fechaDeConstatacion",
    ]);
  });
});

// T1-253 (revisión de la PR #248): el acta constata el estado del bien en el reclamo, así que no puede ser anterior al
// reclamo ni al Acta de TdP desde la que corren los 2 años y el inventario de inicio (contrato 9.6.7 y 5.4.2).
describe("la fecha del acta de constatación frente al reclamo y al Acta de TdP (REQ-BIE-007)", () => {
  const HOY = "2028-01-10";
  const completa = {
    estadoConstatado: "regular",
    constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
    fechaDeConstatacion: "2027-06-01",
  };
  const conFecha = (fechaDeConstatacion: string) => ({ ...completa, fechaDeConstatacion });

  it("REQ-BIE-007: una constatación anterior al reclamo da la falta en `fechaDeConstatacion`, junto con las demás faltas", () => {
    const limites = { fechaDelReclamo: "2027-06-02", fechaDeLaTdp: "2027-03-10" };
    const { datos, errores } = validarConstatacion(conFecha("2027-06-01"), HOY, limites);
    expect(datos).toBeNull();
    expect(errores.map((e) => e.campo)).toEqual(["fechaDeConstatacion"]);
    expect(errores[0]?.mensaje).toContain("2027-06-02");
    expect(errores[0]?.mensaje).toContain("reclamo");
    expect(errores[0]?.mensaje).toContain("9.6.7");
    const conOtras = validarConstatacion({ ...conFecha("2027-06-01"), estadoConstatado: null }, HOY, limites);
    expect(conOtras.errores.map((e) => e.campo)).toEqual(["estadoConstatado", "fechaDeConstatacion"]);
  });

  it("REQ-BIE-007: una constatación anterior al Acta de TdP da la falta en `fechaDeConstatacion` y nombra la TdP", () => {
    const limites = { fechaDelReclamo: "2027-03-01", fechaDeLaTdp: "2027-03-10" };
    const { datos, errores } = validarConstatacion(conFecha("2027-03-05"), HOY, limites);
    expect(datos).toBeNull();
    expect(errores.map((e) => e.campo)).toEqual(["fechaDeConstatacion"]);
    expect(errores[0]?.mensaje).toContain("Acta de TdP");
    expect(errores[0]?.mensaje).toContain("2027-03-10");
    expect(faltaPorFechaAnterior("2027-03-09", limites)?.mensaje).toContain("Acta de TdP");
  });

  it("REQ-BIE-007: la misma fecha que el reclamo o que la TdP se acepta: el límite es inclusivo", () => {
    expect(
      validarConstatacion(conFecha("2027-06-02"), HOY, { fechaDelReclamo: "2027-06-02", fechaDeLaTdp: "2027-03-10" })
        .errores,
    ).toEqual([]);
    expect(
      validarConstatacion(conFecha("2027-03-10"), HOY, { fechaDelReclamo: "2027-03-01", fechaDeLaTdp: "2027-03-10" })
        .datos,
    ).toMatchObject({ fechaDeConstatacion: "2027-03-10" });
    expect(
      faltaPorFechaAnterior("2027-03-10", { fechaDelReclamo: "2027-03-10", fechaDeLaTdp: "2027-03-10" }),
    ).toBeNull();
  });

  it("REQ-BIE-007: sin inventario inicial congelado solo se compara con el reclamo, y la falta no inventa una TdP", () => {
    expect(faltaPorFechaAnterior("2027-01-01", { fechaDelReclamo: "2027-01-01", fechaDeLaTdp: null })).toBeNull();
    const falta = faltaPorFechaAnterior("2026-12-31", { fechaDelReclamo: "2027-01-01", fechaDeLaTdp: null });
    expect(falta?.campo).toBe("fechaDeConstatacion");
    expect(falta?.mensaje).toContain("2027-01-01");
    expect(falta?.mensaje).not.toContain("TdP");
  });

  it("REQ-BIE-007: las fechas se comparan como fechas argentinas: un reclamo con hora y zona cuenta por su día en la Argentina", () => {
    // 2027-06-02T02:00Z es el 1 de junio a las 23 en la Argentina: una constatación del 1 no es anterior.
    expect(
      faltaPorFechaAnterior("2027-06-01", { fechaDelReclamo: "2027-06-02T02:00:00Z", fechaDeLaTdp: "2027-03-10" }),
    ).toBeNull();
    expect(
      faltaPorFechaAnterior("2027-05-31", { fechaDelReclamo: "2027-06-02T02:00:00Z", fechaDeLaTdp: "2027-03-10" }),
    ).not.toBeNull();
  });

  it("REQ-BIE-007: rige la TdP más tardía entre la de la línea del reclamo y la de la línea de base del bien; con una sola, esa; sin ninguna, ninguna (T1-318)", () => {
    // Contrato 9.6.7 y 5.4.2: nunca se acepta un acta anterior a una TdP que aplique al bien.
    expect(tdpQueRige("2027-03-07", "2027-03-10")).toBe("2027-03-10");
    expect(tdpQueRige("2027-03-15", "2027-03-10")).toBe("2027-03-15");
    expect(tdpQueRige(null, "2027-03-10")).toBe("2027-03-10");
    expect(tdpQueRige("2027-03-07", null)).toBe("2027-03-07");
    expect(tdpQueRige(null, null)).toBeNull();
  });
});

describe("un acta que quedó anterior a la TdP que rige (contrato 9.6.7 y 5.4.2; T1-369)", () => {
  const respaldo = { huellaDelActa: HUELLA, confirmada: true, anteriorALaTdp: "2027-06-15" };
  const calificar = (cambios: Partial<Parameters<typeof calificarReclamo>[0]> = {}) =>
    calificarReclamo({
      fecha: "2027-06-10",
      lineaDeBase,
      actual: "regular",
      constatado: "regular",
      respaldo,
      ...cambios,
    });
  const MARCA = "anterior al Acta de TdP que rige (2027-06-15), para revisión";

  it("REQ-BIE-007: el límite es inclusivo, como al adjuntar: la misma fecha no es anterior (T1-369)", () => {
    expect(anteriorALaTdp("2027-06-14", "2027-06-15")).toBe(true);
    expect(anteriorALaTdp("2027-06-15", "2027-06-15")).toBe(false);
    expect(anteriorALaTdp("2027-06-16", "2027-06-15")).toBe(false);
  });

  it("REQ-BIE-007: la marca vale solo mientras el acta es anterior a la TdP que rige, con la fecha de esa TdP; sin marca no hay nada que valga (T1-369)", () => {
    const vigente = (fechaDeLaTdp: string | null, marcada = true) =>
      tdpDeLaMarcaVigente({ marcada, fechaDeConstatacion: "2027-06-14", fechaDeLaTdp });
    expect(vigente("2027-06-20")).toBe("2027-06-20");
    expect(vigente("2027-06-15")).toBe("2027-06-15");
    expect(vigente("2027-06-14")).toBeNull();
    expect(vigente("2027-06-10")).toBeNull();
    expect(vigente(null)).toBeNull();
    expect(vigente("2027-06-20", false)).toBeNull();
  });

  it("REQ-BIE-007: no da el escudo aunque esté confirmada, y el detalle dice por qué; sin la marca, el mismo reclamo es no sancionable (T1-369)", () => {
    expect(calificar({ respaldo: { huellaDelActa: HUELLA, confirmada: true } }).calificacion).toBe("no_sancionable");
    const marcada = calificar();
    expect(marcada).toMatchObject({ calificacion: "pendiente_de_constatacion", noSancionable: false });
    expect(marcada.detalle).toContain(MARCA);
    expect(marcada.detalle).toContain("no da el escudo del 9.6.7");
  });

  it("REQ-BIE-007: su estado y el declarado en el alta siguen contando para el deterioro (T1-369)", () => {
    for (const cambios of [{ constatado: "malo" }, { declarado: "malo" }] as const) {
      const conDeterioro = calificar(cambios);
      expect(conDeterioro.calificacion).toBe("deterioro_respecto_del_inicio");
      expect(conDeterioro.detalle).toContain(MARCA);
    }
  });

  it("REQ-BIE-007: sin línea de base o fuera de los 2 años el detalle también lo dice, y el apoyo lleva la fecha de la TdP solo con la marca (T1-369)", () => {
    expect(calificar({ lineaDeBase: null }).detalle).toContain(MARCA);
    expect(calificar({ fecha: "2027-05-01" }).detalle).toContain(MARCA);
    expect(
      calificar({ lineaDeBase: null, respaldo: { huellaDelActa: HUELLA, confirmada: true } }).detalle,
    ).not.toContain("revisión");
    for (const confirmada of [true, false]) {
      const apoyo = apoyoDeLaConstatacion({ ...respaldo, confirmada });
      expect(apoyo).toMatchObject({ anteriorALaTdp: "2027-06-15" });
      expect(apoyo.detalle).toContain(MARCA);
      expect(apoyoDeLaConstatacion({ huellaDelActa: HUELLA, confirmada })).not.toHaveProperty("anteriorALaTdp");
    }
  });
});

describe("quién constató queda en claro en la auditoría (T1-499; Ley 25.326)", () => {
  it("REQ-BIE-007: el nombre y el cargo no llevan documento, teléfono ni correo", () => {
    const con = (constatadaPor: object) =>
      validarConstatacion(
        { estadoConstatado: "regular", constatadaPor, fechaDeConstatacion: "2020-01-01" },
        "2027-06-01",
      );
    const persona = { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" };
    expect(con(persona).errores).toEqual([]);
    for (const [cambios, campo] of [
      [{ nombre: "Ana Pérez, DNI 20.111.222" }, "constatadaPor/nombre"],
      [{ cargo: "Inspectora, ana@ejemplo.com" }, "constatadaPor/cargo"],
    ] as const) {
      const { datos, errores } = con({ ...persona, ...cambios });
      expect(datos).toBeNull();
      expect(errores.map((e) => e.campo)).toEqual([campo]);
    }
  });
});
