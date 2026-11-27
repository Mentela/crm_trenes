// Reglas puras del peaje máximo (REQ-PEA-001): valor con 5 decimales, piso y tope del art. 7 del PBCP de cada línea,
// causas con su acto y su componente, secuencia del historial, valor vigente por línea, tramo y fecha, y la UP.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  aCienmilesimos,
  aTexto,
  type DatosDeValor,
  erroresDeSecuencia,
  erroresDeValor,
  exigirSinErrores,
  LIMITES_DEL_PBCP,
  upDe,
  type ValorRegistrado,
  vigenteEn,
} from "./peajeMaximo.ts";

const ACTO = { descripcion: "Resolución MTR 1/2027 (adjudicación)", fecha: "2027-01-15" };

const adjudicacion = (cambios: Partial<DatosDeValor> = {}): DatosDeValor => ({
  linea: "belgrano",
  causa: "adjudicacion",
  valor: "0.01500",
  acto: ACTO,
  vigenteDesde: "2027-01-15",
  ...cambios,
});

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

const registrado = (cambios: Partial<ValorRegistrado> & { id: string }): ValorRegistrado => ({
  linea: "belgrano",
  causa: "actualizacion_anual",
  valor: "0.01500",
  componenteRecomposicion: null,
  acto: ACTO,
  vigenteDesde: "2027-01-15",
  vigenteHasta: null,
  tramo: null,
  ...cambios,
});

describe("valor en US$ por TKM con 5 decimales", () => {
  it("REQ-PEA-001: convierte el texto decimal a cienmilésimos sin pasar por coma flotante, y vuelve", () => {
    expect(aCienmilesimos("0.01500")).toBe(1500);
    expect(aCienmilesimos("0.02163")).toBe(2163);
    expect(aCienmilesimos("1")).toBe(100000);
    expect(aCienmilesimos("0.1")).toBe(10000);
    expect(aCienmilesimos("-0.00125")).toBe(-125);
    expect(aTexto(1500)).toBe("0.01500");
    expect(aTexto(-125)).toBe("-0.00125");
    expect(aTexto(123456789)).toBe("1234.56789");
  });

  it("REQ-PEA-001: más de 5 decimales, o algo que no es un número, no es un valor (circular 3, consulta 51)", () => {
    expect(aCienmilesimos("0.012345")).toBeNull();
    expect(aCienmilesimos("abc")).toBeNull();
    expect(aCienmilesimos("1e-3")).toBeNull();
    expect(aCienmilesimos("")).toBeNull();
    expect(campos(erroresDeValor(adjudicacion({ valor: "0.015001" })))).toEqual(["valor"]);
  });

  it("REQ-PEA-001: la UP a una fecha vale 100 veces el peaje máximo (anexo IV 3), exacta", () => {
    expect(upDe("0.02163")).toBe("2.163");
    expect(upDe("0.00755")).toBe("0.755");
    expect(upDe("1.00001")).toBe("100.001");
  });
});

describe("peaje máximo inicial: el de la adjudicación", () => {
  it("REQ-PEA-001: entre el piso y el tope del art. 7 del PBCP de su línea, inclusive, se acepta", () => {
    for (const [linea, { piso, tope }] of Object.entries(LIMITES_DEL_PBCP)) {
      expect(erroresDeValor(adjudicacion({ linea, valor: piso }))).toEqual([]);
      expect(erroresDeValor(adjudicacion({ linea, valor: tope }))).toEqual([]);
    }
  });

  it("REQ-PEA-001: debajo del piso o encima del tope de su línea se rechaza, citando el artículo", () => {
    // PBCP Belgrano art. 7.1 y 7.2: 0,00755 y 0,02163 US$/TKM.
    const bajo = erroresDeValor(adjudicacion({ valor: "0.00754" }));
    expect(bajo).toEqual([{ campo: "valor", mensaje: expect.stringContaining("PBCP belgrano, art. 7") }]);
    expect(campos(erroresDeValor(adjudicacion({ valor: "0.02164" })))).toEqual(["valor"]);
    // El tope de Urquiza (0,02477) está fuera del rango de San Martín (0,00708 a 0,02034).
    expect(campos(erroresDeValor(adjudicacion({ linea: "san-martin", valor: "0.02477" })))).toEqual(["valor"]);
    expect(erroresDeValor(adjudicacion({ linea: "urquiza", valor: "0.02477" }))).toEqual([]);
  });

  it("REQ-PEA-001: una línea sin piso y tope en el PBCP no tiene peaje máximo", () => {
    expect(campos(erroresDeValor(adjudicacion({ linea: "roca" })))).toEqual(["linea"]);
  });

  it("REQ-PEA-001: lleva el acto que lo aprueba, con su fecha", () => {
    const errores = erroresDeValor(adjudicacion({ acto: { descripcion: "  ", fecha: "2027-02-30" } }));
    expect(campos(errores)).toEqual(["acto.descripcion", "acto.fecha"]);
  });

  it("REQ-PEA-001: la vigencia es una fecha real", () => {
    expect(campos(erroresDeValor(adjudicacion({ vigenteDesde: "2027-13-01" })))).toEqual(["vigenteDesde"]);
  });
});

