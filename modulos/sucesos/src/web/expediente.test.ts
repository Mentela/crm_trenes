import { describe, expect, it } from "vitest";
import {
  AREAS_DE_LA_PLANILLA as AREAS_DEL_DOMINIO,
  TIPOS_DE_BIEN as BIENES_DEL_DOMINIO,
  ESTADOS_DE_RECONSTRUCCION as RECONSTRUCCION_DEL_DOMINIO,
} from "../dominio/danos.ts";
import { FIRMANTES as FIRMANTES_DEL_DOMINIO } from "../dominio/expediente.ts";
import { ORIGENES_DE_MEDIDA as ORIGENES_DEL_DOMINIO } from "../dominio/investigacion.ts";
import {
  AREAS_DE_LA_PLANILLA,
  ESTADOS_DE_RECONSTRUCCION,
  estadoDelExpediente,
  estadoDeMedida,
  FIRMANTES,
  fechaCivil,
  firmasPendientes,
  gruposDeHuella,
  huellaCorta,
  importeLegible,
  integridadDeDocumento,
  integridadDeEvidencia,
  integridadDeVersion,
  ORIGENES_DE_MEDIDA,
  resumenDeVerificacion,
  TIPOS_DE_BIEN,
  tamanoLegible,
  type VerificacionDelExpediente,
} from "./expediente.ts";

const reloj = { inicio: "2026-11-27T13:05:00.000Z", vence: "2026-12-04T02:59:59.000Z", cumplidoEn: null };
const faltante = {
  tipo: "informe_descarrilamiento",
  nombre: "Informe sectorial de descarrilamiento",
  formulario: "SO-PE-001/02",
  motivo: "incompleto" as const,
  documentoId: "doc_1",
  firmas: ["jefe_up"],
  campos: [],
  detalle: "Faltan firmas",
};

const verificacion = (cambios: Partial<VerificacionDelExpediente> = {}): VerificacionDelExpediente => ({
  sucesoId: "suc_1",
  verificadaEn: "2026-11-28T12:00:00.000Z",
  integro: true,
  evidencias: [{ id: "evi_1", huella: "a".repeat(64), estado: "integra" }],
  documentos: [
    { documentoId: "doc_1", tipo: "informe_descarrilamiento", version: 1, estado: "integra" },
    { documentoId: "doc_1", tipo: "informe_descarrilamiento", version: 2, estado: "integra" },
  ],
  ...cambios,
});

describe("expediente: los catálogos repiten los del dominio", () => {
  it("REQ-SUC-008: cada cargo que firma lleva el nombre del dominio", () => {
    expect(FIRMANTES).toEqual(FIRMANTES_DEL_DOMINIO);
  });

  it("REQ-SUC-009: cada origen de medida lleva el nombre del dominio", () => {
    expect(ORIGENES_DE_MEDIDA).toEqual(ORIGENES_DEL_DOMINIO);
  });

  it("las áreas de la planilla /04, los bienes y los estados de la reconstrucción son los del dominio", () => {
    expect(Object.keys(AREAS_DE_LA_PLANILLA)).toEqual([...AREAS_DEL_DOMINIO]);
    expect(Object.keys(TIPOS_DE_BIEN)).toEqual([...BIENES_DEL_DOMINIO]);
    expect(Object.keys(ESTADOS_DE_RECONSTRUCCION)).toEqual([...RECONSTRUCCION_DEL_DOMINIO]);
  });
});

describe("expediente: su estado", () => {
  it("REQ-SUC-008: con faltantes no se presenta y dice cuántos bloquean la presentación", () => {
    expect(estadoDelExpediente({ presentadoEn: null, completo: false, faltantes: [faltante], reloj })).toEqual({
      texto: "Falta un documento o firma",
      tono: "atencion",
    });
    expect(
      estadoDelExpediente({ presentadoEn: null, completo: false, faltantes: [faltante, faltante], reloj }).texto,
    ).toBe("Faltan 2 documentos o firmas");
  });

  it("REQ-SUC-008: completo queda listo para presentar; presentado, en plazo o tarde", () => {
    expect(estadoDelExpediente({ presentadoEn: null, completo: true, faltantes: [], reloj }).texto).toBe(
      "Listo para presentar",
    );
    expect(
      estadoDelExpediente({ presentadoEn: "2026-12-01T15:00:00.000Z", completo: true, faltantes: [], reloj }),
    ).toEqual({ texto: "Presentado", tono: "exito" });
    expect(
      estadoDelExpediente({ presentadoEn: "2026-12-05T15:00:00.000Z", completo: true, faltantes: [], reloj }),
    ).toEqual({ texto: "Presentado tarde", tono: "alerta" });
  });

  it("REQ-SUC-011: las firmas que pide el documento y le faltan, con el nombre del cargo", () => {
    const firmas = [{ id: "fir_1", firmante: "concesionario", firmadoPor: "u-1", firmadoEn: reloj.inicio }];
    expect(firmasPendientes(["concesionario", "operador"], { firmas })).toEqual([
      "Responsable del operador ferroviario",
    ]);
    expect(firmasPendientes(["concesionario"], { firmas })).toEqual([]);
  });
});

