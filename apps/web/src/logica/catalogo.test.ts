import { describe, expect, it } from "vitest";
import { AREAS, ETAPAS, MODULOS, moduloDeCamino, moduloPorSlug, modulosPorArea } from "./catalogo.ts";

describe("catálogo de módulos de la navegación (plan/PLAN.md)", () => {
  it("tiene los 18 módulos del plan, con código y slug únicos", () => {
    expect(MODULOS).toHaveLength(18);
    expect(new Set(MODULOS.map((m) => m.codigo)).size).toBe(18);
    expect(new Set(MODULOS.map((m) => m.slug)).size).toBe(18);
    for (const m of MODULOS) expect(m.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it("cada módulo cae en un área y en una etapa existentes", () => {
    for (const m of MODULOS) {
      expect(AREAS.map((a) => a.id)).toContain(m.area);
      expect(ETAPAS.map((e) => e.numero)).toContain(m.etapa);
    }
  });

  it("agrupa por área respetando el orden de las áreas y sin perder módulos", () => {
    const grupos = modulosPorArea();
    expect(grupos.map((g) => g.area.id)).toEqual(AREAS.map((a) => a.id));
    expect(grupos.flatMap((g) => g.modulos)).toHaveLength(18);
  });

  it("busca por slug y devuelve undefined si no existe", () => {
    expect(moduloPorSlug("sucesos")?.codigo).toBe("SUC");
    expect(moduloPorSlug("inexistente")).toBeUndefined();
  });

  it("reconoce el módulo de un camino, sea su ficha o una página montada, y nada fuera de /modulos/", () => {
    expect(moduloDeCamino("/modulos/sucesos")?.slug).toBe("sucesos");
    expect(moduloDeCamino("/modulos/sucesos/expedientes/42")?.slug).toBe("sucesos");
    expect(moduloDeCamino("/modulos/inexistente/nuevo")).toBeUndefined();
    expect(moduloDeCamino("/sistema-de-diseno")).toBeUndefined();
    expect(moduloDeCamino("/otra/modulos/sucesos")).toBeUndefined();
  });

  it("las etapas van de 0 a 5 y solo la 0 está en curso", () => {
    expect(ETAPAS.map((e) => e.numero)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ETAPAS.filter((e) => e.estado === "en-curso").map((e) => e.numero)).toEqual([0]);
  });
});
