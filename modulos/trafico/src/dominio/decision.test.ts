// Reglas de la decisión del sistema de tráfico de cada línea y de su comunicación a la AC (REQ-TRA-002).
import { describe, expect, it } from "vitest";
import {
  comunicacionVigente,
  comunicadaVigenteEl,
  type DatosDeDecision,
  erroresDeComunicacion,
  erroresDeDecision,
  exigirSinErrores,
} from "./decision.ts";

const base: DatosDeDecision = {
  linea: "belgrano",
  firmaDelContrato: "2026-11-02",
  tomaDePosesion: "2027-03-01",
  decision: null,
  decididaEl: null,
  sistema: null,
  fundamento: null,
};

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

describe("datos de la decisión", () => {
  it("REQ-TRA-002: una línea con la transición en curso y sin decidir todavía es válida", () => {
    expect(erroresDeDecision(base)).toEqual([]);
  });

  it("REQ-TRA-002: mantener el STC de BCyL con licencias, con su fecha, es válido", () => {
    expect(
      erroresDeDecision({ ...base, decision: "mantener_bcyl", decididaEl: "2026-12-10", fundamento: "Licencias" }),
    ).toEqual([]);
  });

  it("REQ-TRA-002: el sistema alternativo exige su nombre (contrato 7.7.2)", () => {
    const decision = { ...base, decision: "sistema_alternativo", decididaEl: "2026-12-10" } as const;
    expect(campos(erroresDeDecision(decision))).toEqual(["sistema"]);
    expect(campos(erroresDeDecision({ ...decision, sistema: "   " }))).toEqual(["sistema"]);
    expect(erroresDeDecision({ ...decision, sistema: "SGCTF propio" })).toEqual([]);
  });

  it("REQ-TRA-002: la decisión y su fecha van juntas", () => {
    expect(campos(erroresDeDecision({ ...base, decision: "mantener_bcyl" }))).toEqual(["decididaEl"]);
    expect(campos(erroresDeDecision({ ...base, decididaEl: "2026-12-10" }))).toEqual(["decision"]);
  });

  it("REQ-TRA-002: la línea es una de las tres de la concesión", () => {
    expect(campos(erroresDeDecision({ ...base, linea: "roca" }))).toEqual(["linea"]);
  });

  it("REQ-TRA-002: la TdP es posterior a la firma y la decisión no es anterior a la firma", () => {
    expect(campos(erroresDeDecision({ ...base, tomaDePosesion: "2026-11-02" }))).toEqual(["tomaDePosesion"]);
    expect(campos(erroresDeDecision({ ...base, decision: "mantener_bcyl", decididaEl: "2026-11-01" }))).toEqual([
      "decididaEl",
    ]);
  });

  it("las fechas inválidas se informan en su campo", () => {
    expect(campos(erroresDeDecision({ ...base, firmaDelContrato: "2026-02-30", tomaDePosesion: "x" }))).toEqual([
      "firmaDelContrato",
      "tomaDePosesion",
    ]);
    expect(campos(erroresDeDecision({ ...base, decision: "mantener_bcyl", decididaEl: "2026-13-01" }))).toEqual([
      "decididaEl",
    ]);
  });

  it("los textos tienen un largo máximo", () => {
    const largo = "x".repeat(4001);
    expect(
      campos(
        erroresDeDecision({
          ...base,
          decision: "sistema_alternativo",
          decididaEl: "2026-12-10",
          sistema: "x".repeat(201),
          fundamento: largo,
        }),
      ),
    ).toEqual(["sistema", "fundamento"]);
  });

  it("exigirSinErrores lanza un 422 con todas las faltas juntas", () => {
    expect(() => exigirSinErrores([])).not.toThrow();
    expect(() => exigirSinErrores([{ campo: "linea", mensaje: "x" }])).toThrow(
      expect.objectContaining({
        estado: 422,
        codigo: "decision-invalida",
        errores: [{ campo: "linea", mensaje: "x" }],
      }),
    );
  });
});

