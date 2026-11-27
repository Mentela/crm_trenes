// Los eventos de contratos.ts tienen un nombre que la plataforma acepta y están documentados en SPEC.md con su
// versión: los suscriptores de otros módulos los validan por nombre con su propio esquema (ADR 0009 §3).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { tipoValido } from "@crm/eventos";
import { describe, expect, it } from "vitest";
import { EVENTOS_DE_RED_FERROVIARIA, FUERA_DE_LA_CONCESION, RESERVADOS_DE_RED_FERROVIARIA } from "./contratos.ts";

const spec = await readFile(path.resolve(import.meta.dirname, "../SPEC.md"), "utf8");

describe("eventos del módulo", () => {
  it("cada evento tiene un nombre válido para el outbox, del módulo red-ferroviaria y con versión desde 1", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_RED_FERROVIARIA)) {
      expect(tipoValido(tipo)).toBe(true);
      expect(tipo.startsWith("red-ferroviaria.")).toBe(true);
      expect(Number.isInteger(version) && version >= 1).toBe(true);
    }
  });

  it("SPEC.md documenta cada evento con su nombre y versión", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_RED_FERROVIARIA)) {
      expect(spec).toContain(`### \`${tipo}\` · versión ${version}`);
    }
  });

  it("ningún evento de la red lleva datos reservados", () => {
    expect(RESERVADOS_DE_RED_FERROVIARIA).toEqual({});
    expect(spec).toContain("Reservados: ninguno.");
  });

  it("REQ-RED-001: los consumidores ven la misma leyenda «fuera de la concesión» que documenta SPEC.md", () => {
    expect(spec).toContain(`«${FUERA_DE_LA_CONCESION}»`);
  });
});
