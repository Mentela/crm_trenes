import { describe, expect, it } from "vitest";
import { MARCA_DE_RESERVADO, reservarTextosLibres, TEXTOS_LIBRES } from "./exportacion.ts";

const json = (filas: Record<string, string | null>[]) =>
  filas.length === 0
    ? "[]\n"
    : `[${filas.map((f, i) => `${i === 0 ? "\n" : ",\n"}${JSON.stringify(f)}`).join("")}\n]\n`;

describe("textos libres en la exportación general del módulo", () => {
  it("REQ-SUC-016: los textos libres de las comunicaciones y los avisos son los que se reservan sin el rol", () => {
    expect(TEXTOS_LIBRES).toEqual({
      comunicaciones_del_suceso: ["asunto", "texto"],
      avisos_del_suceso: ["destinatario"],
    });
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
});
