// @vitest-environment jsdom
import { migaDePagina, puedeVerPagina } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { paginas } from "./index.ts";

describe("páginas que exporta el módulo de sucesos (ADR 0010)", () => {
  it("REQ-SUC-001: declara el aviso nuevo, de escritura y a todo el ancho, y el detalle, de lectura", () => {
    expect(paginas.map((p) => [p.ruta, migaDePagina(p, {}), p.ancho, p.permiso])).toEqual([
      ["/nuevo", "Aviso nuevo", "completo", "escribir"],
      ["/$id", "Detalle del suceso", "lectura", "leer"],
    ]);
  });

  it("la CNRT no ve el aviso nuevo (técnico 10.2) pero sí el detalle; el centro de control ve los dos", () => {
    const cnrt = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] as const };
    const cct = { id: "u-cct", nombre: "CCT", empresa: "concesionaria", roles: ["concesionario"] as const };
    const pagina = (ruta: string) => paginas.find((p) => p.ruta === ruta);
    expect(puedeVerPagina(cnrt, pagina("/nuevo") as (typeof paginas)[number])).toBe(false);
    expect(puedeVerPagina(cnrt, pagina("/$id") as (typeof paginas)[number])).toBe(true);
    expect(paginas.every((p) => puedeVerPagina(cct, p))).toBe(true);
  });

  it("cada página carga su componente de forma diferida, como export por defecto", async () => {
    for (const pagina of paginas) {
      const { default: Componente } = await pagina.componente();
      expect(typeof Componente).toBe("function");
    }
  });
});
