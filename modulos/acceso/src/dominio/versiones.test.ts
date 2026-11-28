import { describe, expect, it } from "vitest";
import {
  atrasoDesdeLaTdP,
  erroresDeAprobacion,
  erroresDeNuevaVersion,
  erroresDePresentacion,
  erroresDeRespuesta,
  necesitaAjuste,
  silencioDeLaAR,
  vencimientoDelSilencio,
} from "./versiones.ts";

describe("silencio de la AR sobre el convenio modelo (técnico 5.4.2.3)", () => {
  it("REQ-ACC-003: el plazo es de 15 días hábiles desde el día siguiente a la presentación, sin fines de semana ni feriados nacionales", () => {
    // Lunes 5 de octubre de 2026: sin el feriado del lunes 12 (Diversidad Cultural) terminarían el lunes 26.
    expect(vencimientoDelSilencio("2026-10-05")).toBe("2026-10-27");
    // Desde el lunes 2 de noviembre: el viernes 20 cuenta, porque el feriado de la Soberanía Nacional se traslada al
    // lunes 23 (Ley 27.399), y el día 15 es el martes 24.
    expect(vencimientoDelSilencio("2026-11-02")).toBe("2026-11-24");
  });

  it("REQ-ACC-003: vencido sin respuesta, la versión queda «utilizable por silencio» desde el día siguiente", () => {
    const presentada = {
      presentadaEl: "2026-10-05",
      silencioVenceEl: "2026-10-27",
      aprobadaEl: null,
      reemplazadaEl: null,
    };
    expect(silencioDeLaAR(presentada, "2026-10-27")).toEqual({
      presentadaEl: "2026-10-05",
      venceEl: "2026-10-27",
      estado: "en_curso",
      utilizableDesde: null,
    });
    expect(silencioDeLaAR(presentada, "2026-10-28")).toMatchObject({
      estado: "utilizable_por_silencio",
      utilizableDesde: "2026-10-28",
    });
  });

  it("REQ-ACC-003: una aprobación dentro del plazo corta el silencio; una posterior no borra que fue utilizable", () => {
    const base = { presentadaEl: "2026-10-05", silencioVenceEl: "2026-10-27", reemplazadaEl: null };
    expect(silencioDeLaAR({ ...base, aprobadaEl: "2026-10-20" }, "2026-12-01")).toMatchObject({
      estado: "aprobada_en_plazo",
      utilizableDesde: null,
    });
    expect(silencioDeLaAR({ ...base, aprobadaEl: "2026-11-10" }, "2026-12-01")).toMatchObject({
      estado: "utilizable_por_silencio",
      utilizableDesde: "2026-10-28",
    });
    expect(silencioDeLaAR({ ...base, aprobadaEl: null, reemplazadaEl: "2026-10-10" }, "2026-12-01")).toMatchObject({
      estado: "reemplazada_en_plazo",
      utilizableDesde: null,
    });
  });
});

describe("datos de una versión", () => {
  it("REQ-ACC-002: una versión nueva lleva título y referencia del texto", () => {
    expect(erroresDeNuevaVersion({ titulo: " ", referencia: "" }).map((e) => e.campo)).toEqual([
      "titulo",
      "referencia",
    ]);
    expect(erroresDeNuevaVersion({ titulo: "Procedimiento", referencia: "EX-2026-1" })).toEqual([]);
  });

  it("REQ-ACC-002: la presentación lleva fecha y constancia, y no es posterior a hoy", () => {
    expect(
      erroresDePresentacion({ presentadaEl: "2026-13-01", constancia: "" }, "2026-06-10").map((e) => e.campo),
    ).toEqual(["presentadaEl", "constancia"]);
    expect(erroresDePresentacion({ presentadaEl: "2026-06-11", constancia: "Nota 1" }, "2026-06-10")).toHaveLength(1);
    expect(erroresDePresentacion({ presentadaEl: "2026-06-10", constancia: "Nota 1" }, "2026-06-10")).toEqual([]);
  });

  it("REQ-ACC-002: la aprobación lleva fecha del acto y el acto, no antes de la presentación ni después de hoy", () => {
    const contexto = { presentadaEl: "2026-06-01", hoy: "2026-06-10" };
    expect(erroresDeAprobacion({ aprobadaEl: "2026-05-31", acto: "Res. 1" }, contexto).map((e) => e.campo)).toEqual([
      "aprobadaEl",
    ]);
    expect(erroresDeAprobacion({ aprobadaEl: "2026-06-11", acto: "Res. 1" }, contexto)).toHaveLength(1);
    expect(erroresDeAprobacion({ aprobadaEl: "2026-06-05", acto: " " }, contexto).map((e) => e.campo)).toEqual([
      "acto",
    ]);
    expect(erroresDeAprobacion({ aprobadaEl: "2026-06-05", acto: "Res. AR 3/2026" }, contexto)).toEqual([]);
  });

  it("REQ-ACC-002: la aprobación no es anterior a la de la versión vigente que reemplaza", () => {
    const contexto = { presentadaEl: "2026-06-01", hoy: "2026-06-10", aprobadaAnteriorEl: "2026-06-07" };
    expect(erroresDeAprobacion({ aprobadaEl: "2026-06-05", acto: "Res. 2" }, contexto).map((e) => e.campo)).toEqual([
      "aprobadaEl",
    ]);
    expect(erroresDeAprobacion({ aprobadaEl: "2026-06-07", acto: "Res. 2" }, contexto)).toEqual([]);
  });
});

