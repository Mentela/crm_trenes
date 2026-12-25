// Los eventos de contratos.ts tienen un nombre que la plataforma acepta y están documentados en SPEC.md con su
// versión: los suscriptores de otros módulos los validan por nombre con su propio esquema (ADR 0009 §3).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { tipoValido } from "@crm/eventos";
import { describe, expect, it } from "vitest";
import { EVENTOS_DE_SUCESOS, RESERVADOS_DE_SUCESOS } from "./contratos.ts";

const spec = await readFile(path.resolve(import.meta.dirname, "../SPEC.md"), "utf8");

describe("eventos del módulo", () => {
  it("cada evento tiene un nombre válido para el outbox, del módulo sucesos y con versión desde 1", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_SUCESOS)) {
      expect(tipoValido(tipo)).toBe(true);
      expect(tipo.startsWith("sucesos.")).toBe(true);
      expect(Number.isInteger(version) && version >= 1).toBe(true);
    }
  });

  it("SPEC.md documenta cada evento con su nombre y versión", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_SUCESOS)) {
      expect(spec).toContain(`### \`${tipo}\` · versión ${version}`);
    }
  });

  it("SPEC.md documenta al menos los eventos que escuchan otros módulos", () => {
    for (const tipo of [
      "sucesos.suceso-registrado",
      "sucesos.suceso-actualizado",
      "sucesos.suceso-normalizado",
      "sucesos.cruce-irregular-cerrado",
    ]) {
      expect(Object.values(EVENTOS_DE_SUCESOS).map((e) => e.tipo)).toContain(tipo);
    }
  });

  it("REQ-SUC-013: SPEC.md dice que el responsable sale en los eventos de medidas solo si es un cargo del catálogo", () => {
    for (const tipo of ["sucesos.medida-registrada", "sucesos.alerta-de-medida"]) {
      const seccion = spec.split(`### \`${tipo}\``)[1]?.split("### ")[0] ?? "";
      expect(seccion, tipo).toMatch(/`responsable` \([^)]*solo si es un cargo del catálogo/);
    }
  });

  it("REQ-SUC-016: SPEC.md dice que el responsable de una versión del plan y el instructor de una capacitación salen solo si son un cargo", () => {
    for (const [tipo, campo] of [
      ["sucesos.version-del-pre-registrada", "responsable"],
      ["sucesos.capacitacion-registrada", "instructor"],
    ] as const) {
      const seccion = spec.split(`### \`${tipo}\``)[1]?.split("### ")[0] ?? "";
      expect(seccion, tipo).toMatch(new RegExp(`\`${campo}\`[^\n]*solo si es un cargo del catálogo`));
    }
  });

  it("los únicos datos reservados son los que SPEC.md declara", () => {
    expect(RESERVADOS_DE_SUCESOS).toEqual({ arrollamientoRegistrado: ["conductor"] });
    expect(spec).toContain("Reservados: `conductor`");
  });
});
