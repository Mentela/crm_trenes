import { describe, expect, it } from "vitest";
import {
  COLUMNAS_RESERVADAS,
  HUELLAS_DE_TEXTOS_RESERVADOS,
  MARCA_DE_RESERVADO,
  reservarTextosLibres,
  TEXTOS_LIBRES,
} from "./exportacion.ts";

const json = (filas: Record<string, string | null>[]) =>
  filas.length === 0
    ? "[]\n"
    : `[${filas.map((f, i) => `${i === 0 ? "\n" : ",\n"}${JSON.stringify(f)}`).join("")}\n]\n`;

describe("textos libres en la exportación general del módulo", () => {
  it("REQ-SUC-016: los textos libres de las comunicaciones, los avisos, las evidencias, el suceso y los daños son los que se reservan sin el rol", () => {
    expect(TEXTOS_LIBRES).toEqual({
      comunicaciones_del_suceso: ["asunto", "texto"],
      avisos_del_suceso: ["destinatario"],
      evidencias_del_suceso: ["descripcion", "nombre_de_archivo"],
      sucesos: ["otros_datos", "descarte_de_hecho_relevante"],
      relojes_del_suceso: ["fundamento_del_descarte"],
      danos_de_terceros: ["descripcion"],
      bienes_afectados_del_dano: ["descripcion"],
    });
  });

  it("REQ-SUC-016: las huellas de un texto reservado también se reservan: la de las comunicaciones, la de los avisos y la de la validación de su difusión", () => {
    expect(HUELLAS_DE_TEXTOS_RESERVADOS).toEqual({
      comunicaciones_del_suceso: ["huella"],
      avisos_del_suceso: ["huella"],
      validaciones_de_difusion: ["huella"],
    });
  });

  it("REQ-SUC-016: lo que se reserva de cada tabla junta sus textos libres y sus huellas", () => {
    expect(COLUMNAS_RESERVADAS.comunicaciones_del_suceso).toEqual(["asunto", "texto", "huella"]);
    expect(COLUMNAS_RESERVADAS.avisos_del_suceso).toEqual(["destinatario", "huella"]);
    expect(COLUMNAS_RESERVADAS.validaciones_de_difusion).toEqual(["huella"]);
    expect(COLUMNAS_RESERVADAS.evidencias_del_suceso).toEqual(["descripcion", "nombre_de_archivo"]);
    // La huella de una evidencia es la de su archivo, no la de un texto: sale para verificarlo (REQ-SUC-016).
    expect(COLUMNAS_RESERVADAS.evidencias_del_suceso).not.toContain("huella");
  });

  it("REQ-SUC-016: en JSON, cada texto libre con valor sale como «[reservado]», el nulo queda nulo y lo demás igual", () => {
    const original = json([
      { id: "com_1", asunto: "Hecho relevante", texto: "Juan Pérez, conductor, herido", huella: "a".repeat(64) },
      { id: "com_2", asunto: "Otro", texto: null, huella: "b".repeat(64) },
    ]);
    const reservado = reservarTextosLibres(original, "json", ["asunto", "texto"]);
    expect(reservado).toBe(
      json([
        { id: "com_1", asunto: MARCA_DE_RESERVADO, texto: MARCA_DE_RESERVADO, huella: "a".repeat(64) },
        { id: "com_2", asunto: MARCA_DE_RESERVADO, texto: null, huella: "b".repeat(64) },
      ]),
    );
    expect(MARCA_DE_RESERVADO).toBe("[reservado]");
    expect(reservarTextosLibres("[]\n", "json", ["texto"])).toBe("[]\n");
  });

  it("REQ-SUC-016: en CSV, respeta comillas, comas y saltos de línea dentro de un campo, y el vacío sin comillas (nulo)", () => {
    const original = [
      "id,texto,huella",
      'com_1,"Juan Pérez, conductor ""Juancito""\nherido leve",aaa',
      "com_2,,bbb",
      'com_3,"",ccc',
      "com_4,simple,ddd",
      "",
    ].join("\n");
    expect(reservarTextosLibres(original, "csv", ["texto"])).toBe(
      [
        "id,texto,huella",
        "com_1,[reservado],aaa",
        "com_2,,bbb",
        "com_3,[reservado],ccc",
        "com_4,[reservado],ddd",
        "",
      ].join("\n"),
    );
    expect(reservarTextosLibres("id,texto\n", "csv", ["texto"])).toBe("id,texto\n");
  });

  it("REQ-SUC-016: una columna que el archivo no tiene no cambia nada", () => {
    const original = "id,huella\ncom_1,aaa\n";
    expect(reservarTextosLibres(original, "csv", ["texto"])).toBe(original);
  });

  it("REQ-SUC-006: con ids, reserva solo esas filas, en JSON y en CSV", () => {
    const filas = [
      { id: "vdc_1", decision: "rechazada", fundamento: "a, b" },
      { id: "vdc_2", decision: "aprobada", fundamento: "c, d" },
    ];
    const ids = new Set(["vdc_2"]);
    expect(JSON.parse(reservarTextosLibres(json(filas), "json", ["fundamento"], ids))).toEqual([
      filas[0],
      { ...filas[1], fundamento: MARCA_DE_RESERVADO },
    ]);
    const csv = 'id,decision,fundamento\nvdc_1,rechazada,"a, b"\n"vdc_2",aprobada,"c, d"\n';
    expect(reservarTextosLibres(csv, "csv", ["fundamento"], ids)).toBe(
      'id,decision,fundamento\nvdc_1,rechazada,"a, b"\n"vdc_2",aprobada,[reservado]\n',
    );
    // Sin saber qué fila es cuál no se entrega nada.
    expect(() => reservarTextosLibres("fundamento\nx\n", "csv", ["fundamento"], ids)).toThrow();
  });
});
