// Reglas puras del inventario inicial firmado en el Acta de TdP (REQ-BIE-006) y de la línea de base de los dos primeros
// años (REQ-BIE-007): el acta con que se congela, la huella del contenido, el estado peor y el reclamo de la AC.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { huellaDeContenido, jsonCanonico } from "./huella.ts";
import {
  CALIFICACIONES_DE_RECLAMO,
  CITA_DEL_9_6_7,
  calificarReclamo,
  compararConElInicio,
  type DatosDelActa,
  dentroDeLaLineaDeBase,
  type EntradaDelActa,
  exigirLaDeLaRed,
  finDeLaLineaDeBase,
  validarActa,
  validarReclamo,
} from "./lineaDeBase.ts";

const HOY = "2027-06-01";

/** T1-175 (ADR 0017, A): el acta de constatación de la AC adjunta con su huella y confirmada por otra persona. */
const ACTA_CONFIRMADA = { huellaDelActa: "a".repeat(64), confirmada: true } as const;

const acta: EntradaDelActa = { fechaDelActa: "2027-05-31", referenciaDelActa: "Acta de TdP Belgrano N.º 1" };

function errorDe(accion: () => unknown): ErrorDeDominio {
  try {
    accion();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("no lanzó");
}

describe("acta de TdP con el inventario firmado fuera del sistema (REQ-BIE-006)", () => {
  // ADR 0017 (A): el congelamiento lleva solo la fecha y la referencia del acta; quién firmó según el acta se carga
  // con el PDF firmado (`actaDelInventario.test.ts`), así el servidor no arma constancias de algo que no vio.
  it("REQ-BIE-006: el congelamiento lleva la fecha y la referencia del acta, y nada que diga que alguien firmó", () => {
    const datos = validarActa({ ...acta, referenciaDelActa: "  Acta N.º 1  " }, HOY);
    expect(datos).toEqual({ fechaDelActa: "2027-05-31", referenciaDelActa: "Acta N.º 1" });
    expect(JSON.stringify(datos)).not.toMatch(/firma/i);
  });

  it("REQ-BIE-006: sin fecha válida ni referencia, 422 con todas las faltas", () => {
    const error = errorDe(() => validarActa({ fechaDelActa: "2027-13-01", referenciaDelActa: " " }, HOY));
    expect(error.estado).toBe(422);
    expect(error.codigo).toBe("acta-invalida");
    expect(error.errores?.map((e) => e.campo)).toEqual(["fechaDelActa", "referenciaDelActa"]);
    expect(errorDe(() => validarActa({}, HOY)).errores?.map((e) => e.campo)).toEqual([
      "fechaDelActa",
      "referenciaDelActa",
    ]);
  });

  it("REQ-BIE-006: una referencia con el carácter nulo, que PostgreSQL no guarda, es una falta más: 422", () => {
    const error = errorDe(() => validarActa({ ...acta, referenciaDelActa: "Acta\0 1" }, HOY));
    expect(error).toMatchObject({ estado: 422, codigo: "acta-invalida", errores: [{ campo: "referenciaDelActa" }] });
  });

  it("REQ-BIE-006: el acta no puede ser futura", () => {
    const error = errorDe(() => validarActa({ ...acta, fechaDelActa: "2027-06-02" }, HOY));
    expect(error.errores).toEqual([{ campo: "fechaDelActa", mensaje: expect.stringContaining("futura") }]);
  });

  it("REQ-BIE-006: el acta es la de la red con la misma fecha y la misma referencia, y si no, 409 con la de la red", () => {
    const deLaRed = { fechaDelActa: "2027-05-31", referenciaDelActa: "Acta N.º 1" };
    // Sin acta confirmada en la red no hay con qué comparar.
    expect(() => exigirLaDeLaRed("belgrano", { ...deLaRed }, null)).not.toThrow();
    expect(() => exigirLaDeLaRed("belgrano", { ...deLaRed }, deLaRed)).not.toThrow();
    // La misma regla que la red (`contraBienes`): los espacios de los bordes no cuentan; las mayúsculas y los de adentro, sí.
    expect(() =>
      exigirLaDeLaRed("belgrano", { ...deLaRed }, { ...deLaRed, referenciaDelActa: " Acta N.º 1 " }),
    ).not.toThrow();
    for (const otra of [
      { fechaDelActa: "2027-05-30" },
      { referenciaDelActa: "Acta N.º 2" },
      { referenciaDelActa: "ACTA N.º 1" },
      { referenciaDelActa: "Acta  N.º 1" },
    ]) {
      const error = errorDe(() => exigirLaDeLaRed("belgrano", { ...deLaRed, ...otra }, deLaRed));
      expect(error).toMatchObject({ estado: 409, codigo: "acta-distinta-de-la-de-la-red" });
      expect(error.message).toContain("belgrano");
      expect(error.message).toContain("«Acta N.º 1» del 2027-05-31");
    }
  });

  it("REQ-BIE-006: solo `null` dice que la red no tiene acta: una lectura que no contesta nada no deja congelar", () => {
    expect(() => exigirLaDeLaRed("belgrano", acta as DatosDelActa, undefined as never)).toThrow(TypeError);
  });

  it("REQ-BIE-006: la huella es la del JSON canónico: el mismo contenido da la misma huella y un cambio la altera", () => {
    const contenido = { linea: "belgrano", bienes: [{ bienId: "b1", estado: "bueno", km: 20.5 }] };
    expect(jsonCanonico({ b: 1, a: [true, null] })).toBe('{"a":[true,null],"b":1}');
    const huella = huellaDeContenido(contenido);
    expect(huella).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDeContenido({ bienes: [{ km: 20.5, estado: "bueno", bienId: "b1" }], linea: "belgrano" })).toBe(
      huella,
    );
    expect(huellaDeContenido({ ...contenido, bienes: [{ bienId: "b1", estado: "malo", km: 20.5 }] })).not.toBe(huella);
  });
});

