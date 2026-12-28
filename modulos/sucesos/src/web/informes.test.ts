import { describe, expect, it } from "vitest";
import {
  TIPOS_DE_CAMBIO as CAMBIOS_DEL_DOMINIO,
  CATEGORIAS_DE_PERSONAL as CATEGORIAS_DEL_DOMINIO,
  TIPOS_DE_PARTICIPANTE as PARTICIPANTES_DEL_DOMINIO,
} from "../dominio/planDeRespuesta.ts";
import { contenidoDelParte } from "../http/esquemasDeParteYRegistro.ts";
import {
  AMPLIACIONES,
  CATEGORIAS_DE_PERSONAL,
  consecuenciasDe,
  diaLegible,
  diaOficial,
  estadoDeNovedad,
  type FilaDelRegistro,
  filasDe,
  masRecientesPrimero,
  type NovedadDelParte,
  PARTICIPANTES,
  type ParteDelDia,
  parteEntero,
  relojDelParte,
  relojDeRemision,
  resumenDeListado,
  resumenDelParte,
  rutaDeCapacitaciones,
  rutaDeFaltantes,
  rutaDelParte,
  rutaDelRegistro,
  rutaDeSimulacros,
  rutaDeSituacion,
  rutaDeVersiones,
  semestrePorDefecto,
  sumarDias,
  TIPOS_DE_CAMBIO,
  victimasDe,
} from "./informes.ts";

const novedad = (cambios: Partial<NovedadDelParte> = {}): NovedadDelParte => ({
  sucesoId: "suc_1",
  numero: "BEL-2027-0001",
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-09-10T13:00:00.000Z",
  clase: "incidente",
  categoria: "incidencia",
  subtipo: null,
  gravedad: "incidente",
  interrumpe: false,
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  normalizadoEn: null,
  cerradoEn: null,
  ...cambios,
});

