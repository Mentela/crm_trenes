import { huellaSha256 } from "@crm/archivos";
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import type { Documento } from "./documento.ts";
import { generarInforme } from "./generar.ts";
import { leerMetadatos } from "./pdf.ts";
import { crearRegistroDePlantillas, definirPlantilla } from "./plantillas.ts";

type Saludo = { nombre: string; items: { n: number }[] };

const componer = (titulo: string) => (datos: Saludo, contexto: { corte: Date }) =>
  ({
    titulo,
    subtitulos: [`Hola ${datos.nombre}`],
    referencias: [`Corte ${contexto.corte.toISOString()}`],
    bloques: [
      {
        tipo: "tabla",
        columnas: [{ titulo: "N", ancho: 1 }],
        filas: datos.items.map((i) => [String(i.n)]),
        siVacia: "Nada",
      },
    ],
  }) satisfies Documento;

const validar = (datos: unknown): Saludo => {
  const d = datos as Saludo;
  if (typeof d?.nombre !== "string" || !Array.isArray(d.items)) {
    throw new ErrorDeDominio({ codigo: "datos-invalidos", titulo: "Datos inválidos", estado: 400 });
  }
  return d;
};

const saludoV1 = definirPlantilla<Saludo>({ id: "saludo", version: 1, validar, componer: componer("Saludo") });
const saludoV2 = definirPlantilla<Saludo>({ id: "saludo", version: 2, validar, componer: componer("Saludo (v2)") });
const corte = new Date("2027-03-02T02:59:59.000Z");
const datos: Saludo = { nombre: "Belgrano", items: [{ n: 1 }, { n: 2 }] };

describe("definirPlantilla y el registro", () => {
  it("obtiene una versión exacta o, sin versión, la última", () => {
    const registro = crearRegistroDePlantillas([saludoV2, saludoV1]);

    expect(registro.obtener("saludo", 1)).toBe(saludoV1);
    expect(registro.obtener("saludo")).toBe(saludoV2);
    expect(registro.versiones("saludo")).toEqual([1, 2]);
    expect(registro.versiones("otra")).toEqual([]);
  });

  it("REQ-PLA-009: una versión de plantilla no se puede registrar dos veces (es inmutable)", () => {
    expect(() => crearRegistroDePlantillas([saludoV1, { ...saludoV1 }])).toThrow(/saludo v1 ya está registrada/);
  });

  it("rechaza identificadores y versiones que no sirven para nombrar un archivo", () => {
    expect(() => definirPlantilla({ ...saludoV1, id: "Parte Diario" })).toThrow(/Id de plantilla inválido/);
    expect(() => definirPlantilla({ ...saludoV1, version: 0 })).toThrow(/Versión de plantilla inválida/);
    expect(() => definirPlantilla({ ...saludoV1, version: 1.5 })).toThrow(/Versión de plantilla inválida/);
  });

  it("una plantilla o versión desconocida es un error de dominio 404", () => {
    const registro = crearRegistroDePlantillas([saludoV1]);
    for (const intento of [() => registro.obtener("otra"), () => registro.obtener("saludo", 7)]) {
      let error: unknown;
      try {
        intento();
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ codigo: "plantilla-desconocida", estado: 404 });
    }
  });
});

describe("generarInforme", () => {
  it("REQ-PLA-009: misma plantilla, versión, datos y corte dan el mismo PDF aunque los datos vengan en otro orden", async () => {
    const a = await generarInforme(saludoV1, { datos, corte });
    const b = await generarInforme(saludoV1, { datos: { items: [{ n: 1 }, { n: 2 }], nombre: "Belgrano" }, corte });

    expect(b.huella).toBe(a.huella);
    expect(huellaSha256(a.pdf)).toBe(a.huella);
    expect(a.datos).toBe('{"items":[{"n":1},{"n":2}],"nombre":"Belgrano"}');
    expect(a.huellaDatos).toBe(huellaSha256(new TextEncoder().encode(a.datos)));
    expect(await leerMetadatos(a.pdf)).toEqual({
      titulo: "Saludo",
      plantilla: "saludo",
      version: 1,
      corte,
      huellaDatos: a.huellaDatos,
    });
  });

  it("REQ-PLA-009: cambiar la versión, el corte o los datos cambia la huella", async () => {
    const base = await generarInforme(saludoV1, { datos, corte });
    const otraVersion = await generarInforme(saludoV2, { datos, corte });
    const otroCorte = await generarInforme(saludoV1, { datos, corte: new Date("2027-03-03T02:59:59.000Z") });
    const otrosDatos = await generarInforme(saludoV1, { datos: { ...datos, nombre: "Urquiza" }, corte });

    expect(new Set([base.huella, otraVersion.huella, otroCorte.huella, otrosDatos.huella]).size).toBe(4);
  });

  it("la plantilla recibe los datos tal como quedan guardados (JSON), no el objeto original", async () => {
    let recibido: unknown;
    const espia = definirPlantilla<unknown>({
      id: "espia",
      version: 1,
      validar: (d) => d,
      componer: (d) => {
        recibido = d;
        return { titulo: "Espía", subtitulos: [], referencias: [], bloques: [] };
      },
    });
    const original = { b: [1, 2], a: { c: "x" } };

    await generarInforme(espia, { datos: original, corte });

    expect(recibido).toEqual(original);
    expect(recibido).not.toBe(original);
    expect(Object.keys(recibido as object)).toEqual(["a", "b"]);
  });

  it("rechaza datos inválidos y un corte inválido antes de generar nada", async () => {
    await expect(generarInforme(saludoV1, { datos: { nombre: 3 }, corte })).rejects.toMatchObject({
      codigo: "datos-invalidos",
    });
    await expect(generarInforme(saludoV1, { datos: { cuando: new Date() }, corte })).rejects.toMatchObject({
      codigo: "datos-invalidos",
    });
    await expect(generarInforme(saludoV1, { datos, corte: new Date("no") })).rejects.toMatchObject({
      codigo: "corte-invalido",
      estado: 400,
    });
  });
});
