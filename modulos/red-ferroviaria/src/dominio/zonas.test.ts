import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  buscarLimiteSuperpuesto,
  type DatosDeZona,
  kmOperativosSinZona,
  validarLimitesDeZona,
  validarZona,
  zonaEn,
  zonasIncompletas,
} from "./zonas.ts";

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const datos = (cambios: Partial<DatosDeZona> = {}): DatosDeZona => ({
  linea: "san-martin",
  codigo: "division-31",
  nombre: "División 31",
  fuente: "PBCP San Martín anexo 1, p. 21–22 (divisiones)",
  limites: [
    { ramal: "sm", kmDesde: 0, kmHasta: "36,500" },
    { ramal: "sm-pilar", kmDesde: 10, kmHasta: 0 },
  ],
  vigenteDesde: "2026-01-01",
  ...cambios,
});

const limite = (
  ramal: string,
  kmDesde: number,
  kmHasta: number,
  vigencia: [string, string | null] = ["2026-01-01", null],
) => ({
  zonaId: `z-${ramal}-${kmDesde}`,
  ramal,
  kmDesde,
  kmHasta,
  vigenteDesde: vigencia[0],
  vigenteHasta: vigencia[1],
});

describe("validarZona", () => {
  it("REQ-RED-021: una zona es una división de la línea con sus límites por ramal y km, su fuente y su vigencia", () => {
    expect(validarZona(datos())).toEqual({
      linea: "san-martin",
      codigo: "division-31",
      nombre: "División 31",
      fuente: "PBCP San Martín anexo 1, p. 21–22 (divisiones)",
      limites: [
        { ramal: "sm", kmDesde: 0, kmHasta: 36.5 },
        { ramal: "sm-pilar", kmDesde: 10, kmHasta: 0 },
      ],
      vigenteDesde: "2026-01-01",
    });
  });

  it("REQ-RED-021: rechaza una zona sin código, nombre, fuente, límites o fecha, con todos los errores juntos", () => {
    const error = errorDe(() =>
      validarZona(datos({ codigo: "División 31", nombre: " ", fuente: "", limites: [], vigenteDesde: "ayer" })),
    );
    expect(error.codigo).toBe("zona-invalida");
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo)).toEqual(["codigo", "nombre", "fuente", "limites", "vigenteDesde"]);
  });

  it("REQ-RED-021: rechaza límites sin largo, con km inválidos o que se superponen entre sí", () => {
    const error = errorDe(() =>
      validarLimitesDeZona([
        { ramal: "sm", kmDesde: 5, kmHasta: 5 },
        { ramal: "SM", kmDesde: "abc", kmHasta: 1 },
        { ramal: "sm-pilar", kmDesde: 0, kmHasta: 10 },
        { ramal: "sm-pilar", kmDesde: 12, kmHasta: 8 },
      ]),
    );
    expect(error.codigo).toBe("zona-invalida");
    expect(error.errores?.map((e) => e.campo)).toEqual([
      "limites[0].kmHasta",
      "limites[1].ramal",
      "limites[1].kmDesde",
      "limites[3]",
    ]);
  });
});

describe("buscarLimiteSuperpuesto", () => {
  it("REQ-RED-021: un km no está en dos zonas a la vez; los contiguos y los que no rigen a la vez valen", () => {
    const existentes = [limite("sm", 0, 10)];
    expect(buscarLimiteSuperpuesto(existentes, limite("sm", 15, 5))).toBe(existentes[0]);
    expect(buscarLimiteSuperpuesto(existentes, limite("sm", 10, 20))).toBeUndefined();
    expect(buscarLimiteSuperpuesto(existentes, limite("otro", 0, 10))).toBeUndefined();
    expect(
      buscarLimiteSuperpuesto(
        [limite("sm", 0, 10, ["2026-01-01", "2026-06-01"])],
        limite("sm", 0, 10, ["2026-06-01", null]),
      ),
    ).toBeUndefined();
  });
});

describe("zonaEn", () => {
  it("REQ-RED-021: el km que comparten dos zonas contiguas cae en una sola, la que empieza ahí", () => {
    const limites = [limite("sm", 0, 10), limite("sm", 10, 20)];
    expect(zonaEn(limites, { ramal: "sm", km: 10, fecha: "2026-06-01" })).toBe(limites[1]);
    expect(zonaEn(limites, { ramal: "sm", km: 20, fecha: "2026-06-01" })).toBe(limites[1]);
    expect(zonaEn(limites, { ramal: "sm", km: 25, fecha: "2026-06-01" })).toBeUndefined();
    expect(zonaEn(limites, { ramal: "sm", km: 5, fecha: "2025-12-31" })).toBeUndefined();
  });
});

describe("kmOperativosSinZona", () => {
  const tramo = (ramal: string, kmDesde: number, kmHasta: number, linea = "san-martin") => ({
    tramoId: `t-${ramal}`,
    linea,
    ramal,
    kmDesde,
    kmHasta,
    vigenteDesde: "2026-01-01",
    vigenteHasta: null,
  });

  it("REQ-RED-021: lista por línea los km operativos sin zona vigente, con el total", () => {
    const listado = kmOperativosSinZona(
      [tramo("sm", 0, 100), tramo("sm-pilar", 10, 0), tramo("uc", 0, 50, "urquiza")],
      [limite("sm", 0, 40), limite("sm", 60, 120), limite("sm-pilar", 0, 10), limite("uc", 0, 50)],
      "2026-06-01",
    );
    expect(listado).toEqual([
      {
        linea: "san-martin",
        km: 20,
        huecos: [{ tramoId: "t-sm", ramal: "sm", kmDesde: 40, kmHasta: 60, longitud: 20 }],
      },
      { linea: "urquiza", km: 0, huecos: [] },
    ]);
  });

  it("REQ-RED-021: un km operativo sin zona impide cerrar la carga; el error trae el listado", () => {
    const [sanMartin] = kmOperativosSinZona([tramo("sm", 0, 100)], [limite("sm", 0, 40)], "2026-06-01");
    const error = zonasIncompletas(sanMartin as NonNullable<typeof sanMartin>, "2026-06-01");
    expect(error.codigo).toBe("zonas-incompletas");
    expect(error.estado).toBe(422);
    expect(error.message).toContain("60,000 km");
    expect(error.errores).toEqual([{ campo: "sm", mensaje: "km 40,000 a 100,000 sin zona" }]);
  });
});