describe("línea de base de los dos primeros años (REQ-BIE-007)", () => {
  it("REQ-BIE-007: de una fecha que solo admite la base sale la misma fecha, no un error (T1-372)", () => {
    for (const fecha of ["infinity", "0044-03-15 BC", "5874897-12-31"]) expect(finDeLaLineaDeBase(fecha)).toBe(fecha);
  });

  it("REQ-BIE-007: la línea de base rige dos años desde la TdP, con el día de la TdP incluido y el del aniversario no", () => {
    expect(finDeLaLineaDeBase("2027-05-31")).toBe("2029-05-31");
    expect(finDeLaLineaDeBase("2028-02-29")).toBe("2030-03-01");
    expect(dentroDeLaLineaDeBase("2027-05-31", "2027-05-31")).toBe(true);
    expect(dentroDeLaLineaDeBase("2027-05-31", "2029-05-30")).toBe(true);
    expect(dentroDeLaLineaDeBase("2027-05-31", "2029-05-31")).toBe(false);
    expect(dentroDeLaLineaDeBase("2027-05-31", "2027-05-30")).toBe(false);
  });

  it("REQ-BIE-007: solo un estado peor que el del inventario inicial es «deterioro respecto del inicio»", () => {
    const verificado = (estado: "bueno" | "regular" | "malo" | "fuera_de_servicio" | null) => ({
      existencia: "verificada" as const,
      estado,
    });
    expect(compararConElInicio(verificado("regular"), "malo")).toEqual({ comparable: true, deterioro: true });
    expect(compararConElInicio(verificado("regular"), "fuera_de_servicio")).toEqual({
      comparable: true,
      deterioro: true,
    });
    expect(compararConElInicio(verificado("regular"), "regular")).toEqual({ comparable: true, deterioro: false });
    expect(compararConElInicio(verificado("regular"), "bueno")).toEqual({ comparable: true, deterioro: false });
    // Sin el estado de uno de los dos lados no hay comparación: no se marca deterioro, pero tampoco se lo descarta.
    expect(compararConElInicio(verificado(null), "malo")).toEqual({ comparable: false, deterioro: false });
    expect(compararConElInicio(verificado("bueno"), null)).toEqual({ comparable: false, deterioro: false });
    // Un bien que ya faltaba en el inventario de inicio no puede estar peor que como se recibió.
    expect(compararConElInicio({ existencia: "faltante", estado: null }, null)).toEqual({
      comparable: true,
      deterioro: false,
    });
  });

  it("REQ-BIE-007: un reclamo de la AC dentro de los 2 años sobre un bien sin deterioro queda no sancionable con la cita del 9.6.7", () => {
    const lineaDeBase = {
      fechaDelActa: "2027-05-31",
      inicial: { existencia: "verificada" as const, estado: "regular" as const },
    };
    // T1-175 (ADR 0017, A + D): con el estado constatado del acta de constatación adjunta con su huella y confirmada
    // por otra persona; sin el acta, o sin la confirmación, queda pendiente de constatación.
    const sinDeterioro = calificarReclamo({
      fecha: "2028-01-10",
      lineaDeBase,
      actual: "regular",
      constatado: "regular",
      respaldo: ACTA_CONFIRMADA,
    });
    expect(sinDeterioro).toEqual({
      calificacion: "no_sancionable",
      noSancionable: true,
      cita: CITA_DEL_9_6_7,
      detalle: expect.stringContaining("regular"),
    });
    expect(CITA_DEL_9_6_7).toContain("9.6.7");

    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "malo" })).toMatchObject({
      calificacion: "deterioro_respecto_del_inicio",
      noSancionable: false,
      cita: CITA_DEL_9_6_7,
    });
    expect(calificarReclamo({ fecha: "2029-05-31", lineaDeBase, actual: "regular" })).toMatchObject({
      calificacion: "fuera_de_la_linea_de_base",
      noSancionable: false,
      cita: null,
    });
    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase: null, actual: "regular" })).toMatchObject({
      calificacion: "sin_linea_de_base",
      noSancionable: false,
      cita: null,
    });
    expect(
      calificarReclamo({
        fecha: "2028-01-10",
        lineaDeBase: { ...lineaDeBase, inicial: { existencia: "verificada", estado: null } },
        actual: "regular",
      }),
    ).toMatchObject({ calificacion: "sin_linea_de_base", noSancionable: false });
  });

  it("REQ-BIE-007: el estado que constata la AC entra en la comparación: si es peor que el inicial no hay escudo del 9.6.7 aunque el maestro no cambió", () => {
    const lineaDeBase = {
      fechaDelActa: "2027-05-31",
      inicial: { existencia: "verificada" as const, estado: "regular" as const },
    };
    // El maestro sigue como al congelar, pero la AC constató el bien en mal estado: se compara el peor de los dos.
    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "regular", constatado: "malo" })).toMatchObject(
      { calificacion: "deterioro_respecto_del_inicio", noSancionable: false, cita: CITA_DEL_9_6_7 },
    );
    // Un estado constatado mejor no tapa el deterioro que cargó el concesionario.
    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "malo", constatado: "bueno" })).toMatchObject({
      calificacion: "deterioro_respecto_del_inicio",
      noSancionable: false,
    });
    // Sin estado en el maestro, el constatado del acta confirmada alcanza para comparar (T1-175).
    expect(
      calificarReclamo({
        fecha: "2028-01-10",
        lineaDeBase,
        actual: null,
        constatado: "regular",
        respaldo: ACTA_CONFIRMADA,
      }),
    ).toMatchObject({
      calificacion: "no_sancionable",
      noSancionable: true,
    });
    // Sin constatación, el detalle dice que la comparación sale solo del estado cargado por el concesionario.
    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "regular" }).detalle).toContain(
      "sin estado constatado por la AC",
    );
  });

  it("REQ-BIE-007: con el acta adjunta y confirmada, el estado que califica es el peor entre el del acta y el declarado en el alta: el acta no borra un deterioro ya declarado", () => {
    const lineaDeBase = {
      fechaDelActa: "2027-05-31",
      inicial: { existencia: "verificada" as const, estado: "regular" as const },
    };
    const conActa = (constatado: "bueno" | "regular" | "malo", declarado: "bueno" | "regular" | "malo" | null) =>
      calificarReclamo({
        fecha: "2028-01-10",
        lineaDeBase,
        actual: "regular",
        constatado,
        respaldo: ACTA_CONFIRMADA,
        declarado,
      });
    // Declarado «malo» en el alta y el acta dice «regular»: el deterioro declarado se mantiene, sin escudo.
    const tapado = conActa("regular", "malo");
    expect(tapado).toMatchObject({ calificacion: "deterioro_respecto_del_inicio", noSancionable: false });
    expect(tapado.detalle).toContain("declarado en el alta del reclamo: malo");
    // Al revés también: el acta dice «malo» y el alta había declarado «bueno».
    expect(conActa("malo", "bueno")).toMatchObject({ calificacion: "deterioro_respecto_del_inicio" });
    // Si ninguno de los dos es peor que el inicial, el acta confirmada da el escudo.
    expect(conActa("regular", "bueno")).toMatchObject({ calificacion: "no_sancionable", noSancionable: true });
    expect(conActa("regular", null)).toMatchObject({ calificacion: "no_sancionable", noSancionable: true });
    // Sin acta, el declarado ya es el `constatado`: `declarado` no cambia nada.
    expect(
      calificarReclamo({
        fecha: "2028-01-10",
        lineaDeBase,
        actual: "regular",
        constatado: "regular",
        declarado: "malo",
      }),
    ).toMatchObject({ calificacion: "pendiente_de_constatacion" });
  });

  it("REQ-BIE-007: sin estado constatado por la AC, un reclamo dentro de los 2 años sin deterioro queda pendiente de constatación, no no sancionable", () => {
    const lineaDeBase = {
      fechaDelActa: "2027-05-31",
      inicial: { existencia: "verificada" as const, estado: "regular" as const },
    };
    // El maestro lo carga el concesionario, que es quien se beneficia del escudo: solo no alcanza para darlo.
    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "regular" })).toEqual({
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
      cita: CITA_DEL_9_6_7,
      detalle: expect.stringContaining("sin estado constatado por la AC"),
    });
    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "bueno", constatado: null })).toMatchObject({
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
    });
    expect(
      calificarReclamo({
        fecha: "2028-01-10",
        lineaDeBase: { ...lineaDeBase, inicial: { existencia: "faltante", estado: null } },
        actual: null,
      }),
    ).toMatchObject({ calificacion: "pendiente_de_constatacion", noSancionable: false });
    // Con la constatación de la AC (el acta adjunta y confirmada, T1-175) y sin deterioro, sí queda no sancionable.
    expect(
      calificarReclamo({
        fecha: "2028-01-10",
        lineaDeBase,
        actual: "regular",
        constatado: "regular",
        respaldo: ACTA_CONFIRMADA,
      }),
    ).toMatchObject({ calificacion: "no_sancionable", noSancionable: true, cita: CITA_DEL_9_6_7 });
    // El deterioro que el propio concesionario cargó en el maestro no espera la constatación.
    expect(calificarReclamo({ fecha: "2028-01-10", lineaDeBase, actual: "malo" })).toMatchObject({
      calificacion: "deterioro_respecto_del_inicio",
      noSancionable: false,
    });
    // Fuera de los 2 años rige el régimen general, con o sin constatación.
    expect(calificarReclamo({ fecha: "2029-05-31", lineaDeBase, actual: "regular" })).toMatchObject({
      calificacion: "fuera_de_la_linea_de_base",
    });
    expect(CALIFICACIONES_DE_RECLAMO).toContain("pendiente_de_constatacion");
  });

  it("REQ-BIE-007: el estado constatado por la AC es opcional y, si viene, es uno de la escala", () => {
    expect(
      validarReclamo(
        { fecha: "2028-01-10", referencia: "Nota", descripcion: "Durmientes", estadoConstatado: "malo" },
        "2028-02-01",
      ),
    ).toEqual({ fecha: "2028-01-10", referencia: "Nota", descripcion: "Durmientes", estadoConstatado: "malo" });
    const error = errorDe(() =>
      validarReclamo(
        { fecha: "2028-01-10", referencia: "Nota", descripcion: "Durmientes", estadoConstatado: "pesimo" },
        "2028-02-01",
      ),
    );
    expect(error.codigo).toBe("reclamo-invalido");
    expect(error.errores?.map((e) => e.campo)).toEqual(["estadoConstatado"]);
  });

  it("REQ-BIE-007: el reclamo lleva fecha no futura, la referencia de la AC y qué reclama, con todas las faltas juntas", () => {
    expect(
      validarReclamo(
        { fecha: "2028-01-10", referencia: " Nota CNRT 12/28 ", descripcion: " Durmientes " },
        "2028-02-01",
      ),
    ).toEqual({
      fecha: "2028-01-10",
      referencia: "Nota CNRT 12/28",
      descripcion: "Durmientes",
    });
    const error = errorDe(() =>
      validarReclamo({ fecha: "2028-03-01", referencia: "", descripcion: null }, "2028-02-01"),
    );
    expect(error.codigo).toBe("reclamo-invalido");
    expect(error.errores?.map((e) => e.campo)).toEqual(["fecha", "referencia", "descripcion"]);
  });
});
