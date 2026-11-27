import { describe, expect, it } from "vitest";
import {
  AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS,
  claveDelObjeto,
  cuitValido,
  type DatosDeDocumentoDeLegajo,
  type DatosDeLegajo,
  type DatosDeLicencia,
  type DatosDeVersionDelSgas,
  erroresDeAsignacion,
  erroresDeDocumentoDeLegajo,
  erroresDeLegajo,
  erroresDeLicencia,
  erroresDeVersionDelSgas,
  exigirSinFaltas,
  habilitacionAmbiental,
  normalizarCuit,
  situacionDelObjeto,
  sumarDias,
  versionVigenteEn,
  vigencia,
} from "./documentos.ts";

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

const sgas: DatosDeVersionDelSgas = {
  vigenteDesde: "2027-01-15",
  responsable: "Ing. Ana Pérez, responsable ambiental",
  normasDeReferencia: ["Ley 25.675", "IFC ND1"],
};

const licencia: DatosDeLicencia = {
  autoridad: "Secretaría de Ambiente de Tucumán",
  numero: "DIA-123/2027",
  alcance: { tipo: "obra", linea: "belgrano", ramal: "c3", objeto: "Renovación de vía km 2 a 5" },
  emitidaEl: "2027-01-01",
  venceEl: "2028-01-01",
  avisoDiasAntes: 30,
};

const legajo: DatosDeLegajo = {
  razonSocial: "Vía Norte SA",
  cuit: "30-71234567-1",
  tipo: "contratista",
  linea: "belgrano",
  ramal: "c3",
};

const documento: DatosDeDocumentoDeLegajo = {
  tipo: "seguro",
  descripcion: "Póliza de seguro ambiental 555",
  emitidoEl: "2027-01-01",
  venceEl: "2027-12-31",
  avisoDiasAntes: 15,
};

describe("vigencia de un documento", () => {
  it("REQ-AMB-005: vigente hasta el aviso, por vencer desde la anticipación y vencido después del último día", () => {
    const doc = { venceEl: "2027-03-31", avisoDiasAntes: 10 };
    expect(vigencia(doc, "2027-03-20")).toBe("vigente");
    expect(vigencia(doc, "2027-03-21")).toBe("por_vencer");
    // El día del vencimiento todavía rige.
    expect(vigencia(doc, "2027-03-31")).toBe("por_vencer");
    expect(vigencia(doc, "2027-04-01")).toBe("vencido");
  });

  it("REQ-AMB-005: la anticipación es configurable; sin configurar, 30 días", () => {
    expect(AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS).toBe(30);
    expect(vigencia({ venceEl: "2027-03-31" }, "2027-03-01")).toBe("por_vencer");
    expect(vigencia({ venceEl: "2027-03-31" }, "2027-02-28")).toBe("vigente");
    expect(vigencia({ venceEl: "2027-03-31", avisoDiasAntes: 0 }, "2027-03-30")).toBe("vigente");
  });

  it("suma días de calendario cruzando meses y años", () => {
    expect(sumarDias("2027-12-31", 1)).toBe("2028-01-01");
    expect(sumarDias("2028-03-01", -1)).toBe("2028-02-29");
  });
});

describe("versiones del SGAS", () => {
  it("REQ-AMB-004: una versión tiene fecha, responsable y normas de referencia", () => {
    expect(erroresDeVersionDelSgas(sgas, { ultimaVigenteDesde: null })).toEqual([]);
    expect(
      campos(
        erroresDeVersionDelSgas(
          { vigenteDesde: "2027-02-30", responsable: " ", normasDeReferencia: [] },
          { ultimaVigenteDesde: null },
        ),
      ),
    ).toEqual(["vigenteDesde", "responsable", "normasDeReferencia"]);
    expect(
      campos(
        erroresDeVersionDelSgas({ ...sgas, normasDeReferencia: ["Ley 25.675", " "] }, { ultimaVigenteDesde: null }),
      ),
    ).toEqual(["normasDeReferencia[1]"]);
    expect(
      campos(
        erroresDeVersionDelSgas({ ...sgas, normasDeReferencia: ["IFC ND1", "ifc nd1"] }, { ultimaVigenteDesde: null }),
      ),
    ).toEqual(["normasDeReferencia[1]"]);
  });

  it("REQ-AMB-004: una versión nueva no rige antes que la anterior", () => {
    expect(campos(erroresDeVersionDelSgas(sgas, { ultimaVigenteDesde: "2027-01-16" }))).toEqual(["vigenteDesde"]);
    expect(erroresDeVersionDelSgas(sgas, { ultimaVigenteDesde: "2027-01-15" })).toEqual([]);
  });

  it("REQ-AMB-004: en cada fecha rige la última versión vigente desde esa fecha o antes", () => {
    const versiones = [
      { numero: 1, vigenteDesde: "2027-01-01" },
      { numero: 2, vigenteDesde: "2027-06-01" },
      { numero: 3, vigenteDesde: "2027-06-01" },
    ];
    expect(versionVigenteEn(versiones, "2026-12-31")).toBeNull();
    expect(versionVigenteEn(versiones, "2027-05-31")?.numero).toBe(1);
    expect(versionVigenteEn(versiones, "2027-06-01")?.numero).toBe(3);
    expect(versionVigenteEn(versiones, "2030-01-01")?.numero).toBe(3);
  });
});