describe("valores posteriores: causa, acto y componente", () => {
  it("REQ-PEA-001: una causa fuera del catálogo se rechaza", () => {
    expect(campos(erroresDeValor(adjudicacion({ causa: "capricho" })))).toEqual(["causa"]);
  });

  it("REQ-PEA-001: una actualización no está atada al piso y al tope de la oferta", () => {
    expect(erroresDeValor(adjudicacion({ causa: "actualizacion_anual", valor: "0.03000" }))).toEqual([]);
    expect(erroresDeValor(adjudicacion({ causa: "suba_oo", valor: "0.02487" }))).toEqual([]);
  });

  it("REQ-PEA-001: un valor nunca es cero ni negativo", () => {
    expect(campos(erroresDeValor(adjudicacion({ causa: "actualizacion_anual", valor: "0" })))).toEqual(["valor"]);
    expect(campos(erroresDeValor(adjudicacion({ causa: "actualizacion_anual", valor: "-0.01" })))).toEqual(["valor"]);
  });

  it("REQ-PEA-001: la recomposición exige su componente discriminado, con 5 decimales; las demás causas no lo llevan", () => {
    expect(campos(erroresDeValor(adjudicacion({ causa: "recomposicion", valor: "0.01800" })))).toEqual([
      "componenteRecomposicion",
    ]);
    expect(
      erroresDeValor(adjudicacion({ causa: "recomposicion", valor: "0.01800", componenteRecomposicion: "0.00300" })),
    ).toEqual([]);
    // Una recomposición puede bajar el peaje: el componente puede ser negativo, pero no cero.
    expect(
      erroresDeValor(adjudicacion({ causa: "recomposicion", valor: "0.01200", componenteRecomposicion: "-0.00300" })),
    ).toEqual([]);
    expect(
      campos(erroresDeValor(adjudicacion({ causa: "recomposicion", componenteRecomposicion: "0.000001" }))),
    ).toEqual(["componenteRecomposicion"]);
    expect(campos(erroresDeValor(adjudicacion({ causa: "recomposicion", componenteRecomposicion: "0" })))).toEqual([
      "componenteRecomposicion",
    ]);
    expect(
      campos(erroresDeValor(adjudicacion({ causa: "actualizacion_anual", componenteRecomposicion: "0.001" }))),
    ).toEqual(["componenteRecomposicion"]);
  });

  it("REQ-PEA-001: el incremento temporal de un tramo lleva el tramo y el fin de su vigencia", () => {
    const tramo = { ramal: "c3", kmDesde: 10, kmHasta: 40.5 };
    const incremento = adjudicacion({ causa: "incremento_temporal_tramo", valor: "0.02500", tramo });
    expect(campos(erroresDeValor(incremento))).toEqual(["vigenteHasta"]);
    expect(erroresDeValor({ ...incremento, vigenteHasta: "2028-01-15" })).toEqual([]);
    expect(campos(erroresDeValor({ ...incremento, tramo: null, vigenteHasta: "2028-01-15" }))).toEqual(["tramo"]);
    expect(campos(erroresDeValor({ ...incremento, vigenteHasta: "2027-01-15" }))).toEqual(["vigenteHasta"]);
    expect(
      campos(
        erroresDeValor({ ...incremento, tramo: { ramal: "C 3", kmDesde: 5, kmHasta: 5 }, vigenteHasta: "2028-01-15" }),
      ),
    ).toEqual(["tramo.ramal", "tramo.kmHasta"]);
    expect(
      campos(
        erroresDeValor({
          ...incremento,
          tramo: { ramal: "c3", kmDesde: -1, kmHasta: 1.0001 },
          vigenteHasta: "2028-01-15",
        }),
      ),
    ).toEqual(["tramo.kmDesde", "tramo.kmHasta"]);
  });

  it("REQ-PEA-001: el aumento del ramal C-14 es solo de la línea Belgrano (contrato 13.3.1)", () => {
    const c14 = adjudicacion({
      causa: "ramal_c14",
      valor: "0.02500",
      tramo: { ramal: "c14", kmDesde: 0, kmHasta: 200 },
      vigenteHasta: "2032-01-15",
    });
    expect(erroresDeValor(c14)).toEqual([]);
    expect(campos(erroresDeValor({ ...c14, linea: "urquiza" }))).toEqual(["causa"]);
  });

  it("REQ-PEA-001: un valor de toda la línea no lleva tramo ni fin de vigencia: rige hasta el siguiente", () => {
    const errores = erroresDeValor(
      adjudicacion({
        causa: "actualizacion_anual",
        tramo: { ramal: "c3", kmDesde: 0, kmHasta: 1 },
        vigenteHasta: "2028-01-15",
      }),
    );
    expect(campos(errores)).toEqual(["tramo", "vigenteHasta"]);
  });

  it("todas las faltas salen juntas en un 422", () => {
    const errores = erroresDeValor(adjudicacion({ causa: "otra", valor: "x", vigenteDesde: "" }));
    expect(() => exigirSinErrores(errores)).toThrow(ErrorDeDominio);
    try {
      exigirSinErrores(errores);
    } catch (error) {
      expect(error).toMatchObject({ estado: 422, codigo: "peaje-maximo-invalido" });
      expect(campos((error as ErrorDeDominio).errores ?? [])).toEqual(["causa", "valor", "vigenteDesde"]);
    }
    expect(() => exigirSinErrores([])).not.toThrow();
  });
});

