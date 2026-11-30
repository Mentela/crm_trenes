// @vitest-environment jsdom
import { migaDePagina, puedeVerPagina } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { paginas, paginasDelModulo } from "./index.ts";

const pagina = (ruta: string) => {
  const encontrada = paginasDelModulo.find((p) => p.ruta === ruta);
  if (!encontrada) throw new Error(`falta la página ${ruta}`);
  return encontrada;
};

describe("páginas que exporta el módulo de sucesos (ADR 0010)", () => {
  it("REQ-SUC-001: declara el tablero como portada, el aviso nuevo, de escritura y a todo el ancho, y el detalle, de lectura", () => {
    expect(paginasDelModulo.map((p) => [p.ruta, migaDePagina(p, {}), p.ancho, p.permiso])).toEqual([
      ["/", "Tablero", "completo", "leer"],
      ["/nuevo", "Aviso nuevo", "completo", "escribir"],
      ["/$id", "Detalle del suceso", "lectura", "leer"],
      ["/$id/expediente", "Expediente", "lectura", "leer"],
      ["/parte-diario", "Parte diario", "completo", "leer"],
      ["/registro-semestral", "Registro semestral", "completo", "leer"],
      ["/plan-de-respuesta", "Plan de respuesta", "lectura", "leer"],
    ]);
  });

  it("REQ-SUC-018, REQ-SUC-014 y REQ-SUC-019: el parte, el registro y el plan son consultas que la CNRT también ve; los monta apps/web", () => {
    const cnrt = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] as const };
    for (const ruta of ["/parte-diario", "/registro-semestral", "/plan-de-respuesta"]) {
      expect(puedeVerPagina(cnrt, pagina(ruta))).toBe(true);
      expect(paginas).not.toContain(pagina(ruta));
    }
  });

  it("REQ-SUC-008: el expediente es una página de lectura que la CNRT también ve (técnico 10.2)", () => {
    const cnrt = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] as const };
    expect(puedeVerPagina(cnrt, pagina("/$id/expediente"))).toBe(true);
    expect(paginas).not.toContain(pagina("/$id/expediente"));
  });

  it("la web monta hoy el aviso nuevo (T1-65); el detalle queda declarado para que lo monte apps/web", () => {
    expect(paginas.map((p) => p.ruta)).toEqual(["/nuevo"]);
    expect(paginas[0]).toBe(pagina("/nuevo"));
  });

  it("la CNRT no ve el aviso nuevo (técnico 10.2) pero sí el tablero y el detalle; el centro de control ve los dos", () => {
    const cnrt = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] as const };
    const cct = { id: "u-cct", nombre: "CCT", empresa: "concesionaria", roles: ["concesionario"] as const };
    expect(puedeVerPagina(cnrt, pagina("/nuevo"))).toBe(false);
    expect(puedeVerPagina(cnrt, pagina("/$id"))).toBe(true);
    expect(puedeVerPagina(cnrt, pagina("/"))).toBe(true);
    expect(paginasDelModulo.every((p) => puedeVerPagina(cct, p))).toBe(true);
  });

  it("cada página carga su componente de forma diferida, como export por defecto", async () => {
    for (const p of paginasDelModulo) {
      const { default: Componente } = await p.componente();
      expect(typeof Componente).toBe("function");
    }
  });
});
