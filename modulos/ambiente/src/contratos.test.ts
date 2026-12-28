// Los eventos de contratos.ts tienen un nombre que la plataforma acepta y están documentados en SPEC.md con su
// versión: los suscriptores de otros módulos los validan por nombre con su propio esquema (ADR 0009 §3).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { tipoValido } from "@crm/eventos";
import { describe, expect, it } from "vitest";
import { EVENTOS_DE_AMBIENTE } from "./contratos.ts";

const spec = await readFile(path.resolve(import.meta.dirname, "../SPEC.md"), "utf8");

describe("eventos del módulo", () => {
  it("cada evento tiene un nombre válido para el outbox, del módulo ambiente y con versión desde 1", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_AMBIENTE)) {
      expect(tipoValido(tipo)).toBe(true);
      expect(tipo.startsWith("ambiente.")).toBe(true);
      expect(Number.isInteger(version) && version >= 1).toBe(true);
    }
  });

  it("SPEC.md documenta cada evento con su nombre y versión", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_AMBIENTE)) {
      expect(spec).toContain(`### \`${tipo}\` · versión ${version}`);
    }
  });

  // El libro de obra necesita el nombre de la obra, que puede nombrar a una persona (Ley 25.326; T1-498): es lo único.
  it("ningún evento del módulo lleva datos reservados, salvo el nombre de la obra en los dos de una inspección", () => {
    const declarados = spec
      .split(/^### /m)
      .slice(1)
      .map((seccion) => [/^`([^`]+)` · versión/.exec(seccion)?.[1], seccion.match(/^Reservados: .*$/gm)] as const)
      .filter(([tipo]) => tipo !== undefined);
    expect(declarados.map(([tipo]) => tipo).sort()).toEqual(
      Object.values(EVENTOS_DE_AMBIENTE)
        .map((e) => e.tipo)
        .sort(),
    );
    const { inspeccionRegistrada, inspeccionActualizada } = EVENTOS_DE_AMBIENTE;
    const conElSitio: readonly string[] = [inspeccionRegistrada.tipo, inspeccionActualizada.tipo];
    for (const [tipo, reservados] of declarados) {
      expect(reservados, tipo).toEqual([
        conElSitio.includes(tipo ?? "")
          ? "Reservados: `sitioNombre` (puede llevar el nombre de una persona). Ninguna entrega externa ni la exportación final sin los reservados lo lleva."
          : "Reservados: ninguno.",
      ]);
    }
  });
});
