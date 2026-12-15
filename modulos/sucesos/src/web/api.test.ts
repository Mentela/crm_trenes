import type { Pedir } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { releerSuceso } from "./api.ts";

const responder =
  (estado: number, cuerpo: unknown = {}): Pedir =>
  async () =>
    new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/problem+json" } });

describe("api del aviso nuevo: relectura del suceso registrado", () => {
  it("REQ-SUC-001: un 403 al releer dice que no se pudo leer el suceso registrado, no que el rol no permite registrar", async () => {
    const r = await releerSuceso("suc-1", responder(403, { title: "Prohibido" }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.estado).toBe(403);
    expect(r.mensaje).toBe("No se pudo leer el suceso registrado: tu rol no permite verlo.");
    expect(r.mensaje).not.toContain("registrar sucesos");
  });
});
