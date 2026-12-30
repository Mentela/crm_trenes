// Lo que la auditoría lleva de los criterios de asignación (REQ-ACC-019; contrato 7.2.10.2; Ley 25.326, art. 4).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { criteriosDePrueba } from "../entorno.test-utils.ts";
import { borradorAuditado, compromisosDeCriterios, publicacionAuditada } from "./criteriosEnLaAuditoria.ts";

const sales = { contenido: "a".repeat(64), mediciones: "b".repeat(64) };
const { factores, cambios } = criteriosDePrueba();
const version = {
  id: "cri_1",
  empresaId: "concesionaria",
  numero: 1,
  factores,
  cambios,
  registradoPor: "usuario:a",
  registradoEn: "2026-06-10T18:00:00.000Z",
  conservarHasta: "2087-02-28",
};
const sha256 = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex");

describe("los criterios en la auditoría", () => {
  it("REQ-ACC-019: de un borrador van el id, la versión, quién, cuándo y los compromisos, y nada de su contenido", () => {
    expect(borradorAuditado(version, sales)).toEqual({
      id: "cri_1",
      empresaId: "concesionaria",
      numero: 1,
      estado: "borrador",
      registradoPor: "usuario:a",
      registradoEn: "2026-06-10T18:00:00.000Z",
      conservarHasta: "2087-02-28",
      compromisos: compromisosDeCriterios(version, sales),
    });
  });

  it("REQ-ACC-019: al publicar van los pesos, el resumen y la sal con la que se comprueban; las mediciones y su sal, no", () => {
    const auditada = publicacionAuditada(version, sales);
    expect(auditada).toMatchObject({
      factores: { eficiencia: { peso: 20, medicion: "[reservado]" } },
      cambios,
      salDelContenido: sales.contenido,
      compromisos: compromisosDeCriterios(version, sales),
    });
    expect(JSON.stringify(auditada)).not.toContain(sales.mediciones);
    for (const { medicion } of Object.values(factores)) expect(JSON.stringify(auditada)).not.toContain(medicion);
  });

  it("REQ-ACC-019: el compromiso de los pesos y el resumen sigue el formato fijo, que un tercero arma por su cuenta", () => {
    const texto = [
      "crm-compromiso-de-huellas-v1",
      sales.contenido,
      `cambios=${sha256("Primera versión")}`,
      `continuidad.peso=${sha256("20")}`,
      `eficiencia.peso=${sha256("20")}`,
      `minimoConflicto.peso=${sha256("10")}`,
      `seguridadOperacional.peso=${sha256("30")}`,
      `usoEfectivoHistorico.peso=${sha256("20")}`,
      "",
    ].join("\n");
    expect(compromisosDeCriterios(version, sales).contenido).toBe(sha256(texto));
    const sinResumen = texto.replace(/cambios=.*\n/, "");
    expect(compromisosDeCriterios({ ...version, cambios: null }, sales).contenido).toBe(sha256(sinResumen));
  });

  it("REQ-ACC-019: con otro peso, otro resumen o una medición cambiada, cambia solo el compromiso que le toca", () => {
    const original = compromisosDeCriterios(version, sales);
    const { eficiencia } = factores;
    const con = (cambio: object) => compromisosDeCriterios({ ...version, ...cambio }, sales);
    for (const otro of [
      con({ factores: { ...factores, eficiencia: { ...eficiencia, peso: 21 } } }),
      con({ cambios: "Otro" }),
    ]) {
      expect(otro.contenido).not.toBe(original.contenido);
      expect(otro.mediciones).toBe(original.mediciones);
    }
    const otraMedicion = con({ factores: { ...factores, eficiencia: { ...eficiencia, medicion: "Otra" } } });
    expect(otraMedicion.contenido).toBe(original.contenido);
    expect(otraMedicion.mediciones).not.toBe(original.mediciones);
  });
});