describe("licencias y permisos", () => {
  it("REQ-AMB-005: tiene autoridad, número, alcance, emisión y vencimiento", () => {
    expect(erroresDeLicencia(licencia)).toEqual([]);
    expect(
      campos(
        erroresDeLicencia({
          autoridad: "",
          numero: "",
          alcance: { tipo: "galaxia", linea: "Belgrano", ramal: null, objeto: "" },
          emitidaEl: "2027-13-01",
          venceEl: "nunca",
          avisoDiasAntes: -1,
        }),
      ),
    ).toEqual([
      "autoridad",
      "numero",
      "alcance.tipo",
      "alcance.linea",
      "alcance.ramal",
      "alcance.objeto",
      "emitidaEl",
      "venceEl",
      "avisoDiasAntes",
    ]);
  });

  it("REQ-AMB-005: el vencimiento es posterior a la emisión y el alcance de una línea no lleva ramal", () => {
    expect(campos(erroresDeLicencia({ ...licencia, venceEl: "2027-01-01" }))).toEqual(["venceEl"]);
    expect(
      campos(erroresDeLicencia({ ...licencia, alcance: { ...licencia.alcance, tipo: "linea", ramal: "c3" } })),
    ).toEqual(["alcance.ramal"]);
    expect(erroresDeLicencia({ ...licencia, alcance: { ...licencia.alcance, tipo: "linea", ramal: null } })).toEqual(
      [],
    );
    expect(campos(erroresDeLicencia({ ...licencia, alcance: { ...licencia.alcance, ramal: null } }))).toEqual([
      "alcance.ramal",
    ]);
    expect(campos(erroresDeLicencia({ ...licencia, alcance: { ...licencia.alcance, ramal: "C 3" } }))).toEqual([
      "alcance.ramal",
    ]);
  });

  it("REQ-AMB-005: una obra o actividad sin ninguna licencia vigente figura «sin permiso vigente»", () => {
    expect(situacionDelObjeto(["2027-01-31", "2027-06-30"], "2027-03-01")).toBe("con_permiso_vigente");
    expect(situacionDelObjeto(["2027-01-31", "2027-02-28"], "2027-03-01")).toBe("sin_permiso_vigente");
    expect(situacionDelObjeto([], "2027-03-01")).toBe("sin_permiso_vigente");
  });

  it("REQ-AMB-005: una renovación se reconoce por el objeto, sin distinguir mayúsculas ni espacios", () => {
    expect(claveDelObjeto("  RENOVACIÓN de   vía km 2 ")).toBe("renovación de vía km 2");
  });
});

