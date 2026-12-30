import { type CargoOcupado, type Rol, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  CARGO_DEL_FIRMANTE,
  DOCUMENTOS_DEL_EXPEDIENTE,
  DOCUMENTOS_RESERVADOS,
  type DocumentoDelExpediente,
  esReservado,
  faltantesDelExpediente,
  requisitosDelExpediente,
  type SucesoParaExpediente,
  type TipoDeDocumento,
  validarCambioDelExpediente,
  validarEmpresaQueFirma,
  validarExpediente,
  validarFirmante,
  validarQuienFirma,
  validarQuienPresenta,
} from "./expediente.ts";

const suceso = (cambios: Partial<SucesoParaExpediente> = {}): SucesoParaExpediente => ({
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  conTerceros: false,
  conOperador: false,
  conDanos: false,
  pasoANivel: null,
  ...cambios,
});

const incidente = (cambios: Partial<SucesoParaExpediente> = {}) =>
  suceso({ clase: "incidente", categoria: "incidencia", subtipo: "transposicion_senal", ...cambios });

/** Un documento completo: con todas sus firmas y todo su contenido obligatorio. */
function completo(tipo: TipoDeDocumento, id: string = tipo): DocumentoDelExpediente {
  const def = DOCUMENTOS_DEL_EXPEDIENTE[tipo];
  return {
    id,
    tipo,
    firmas: [...def.firmas],
    contenido: Object.fromEntries(def.campos.map((c) => [c.clave, `${c.etiqueta} cargado`])),
  };
}

const tipos = (s: SucesoParaExpediente, momento?: "presentacion" | "cierre") =>
  requisitosDelExpediente(s, momento).map((r) => r.tipo);

