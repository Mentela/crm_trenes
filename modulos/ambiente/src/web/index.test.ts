// @vitest-environment jsdom
import { migaDePagina, puedeVerPagina } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { paginas } from "./index.ts";

describe("páginas que exporta el módulo de ambiente (ADR 0010)", () => {
  it("REQ-AMB-001: declara la app de campo: la portada y la captura de puntos y de pasivos, de ancho de lectura", () => {
    expect(paginas.map((p) => [p.ruta, migaDePagina(p, {}), p.ancho, p.permiso])).toEqual([
      ["/campo", "Relevamiento de campo", "lectura", "escribir"],
      ["/campo/punto", "Capturar punto", "lectura", "escribir"],
      ["/campo/pasivo", "Capturar pasivo", "lectura", "escribir"],
    ]);
  });

  it("son de escritura: la CNRT no las ve y el concesionario sí (técnico 10.2)", () => {
    const cnrt = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] as const };
    const concesionario = {
      id: "u-1",
      nombre: "Ambiente",
      empresa: "concesionaria",
      roles: ["concesionario"] as const,
    };
    expect(paginas.some((p) => puedeVerPagina(cnrt, p))).toBe(false);
    expect(paginas.every((p) => puedeVerPagina(concesionario, p))).toBe(true);
  });

  it("cada página carga su componente de forma diferida, como export por defecto", async () => {
    for (const pagina of paginas) {
      const { default: Componente } = await pagina.componente();
      expect(typeof Componente).toBe("function");
    }
  });
});
