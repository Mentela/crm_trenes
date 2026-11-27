import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { SIN_VICTIMAS } from "./catalogos.ts";
import {
  AMBITOS,
  abreSeguimientoDelConductor,
  type ContextoDeDerivacion,
  DESTINOS,
  derivaciones,
  esArrollamiento,
  validarTrenDePasajeros,
} from "./derivacion.ts";

const contexto = (cambios: Partial<ContextoDeDerivacion> = {}): ContextoDeDerivacion => ({
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  ubicacion: { ramal: "F1", km: 138.42 },
  jurisdiccion: { provincia: "Santa Fe", departamento: "La Capital", municipio: "Santa Fe" },
  conTerceros: false,
  victimas: SIN_VICTIMAS,
  personalHerido: false,
  perdidaCarga: false,
  interrumpe: false,
  operador: null,
  conductorIdentificado: false,
  trenDePasajeros: null,
  hechoRelevante: false,
  ...cambios,
});

const claves = (c: ContextoDeDerivacion) => derivaciones(c).map((d) => `${d.tipo}:${d.destino}`);

describe("derivación de avisos", () => {
  it("REQ-SUC-003: derivación de un choque en paso a nivel con heridos (caso de la demo)", () => {
    const ds = claves(
      contexto({
        categoria: "colision",
        subtipo: "paso_nivel",
        victimas: { ...SIN_VICTIMAS, heridosLeves: 1 },
        interrumpe: true,
        operador: { id: "op1" },
        hechoRelevante: true,
      }),
    );
    for (const esperado of [
      "derivacion:gpl",
      "derivacion:policia",
      "derivacion:emergencias_medicas",
      "derivacion:operador",
      "interrupcion:cnrt",
      "seguro:seguros",
      "hecho_relevante:concedente",
    ]) {
      expect(ds).toContain(esperado);
    }
  });

  it("REQ-SUC-003: todo suceso avisa al Jefe de UP y a Seguridad Operacional; un incidente sin terceros, nada más", () => {
    expect(
      claves(contexto({ clase: "incidente", categoria: "incidencia", subtipo: null, gravedad: "incidente" })),
    ).toEqual(["derivacion:jefe_up", "derivacion:seguridad_operacional"]);
  });

  it("REQ-SUC-003: un accidente avisa a los servicios de la jurisdicción, a la policía y al seguro (SO-PE-001 V.1.2)", () => {
    expect(claves(contexto())).toEqual([
      "derivacion:jefe_up",
      "derivacion:seguridad_operacional",
      "derivacion:via_obras",
      "derivacion:mecanica",
      "derivacion:transporte",
      "derivacion:subgerente_produccion",
      "derivacion:policia",
      "seguro:seguros",
    ]);
  });

  it("REQ-SUC-003: los avisos a emergencias van a la jurisdicción del ramal y km", () => {
    const policia = derivaciones(contexto()).find((d) => d.destino === "policia");
    expect(policia?.jurisdiccion).toBe("Santa Fe, La Capital, Santa Fe");
    const sinJurisdiccion = derivaciones(contexto({ jurisdiccion: null })).find((d) => d.destino === "policia");
    expect(sinJurisdiccion?.jurisdiccion).toBe("Jurisdicción sin determinar (ramal F1, km 138,420)");
    const soloProvincia = derivaciones(contexto({ jurisdiccion: { provincia: "Salta" } })).find(
      (d) => d.destino === "policia",
    );
    expect(soloProvincia?.jurisdiccion).toBe("Salta");
    // Una jurisdicción sin ningún nombre cargado vale lo mismo que no tenerla: el aviso no sale sin destino.
    const vacia = derivaciones(contexto({ jurisdiccion: { provincia: " ", municipio: null } })).find(
      (d) => d.destino === "policia",
    );
    expect(vacia?.jurisdiccion).toBe("Jurisdicción sin determinar (ramal F1, km 138,420)");
    // Los avisos internos no llevan jurisdicción territorial.
    expect(derivaciones(contexto()).find((d) => d.destino === "jefe_up")?.jurisdiccion).toBeNull();
  });

  it("REQ-SUC-003: con terceros interviene la Guardia Pasiva Legal y la policía, aunque sea un incidente", () => {
    const ds = claves(contexto({ clase: "incidente", categoria: "incidencia", subtipo: "obstruccion_terceros" }));
    expect(ds).toContain("derivacion:gpl");
    expect(ds).toContain("derivacion:policia");
    expect(claves(contexto({ conTerceros: true }))).toContain("derivacion:gpl");
  });

  it("REQ-SUC-003: heridos, incendio, gravedad, pérdida de carga, personal herido y operador suman sus avisos", () => {
    const heridos = derivaciones(contexto({ victimas: { ...SIN_VICTIMAS, heridosGraves: 2 } }));
    expect(heridos.find((d) => d.destino === "emergencias_medicas")?.obligatorio).toBe(true);

    const incendio = claves(contexto({ categoria: "incendio_derrame", subtipo: "material_rodante" }));
    expect(incendio).toContain("derivacion:bomberos");
    expect(incendio).toContain("derivacion:defensa_civil");

    expect(claves(contexto({ gravedad: "accidente_grave" }))).toContain("derivacion:defensa_civil");
    expect(claves(contexto({ perdidaCarga: true }))).toContain("derivacion:comercial");
    expect(claves(contexto({ personalHerido: true }))).toContain("derivacion:rrhh_art");
    expect(claves(contexto({ operador: { id: "op-7" } }))).toContain("derivacion:operador");

    // Colisión con terceros sin lesionados: emergencias médicas y bomberos quedan sugeridos, no obligatorios.
    const choque = derivaciones(contexto({ categoria: "colision", subtipo: "zona_via" }));
    expect(choque.find((d) => d.destino === "emergencias_medicas")?.obligatorio).toBe(false);
    expect(choque.find((d) => d.destino === "bomberos")?.obligatorio).toBe(false);
  });

  it("REQ-SUC-003: la interrupción avisa a la CNRT y a los operadores del ramal; el hecho relevante, a las autoridades", () => {
    expect(claves(contexto({ interrumpe: true }))).toEqual(
      expect.arrayContaining(["interrupcion:cnrt", "interrupcion:operadores_ramal"]),
    );
    const relevante = derivaciones(contexto({ hechoRelevante: true })).filter((d) => d.tipo === "hecho_relevante");
    expect(relevante.map((d) => [d.destino, d.norma])).toEqual([
      ["concedente", "Contrato 24.3.1"],
      ["cnrt", "Contrato 24.3.1"],
      ["autoridad_regulatoria", "Contrato 4.1.1 inc. 20"],
    ]);
    expect(claves(contexto()).some((c) => c.startsWith("hecho_relevante:"))).toBe(false);
  });

  it("REQ-SUC-003: cada aviso dice su destinatario, motivo y norma, sin repetirse", () => {
    const ds = derivaciones(
      contexto({
        categoria: "colision",
        subtipo: "arrollamiento",
        gravedad: "accidente_grave",
        victimas: { ...SIN_VICTIMAS, fatales: 1 },
        personalHerido: true,
        perdidaCarga: true,
        interrumpe: true,
        operador: { id: "op1" },
        conductorIdentificado: true,
        trenDePasajeros: { convenio: "acuerdo-marco-sofse-2014", operador: "SOFSE" },
        hechoRelevante: true,
      }),
    );
    for (const d of ds) {
      expect(AMBITOS[DESTINOS[d.destino].ambito]).toBeDefined();
      expect(d.motivo.trim()).not.toBe("");
      expect(d.norma.trim()).not.toBe("");
    }
    const vistas = ds.map((d) => `${d.tipo}:${d.destino}`);
    expect(new Set(vistas).size).toBe(vistas.length);
  });

  it("REQ-SUC-026: una colisión con persona y conductor identificado avisa al registro de la CNRT y a la ART", () => {
    const ds = derivaciones(contexto({ categoria: "colision", subtipo: "arrollamiento", conductorIdentificado: true }));
    const arrollamiento = ds.filter((d) => d.tipo === "arrollamiento");
    expect(arrollamiento.map((d) => d.destino)).toEqual(["registro_arrollamientos_cnrt", "art"]);
    for (const d of arrollamiento) {
      expect(d.obligatorio).toBe(true);
      expect(d.norma).toContain("CCT LF art. 34");
    }
  });

  it("REQ-SUC-026: es arrollamiento una colisión con persona o un evento suicida embestido por el tren", () => {
    expect(esArrollamiento("colision", "arrollamiento")).toBe(true);
    expect(esArrollamiento("colision", "paso_peatonal")).toBe(true);
    expect(esArrollamiento("suicida", "zona_via")).toBe(true);
    expect(esArrollamiento("suicida", "arrojo")).toBe(false);
    expect(esArrollamiento("colision", "paso_nivel")).toBe(false);
    expect(esArrollamiento("descarrilamiento", null)).toBe(false);
  });

  it("REQ-SUC-026: sin conductor identificado no salen los avisos del arrollamiento ni el seguimiento", () => {
    const sinConductor = contexto({ categoria: "colision", subtipo: "arrollamiento" });
    expect(claves(sinConductor).some((c) => c.startsWith("arrollamiento:"))).toBe(false);
    expect(abreSeguimientoDelConductor(sinConductor)).toBe(false);
    expect(abreSeguimientoDelConductor({ ...sinConductor, conductorIdentificado: true })).toBe(true);
    expect(abreSeguimientoDelConductor(contexto({ conductorIdentificado: true }))).toBe(false);
  });

  it("REQ-SUC-028: un suceso con tren de pasajeros informa a la CNRT con copia al operador de pasajeros de su convenio", () => {
    const ds = derivaciones(contexto({ trenDePasajeros: { convenio: "retiro-rufino", operador: "SOFSE" } }));
    const pasajeros = ds.filter((d) => d.tipo === "informe_pasajeros");
    expect(pasajeros.map((d) => d.destino)).toEqual(["cnrt", "operador_pasajeros"]);
    for (const d of pasajeros) {
      expect(d.motivo).toContain("retiro-rufino");
      expect(d.obligatorio).toBe(true);
    }
    expect(pasajeros[1]?.motivo).toContain("SOFSE");
    expect(claves(contexto()).some((c) => c.startsWith("informe_pasajeros:"))).toBe(false);
  });

  it("REQ-SUC-028: un tren de pasajeros sin convenio u operador se rechaza", () => {
    expect(() => validarTrenDePasajeros(null)).not.toThrow();
    expect(() => validarTrenDePasajeros({ convenio: "garupa-encarnacion", operador: "SOFSE" })).not.toThrow();
    let error: unknown;
    try {
      validarTrenDePasajeros({ convenio: " ", operador: "" });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect((error as ErrorDeDominio).codigo).toBe("tren-de-pasajeros-sin-convenio");
    expect((error as ErrorDeDominio).errores?.map((e) => e.campo)).toEqual([
      "trenDePasajeros.convenio",
      "trenDePasajeros.operador",
    ]);
  });
});