describe("parte diario: el día y su reloj", () => {
  it("REQ-SUC-018: el día de hoy es el de la hora oficial, no el del navegador", () => {
    // 01:30 UTC del 11/9 son las 22:30 del 10/9 en Argentina.
    expect(diaOficial(new Date("2027-09-11T01:30:00Z"))).toBe("2027-09-10");
    expect(diaLegible("2027-09-10")).toBe("10/09/2027");
    expect(sumarDias("2027-02-28", 1)).toBe("2027-03-01");
    expect(sumarDias("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("REQ-SUC-018: el parte del día D se emite el día siguiente y vence al terminar D+1 (SO-PE-001 V.1.5)", () => {
    const reloj = relojDelParte("2027-09-10");
    expect(reloj.inicio.toISOString()).toBe("2027-09-11T03:00:00.000Z");
    expect(reloj.vence.toISOString()).toBe("2027-09-12T02:59:59.999Z");
  });

  it("REQ-SUC-018: pide el parte del día, por línea solo si se eligió una", () => {
    expect(rutaDelParte({ dia: "2027-09-10", linea: null })).toBe("/api/sucesos/parte-diario?dia=2027-09-10");
    expect(rutaDelParte({ dia: "2027-09-10", linea: "belgrano" })).toBe(
      "/api/sucesos/parte-diario?dia=2027-09-10&linea=belgrano",
    );
  });

  it("REQ-SUC-018: pide la página siguiente del parte con el cursor de la anterior", () => {
    expect(rutaDelParte({ dia: "2027-09-10", linea: null, despuesDe: "abc" })).toBe(
      "/api/sucesos/parte-diario?dia=2027-09-10&despuesDe=abc",
    );
  });

  it("REQ-SUC-018: une las páginas del parte en uno, con las ampliaciones en orden de hora", async () => {
    const vacia = {
      dia: "2027-09-10",
      corte: "2027-09-10T15:00:00.000Z",
      completo: false,
      seRemite: true,
      filtro: { linea: null },
      novedadesDelDia: [],
      novedadesAnteriores: [],
      ampliaciones: [],
      cortesDeVia: [],
    };
    const corte = (sucesoId: string) => ({
      sucesoId,
      numero: sucesoId,
      linea: "belgrano",
      ramal: "c3",
      km: 1,
      desde: "x",
      minutos: 1,
    });
    const paginas: Record<string, ParteDelDia> = {
      inicio: {
        ...vacia,
        novedadesAnteriores: [novedad({ sucesoId: "a" })],
        ampliaciones: [{ sucesoId: "a", numero: "A", tipo: "cierre", en: "2027-09-10T14:00:00.000Z" }],
        cortesDeVia: [corte("a")],
        siguiente: "c2",
      },
      c2: {
        ...vacia,
        novedadesDelDia: [novedad({ sucesoId: "b" })],
        ampliaciones: [{ sucesoId: "b", numero: "B", tipo: "normalizacion", en: "2027-09-10T13:00:00.000Z" }],
        cortesDeVia: [corte("b")],
        siguiente: null,
      },
    };
    const pedidos: (string | null)[] = [];
    const entero = await parteEntero(async (despuesDe) => {
      pedidos.push(despuesDe);
      return paginas[despuesDe ?? "inicio"] as ParteDelDia;
    });
    expect(pedidos).toEqual([null, "c2"]);
    expect(entero).toEqual({
      ...vacia,
      novedadesDelDia: [novedad({ sucesoId: "b" })],
      novedadesAnteriores: [novedad({ sucesoId: "a" })],
      ampliaciones: [
        { sucesoId: "b", numero: "B", tipo: "normalizacion", en: "2027-09-10T13:00:00.000Z" },
        { sucesoId: "a", numero: "A", tipo: "cierre", en: "2027-09-10T14:00:00.000Z" },
      ],
      cortesDeVia: [corte("a"), corte("b")],
      siguiente: null,
    });
  });

  it("REQ-SUC-018: el resumen cuenta las novedades, las que interrumpen y las víctimas fatales", () => {
    const resumen = resumenDelParte({
      novedadesDelDia: [
        novedad({ interrumpe: true }),
        novedad({ victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 2 } }),
      ],
      novedadesAnteriores: [novedad()],
      ampliaciones: [],
      cortesDeVia: [{ sucesoId: "suc_1", numero: "x", linea: "belgrano", ramal: "c3", km: 1, desde: "x", minutos: 3 }],
    });
    expect(resumen).toEqual({ delDia: 2, anteriores: 1, cortes: 1, fatales: 1 });
  });

  it("cada ampliación del contenido tiene su texto", () => {
    const tipos = (contenidoDelParte.properties.ampliaciones.items.properties.tipo.enum as readonly string[]).slice();
    expect(Object.keys(AMPLIACIONES).sort()).toEqual(tipos.sort());
  });

  it("REQ-SUC-018: el estado de cada novedad en palabras: cerrado, normalizado, interrumpe o abierto", () => {
    expect(estadoDeNovedad(novedad({ cerradoEn: "x", normalizadoEn: "x" })).texto).toBe("Cerrado");
    expect(estadoDeNovedad(novedad({ interrumpe: true, normalizadoEn: "x" })).texto).toBe("Normalizado");
    expect(estadoDeNovedad(novedad({ interrumpe: true }))).toEqual({ texto: "Interrumpe", tono: "alerta" });
    expect(estadoDeNovedad(novedad()).texto).toBe("Abierto");
  });

  it("las víctimas en palabras; sin víctimas, «Sin víctimas»", () => {
    expect(victimasDe({ fatales: 0, heridosGraves: 0, heridosLeves: 0 })).toBe("Sin víctimas");
    expect(victimasDe({ fatales: 1, heridosGraves: 2, heridosLeves: 1 })).toBe(
      "1 fatal · 2 heridos graves · 1 herido leve",
    );
  });
});

describe("registro semestral", () => {
  const semestres = [
    { numero: 2, desde: "2027-09-01", hasta: "2028-02-29", cerrado: false },
    { numero: 1, desde: "2027-03-01", hasta: "2027-08-31", cerrado: true },
  ];

  it("REQ-SUC-014: arranca en el último semestre cerrado, el que hay que remitir; si no hay, en el que corre", () => {
    expect(semestrePorDefecto(semestres)).toBe(1);
    expect(semestrePorDefecto([semestres[0] as (typeof semestres)[number]])).toBe(2);
    expect(semestrePorDefecto([])).toBeNull();
  });

  it("REQ-SUC-014: pide el semestre a una fecha de corte con zona, y la línea si se eligió", () => {
    expect(rutaDelRegistro({ semestre: 1, corte: "2027-09-10T15:00:00.000Z", linea: null })).toBe(
      "/api/sucesos/registro-semestral?semestre=1&corte=2027-09-10T15%3A00%3A00.000Z",
    );
    expect(rutaDelRegistro({ semestre: 2, corte: "2027-09-10T15:00:00.000Z", linea: "urquiza" })).toContain(
      "&linea=urquiza",
    );
  });

  it("REQ-SUC-014: el reloj de remisión corre desde el cierre del semestre (técnico 8.4.1)", () => {
    const reloj = relojDeRemision({ hasta: "2027-08-31" }, { vence: "2027-09-30T23:59:59.999-03:00" });
    expect(reloj.inicio.toISOString()).toBe("2027-09-01T02:59:59.999Z");
    expect(reloj.vence.toISOString()).toBe("2027-10-01T02:59:59.999Z");
  });

  it("REQ-SUC-014: las consecuencias de una fila en palabras", () => {
    const fila = {
      consecuencias: {
        victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
        conTerceros: true,
        interrumpe: true,
        interrupcionMinutos: 95,
        danosViaM: 12.5,
        marcas: { incendio: true, derrame: false, danoAmbiental: false },
      },
    } as Pick<FilaDelRegistro, "consecuencias">;
    expect(consecuenciasDe(fila)).toEqual([
      "1 herido leve",
      "Con terceros",
      "Interrumpió la circulación 95 min",
      "12,5 m de vía dañada",
      "Incendio",
    ]);
  });
});

describe("plan de respuesta", () => {
  it("REQ-SUC-019: pide la situación, los simulacros y las capacitaciones de la línea", () => {
    expect(rutaDeSituacion("belgrano")).toBe("/api/sucesos/plan-de-respuesta/situacion?linea=belgrano");
    expect(rutaDeSimulacros("belgrano")).toBe("/api/sucesos/plan-de-respuesta/simulacros?linea=belgrano&limite=50");
    expect(rutaDeCapacitaciones("belgrano", 2027)).toBe(
      "/api/sucesos/plan-de-respuesta/capacitaciones?linea=belgrano&anio=2027&limite=50",
    );
    expect(rutaDeFaltantes("belgrano", 2027)).toBe(
      "/api/sucesos/plan-de-respuesta/capacitaciones/faltantes?anio=2027&linea=belgrano",
    );
  });

  it("REQ-SUC-019: con una empresa elegida, todas las rutas del plan la piden", () => {
    expect(rutaDeSituacion("belgrano", "operador-sa")).toBe(
      "/api/sucesos/plan-de-respuesta/situacion?linea=belgrano&empresa=operador-sa",
    );
    expect(rutaDeSituacion("belgrano", null)).toBe("/api/sucesos/plan-de-respuesta/situacion?linea=belgrano");
    expect(rutaDeVersiones("belgrano", "operador-sa")).toContain("empresa=operador-sa");
    expect(rutaDeSimulacros("belgrano", "operador-sa")).toContain("empresa=operador-sa");
    expect(rutaDeCapacitaciones("belgrano", 2027, "operador-sa")).toContain("empresa=operador-sa");
    expect(rutaDeFaltantes("belgrano", 2027, "operador-sa")).toContain("empresa=operador-sa");
  });

  it("REQ-SUC-021: los simulacros y las capacitaciones se muestran del más reciente al más viejo", () => {
    const filas = [{ fecha: "2027-01-10" }, { fecha: "2027-06-01" }, { fecha: "2026-12-31" }];
    expect(masRecientesPrimero(filas).map((f) => f.fecha)).toEqual(["2027-06-01", "2027-01-10", "2026-12-31"]);
  });

  it("REQ-SUC-019, REQ-SUC-021 y REQ-SUC-022: la página siguiente se pide con el cursor de la anterior", () => {
    expect(rutaDeVersiones("belgrano", "emp-1", "cur1")).toMatch(/&despuesDe=cur1$/);
    expect(rutaDeSimulacros("belgrano", "emp-1", "cur1")).toMatch(/&despuesDe=cur1$/);
    expect(rutaDeCapacitaciones("belgrano", 2027, "emp-1", "cur1")).toMatch(/&despuesDe=cur1$/);
    expect(rutaDeSimulacros("belgrano", "emp-1", null)).not.toContain("despuesDe");
  });

  it("REQ-SUC-021: si se corrigió la fecha de un simulacro entre dos páginas, sale una vez, con lo último y en su lugar", () => {
    const fila = (id: string, fecha: string) => ({ id, fecha });
    const paginas = [
      { filas: [fila("a", "2027-08-01"), fila("b", "2027-07-01"), fila("c", "2027-06-01")], siguiente: "cur1" },
      { filas: [fila("d", "2027-05-01"), fila("b", "2027-04-01")], siguiente: null },
    ];
    expect(masRecientesPrimero(filasDe(paginas))).toEqual([
      fila("a", "2027-08-01"),
      fila("c", "2027-06-01"),
      fila("d", "2027-05-01"),
      fila("b", "2027-04-01"),
    ]);
  });

  it("REQ-SUC-021: un listado dice cuántos se ven y si hay más", () => {
    expect(resumenDeListado(50, true, "simulacro", "simulacros")).toBe(
      "50 simulacros a la vista, lo más reciente primero; hay más.",
    );
    expect(resumenDeListado(1, false, "simulacro", "simulacros")).toBe("1 simulacro a la vista; no hay más.");
  });

  it("los catálogos repiten los del dominio", () => {
    expect(Object.keys(PARTICIPANTES)).toEqual([...PARTICIPANTES_DEL_DOMINIO]);
    expect(Object.keys(CATEGORIAS_DE_PERSONAL)).toEqual([...CATEGORIAS_DEL_DOMINIO]);
    expect(Object.keys(TIPOS_DE_CAMBIO)).toEqual([...CAMBIOS_DEL_DOMINIO]);
  });
});
