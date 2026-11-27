import { evaluarReloj } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import {
  CLAUSULAS_OBLIGATORIAS,
  type DatosDeConvenio,
  erroresDeConvenio,
  estadoDelPlazo,
  fechaDeFirma,
  relojDelConvenio,
  vigenteDesde,
} from "./convenios.ts";

// Aprobada el 10 de junio de 2026 a las 15 h argentinas.
const APROBADA = new Date("2026-06-10T15:00:00-03:00");
const TDP = new Date("2027-03-01T00:00:00-03:00");

const convenio = (cambios: Partial<DatosDeConvenio> = {}): DatosDeConvenio => ({
  firmadoPorOperadorEl: "2026-07-01",
  firmadoPorConcesionarioEl: "2026-07-03",
  clausulas: {
    acceso: "Cláusula 3: acceso a la red y franjas",
    seguridadYMantenimiento: "Cláusula 5: estándares de seguridad y mantenimiento",
    peaje: "Cláusula 7: peaje según el cuadro vigente",
    resolucionDeConflictos: "Cláusula 12: resolución de conflictos ante la AR",
  },
  modeloVersionId: "ver_00000000-0000-4000-8000-000000000001",
  ...cambios,
});

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

describe("reloj de 60 días del convenio", () => {
  it("REQ-ACC-005: aprobar una solicitud abre un reloj de 60 días corridos que vence al final del día 60", () => {
    const reloj = relojDelConvenio(APROBADA, null);
    // 10 de junio + 60 días corridos = 9 de agosto, a la medianoche argentina.
    expect(reloj.vencimiento.toISOString()).toBe(new Date("2026-08-09T23:59:59.999-03:00").toISOString());
    expect(evaluarReloj(reloj, new Date("2026-06-20T12:00:00-03:00")).estado).toBe("en_curso");
    expect(evaluarReloj(reloj, new Date("2026-08-10T00:00:00-03:00")).estado).toBe("vencido");
  });

  it("REQ-ACC-005: el convenio firmado por las dos partes cumple el reloj; a tiempo si la firma es hasta el día 60", () => {
    const aTiempo = estadoDelPlazo(relojDelConvenio(APROBADA, "2026-08-09"), new Date("2026-09-01T00:00:00Z"));
    expect(aTiempo).toMatchObject({
      estado: "cumplido",
      aTiempo: true,
      venceEl: "2026-08-09",
      cumplidoEl: "2026-08-09",
    });
    const tarde = estadoDelPlazo(relojDelConvenio(APROBADA, "2026-08-10"), new Date("2026-09-01T00:00:00Z"));
    expect(tarde).toMatchObject({ estado: "cumplido", aTiempo: false });
    const abierto = estadoDelPlazo(relojDelConvenio(APROBADA, null), new Date("2026-06-11T00:00:00Z"));
    expect(abierto).toMatchObject({ estado: "en_curso", aTiempo: null, cumplidoEl: null });
  });

  it("REQ-ACC-005: el convenio se firma cuando firma la segunda parte", () => {
    expect(fechaDeFirma(convenio())).toBe("2026-07-03");
    expect(fechaDeFirma(convenio({ firmadoPorOperadorEl: "2026-07-05" }))).toBe("2026-07-05");
  });
});

describe("contenido del convenio", () => {
  const hoy = "2026-07-10";

  it("REQ-ACC-005: con las cuatro cláusulas, las dos firmas y la versión del modelo, entra", () => {
    expect(erroresDeConvenio(convenio(), { aprobadaEn: APROBADA, hoy })).toEqual([]);
  });

  it("REQ-ACC-005: sin las cláusulas de acceso, seguridad y mantenimiento, peaje y conflictos, ni la versión del modelo, no entra", () => {
    const errores = erroresDeConvenio(
      convenio({
        clausulas: { acceso: " ", seguridadYMantenimiento: "", peaje: "", resolucionDeConflictos: "" },
        modeloVersionId: "",
      }),
      { aprobadaEn: APROBADA, hoy },
    );
    expect(campos(errores)).toEqual([...CLAUSULAS_OBLIGATORIAS.map((c) => `clausulas.${c}`), "modeloVersionId"]);
  });

  it("REQ-ACC-005: lo firman las dos partes, con fechas válidas, no antes de la aprobación ni en el futuro", () => {
    const sinFirma = erroresDeConvenio(
      convenio({ firmadoPorOperadorEl: "", firmadoPorConcesionarioEl: "2026-13-01" }),
      {
        aprobadaEn: APROBADA,
        hoy,
      },
    );
    expect(campos(sinFirma)).toEqual(["firmadoPorOperadorEl", "firmadoPorConcesionarioEl"]);
    const antes = erroresDeConvenio(convenio({ firmadoPorOperadorEl: "2026-06-09" }), { aprobadaEn: APROBADA, hoy });
    expect(campos(antes)).toEqual(["firmadoPorOperadorEl"]);
    const futuro = erroresDeConvenio(convenio({ firmadoPorConcesionarioEl: "2026-07-11" }), {
      aprobadaEn: APROBADA,
      hoy,
    });
    expect(campos(futuro)).toEqual(["firmadoPorConcesionarioEl"]);
  });

  it("REQ-ACC-005: firmado en la transición, rige desde la TdP; firmado después, desde su firma", () => {
    expect(vigenteDesde("2026-07-03", TDP)).toBe("2027-03-01");
    expect(vigenteDesde("2027-03-01", TDP)).toBe("2027-03-01");
    expect(vigenteDesde("2027-05-20", TDP)).toBe("2027-05-20");
  });
});
