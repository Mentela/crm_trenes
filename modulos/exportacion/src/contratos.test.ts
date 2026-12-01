// Los eventos de contratos.ts tienen un nombre que la plataforma acepta y están documentados en SPEC.md con su
// versión: el suscriptor de `apps/worker` los valida por nombre (ADR 0009 §3 y ADR 0016). También el nombre del
// trabajo pg-boss que encola ese suscriptor.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { tipoValido } from "@crm/eventos";
import { describe, expect, it } from "vitest";
import { EVENTOS_DE_EXPORTACION, TRABAJO_DE_EXPORTACION_COMPLETA, validarDatosDePedidoAprobado } from "./contratos.ts";

const spec = await readFile(path.resolve(import.meta.dirname, "../SPEC.md"), "utf8");

describe("contrato del módulo de exportación", () => {
  it("REQ-PLA-011: el pedido aprobado es `exportacion.pedido-aprobado`, versión 1 (ADR 0016)", () => {
    expect(EVENTOS_DE_EXPORTACION.pedidoAprobado).toEqual({ tipo: "exportacion.pedido-aprobado", version: 1 });
  });

  it("cada evento tiene un nombre válido para el outbox, del módulo exportacion y con versión desde 1", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_EXPORTACION)) {
      expect(tipoValido(tipo)).toBe(true);
      expect(tipo.startsWith("exportacion.")).toBe(true);
      expect(Number.isInteger(version) && version >= 1).toBe(true);
    }
  });

  it("REQ-PLA-011: SPEC.md documenta cada evento con su nombre, versión, forma y quién lo consume", () => {
    for (const { tipo, version } of Object.values(EVENTOS_DE_EXPORTACION)) {
      const titulo = `### \`${tipo}\` · versión ${version}`;
      expect(spec).toContain(titulo);
      const seccion = spec.slice(spec.indexOf(titulo)).split(/\n### /)[0] ?? "";
      expect(seccion).toContain("| `pedidoId` | string (uuid) |");
      expect(seccion).toContain("Lo consume");
      expect(seccion).toContain("apps/worker");
    }
  });

  it("ningún evento del módulo lleva datos reservados", () => {
    expect(spec.match(/^Reservados: (.*)$/gm)).toEqual(
      Array(Object.keys(EVENTOS_DE_EXPORTACION).length).fill("Reservados: ninguno."),
    );
  });

  it("REQ-PLA-011: el trabajo que encola apps/worker es `exportacion.completa`, documentado en SPEC.md", () => {
    expect(TRABAJO_DE_EXPORTACION_COMPLETA).toBe("exportacion.completa");
    expect(spec).toContain(`\`${TRABAJO_DE_EXPORTACION_COMPLETA}\``);
  });

  it("REQ-PLA-011: el contrato exporta el esquema de validación del payload", () => {
    expect(validarDatosDePedidoAprobado({ pedidoId: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b" })).toEqual({
      pedidoId: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b",
    });
  });
});