describe("expediente: la verificación de huellas", () => {
  it("REQ-SUC-010: todo íntegro dice cuántas huellas se recalcularon", () => {
    expect(resumenDeVerificacion(verificacion())).toEqual({
      integro: true,
      titulo: "Todas las huellas coinciden",
      detalle: "Se recalcularon las huellas de 1 evidencia y 2 versiones de documentos.",
    });
  });

  it("REQ-SUC-010: una alterada y una sin archivo se cuentan y se ubican", () => {
    const v = verificacion({
      integro: false,
      evidencias: [{ id: "evi_1", huella: "a".repeat(64), estado: "faltante" }],
      documentos: [
        { documentoId: "doc_1", tipo: "informe_descarrilamiento", version: 1, estado: "integra" },
        { documentoId: "doc_1", tipo: "informe_descarrilamiento", version: 2, estado: "alterada" },
      ],
    });
    const resumen = resumenDeVerificacion(v);
    expect(resumen.integro).toBe(false);
    expect(resumen.titulo).toBe("2 huellas no coinciden");
    expect(resumen.detalle).toContain("1 alterada y 1 sin su archivo");
    expect(integridadDeEvidencia(v, "evi_1")).toBe("faltante");
    expect(integridadDeDocumento(v, "doc_1")).toBe("alterada");
    expect(integridadDeVersion(v, "doc_1", 1)).toBe("integra");
    expect(integridadDeVersion(v, "doc_1", 2)).toBe("alterada");
  });

  it("sin verificar, ningún estado de integridad", () => {
    expect(integridadDeEvidencia(null, "evi_1")).toBeNull();
    expect(integridadDeDocumento(null, "doc_1")).toBeNull();
    expect(integridadDeDocumento(verificacion(), "doc_otro")).toBeNull();
    expect(integridadDeVersion(null, "doc_1", 1)).toBeNull();
  });
});

describe("expediente: medidas y formatos", () => {
  it("REQ-SUC-009: una medida pendiente con el vencimiento pasado se dice vencida", () => {
    expect(estadoDeMedida({ estado: "pendiente", vencida: true })).toEqual({ texto: "Vencida", tono: "alerta" });
    expect(estadoDeMedida({ estado: "pendiente", vencida: false }).texto).toBe("Pendiente");
    expect(estadoDeMedida({ estado: "cumplida", vencida: false }).texto).toBe("Cumplida, sin verificar");
    expect(estadoDeMedida({ estado: "verificada", vencida: false }).tono).toBe("exito");
  });

  it("fechas civiles, importes en pesos, huellas cortas y tamaños", () => {
    expect(fechaCivil("2026-12-01")).toBe("01/12/2026");
    expect(importeLegible("1234567.5")).toBe("$ 1.234.567,50");
    expect(importeLegible("0.00")).toBe("$ 0,00");
    expect(importeLegible("950")).toBe("$ 950,00");
    expect(huellaCorta("0123456789abcdef")).toBe("0123456789ab…");
    expect(tamanoLegible(512)).toBe("512 B");
    expect(tamanoLegible(340 * 1024)).toBe("340 kB");
    expect(tamanoLegible(1.25 * 1024 * 1024)).toBe("1,3 MB");
  });

  it("REQ-SUC-010: la huella completa se parte en grupos de 16 para leerla y cortarla sin perder ningún carácter", () => {
    const huella = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
    expect(gruposDeHuella(huella)).toEqual([
      "9f86d081884c7d65",
      "9a2feaa0c55ad015",
      "a3bf4f1b2b0b822c",
      "d15d6c15b0f00a08",
    ]);
    expect(gruposDeHuella(huella).join("")).toBe(huella);
    expect(gruposDeHuella("abc")).toEqual(["abc"]);
    expect(gruposDeHuella("")).toEqual([]);
  });
});
