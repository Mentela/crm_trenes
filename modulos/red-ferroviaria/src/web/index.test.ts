// @vitest-environment jsdom
import { migaDePagina, puedeVerPagina } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { paginas } from "./index.ts";

describe("páginas que exporta el módulo de red ferroviaria (ADR 0010)", () => {
  it("REQ-RED-035: declara la tira del ramal (portada) y la ficha de una ubicación, de lectura y a todo el ancho", () => {
    expect(paginas.map((p) => [p.ruta, p.ancho, p.permiso])).toEqual([
      ["/", "completo", "leer"],
      ["/ficha/$fecha/$ramal/$km", "completo", "leer"],
      ["/mapa", "completo", "leer"],
      ["/carga", "completo", "leer"],
      ["/carga/$importacionId", "completo", "leer"],
    ]);
    const [tira, ficha] = paginas;
    expect(tira && migaDePagina(tira, {})).toBe("Tira del ramal");
    expect(ficha && migaDePagina(ficha, { fecha: "2027-03-01", ramal: "f1", km: "12.5" })).toBe("F1 · km 12,500");
    expect(ficha && migaDePagina(ficha, { fecha: "x", ramal: "f1", km: "12.5" })).toBe("Ficha de ubicación");
  });

  it("REQ-RED-024 y REQ-RED-004: declara el mapa de la red y el informe de carga con el de cada importación", () => {
    const [, , mapa, carga, importacion] = paginas;
    expect(mapa && migaDePagina(mapa, {})).toBe("Mapa de la red");
    expect(carga && migaDePagina(carga, {})).toBe("Informe de carga");
    expect(importacion && migaDePagina(importacion, { importacionId: "12" })).toBe("Importación 12");
    expect(importacion && migaDePagina(importacion, { importacionId: "x" })).toBe("Informe de una importación");
  });

  it("la CNRT las ve: son de lectura", () => {
    const cnrt = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] as const };
    expect(paginas.every((p) => puedeVerPagina(cnrt, p))).toBe(true);
  });

  it("cada página carga su componente de forma diferida, como export por defecto", async () => {
    for (const pagina of paginas) {
      const { default: Componente } = await pagina.componente();
      expect(typeof Componente).toBe("function");
    }
  });
});
