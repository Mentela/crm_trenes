import { createHash } from "node:crypto";
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  cumplimientoDelEnvio,
  erroresDeEnvio,
  estadoDelRelojConEnvio,
  exigirComunicable,
  exigirRespondible,
  exigirVencimientoIntacto,
  eximicionEnRiesgo,
  huellaDeComunicacion,
  huellaDeRespuesta,
  huellaDeTexto,
  LARGO_MAXIMO_DEL_TEXTO,
} from "./comunicaciones.ts";

const AHORA = new Date("2027-04-20T12:00:00-03:00");
const DESDE = new Date("2027-03-15T10:00:00-03:00");

const envio = (cambios: Record<string, string> = {}) => ({
  texto: "Se informa el pasivo preexistente no conocido detectado en el ramal C3, km 2,1 a 2,3.",
  enviadaEn: "2027-04-12T09:30:00-03:00",
  medio: "expediente_electronico",
  referencia: "EX-2027-00045678-APN-CNRT",
  ...cambios,
});

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);
const contexto = { ahora: AHORA, desde: DESDE };

const codigoDe = (accion: () => void) => {
  try {
    accion();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return { codigo: error.codigo, estado: error.estado };
    throw error;
  }
  return null;
};

describe("envío a la AC con hora y constancia", () => {
  it("REQ-AMB-007: un envío con texto, hora con zona, medio y constancia no tiene faltas", () => {
    expect(erroresDeEnvio(envio(), contexto)).toEqual([]);
  });

  it("REQ-AMB-007: la hora va con zona, no es futura ni anterior al hecho que abre el reloj; texto, medio y constancia obligatorios", () => {
    expect(campos(erroresDeEnvio(envio({ enviadaEn: "2027-04-12" }), contexto))).toEqual(["enviadaEn"]);
    expect(campos(erroresDeEnvio(envio({ enviadaEn: "2027-04-21T09:00:00-03:00" }), contexto))).toEqual(["enviadaEn"]);
    expect(campos(erroresDeEnvio(envio({ enviadaEn: "2027-03-15T09:59:00-03:00" }), contexto))).toEqual(["enviadaEn"]);
    expect(campos(erroresDeEnvio(envio({ texto: "  ", medio: "paloma", referencia: "" }), contexto))).toEqual([
      "texto",
      "medio",
      "referencia",
    ]);
    expect(campos(erroresDeEnvio(envio({ texto: "x".repeat(LARGO_MAXIMO_DEL_TEXTO + 1) }), contexto))).toEqual([
      "texto",
    ]);
  });

  it("REQ-AMB-007: la huella del texto es el SHA-256 de su UTF-8", () => {
    const texto = "Pasivo en el km 2,1 — ramal C3";
    expect(huellaDeTexto(texto)).toBe(createHash("sha256").update(texto, "utf8").digest("hex"));
  });

  it("REQ-AMB-007: la constancia de la comunicación cambia si cambia el texto o cualquiera de las fotos", () => {
    const base = { pasivoDetectadoId: "pdt_1", textoHuella: "a".repeat(64), fotos: ["b".repeat(64), "c".repeat(64)] };
    const huella = huellaDeComunicacion(base);
    expect(huella).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDeComunicacion({ ...base })).toBe(huella);
    expect(huellaDeComunicacion({ ...base, textoHuella: "d".repeat(64) })).not.toBe(huella);
    expect(huellaDeComunicacion({ ...base, fotos: ["b".repeat(64)] })).not.toBe(huella);
    expect(huellaDeComunicacion({ ...base, fotos: ["c".repeat(64), "b".repeat(64)] })).not.toBe(huella);
  });

  it("REQ-AMB-017: la constancia de la respuesta cubre el texto y la huella de cada documento", () => {
    const base = {
      pedidoId: "pin_1",
      textoHuella: "a".repeat(64),
      documentos: [{ documentoId: "dpi_1", huella: "b".repeat(64) }],
    };
    const huella = huellaDeRespuesta(base);
    expect(huella).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDeRespuesta({ ...base, documentos: [{ documentoId: "dpi_1", huella: "c".repeat(64) }] })).not.toBe(
      huella,
    );
    expect(huellaDeRespuesta({ ...base, pedidoId: "pin_2" })).not.toBe(huella);
  });

  it("REQ-AMB-007: enviada hasta el último instante del plazo cumple; después, «cumplido tarde»", () => {
    const vence = new Date("2027-04-15T23:59:59.999-03:00");
    expect(cumplimientoDelEnvio(new Date("2027-04-15T23:59:59.999-03:00"), vence)).toBe("cumplido");
    expect(cumplimientoDelEnvio(new Date("2027-04-16T00:00:00-03:00"), vence)).toBe("cumplido_tarde");
  });

  it("REQ-AMB-007: con el aviso enviado fuera de plazo el reloj muestra «cumplido tarde», no «cumplido»", () => {
    expect(estadoDelRelojConEnvio("cumplido_tarde", "vencido")).toBe("cumplido_tarde");
    expect(estadoDelRelojConEnvio("cumplido", "por_vencer")).toBe("cumplido");
    // Sin aviso, el reloj sigue corriendo.
    expect(estadoDelRelojConEnvio(null, "vencido")).toBe("vencido");
  });

  it("REQ-AMB-017: con la respuesta enviada fuera de plazo el reloj muestra «cumplido tarde», no «cumplido»", () => {
    const vence = new Date("2027-05-10T23:59:59.999-03:00");
    const tarde = cumplimientoDelEnvio(new Date("2027-05-11T09:00:00-03:00"), vence);
    expect(estadoDelRelojConEnvio(tarde, "vencido")).toBe("cumplido_tarde");
    const aTiempo = cumplimientoDelEnvio(new Date("2027-05-10T09:00:00-03:00"), vence);
    expect(estadoDelRelojConEnvio(aTiempo, "por_vencer")).toBe("cumplido");
  });

  it("REQ-AMB-007: después del envío, una corrección que recalcula otro vencimiento responde 409 con motivo propio", () => {
    const vigente = new Date("2027-05-31T23:59:59.999-03:00");
    const otro = new Date("2027-06-01T23:59:59.999-03:00");
    expect(codigoDe(() => exigirVencimientoIntacto({ enviado: true, vigente, recalculado: vigente }))).toBe(null);
    expect(codigoDe(() => exigirVencimientoIntacto({ enviado: false, vigente, recalculado: otro }))).toBe(null);
    expect(codigoDe(() => exigirVencimientoIntacto({ enviado: true, vigente, recalculado: otro }))).toEqual({
      codigo: "vencimiento-recalculado",
      estado: 409,
    });
  });

  it("REQ-AMB-007: la eximición queda en riesgo si el aviso salió tarde o si el reloj venció sin aviso", () => {
    const preexistente = "preexistente_no_conocido";
    expect(eximicionEnRiesgo({ clasificacion: preexistente, cumplimiento: "cumplido_tarde", estado: "cumplido" })).toBe(
      true,
    );
    expect(eximicionEnRiesgo({ clasificacion: preexistente, cumplimiento: null, estado: "vencido" })).toBe(true);
    expect(eximicionEnRiesgo({ clasificacion: preexistente, cumplimiento: "cumplido", estado: "cumplido" })).toBe(
      false,
    );
    expect(eximicionEnRiesgo({ clasificacion: preexistente, cumplimiento: null, estado: "por_vencer" })).toBe(false);
    expect(
      eximicionEnRiesgo({ clasificacion: "generado_por_obras_o_servicios", cumplimiento: null, estado: null }),
    ).toBe(false);
  });

  it("REQ-AMB-007: solo se comunica un preexistente no conocido, una vez", () => {
    expect(codigoDe(() => exigirComunicable({ clasificacion: "preexistente_no_conocido", comunicado: false }))).toBe(
      null,
    );
    expect(codigoDe(() => exigirComunicable({ clasificacion: null, comunicado: false }))).toEqual({
      codigo: "pasivo-no-preexistente",
      estado: 409,
    });
    expect(codigoDe(() => exigirComunicable({ clasificacion: "preexistente_no_conocido", comunicado: true }))).toEqual({
      codigo: "pasivo-ya-comunicado",
      estado: 409,
    });
  });

  it("REQ-AMB-017: la respuesta sale una vez y con al menos un documento", () => {
    expect(codigoDe(() => exigirRespondible({ respondido: false, cantidadDeDocumentos: 1 }))).toBe(null);
    expect(codigoDe(() => exigirRespondible({ respondido: true, cantidadDeDocumentos: 1 }))).toEqual({
      codigo: "pedido-ya-respondido",
      estado: 409,
    });
    expect(codigoDe(() => exigirRespondible({ respondido: false, cantidadDeDocumentos: 0 }))).toEqual({
      codigo: "respuesta-sin-documentos",
      estado: 422,
    });
  });
});