describe("legajos ambientales de contratistas", () => {
  it("REQ-AMB-014: el legajo identifica al tercero con razón social, CUIT válido y tipo", () => {
    expect(erroresDeLegajo(legajo)).toEqual([]);
    expect(erroresDeLegajo({ ...legajo, linea: null, ramal: null })).toEqual([]);
    expect(
      campos(erroresDeLegajo({ razonSocial: "", cuit: "30-71234567-2", tipo: "amigo", linea: null, ramal: "c3" })),
    ).toEqual(["razonSocial", "cuit", "tipo", "ramal"]);
    expect(campos(erroresDeLegajo({ ...legajo, linea: "Belgrano", ramal: "C3" }))).toEqual(["linea", "ramal"]);
  });

  it("REQ-AMB-014: el CUIT se valida con su dígito verificador y se guarda sin guiones", () => {
    expect(cuitValido("30-71234567-1")).toBe(true);
    expect(cuitValido("20-12345678-6")).toBe(true);
    expect(cuitValido("20123456786")).toBe(true);
    expect(cuitValido("20-12345678-5")).toBe(false);
    expect(cuitValido("2012345678")).toBe(false);
    // Un resto de 1 no tiene dígito verificador válido.
    expect(cuitValido("20000000010")).toBe(false);
    expect(normalizarCuit(" 30-71234567-1 ")).toBe("30712345671");
  });

  it("REQ-AMB-014: cada permiso, seguro o plan de gestión ambiental tiene vencimiento", () => {
    expect(erroresDeDocumentoDeLegajo(documento)).toEqual([]);
    expect(erroresDeDocumentoDeLegajo({ ...documento, emitidoEl: null })).toEqual([]);
    expect(
      campos(
        erroresDeDocumentoDeLegajo({
          tipo: "receta",
          descripcion: "",
          emitidoEl: "ayer",
          venceEl: "",
          avisoDiasAntes: 1.5,
        }),
      ),
    ).toEqual(["tipo", "descripcion", "emitidoEl", "venceEl", "avisoDiasAntes"]);
    expect(campos(erroresDeDocumentoDeLegajo({ ...documento, emitidoEl: "2028-01-01" }))).toEqual(["venceEl"]);
  });

  it("REQ-AMB-014: con algún documento vencido o faltante el tercero no está habilitado ambientalmente", () => {
    const vigentes = [
      { tipo: "permiso", venceEl: "2027-12-31" },
      { tipo: "seguro", venceEl: "2027-12-31" },
      { tipo: "plan_de_gestion_ambiental", venceEl: "2027-12-31" },
    ];
    expect(habilitacionAmbiental(vigentes, "2027-03-01")).toEqual({ habilitado: true, faltantes: [], vencidos: [] });

    const conSeguroVencido = [...vigentes.slice(0, 1), { tipo: "seguro", venceEl: "2027-02-28" }, vigentes[2]];
    expect(habilitacionAmbiental(conSeguroVencido as typeof vigentes, "2027-03-01")).toEqual({
      habilitado: false,
      faltantes: [],
      vencidos: ["seguro"],
    });
    // Un seguro renovado tapa al vencido.
    expect(
      habilitacionAmbiental(
        [...conSeguroVencido, { tipo: "seguro", venceEl: "2028-02-28" }] as typeof vigentes,
        "2027-03-01",
      ).habilitado,
    ).toBe(true);
    expect(habilitacionAmbiental(vigentes.slice(0, 1), "2027-03-01")).toEqual({
      habilitado: false,
      faltantes: ["seguro", "plan_de_gestion_ambiental"],
      vencidos: [],
    });
  });
});

describe("asignaciones", () => {
  it("REQ-AMB-014: un tercero se asigna a una obra, actividad o inmueble, con su línea y ramal si los tiene", () => {
    const asignacion = { destino: "obra", objeto: "Puente km 3", linea: "belgrano", ramal: "c3" };
    expect(erroresDeAsignacion(asignacion)).toEqual([]);
    expect(erroresDeAsignacion({ ...asignacion, destino: "inmueble", linea: null, ramal: null })).toEqual([]);
    expect(campos(erroresDeAsignacion({ destino: "fiesta", objeto: " ", linea: "B", ramal: "c3" }))).toEqual([
      "destino",
      "objeto",
      "linea",
    ]);
    expect(campos(erroresDeAsignacion({ ...asignacion, linea: null }))).toEqual(["ramal"]);
  });
});

describe("faltas", () => {
  it("lanza un 422 con todas las faltas juntas y no hace nada sin faltas", () => {
    expect(exigirSinFaltas([], "x", "y")).toBeUndefined();
    expect(() => exigirSinFaltas([{ campo: "a", mensaje: "b" }], "licencia-invalida", "No")).toThrow(
      expect.objectContaining({ codigo: "licencia-invalida", estado: 422, errores: [{ campo: "a", mensaje: "b" }] }),
    );
  });
});
