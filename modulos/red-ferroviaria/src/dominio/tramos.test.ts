// Tramos concesionados y alcance de la concesión (REQ-RED-001): reglas puras, sin base.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  buscarSuperpuesto,
  type DatosDeTramo,
  FUERA_DE_LA_CONCESION,
  seSuperponen,
  situacionEnLaConcesion,
  type Tramo,
  validarTramo,
} from "./tramos.ts";

const ANEXO_I = { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 7 } as const;

const datos = (cambios: Partial<DatosDeTramo> = {}): DatosDeTramo => ({
  ramal: "c",
  kmDesde: 0,
  kmHasta: 100,
  origen: ANEXO_I,
  vigenteDesde: "2026-01-01",
  ...cambios,
});

const tramo = (cambios: Partial<DatosDeTramo> = {}): Tramo => validarTramo(datos(cambios));

function errorDe(trabajo: () => unknown) {
  try {
    trabajo();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const camposDe = (trabajo: () => unknown) => (errorDe(trabajo).errores ?? []).map((e) => e.campo);

describe("validarTramo", () => {
  it("REQ-RED-001: un tramo del anexo I guarda la línea, la página y la fila de donde sale", () => {
    expect(validarTramo(datos())).toEqual({
      ramal: "c",
      kmDesde: 0,
      kmHasta: 100,
      origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 7 },
      vigenteDesde: "2026-01-01",
      vigenteHasta: null,
    });
  });

  it("REQ-RED-001: un tramo afectado después guarda el acto de afectación con su fecha", () => {
    const origen = { tipo: "acto-de-afectacion", acto: "  Resolución MT 123/2027 ", fecha: "2027-03-10" } as const;
    expect(validarTramo(datos({ origen, vigenteDesde: "2027-03-10" })).origen).toEqual({
      tipo: "acto-de-afectacion",
      acto: "Resolución MT 123/2027",
      fecha: "2027-03-10",
    });
  });

  it("REQ-RED-001: rechaza un tramo sin origen", () => {
    const sinOrigen = { ...datos(), origen: undefined } as unknown as DatosDeTramo;
    const error = errorDe(() => validarTramo(sinOrigen));
    expect(error).toMatchObject({ codigo: "tramo-invalido", estado: 422 });
    expect(error.errores).toContainEqual({ campo: "origen", mensaje: expect.stringContaining("anexo I") });
  });

  it("REQ-RED-001: rechaza un origen de tipo desconocido o incompleto", () => {
    const desconocido = { tipo: "mapa" } as unknown as DatosDeTramo["origen"];
    expect(camposDe(() => validarTramo(datos({ origen: desconocido })))).toEqual(["origen"]);

    const sinFila = { tipo: "anexo-i", linea: "Belgrano", pagina: 0, fila: 1.5 } as unknown as DatosDeTramo["origen"];
    expect(camposDe(() => validarTramo(datos({ origen: sinFila })))).toEqual([
      "origen.linea",
      "origen.pagina",
      "origen.fila",
    ]);

    const actoVacio = { tipo: "acto-de-afectacion", acto: "  ", fecha: "2027-02-30" } as const;
    expect(camposDe(() => validarTramo(datos({ origen: actoVacio })))).toEqual(["origen.acto", "origen.fecha"]);
  });

  it("REQ-RED-001: un tramo afectado no rige antes del acto que lo afecta", () => {
    const origen = { tipo: "acto-de-afectacion", acto: "Resolución 9/2027", fecha: "2027-03-10" } as const;
    expect(camposDe(() => validarTramo(datos({ origen, vigenteDesde: "2027-03-09" })))).toEqual(["vigenteDesde"]);
  });

  it("junta todos los errores de la entrada en uno solo", () => {
    const entrada = {
      ramal: "Ramal C",
      kmDesde: Number.NaN,
      kmHasta: "10",
      origen: null,
      vigenteDesde: "1/1/2026",
      vigenteHasta: "2025-13-01",
    } as unknown as DatosDeTramo;
    expect(camposDe(() => validarTramo(entrada))).toEqual([
      "ramal",
      "kmDesde",
      "kmHasta",
      "origen",
      "vigenteDesde",
      "vigenteHasta",
    ]);
  });

  it("rechaza un tramo de largo cero, un km fuera de rango y una baja que no es posterior al inicio", () => {
    expect(camposDe(() => validarTramo(datos({ kmDesde: 12.3454, kmHasta: 12.3451 })))).toEqual(["kmHasta"]);
    expect(camposDe(() => validarTramo(datos({ kmHasta: 1_000_000 })))).toEqual(["kmHasta"]);
    expect(camposDe(() => validarTramo(datos({ vigenteHasta: "2026-01-01" })))).toEqual(["vigenteHasta"]);
  });

  it("acepta progresivas descendentes y redondea los km a la milésima (1 m)", () => {
    expect(validarTramo(datos({ kmDesde: 120.0004, kmHasta: 80.1236, vigenteHasta: "2030-01-01" }))).toMatchObject({
      kmDesde: 120,
      kmHasta: 80.124,
      vigenteHasta: "2030-01-01",
    });
  });
});

describe("seSuperponen", () => {
  it("REQ-RED-001: dos tramos vigentes del mismo ramal que comparten km se superponen", () => {
    expect(seSuperponen(tramo(), tramo({ kmDesde: 50, kmHasta: 150 }))).toBe(true);
    expect(seSuperponen(tramo(), tramo({ kmDesde: 30, kmHasta: 20 }))).toBe(true);
  });

  it("los tramos contiguos, los de otro ramal y los que no rigen a la vez no se superponen", () => {
    expect(seSuperponen(tramo(), tramo({ kmDesde: 100, kmHasta: 150 }))).toBe(false);
    expect(seSuperponen(tramo({ kmDesde: 100, kmHasta: 0 }), tramo({ kmDesde: 200, kmHasta: 100 }))).toBe(false);
    expect(seSuperponen(tramo(), tramo({ ramal: "f" }))).toBe(false);
    const anterior = tramo({ vigenteDesde: "2020-01-01", vigenteHasta: "2026-01-01" });
    expect(seSuperponen(anterior, tramo())).toBe(false);
    expect(seSuperponen(tramo(), anterior)).toBe(false);
    expect(seSuperponen(tramo({ vigenteDesde: "2020-01-01", vigenteHasta: "2026-01-02" }), tramo())).toBe(true);
  });

  it("buscarSuperpuesto devuelve el primero que choca, o nada", () => {
    const existentes = [
      { ...tramo({ kmDesde: 200, kmHasta: 300 }), id: "1" },
      { ...tramo(), id: "2" },
    ];
    expect(buscarSuperpuesto(existentes, tramo({ kmDesde: 90, kmHasta: 110 }))?.id).toBe("2");
    expect(buscarSuperpuesto(existentes, tramo({ kmDesde: 100, kmHasta: 200 }))).toBeUndefined();
  });
});

describe("situacionEnLaConcesion", () => {
  const tramos = [
    { ...tramo({ kmDesde: 0, kmHasta: 100, vigenteHasta: "2028-01-01" }), id: "1" },
    {
      ...tramo({
        kmDesde: 250,
        kmHasta: 150,
        origen: { tipo: "acto-de-afectacion", acto: "Resolución 9/2027", fecha: "2027-03-10" },
        vigenteDesde: "2027-03-10",
      }),
      id: "2",
    },
  ];

  it("REQ-RED-001: un km dentro de un tramo vigente a esa fecha cae en la concesión, con su tramo", () => {
    expect(situacionEnLaConcesion(tramos, { ramal: "c", km: 42.5, fecha: "2026-06-01" })).toEqual({
      dentro: true,
      tramo: tramos[0],
    });
    expect(situacionEnLaConcesion(tramos, { ramal: "c", km: 100, fecha: "2026-06-01" })).toMatchObject({
      dentro: true,
    });
    expect(situacionEnLaConcesion(tramos, { ramal: "c", km: 150, fecha: "2027-03-10" })).toEqual({
      dentro: true,
      tramo: tramos[1],
    });
  });

  it("REQ-RED-001: un km que no cae en un tramo concesionado vigente queda «fuera de la concesión»", () => {
    const fuera = { dentro: false, situacion: FUERA_DE_LA_CONCESION };
    expect(FUERA_DE_LA_CONCESION).toBe("fuera de la concesión");
    // En un hueco entre tramos.
    expect(situacionEnLaConcesion(tramos, { ramal: "c", km: 120, fecha: "2027-06-01" })).toEqual(fuera);
    // En otro ramal.
    expect(situacionEnLaConcesion(tramos, { ramal: "f", km: 42.5, fecha: "2026-06-01" })).toEqual(fuera);
    // Antes de que rija el tramo afectado y desde la baja del tramo del anexo I.
    expect(situacionEnLaConcesion(tramos, { ramal: "c", km: 200, fecha: "2027-03-09" })).toEqual(fuera);
    expect(situacionEnLaConcesion(tramos, { ramal: "c", km: 42.5, fecha: "2028-01-01" })).toEqual(fuera);
    // Más allá del último km por menos de un metro no alcanza: se compara a la milésima.
    expect(situacionEnLaConcesion(tramos, { ramal: "c", km: 100.0004, fecha: "2026-06-01" })).toMatchObject({
      dentro: true,
    });
    expect(situacionEnLaConcesion(tramos, { ramal: "c", km: 100.001, fecha: "2026-06-01" })).toEqual(fuera);
  });

  it("rechaza una ubicación con km o fecha inválidos", () => {
    expect(
      errorDe(() => situacionEnLaConcesion(tramos, { ramal: "c", km: Number.NaN, fecha: "2026-06-01" })),
    ).toMatchObject({ codigo: "ubicacion-invalida", estado: 400 });
    expect(camposDe(() => situacionEnLaConcesion(tramos, { ramal: "c", km: 1, fecha: "hoy" }))).toEqual(["fecha"]);
  });
});