describe("comunicación a la AC", () => {
  const decidida = { ...base, decision: "mantener_bcyl", decididaEl: "2026-12-10" } as const;

  it("REQ-TRA-002: se comunica una decisión tomada, con su referencia, desde la fecha de la decisión y no en el futuro", () => {
    const comunicacion = { comunicadaEl: "2026-12-15", referencia: "NO-2026-123-APN" };
    expect(erroresDeComunicacion(decidida, comunicacion, "2026-12-20")).toEqual([]);
    expect(campos(erroresDeComunicacion(base, comunicacion, "2026-12-20"))).toEqual(["decision"]);
    expect(
      campos(erroresDeComunicacion(decidida, { ...comunicacion, comunicadaEl: "2026-12-09" }, "2026-12-20")),
    ).toEqual(["comunicadaEl"]);
    expect(
      campos(erroresDeComunicacion(decidida, { ...comunicacion, comunicadaEl: "2026-12-21" }, "2026-12-20")),
    ).toEqual(["comunicadaEl"]);
    expect(campos(erroresDeComunicacion(decidida, { ...comunicacion, comunicadaEl: "ayer" }, "2026-12-20"))).toEqual([
      "comunicadaEl",
    ]);
    expect(campos(erroresDeComunicacion(decidida, { ...comunicacion, referencia: " " }, "2026-12-20"))).toEqual([
      "referencia",
    ]);
  });

  it("REQ-TRA-002: una nota con fecha anterior a la de la última comunicación de la decisión se rechaza", () => {
    const comunicacion = { comunicadaEl: "2026-12-15", referencia: "NO-2026-123-APN" };
    expect(erroresDeComunicacion(decidida, comunicacion, "2026-12-20", "2026-12-15")).toEqual([]);
    expect(erroresDeComunicacion(decidida, comunicacion, "2026-12-20", null)).toEqual([]);
    expect(erroresDeComunicacion(decidida, comunicacion, "2026-12-20", "2026-12-16")).toEqual([
      { campo: "comunicadaEl", mensaje: "No anterior a la última comunicación registrada (2026-12-16)" },
    ]);
  });

  it("REQ-TRA-002: la comunicación vigente es la que informó la decisión y el sistema actuales", () => {
    const comunicada = { decision: "mantener_bcyl", sistema: null } as const;
    expect(comunicacionVigente(decidida, [comunicada])).toBe(true);
    expect(comunicacionVigente(decidida, [])).toBe(false);
    expect(comunicacionVigente(base, [comunicada])).toBe(false);
    const alternativa = { ...decidida, decision: "sistema_alternativo", sistema: "SGCTF propio" } as const;
    expect(comunicacionVigente(alternativa, [comunicada])).toBe(false);
    expect(comunicacionVigente(alternativa, [comunicada, { decision: "sistema_alternativo", sistema: "Otro" }])).toBe(
      false,
    );
    expect(comunicacionVigente(alternativa, [{ decision: "sistema_alternativo", sistema: "SGCTF propio" }])).toBe(true);
  });

  it("REQ-TRA-002: la decisión actual se conoce desde la primera comunicación que la informó", () => {
    const comunicaciones = [
      { decision: "mantener_bcyl", sistema: null, comunicadaEl: "2026-12-20" },
      { decision: "sistema_alternativo", sistema: "X", comunicadaEl: "2026-12-01" },
      { decision: "mantener_bcyl", sistema: null, comunicadaEl: "2026-12-15" },
    ] as const;
    expect(comunicadaVigenteEl(decidida, comunicaciones)).toBe("2026-12-15");
    expect(comunicadaVigenteEl(decidida, [])).toBeNull();
    expect(comunicadaVigenteEl(base, comunicaciones)).toBeNull();
  });

  it("REQ-TRA-002: lo que conoce la AC es lo último que se le comunicó: volver a una decisión anterior sin comunicar no la deja vigente", () => {
    const a = { decision: "mantener_bcyl", sistema: null } as const;
    const b = { decision: "sistema_alternativo", sistema: "X" } as const;
    expect(comunicacionVigente(decidida, [a, b])).toBe(false);
    expect(comunicacionVigente(decidida, [a, b, a])).toBe(true);
    const comunicaciones = [
      { ...a, comunicadaEl: "2026-01-12" },
      { ...b, comunicadaEl: "2026-01-25" },
    ];
    expect(comunicadaVigenteEl(decidida, comunicaciones)).toBeNull();
    // Si se vuelve a comunicar A, la AC la conoce desde esa nota, no desde la primera.
    expect(comunicadaVigenteEl(decidida, [...comunicaciones, { ...a, comunicadaEl: "2026-02-03" }])).toBe("2026-02-03");
    expect(
      comunicadaVigenteEl(decidida, [
        ...comunicaciones,
        { ...a, comunicadaEl: "2026-02-10" },
        { ...a, comunicadaEl: "2026-02-03" },
      ]),
    ).toBe("2026-02-03");
  });

  it("las faltas de una comunicación salen con su propio código", () => {
    expect(() =>
      exigirSinErrores([{ campo: "referencia", mensaje: "x" }], "La comunicación", "comunicacion-invalida"),
    ).toThrow(expect.objectContaining({ estado: 422, codigo: "comunicacion-invalida" }));
  });
});