function errorDe(fn: () => unknown): ErrorDeDominio {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("documentos que exige el expediente según el tipo de suceso", () => {
  it("REQ-SUC-008: un descarrilamiento exige el informe sectorial /02 con las cuatro firmas y la planilla /04", () => {
    expect(tipos(suceso())).toEqual(["informe_descarrilamiento", "planilla_recursos"]);
    const sectorial = DOCUMENTOS_DEL_EXPEDIENTE.informe_descarrilamiento;
    expect(sectorial.formulario).toBe("SO-PE-001/02");
    // SO-PE-001 V.1.6 a V.1.10: firman los jefes de Vía y Obras, Transporte, Mecánica y UP.
    expect(sectorial.firmas).toEqual(["jefe_via_y_obras", "jefe_transporte", "jefe_mecanica", "jefe_up"]);
    expect(DOCUMENTOS_DEL_EXPEDIENTE.planilla_recursos.formulario).toBe("SO-PE-001/04");
  });

  it("REQ-SUC-008: un accidente con terceros exige el informe /03 y la /04 solo si hubo daños", () => {
    const colision = suceso({ categoria: "colision", subtipo: "zona_via", conTerceros: true });
    expect(tipos(colision)).toEqual(["informe_tercero", "denuncia"]);
    expect(tipos({ ...colision, conDanos: true })).toEqual(["informe_tercero", "planilla_recursos", "denuncia"]);
    expect(DOCUMENTOS_DEL_EXPEDIENTE.informe_tercero.formulario).toBe("SO-PE-001/03");
  });

  it("REQ-SUC-008: un corte de vía exige el informe /03 y la /04 si hubo daños", () => {
    const corte = suceso({ categoria: "otros", subtipo: "corte_via" });
    expect(tipos(corte)).toEqual(["informe_tercero"]);
    expect(tipos({ ...corte, conDanos: true })).toEqual(["informe_tercero", "planilla_recursos"]);
  });

  it("REQ-SUC-008: un incidente exige el informe /05 y nada de los accidentes", () => {
    expect(tipos(incidente({ conDanos: true }))).toEqual(["informe_incidente"]);
    expect(DOCUMENTOS_DEL_EXPEDIENTE.informe_incidente.formulario).toBe("SO-PE-001/05");
  });

  it("REQ-SUC-008: cada documento cita la norma de la que sale", () => {
    for (const def of Object.values(DOCUMENTOS_DEL_EXPEDIENTE)) expect(def.norma).toMatch(/SO-PE-001|SO-001|Técnico/);
  });

  it("REQ-SUC-008: el expediente completo de un descarrilamiento se puede presentar", () => {
    const docs = [completo("informe_descarrilamiento"), completo("planilla_recursos")];
    expect(faltantesDelExpediente(suceso(), docs)).toEqual([]);
    expect(() => validarExpediente(suceso(), docs)).not.toThrow();
  });

  it("REQ-SUC-008: sin un documento exigido, la completitud lo lista y el expediente no se presenta", () => {
    const docs = [completo("informe_descarrilamiento")];
    const faltantes = faltantesDelExpediente(suceso(), docs);
    expect(faltantes).toEqual([
      expect.objectContaining({
        tipo: "planilla_recursos",
        motivo: "falta",
        documentoId: null,
        firmas: [],
        campos: [],
      }),
    ]);
    const error = errorDe(() => validarExpediente(suceso(), docs));
    expect(error.codigo).toBe("expediente-incompleto");
    expect(error.estado).toBe(422);
    expect(error.errores).toEqual([{ campo: "planilla_recursos", mensaje: expect.stringContaining("SO-PE-001/04") }]);
  });

  it("REQ-SUC-008: al informe sectorial le falta una de las cuatro firmas y el expediente no se presenta", () => {
    const sectorial = { ...completo("informe_descarrilamiento", "doc-02"), firmas: ["jefe_via_y_obras", "jefe_up"] };
    const faltantes = faltantesDelExpediente(suceso(), [
      sectorial,
      completo("planilla_recursos"),
    ] as DocumentoDelExpediente[]);
    expect(faltantes).toEqual([
      expect.objectContaining({
        tipo: "informe_descarrilamiento",
        motivo: "incompleto",
        documentoId: "doc-02",
        firmas: ["jefe_transporte", "jefe_mecanica"],
      }),
    ]);
    expect(faltantes[0]?.detalle).toMatch(/Jefe de Transporte.*Jefe de Mecánica/);
  });

  it("REQ-SUC-008: entre dos borradores del mismo tipo vale el que está completo", () => {
    const borrador = { ...completo("informe_incidente", "borrador"), firmas: [] };
    expect(faltantesDelExpediente(incidente(), [borrador, completo("informe_incidente", "firmado")])).toEqual([]);
  });

  it("REQ-SUC-008: un incidente sin el informe /05 firmado no se presenta", () => {
    const sinFirma = { ...completo("informe_incidente", "doc-05"), firmas: [] };
    expect(faltantesDelExpediente(incidente(), [sinFirma])).toEqual([
      expect.objectContaining({ tipo: "informe_incidente", motivo: "incompleto", firmas: ["referente_so"] }),
    ]);
  });

  it("REQ-SUC-008: un documento firmado por alguien que no corresponde no cuenta como firma", () => {
    const planilla = { ...completo("planilla_recursos"), firmas: ["operador" as const] };
    expect(faltantesDelExpediente(suceso(), [completo("informe_descarrilamiento"), planilla])).toEqual([
      expect.objectContaining({ tipo: "planilla_recursos", firmas: ["jefe_up"] }),
    ]);
  });
});

describe("acta conjunta e informe conjunto final con el operador", () => {
  const conOperador = suceso({ conOperador: true });

  it("REQ-SUC-012, REQ-SUC-028: el vínculo con un convenio de pasajeros exige lo mismo que un operador, y el faltante dice por qué", () => {
    const vinculado = suceso({ conConvenio: true });
    for (const momento of ["presentacion", "cierre"] as const) {
      expect(tipos(vinculado, momento)).toEqual(tipos(conOperador, momento));
    }
    expect(tipos(vinculado, "cierre")).toContain("informe_conjunto_final");
    const conjunto = faltantesDelExpediente(vinculado, [], "cierre").find((f) => f.tipo === "informe_conjunto_final");
    expect(conjunto?.detalle).toMatch(/vinculado a un convenio de pasajeros$/);
  });
  const base = [completo("informe_descarrilamiento"), completo("planilla_recursos")];

  it("REQ-SUC-011: con un tren de un operador el expediente exige el acta conjunta con hecho, mecánica y causas", () => {
    expect(tipos(conOperador)).toContain("acta_conjunta");
    const acta = DOCUMENTOS_DEL_EXPEDIENTE.acta_conjunta;
    expect(acta.campos.map((c) => c.clave)).toEqual(["hecho", "mecanica", "causas"]);
    expect(acta.firmas).toEqual(["concesionario", "operador"]);
    expect(tipos(suceso())).not.toContain("acta_conjunta");
    expect(tipos(incidente({ conOperador: true }))).toContain("acta_conjunta");
  });

  it("REQ-SUC-011: con una sola firma el acta queda pendiente y el expediente no se presenta", () => {
    const acta = { ...completo("acta_conjunta", "acta"), firmas: ["concesionario" as const] };
    const faltantes = faltantesDelExpediente(conOperador, [...base, acta]);
    expect(faltantes).toEqual([
      expect.objectContaining({
        tipo: "acta_conjunta",
        motivo: "incompleto",
        documentoId: "acta",
        firmas: ["operador"],
      }),
    ]);
    expect(errorDe(() => validarExpediente(conOperador, [...base, acta])).codigo).toBe("expediente-incompleto");
    expect(faltantesDelExpediente(conOperador, [...base, completo("acta_conjunta")])).toEqual([]);
  });

  it("REQ-SUC-011: un acta sin la mecánica del hecho queda pendiente", () => {
    const acta = completo("acta_conjunta");
    const sinMecanica = { ...acta, contenido: { ...acta.contenido, mecanica: "  " } };
    expect(faltantesDelExpediente(conOperador, [...base, sinMecanica])).toEqual([
      expect.objectContaining({ tipo: "acta_conjunta", motivo: "incompleto", campos: ["mecanica"], firmas: [] }),
    ]);
  });

  it("REQ-SUC-012: para cerrar, un suceso con operador exige el informe conjunto final firmado por las dos partes", () => {
    expect(tipos(conOperador)).not.toContain("informe_conjunto_final");
    expect(tipos(conOperador, "cierre")).toContain("informe_conjunto_final");
    const informe = DOCUMENTOS_DEL_EXPEDIENTE.informe_conjunto_final;
    expect(informe.campos.map((c) => c.clave)).toEqual(["causas", "responsables", "medidas"]);
    expect(informe.firmas).toEqual(["concesionario", "operador"]);

    const presentado = [...base, completo("acta_conjunta")];
    const soloConcesionario = { ...completo("informe_conjunto_final", "final"), firmas: ["concesionario" as const] };
    expect(faltantesDelExpediente(conOperador, [...presentado, soloConcesionario], "cierre")).toEqual([
      expect.objectContaining({ tipo: "informe_conjunto_final", firmas: ["operador"] }),
    ]);
    expect(errorDe(() => validarExpediente(conOperador, presentado, "cierre")).codigo).toBe("expediente-incompleto");
    expect(faltantesDelExpediente(conOperador, [...presentado, completo("informe_conjunto_final")], "cierre")).toEqual(
      [],
    );
  });

  it("REQ-SUC-012: el cierre también exige todo lo de la presentación", () => {
    expect(
      faltantesDelExpediente(conOperador, [completo("informe_conjunto_final")], "cierre").map((f) => f.tipo),
    ).toEqual(["informe_descarrilamiento", "planilla_recursos", "acta_conjunta"]);
  });
});

describe("denuncia, paso a nivel y cruce irregular", () => {
  const conTerceros = suceso({ categoria: "colision", subtipo: "zona_via", conTerceros: true });
  const informe = completo("informe_tercero");

  it("REQ-SUC-024: un suceso con terceros no se presenta sin la denuncia o exposición civil con comisaría, fecha y número", () => {
    const denuncia = DOCUMENTOS_DEL_EXPEDIENTE.denuncia;
    expect(denuncia.campos.map((c) => c.clave)).toEqual(["comisaria", "fecha", "numero"]);
    expect(faltantesDelExpediente(conTerceros, [informe])).toEqual([
      expect.objectContaining({ tipo: "denuncia", motivo: "falta" }),
    ]);
    const sinNumero = {
      ...completo("denuncia", "den"),
      contenido: { comisaria: "Comisaría 3.ª", fecha: "2026-11-02" },
    };
    expect(faltantesDelExpediente(conTerceros, [informe, sinNumero])).toEqual([
      expect.objectContaining({ tipo: "denuncia", motivo: "incompleto", campos: ["numero"] }),
    ]);
    expect(faltantesDelExpediente(conTerceros, [informe, completo("denuncia")])).toEqual([]);
  });

  it("REQ-SUC-024: un incidente con terceros también exige la denuncia", () => {
    expect(tipos(incidente({ subtipo: "obstruccion_terceros", conTerceros: true }))).toEqual([
      "informe_incidente",
      "denuncia",
    ]);
  });

  it("REQ-SUC-032: un accidente en un paso a nivel no se presenta sin el relevamiento adjunto", () => {
    const enPaso = suceso({ categoria: "colision", subtipo: "paso_nivel", conTerceros: true, pasoANivel: "regular" });
    expect(tipos(enPaso)).toEqual(["informe_tercero", "denuncia", "relevamiento"]);
    const docs = [completo("informe_tercero"), completo("denuncia")];
    expect(faltantesDelExpediente(enPaso, docs)).toEqual([expect.objectContaining({ tipo: "relevamiento" })]);
    expect(faltantesDelExpediente(enPaso, [...docs, completo("relevamiento")])).toEqual([]);
    // La constancia de escribano es solo para el cruce irregular.
    expect(tipos(enPaso, "cierre")).not.toContain("constancia_escribano");
  });

  it("REQ-SUC-032: el subtipo en paso a nivel exige el relevamiento aunque no se haya cargado el paso", () => {
    expect(tipos(suceso({ categoria: "suicida", subtipo: "paso_nivel", conTerceros: true }))).toContain("relevamiento");
  });

  it("REQ-SUC-032: en un cruce irregular exige el relevamiento y, para cerrar, la constancia de escribano", () => {
    const enCruce = suceso({
      categoria: "colision",
      subtipo: "paso_nivel",
      conTerceros: true,
      pasoANivel: "cruce_irregular",
    });
    expect(tipos(enCruce)).toContain("relevamiento");
    expect(tipos(enCruce)).not.toContain("constancia_escribano");
    expect(tipos(enCruce, "cierre")).toContain("constancia_escribano");
    expect(DOCUMENTOS_DEL_EXPEDIENTE.constancia_escribano.norma).toMatch(/SO-PE-001 V\.3\.3\.4/);

    const presentado = [completo("informe_tercero"), completo("denuncia"), completo("relevamiento")];
    expect(faltantesDelExpediente(enCruce, presentado)).toEqual([]);
    expect(faltantesDelExpediente(enCruce, presentado, "cierre")).toEqual([
      expect.objectContaining({ tipo: "constancia_escribano", motivo: "falta" }),
    ]);
    expect(errorDe(() => validarExpediente(enCruce, presentado, "cierre")).errores).toEqual([
      { campo: "constancia_escribano", mensaje: expect.stringContaining("escribano") },
    ]);
    expect(faltantesDelExpediente(enCruce, [...presentado, completo("constancia_escribano")], "cierre")).toEqual([]);
  });

  it("REQ-SUC-032: un incidente en un cruce no autorizado no pide el relevamiento posterior al accidente", () => {
    expect(
      tipos(incidente({ subtipo: "cruce_no_autorizado", conTerceros: true, pasoANivel: "cruce_irregular" })),
    ).toEqual(["informe_incidente", "denuncia"]);
  });
});

describe("documentos reservados y firmas", () => {
  it("el informe /03 (testigos y víctimas) y la denuncia son reservados; los demás no", () => {
    expect([...DOCUMENTOS_RESERVADOS].sort()).toEqual(["denuncia", "informe_tercero"]);
    expect(esReservado("informe_tercero")).toBe(true);
    expect(esReservado("denuncia")).toBe(true);
    for (const tipo of Object.keys(DOCUMENTOS_DEL_EXPEDIENTE) as TipoDeDocumento[]) {
      if (!DOCUMENTOS_RESERVADOS.includes(tipo)) expect(esReservado(tipo)).toBe(false);
    }
  });

  it("REQ-SUC-011: el acta conjunta la firman el concesionario y el operador, y nadie más", () => {
    expect(() => validarFirmante("acta_conjunta", "concesionario")).not.toThrow();
    expect(() => validarFirmante("acta_conjunta", "operador")).not.toThrow();
    const error = errorDe(() => validarFirmante("acta_conjunta", "jefe_up"));
    expect(error.estado).toBe(422);
    expect(error.errores).toEqual([{ campo: "firmante", mensaje: expect.stringContaining("Acta conjunta") }]);
    expect(() => validarFirmante("denuncia", "jefe_up")).toThrow(ErrorDeDominio);
  });

  describe("quién firma", () => {
    const partes = { empresaDelSuceso: "emp-conc", empresaOperadora: "emp-op" };
    const enBelgranoC3 = { ...partes, linea: "belgrano", ramal: "c3" };
    const usuario = (empresa: string, roles: Rol[], ...cargos: CargoOcupado[]): Usuario => ({
      id: `u-${empresa}-${roles.join("-")}`,
      nombre: empresa,
      empresa,
      roles,
      alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
      cargos,
    });
    // Cada uno ocupa en toda la concesión todos los cargos que podría firmar su empresa: así lo que se prueba acá es
    // la empresa y el rol de base (T1-24). El cargo se prueba aparte (ADR 0013, T1-91).
    const todosLosCargos = Object.values(CARGO_DEL_FIRMANTE).map((cargo) => ({ cargo }));
    const concesionario = usuario("emp-conc", ["concesionario"], ...todosLosCargos);
    const operador = usuario("emp-op", ["operador"], ...todosLosCargos);

    it("REQ-SUC-011: el cargo «operador» solo lo firma un usuario con rol operador de la empresa operadora del expediente", () => {
      expect(() => validarQuienFirma("operador", operador, enBelgranoC3)).not.toThrow();
      expect(errorDe(() => validarQuienFirma("operador", concesionario, enBelgranoC3)).estado).toBe(403);
      expect(
        errorDe(() =>
          validarQuienFirma("operador", usuario("emp-otro-op", ["operador"], ...todosLosCargos), enBelgranoC3),
        ).estado,
      ).toBe(403);
      // Sin la empresa operadora registrada en el expediente, nadie firma por el operador.
      const sinOperadora = errorDe(() =>
        validarQuienFirma("operador", operador, { ...enBelgranoC3, empresaOperadora: null }),
      );
      expect(sinOperadora.estado).toBe(422);
    });

    it("REQ-SUC-011: los cargos del concesionario solo los firma un usuario con rol concesionario de la empresa del suceso", () => {
      for (const cargo of ["concesionario", "jefe_via_y_obras", "jefe_up", "referente_so"] as const) {
        expect(() => validarQuienFirma(cargo, concesionario, enBelgranoC3)).not.toThrow();
        expect(errorDe(() => validarQuienFirma(cargo, operador, enBelgranoC3)).estado).toBe(403);
        expect(
          errorDe(() =>
            validarQuienFirma(cargo, usuario("emp-conc", ["subcontratista"], ...todosLosCargos), enBelgranoC3),
          ).estado,
        ).toBe(403);
        expect(
          errorDe(() =>
            validarQuienFirma(cargo, usuario("emp-otra", ["concesionario"], ...todosLosCargos), enBelgranoC3),
          ).estado,
        ).toBe(403);
      }
    });

    it("REQ-SUC-008: cada cargo lo firma quien lo ocupa en la línea y el ramal del suceso (ADR 0013)", () => {
      const jefeDeVia = usuario("emp-conc", ["concesionario"], { cargo: "jefe_via_y_obras", linea: "belgrano" });
      expect(validarQuienFirma("jefe_via_y_obras", jefeDeVia, enBelgranoC3)).toEqual({
        cargo: "jefe_via_y_obras",
        linea: "belgrano",
      });
      // Un cargo que no ocupa, aunque sea del concesionario dueño del suceso.
      const otroCargo = errorDe(() => validarQuienFirma("jefe_transporte", jefeDeVia, enBelgranoC3));
      expect(otroCargo.estado).toBe(403);
      expect(otroCargo.message).toContain("Jefe de Transporte");
      // El mismo cargo en otra línea.
      expect(
        errorDe(() => validarQuienFirma("jefe_via_y_obras", jefeDeVia, { ...partes, linea: "urquiza", ramal: "u1" }))
          .estado,
      ).toBe(403);
      // Un cargo de otro ramal de la misma línea.
      const jefeUpC14 = usuario("emp-conc", ["concesionario"], { cargo: "jefe_up", linea: "belgrano", ramal: "c14" });
      expect(errorDe(() => validarQuienFirma("jefe_up", jefeUpC14, enBelgranoC3)).estado).toBe(403);
      // Sin ningún cargo, el rol de base y la empresa ya no alcanzan.
      expect(
        errorDe(() => validarQuienFirma("referente_so", usuario("emp-conc", ["concesionario"]), enBelgranoC3)).estado,
      ).toBe(403);
    });

    it("REQ-SUC-008: con varios cargos que sirven, la firma guarda el más específico para la ubicación del suceso", () => {
      const jefeUp = usuario(
        "emp-conc",
        ["concesionario"],
        { cargo: "jefe_up" },
        { cargo: "jefe_up", linea: "belgrano", ramal: "c3" },
      );
      expect(validarQuienFirma("jefe_up", jefeUp, enBelgranoC3)).toEqual({
        cargo: "jefe_up",
        linea: "belgrano",
        ramal: "c3",
      });
    });

    it("REQ-SUC-011: el acta conjunta exige el cargo de responsable de cada empresa, no otro cargo de la misma", () => {
      const responsableConcesionario = usuario("emp-conc", ["concesionario"], { cargo: "responsable_concesionario" });
      const responsableOperador = usuario("emp-op", ["operador"], { cargo: "responsable_operador" });
      expect(validarQuienFirma("concesionario", responsableConcesionario, enBelgranoC3)).toEqual({
        cargo: "responsable_concesionario",
      });
      expect(validarQuienFirma("operador", responsableOperador, enBelgranoC3)).toEqual({
        cargo: "responsable_operador",
      });
      // El Referente de SO del concesionario no es su responsable; un usuario del operador sin el cargo tampoco.
      const referente = usuario("emp-conc", ["concesionario"], { cargo: "referente_so" });
      expect(errorDe(() => validarQuienFirma("concesionario", referente, enBelgranoC3)).estado).toBe(403);
      expect(errorDe(() => validarQuienFirma("operador", usuario("emp-op", ["operador"]), enBelgranoC3)).estado).toBe(
        403,
      );
      // El cargo de responsable del operador no lo firma quien lo ocupa en otra empresa operadora.
      const deOtraOperadora = usuario("emp-otro-op", ["operador"], { cargo: "responsable_operador" });
      expect(errorDe(() => validarQuienFirma("operador", deOtraOperadora, enBelgranoC3)).estado).toBe(403);
    });

    it("cada firmante del expediente corresponde a un cargo del catálogo de la identidad", () => {
      expect(CARGO_DEL_FIRMANTE).toEqual({
        jefe_via_y_obras: "jefe_via_y_obras",
        jefe_transporte: "jefe_transporte",
        jefe_mecanica: "jefe_mecanica",
        jefe_up: "jefe_up",
        referente_so: "referente_so",
        concesionario: "responsable_concesionario",
        operador: "responsable_operador",
      });
    });

    it("las firmas fuera del expediente (planilla de costos, informe de investigación) siguen exigiendo empresa y rol", () => {
      expect(() =>
        validarEmpresaQueFirma("concesionario", usuario("emp-conc", ["concesionario"]), partes),
      ).not.toThrow();
      expect(errorDe(() => validarEmpresaQueFirma("concesionario", operador, partes)).estado).toBe(403);
    });
  });

  describe("quién presenta", () => {
    it("REQ-SUC-008: el expediente lo presenta solo un usuario con rol concesionario de la empresa del suceso", () => {
      expect(() => validarQuienPresenta({ empresa: "emp-conc", roles: ["concesionario"] }, "emp-conc")).not.toThrow();
      for (const quien of [
        { empresa: "emp-conc", roles: ["subcontratista"] },
        { empresa: "emp-conc", roles: ["operador"] },
        { empresa: "emp-otra", roles: ["concesionario"] },
        { empresa: "emp-conc", roles: [] },
      ]) {
        const error = errorDe(() => validarQuienPresenta(quien, "emp-conc"));
        expect(error.estado, JSON.stringify(quien)).toBe(403);
      }
    });
  });
});

describe("cambios de los datos que deciden qué se exige", () => {
  const conActa = incidente({ conOperador: true });
  const operadora = (empresaOperadora: string | null, s = conActa) => ({ suceso: s, empresaOperadora });

  it("REQ-SUC-011: con la empresa operadora registrada no se quita el operador ni se borra la empresa", () => {
    for (const despues of [operadora("emp-op", incidente()), operadora(null, incidente()), operadora(null)]) {
      const error = errorDe(() => validarCambioDelExpediente(operadora("emp-op"), despues, []));
      expect(error.estado).toBe(409);
    }
    // Se puede cambiar por otra empresa (antes de que firme: lo controla el caso de uso), y sin empresa se quita.
    expect(() => validarCambioDelExpediente(operadora("emp-op"), operadora("emp-otra"), [])).not.toThrow();
    expect(() => validarCambioDelExpediente(operadora(null), operadora(null, incidente()), [])).not.toThrow();
  });

  it("REQ-SUC-011: sin operador no hay empresa operadora", () => {
    const error = errorDe(() =>
      validarCambioDelExpediente(operadora(null, incidente()), operadora("emp-op", incidente()), []),
    );
    expect(error.estado).toBe(422);
    expect(error.errores).toEqual([{ campo: "empresaOperadora", mensaje: expect.any(String) }]);
  });

  it("REQ-SUC-011: sin empresa registrada, el operador no se quita si ya hay un acta conjunta cargada", () => {
    const error = errorDe(() =>
      validarCambioDelExpediente(operadora(null), operadora(null, incidente()), ["informe_incidente", "acta_conjunta"]),
    );
    expect(error.estado).toBe(409);
    expect(error.errores?.map((e) => e.campo)).toEqual(["acta_conjunta"]);
  });

  it("REQ-SUC-008: un dato que deja de exigir un documento ya cargado no se cambia; si no está cargado, sí", () => {
    const conDanos = suceso({ categoria: "colision", subtipo: "zona_via", conTerceros: true, conDanos: true });
    const sinDanos = { ...conDanos, conDanos: false };
    const error = errorDe(() =>
      validarCambioDelExpediente(operadora(null, conDanos), operadora(null, sinDanos), ["planilla_recursos"]),
    );
    expect(error.estado).toBe(409);
    expect(error.errores?.map((e) => e.campo)).toEqual(["planilla_recursos"]);
    expect(() => validarCambioDelExpediente(operadora(null, conDanos), operadora(null, sinDanos), [])).not.toThrow();
  });
});