describe("secuencia del historial de una línea", () => {
  const inicial = registrado({ id: "a", causa: "adjudicacion", vigenteDesde: "2027-01-15" });

  it("REQ-PEA-001: el primer valor de una línea es el de la adjudicación", () => {
    expect(campos(erroresDeSecuencia(adjudicacion({ causa: "actualizacion_anual" }), []))).toEqual(["causa"]);
    expect(erroresDeSecuencia(adjudicacion(), [])).toEqual([]);
  });

  it("REQ-PEA-001: la adjudicación se registra una sola vez", () => {
    expect(campos(erroresDeSecuencia(adjudicacion({ vigenteDesde: "2027-06-01" }), [inicial]))).toEqual(["causa"]);
  });

  it("REQ-PEA-001: cada valor nuevo es posterior al último: el historial no se reescribe", () => {
    const anual = registrado({ id: "b", vigenteDesde: "2028-01-15" });
    const nuevo = (vigenteDesde: string) => adjudicacion({ causa: "actualizacion_anual", vigenteDesde });
    expect(erroresDeSecuencia(nuevo("2029-01-15"), [inicial, anual])).toEqual([]);
    expect(campos(erroresDeSecuencia(nuevo("2028-01-15"), [inicial, anual]))).toEqual(["vigenteDesde"]);
    expect(campos(erroresDeSecuencia(nuevo("2027-06-01"), [inicial, anual]))).toEqual(["vigenteDesde"]);
  });

  it("REQ-PEA-001: un tramo empieza después de la adjudicación, aunque haya valores de línea posteriores", () => {
    const tramo = (vigenteDesde: string) =>
      adjudicacion({
        causa: "incremento_temporal_tramo",
        tramo: { ramal: "c3", kmDesde: 0, kmHasta: 10 },
        vigenteDesde,
        vigenteHasta: "2031-01-01",
      });
    const anual = registrado({ id: "b", vigenteDesde: "2029-01-15" });
    expect(erroresDeSecuencia(tramo("2028-03-01"), [inicial, anual])).toEqual([]);
    expect(campos(erroresDeSecuencia(tramo("2027-01-15"), [inicial, anual]))).toEqual(["vigenteDesde"]);
  });
});

describe("peaje máximo vigente para una línea, un tramo y una fecha", () => {
  const historial = [
    registrado({ id: "adj", causa: "adjudicacion", valor: "0.01500", vigenteDesde: "2027-01-15" }),
    registrado({ id: "a1", valor: "0.01600", vigenteDesde: "2028-01-15" }),
    registrado({ id: "a2", valor: "0.01700", vigenteDesde: "2029-01-15" }),
    registrado({
      id: "t1",
      causa: "incremento_temporal_tramo",
      valor: "0.02000",
      vigenteDesde: "2028-06-01",
      vigenteHasta: "2028-12-01",
      tramo: { ramal: "c3", kmDesde: 10, kmHasta: 20 },
    }),
  ];

  it("REQ-PEA-001: el de la línea es el último que empezó a regir en esa fecha", () => {
    expect(vigenteEn(historial, { fecha: "2027-01-14" })).toBeNull();
    expect(vigenteEn(historial, { fecha: "2027-01-15" })?.id).toBe("adj");
    expect(vigenteEn(historial, { fecha: "2028-01-14" })?.id).toBe("adj");
    expect(vigenteEn(historial, { fecha: "2028-01-15" })?.id).toBe("a1");
    expect(vigenteEn(historial, { fecha: "2040-01-01" })?.id).toBe("a2");
  });

  it("REQ-PEA-001: dentro de un tramo con incremento vigente rige el del tramo; fuera, el de la línea", () => {
    const en = (ramal: string, km: number, fecha: string) => vigenteEn(historial, { fecha, tramo: { ramal, km } })?.id;
    expect(en("c3", 15, "2028-07-01")).toBe("t1");
    expect(en("c3", 10, "2028-06-01")).toBe("t1");
    // El tramo y la vigencia son semiabiertos: el km final y el día de fin ya no son del incremento.
    expect(en("c3", 20, "2028-07-01")).toBe("a1");
    expect(en("c3", 15, "2028-12-01")).toBe("a1");
    expect(en("c3", 15, "2028-05-31")).toBe("a1");
    expect(en("c14", 15, "2028-07-01")).toBe("a1");
    // Sin tramo en la consulta, el de la línea.
    expect(vigenteEn(historial, { fecha: "2028-07-01" })?.id).toBe("a1");
  });
});