describe("convenios a ajustar (técnico 5.4.2.3)", () => {
  const aprobado = { id: "ver_b", numero: 2 };
  it("REQ-ACC-003: firmado con una versión nunca aprobada y con otra aprobada, se ajusta hasta la adenda", () => {
    expect(necesitaAjuste({ firmadoCon: { id: "ver_a", aprobadaEl: null }, aprobado, conAdenda: false })).toBe(true);
    expect(necesitaAjuste({ firmadoCon: { id: "ver_a", aprobadaEl: null }, aprobado, conAdenda: true })).toBe(false);
  });

  it("REQ-ACC-003: firmado con la versión que se aprobó, o sin ninguna aprobada todavía, no se ajusta", () => {
    expect(necesitaAjuste({ firmadoCon: { id: "ver_a", aprobadaEl: "2026-07-01" }, aprobado, conAdenda: false })).toBe(
      false,
    );
    expect(necesitaAjuste({ firmadoCon: { id: "ver_a", aprobadaEl: null }, aprobado: null, conAdenda: false })).toBe(
      false,
    );
    expect(necesitaAjuste({ firmadoCon: null, aprobado, conAdenda: false })).toBe(false);
  });
});

describe("atraso en las condiciones para la TdP (anexo IV 5.5)", () => {
  const tdp = new Date("2027-03-01T00:00:00-03:00");
  it("REQ-ACC-002: antes de la TdP no hay exposición; desde la TdP, 1.000 UP por cada día empezado", () => {
    expect(atrasoDesdeLaTdP(tdp, "2027-02-28")).toBeNull();
    expect(atrasoDesdeLaTdP(tdp, "2027-03-01")).toEqual({
      desde: "2027-03-01",
      dias: 1,
      upPorDia: 1000,
      exposicionUP: 1000,
    });
    expect(atrasoDesdeLaTdP(tdp, "2027-03-10")).toEqual({
      desde: "2027-03-01",
      dias: 10,
      upPorDia: 1000,
      exposicionUP: 10_000,
    });
  });
});

