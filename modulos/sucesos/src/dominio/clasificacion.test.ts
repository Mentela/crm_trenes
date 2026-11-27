import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { CATEGORIAS, GRAVEDADES, nombreDeTipologia, SIN_VICTIMAS, TIPOS_DE_ACCIDENTE } from "./catalogos.ts";
import { type EntradaDeClasificacion, gravedadSugerida, validarClasificacion } from "./clasificacion.ts";

const accidente = (cambios: Partial<EntradaDeClasificacion> = {}): EntradaDeClasificacion => ({
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  victimas: SIN_VICTIMAS,
  ...cambios,
});

const incidente = (cambios: Partial<EntradaDeClasificacion> = {}): EntradaDeClasificacion => ({
  clase: "incidente",
  categoria: "incidencia",
  subtipo: "transposicion_senal",
  gravedad: "incidente",
  victimas: SIN_VICTIMAS,
  ...cambios,
});

function errorDe(fn: () => unknown): ErrorDeDominio {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("clasificación del suceso", () => {
  it("REQ-SUC-002: los siete tipos cerrados de accidente del técnico 2.1.1.1, más la incidencia operacional", () => {
    expect(TIPOS_DE_ACCIDENTE).toEqual([
      "colision",
      "semicolision",
      "descarrilamiento",
      "suicida",
      "incendio_derrame",
      "danos_humanos",
      "otros",
    ]);
    expect(CATEGORIAS.filter((c) => c.clase === "accidente").map((c) => c.id)).toEqual([...TIPOS_DE_ACCIDENTE]);
    expect(CATEGORIAS.filter((c) => c.clase === "incidente").map((c) => c.id)).toEqual(["incidencia"]);
    for (const c of CATEGORIAS) expect(c.norma).toMatch(/Técnico 2\.1\.1\.(1|9)/);
  });

  it("REQ-SUC-002: la gravedad usa la escala de SO-001 III.1.3 y III.2", () => {
    expect(GRAVEDADES.map((g) => [g.id, g.clase, g.norma])).toEqual([
      ["accidente_grave", "accidente", "SO-001 III.1.3"],
      ["accidente_leve", "accidente", "SO-001 III.1.3"],
      ["incidente_grave", "incidente", "SO-001 III.2"],
      ["incidente", "incidente", "SO-001 III.2"],
    ]);
  });

  it("REQ-SUC-002: un accidente con uno de los siete tipos entra al registro de accidentes", () => {
    const c = validarClasificacion(accidente());
    expect(c).toEqual({
      clase: "accidente",
      categoria: "descarrilamiento",
      subtipo: "falla_tecnica",
      gravedad: "accidente_leve",
      registro: "accidentes",
      noConformidad: null,
      conTerceros: false,
      victimas: SIN_VICTIMAS,
    });
  });

  it("REQ-SUC-002: un accidente sin uno de los siete tipos se rechaza", () => {
    for (const categoria of [null, undefined, "", "incidencia", "choque_raro"]) {
      const error = errorDe(() => validarClasificacion(accidente({ categoria, subtipo: null })));
      expect(error.codigo).toBe("clasificacion-invalida");
      expect(error.estado).toBe(422);
      expect(error.errores).toContainEqual({
        campo: "categoria",
        mensaje: expect.stringContaining("uno de los siete tipos"),
      });
    }
  });

  it("REQ-SUC-002: el subtipo tiene que ser del tipo elegido", () => {
    const error = errorDe(() => validarClasificacion(accidente({ subtipo: "arrollamiento" })));
    expect(error.errores).toContainEqual({ campo: "subtipo", mensaje: expect.stringContaining("Descarrilamientos") });
    expect(validarClasificacion(accidente({ subtipo: null })).subtipo).toBeNull();
    expect(validarClasificacion(accidente({ categoria: "danos_humanos", subtipo: undefined })).subtipo).toBeNull();
  });

  it("REQ-SUC-002: una incidencia operacional entra al registro de incidencias y no tiene consecuencias personales", () => {
    expect(validarClasificacion(incidente()).registro).toBe("incidencias");
    // Sin categoría, un incidente es una incidencia operacional.
    expect(validarClasificacion(incidente({ categoria: null })).categoria).toBe("incidencia");
    const error = errorDe(() => validarClasificacion(incidente({ victimas: { ...SIN_VICTIMAS, heridosLeves: 1 } })));
    expect(error.errores).toContainEqual({ campo: "victimas", mensaje: expect.stringContaining("accidente") });
    const tipo = errorDe(() => validarClasificacion(incidente({ categoria: "colision" })));
    expect(tipo.errores).toContainEqual({ campo: "categoria", mensaje: expect.stringContaining("incidencia") });
  });

  it("REQ-SUC-002: la gravedad tiene que ser de la escala y de la clase del suceso", () => {
    expect(errorDe(() => validarClasificacion(accidente({ gravedad: "incidente" }))).errores).toContainEqual({
      campo: "gravedad",
      mensaje: expect.stringContaining("accidente"),
    });
    expect(errorDe(() => validarClasificacion(incidente({ gravedad: "accidente_grave" }))).errores).toContainEqual({
      campo: "gravedad",
      mensaje: expect.stringContaining("incidente"),
    });
    expect(errorDe(() => validarClasificacion(accidente({ gravedad: "catastrofico" }))).errores).toContainEqual({
      campo: "gravedad",
      mensaje: expect.stringContaining("escala"),
    });
  });

  it("REQ-SUC-002: un accidente con una víctima fatal es grave (SO-001 III.1.3)", () => {
    const victimas = { ...SIN_VICTIMAS, fatales: 1 };
    expect(errorDe(() => validarClasificacion(accidente({ victimas }))).errores).toContainEqual({
      campo: "gravedad",
      mensaje: expect.stringContaining("víctimas fatales"),
    });
    expect(validarClasificacion(accidente({ victimas, gravedad: "accidente_grave" })).gravedad).toBe("accidente_grave");
  });

  it("REQ-SUC-002: las víctimas son enteros no negativos", () => {
    const error = errorDe(() => validarClasificacion(accidente({ victimas: { ...SIN_VICTIMAS, heridosGraves: -1 } })));
    expect(error.errores).toContainEqual({ campo: "victimas.heridosGraves", mensaje: expect.any(String) });
    const fraccion = errorDe(() => validarClasificacion(accidente({ victimas: { ...SIN_VICTIMAS, fatales: 0.5 } })));
    expect(fraccion.errores).toContainEqual({ campo: "victimas.fatales", mensaje: expect.any(String) });
  });

  it("REQ-SUC-002: una no conformidad o deficiencia de seguridad no entra al registro de incidencias y va al SGSO", () => {
    for (const noConformidad of ["no_conformidad", "deficiencia_seguridad"] as const) {
      const c = validarClasificacion(incidente({ noConformidad, gravedad: "incidente_grave" }));
      expect(c.registro).toBe("sgso");
      expect(c.noConformidad).toBe(noConformidad);
    }
    // Un accidente tuvo consecuencias: no es un riesgo latente.
    const error = errorDe(() => validarClasificacion(accidente({ noConformidad: "no_conformidad" })));
    expect(error.errores).toContainEqual({ campo: "noConformidad", mensaje: expect.stringContaining("accidente") });
    const raro = errorDe(() => validarClasificacion(incidente({ noConformidad: "otra" as never })));
    expect(raro.errores).toContainEqual({ campo: "noConformidad", mensaje: expect.any(String) });
  });

  it("REQ-SUC-002: la clase es accidente o incidente", () => {
    const error = errorDe(() => validarClasificacion(accidente({ clase: "evento" as never })));
    expect(error.errores).toContainEqual({ campo: "clase", mensaje: expect.any(String) });
  });

  it("REQ-SUC-002: con terceros si lo dice el subtipo o el registro", () => {
    expect(validarClasificacion(accidente({ categoria: "colision", subtipo: "paso_nivel" })).conTerceros).toBe(true);
    expect(validarClasificacion(accidente({ conTerceros: true })).conTerceros).toBe(true);
    expect(validarClasificacion(accidente()).conTerceros).toBe(false);
  });

  it("REQ-SUC-002: la gravedad sugerida sigue la escala", () => {
    expect(gravedadSugerida("accidente", { ...SIN_VICTIMAS, fatales: 2 })).toBe("accidente_grave");
    expect(gravedadSugerida("accidente", { ...SIN_VICTIMAS, heridosLeves: 1 })).toBe("accidente_leve");
    expect(gravedadSugerida("incidente", SIN_VICTIMAS)).toBe("incidente");
  });

  it("REQ-SUC-002: el nombre de la tipología junta tipo y subtipo", () => {
    expect(nombreDeTipologia("colision", "paso_nivel")).toBe("Colisiones y choques · Con vehículo en paso a nivel");
    expect(nombreDeTipologia("danos_humanos", null)).toBe("Daños humanos");
    expect(nombreDeTipologia("desconocida", null)).toBe("desconocida");
  });
});
