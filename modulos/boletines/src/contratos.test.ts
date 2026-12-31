// Los eventos de contratos.ts tienen un nombre que la plataforma acepta y están documentados en SPEC.md con su
// versión: los suscriptores de otros módulos los validan por nombre con su propio esquema (ADR 0009 §3).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { tipoValido } from "@crm/eventos";
import { motivoDeExterno } from "@crm/eventos/definicion";
import { describe, expect, it } from "vitest";
import { EVENTOS_DE_BOLETINES } from "./contratos.ts";

const spec = await readFile(path.resolve(import.meta.dirname, "../SPEC.md"), "utf8");

describe("eventos del módulo", () => {
  it("cada evento tiene un nombre válido para el outbox, del módulo boletines y con versión desde 1", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_BOLETINES)) {
      expect(tipoValido(tipo)).toBe(true);
      expect(tipo.startsWith("boletines.")).toBe(true);
      expect(Number.isInteger(version) && version >= 1).toBe(true);
    }
  });

  it("SPEC.md documenta cada evento con su nombre y versión", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_BOLETINES)) {
      expect(spec).toContain(`### \`${tipo}\` · versión ${version}`);
    }
  });

  it("cada evento dice en SPEC.md qué lleva reservado, y ninguno sale a un sistema externo", () => {
    expect(spec.match(/^Reservados: (.*)$/gm)).toEqual([
      "Reservados: ninguno.",
      ...Array(3).fill("Reservados: `usuarioId`."),
    ]);
    for (const { tipo, version } of Object.values(EVENTOS_DE_BOLETINES)) {
      expect(motivoDeExterno(tipo, version), tipo).toBeUndefined();
    }
  });
});
