import { describe, expect, it } from "vitest";
import { criteriosDePrueba } from "../entorno.test-utils.ts";
import { erroresDeCriterios, FACTORES, motivoParaNoPublicar, puedeGestionarCriterios } from "./criterios.ts";

const con = (cambios: object) => ({ ...criteriosDePrueba(), ...cambios });
const campos = (criterios: Parameters<typeof erroresDeCriterios>[0]) =>
  erroresDeCriterios(criterios).map((e) => e.campo);

describe("criterios de asignación de ventanas", () => {
  it("REQ-ACC-009: los factores son los cinco del contrato 7.2.3.3", () => {
    expect(FACTORES).toEqual([
      "seguridadOperacional",
      "eficiencia",
      "continuidad",
      "minimoConflicto",
      "usoEfectivoHistorico",
    ]);
    expect(erroresDeCriterios(criteriosDePrueba())).toEqual([]);
  });

  it("REQ-ACC-009: cada factor lleva un peso entero de 1 a 100 y cómo se mide, y los pesos suman 100", () => {
    const { factores } = criteriosDePrueba();
    const { eficiencia, ...sinEficiencia } = factores;
    expect(campos(con({ factores: sinEficiencia }))).toEqual(["factores.eficiencia"]);
    for (const peso of [0, -1, 20.5, 101, Number.NaN]) {
      expect(campos(con({ factores: { ...factores, eficiencia: { ...eficiencia, peso } } }))).toEqual([
        "factores.eficiencia.peso",
      ]);
    }
    expect(campos(con({ factores: { ...factores, eficiencia: { ...eficiencia, medicion: "  " } } }))).toEqual([
      "factores.eficiencia.medicion",
    ]);
    expect(campos(con({ factores: { ...factores, eficiencia: { ...eficiencia, peso: 21 } } }))).toEqual(["factores"]);
    expect(campos(con({ cambios: "x".repeat(4001) }))).toEqual(["cambios"]);
  });

  it("REQ-ACC-009: no se publica una versión anterior a la última publicada ni con una hora que no avanza", () => {
    const instante = (hora: string) => new Date(`2026-06-10T${hora}:00Z`);
    const version = { numero: 2, registradoEn: instante("10:00") };
    expect(motivoParaNoPublicar(version, null, instante("10:00"))).toBeNull();
    expect(motivoParaNoPublicar(version, { numero: 1, publicadaEn: instante("11:00") }, instante("12:00"))).toBeNull();
    expect(motivoParaNoPublicar(version, { numero: 3, publicadaEn: instante("11:00") }, instante("12:00"))).toMatch(
      /versión 3/,
    );
    expect(motivoParaNoPublicar(version, { numero: 1, publicadaEn: instante("11:00") }, instante("11:00"))).toMatch(
      /hora/,
    );
    expect(motivoParaNoPublicar(version, null, instante("09:59"))).toMatch(/hora/);
  });

  it("REQ-ACC-009: gestiona los criterios solo el concesionario de la empresa concesionaria, sin otro rol incompatible", () => {
    const usuario = (roles: string[], empresa = "concesionaria") =>
      ({ roles, empresa }) as unknown as Parameters<typeof puedeGestionarCriterios>[0];
    const puede = (u: ReturnType<typeof usuario>) => puedeGestionarCriterios(u, "concesionaria");
    expect(puede(usuario(["concesionario"]))).toBe(true);
    expect(puede(usuario(["concesionario"], "cargas-norte"))).toBe(false);
    for (const rol of ["operador", "subcontratista", "cnrt"]) {
      expect(puede(usuario([rol]))).toBe(false);
      expect(puede(usuario(["concesionario", rol]))).toBe(false);
    }
  });
});
