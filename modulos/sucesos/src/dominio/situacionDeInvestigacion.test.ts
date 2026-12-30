import { describe, expect, it } from "vitest";
import { type HechosDeLaInvestigacion, investigacionDelSuceso } from "./situacionDeInvestigacion.ts";

const con = (hechos: Partial<HechosDeLaInvestigacion>) =>
  investigacionDelSuceso({
    informeAbierto: false,
    informeFirmado: false,
    conOperador: false,
    conExpediente: false,
    conjuntoFirmado: false,
    conjuntoPresentado: false,
    conConvenio: false,
    ...hechos,
  });

const ABIERTO = { informeAbierto: true };
const FIRMADO = { informeAbierto: true, informeFirmado: true };
const SIN_OPERADOR = { conExpediente: true, conOperador: false };
const CON_OPERADOR = { conExpediente: true, conOperador: true };

describe("la investigación del suceso", () => {
  it("REQ-SUC-009: está sin abrir hasta que se abre el informe interno, con o sin expediente", () => {
    expect(con({})).toBe("sin_abrir");
    expect(con(SIN_OPERADOR)).toBe("sin_abrir");
    expect(con(CON_OPERADOR)).toBe("sin_abrir");
  });

  it("REQ-SUC-009: está en curso desde que se abre el informe interno (contrato 7.6.4.1)", () => {
    expect(con(ABIERTO)).toBe("en_curso");
    expect(con({ ...ABIERTO, ...SIN_OPERADOR })).toBe("en_curso");
    expect(con({ ...ABIERTO, ...CON_OPERADOR })).toBe("en_curso");
  });

  it("REQ-SUC-009: sin operador concluye al firmarse el informe interno, no antes", () => {
    expect(con({ ...ABIERTO, ...SIN_OPERADOR })).toBe("en_curso");
    expect(con({ ...FIRMADO, ...SIN_OPERADOR })).toBe("concluida");
  });

  it("REQ-SUC-009: sin expediente no consta si hubo un operador: el informe firmado no la concluye", () => {
    expect(con(FIRMADO)).toBe("en_curso");
  });

  it("REQ-SUC-012: con operador, el informe interno firmado con el conjunto pendiente la deja en curso", () => {
    expect(con({ ...FIRMADO, ...CON_OPERADOR })).toBe("en_curso");
  });

  it("REQ-SUC-012: con operador concluye con el conjunto firmado por las dos partes y presentado, no con uno solo", () => {
    const operado = { ...FIRMADO, ...CON_OPERADOR };
    expect(con({ ...operado, conjuntoFirmado: true })).toBe("en_curso");
    expect(con({ ...operado, conjuntoPresentado: true })).toBe("en_curso");
    expect(con({ ...operado, conjuntoFirmado: true, conjuntoPresentado: true })).toBe("concluida");
  });

  it("REQ-SUC-012, REQ-SUC-028: vinculado a un convenio de pasajeros, el expediente «sin operador» no alcanza: pide el conjunto firmado y presentado", () => {
    const vinculado = { ...FIRMADO, ...SIN_OPERADOR, conConvenio: true };
    expect(con(vinculado)).toBe("en_curso");
    expect(con({ ...vinculado, conjuntoFirmado: true })).toBe("en_curso");
    expect(con({ ...vinculado, conjuntoFirmado: true, conjuntoPresentado: true })).toBe("concluida");
  });

  it("REQ-SUC-009, REQ-SUC-012: con operador, el conjunto firmado y presentado no reemplaza al informe interno (contrato 7.6.4.2 y 7.6.4.3)", () => {
    const conjunto = { ...CON_OPERADOR, conjuntoFirmado: true, conjuntoPresentado: true };
    expect(con({ ...ABIERTO, ...conjunto })).toBe("en_curso");
    // Sin abrir el interno no salta a concluida.
    expect(con(conjunto)).toBe("sin_abrir");
  });
});