describe("respuesta de la AR que observa o rechaza el convenio modelo (técnico 5.4.2.3)", () => {
  const base = { presentadaEl: "2026-10-05", silencioVenceEl: "2026-10-27", aprobadaEl: null, reemplazadaEl: null };

  it("REQ-ACC-003: una observación o un rechazo dentro de los 15 DH corta el silencio: la versión nunca es utilizable", () => {
    const observada = { ...base, respuesta: { resultado: "observada" as const, respondidaEl: "2026-10-27" } };
    expect(silencioDeLaAR(observada, "2026-10-20")).toEqual({
      presentadaEl: "2026-10-05",
      venceEl: "2026-10-27",
      estado: "observada_en_plazo",
      utilizableDesde: null,
    });
    expect(silencioDeLaAR(observada, "2026-12-01")).toMatchObject({
      estado: "observada_en_plazo",
      utilizableDesde: null,
    });
    const rechazada = { ...base, respuesta: { resultado: "rechazada" as const, respondidaEl: "2026-10-06" } };
    expect(silencioDeLaAR(rechazada, "2026-12-01")).toMatchObject({
      estado: "rechazada_en_plazo",
      utilizableDesde: null,
    });
  });

  it("REQ-ACC-003: una respuesta después del vencimiento no borra que la versión fue utilizable por silencio", () => {
    const tardia = { ...base, respuesta: { resultado: "rechazada" as const, respondidaEl: "2026-10-28" } };
    expect(silencioDeLaAR(tardia, "2026-12-01")).toMatchObject({
      estado: "utilizable_por_silencio",
      utilizableDesde: "2026-10-28",
    });
  });

  it("REQ-ACC-003: el reemplazo cuenta desde la presentación de la versión nueva, no desde el día en que se cargó", () => {
    // La versión nueva se presentó el 20 de octubre (dentro del plazo) aunque se cargó en noviembre.
    expect(silencioDeLaAR({ ...base, reemplazadaEl: "2026-10-20" }, "2026-11-15")).toMatchObject({
      estado: "reemplazada_en_plazo",
      utilizableDesde: null,
    });
  });

  it("REQ-ACC-003: la respuesta lleva resultado, fecha y constancia, no antes de la presentación ni después de hoy", () => {
    const contexto = { presentadaEl: "2026-10-05", hoy: "2026-10-20" };
    expect(
      erroresDeRespuesta({ resultado: "aprobada" as never, respondidaEl: "2026-13-01", constancia: " " }, contexto).map(
        (e) => e.campo,
      ),
    ).toEqual(["resultado", "respondidaEl", "constancia"]);
    expect(
      erroresDeRespuesta({ resultado: "observada", respondidaEl: "2026-10-04", constancia: "Nota AR 1" }, contexto).map(
        (e) => e.campo,
      ),
    ).toEqual(["respondidaEl"]);
    expect(
      erroresDeRespuesta({ resultado: "rechazada", respondidaEl: "2026-10-21", constancia: "Nota AR 1" }, contexto),
    ).toHaveLength(1);
    expect(
      erroresDeRespuesta({ resultado: "rechazada", respondidaEl: "2026-10-05", constancia: "Nota AR 1" }, contexto),
    ).toEqual([]);
  });
});

describe("presentación que reemplaza a la pendiente (técnico 5.4.2.3)", () => {
  it("REQ-ACC-003: sin corrección, no es anterior a la presentación pendiente que reemplaza; con corrección, sí puede", () => {
    const hoy = "2026-08-01";
    const pendienteEl = "2026-07-10";
    expect(
      erroresDePresentacion({ presentadaEl: "2026-07-09", constancia: "Cargo" }, hoy, pendienteEl).map((e) => e.campo),
    ).toEqual(["presentadaEl"]);
    expect(erroresDePresentacion({ presentadaEl: "2026-07-10", constancia: "Cargo" }, hoy, pendienteEl)).toEqual([]);
    expect(
      erroresDePresentacion(
        { presentadaEl: "2026-07-01", constancia: "Cargo", correccion: "Fecha mal cargada" },
        hoy,
        pendienteEl,
      ),
    ).toEqual([]);
  });
});

describe("convenios firmados con una versión utilizable por silencio (técnico 5.4.2.3)", () => {
  it("REQ-ACC-005: firmado con una versión utilizable por silencio, no se ajusta a una aprobada anterior; sí a una posterior", () => {
    const firmadoCon = { id: "ver_b", numero: 2, aprobadaEl: null, utilizablePorSilencio: true };
    expect(necesitaAjuste({ firmadoCon, aprobado: { id: "ver_a", numero: 1 }, conAdenda: false })).toBe(false);
    expect(necesitaAjuste({ firmadoCon, aprobado: { id: "ver_c", numero: 3 }, conAdenda: false })).toBe(true);
    // Sin el silencio cumplido, la versión firmada nunca rigió: se ajusta a la aprobada, aunque sea anterior.
    expect(
      necesitaAjuste({
        firmadoCon: { ...firmadoCon, utilizablePorSilencio: false },
        aprobado: { id: "ver_a", numero: 1 },
        conAdenda: false,
      }),
    ).toBe(true);
  });
});
