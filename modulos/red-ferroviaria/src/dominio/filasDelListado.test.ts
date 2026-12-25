import { describe, expect, it } from "vitest";
import { kmQueQuedanSinTramo } from "./elementosEncima.ts";
import { corregirFila, exigirLosQueSeSuperponen } from "./filasDelListado.ts";
import { analizarListadoDeRamales, type DatosDeFila } from "./listadoDeRamales.ts";

const fila: DatosDeFila = {
  ramal: "uc",
  entre: "A – B",
  kmDesde: 0,
  kmHasta: 50,
  longitudImpresa: 50,
  vias: 1,
  kmViaImpreso: 50,
  situacion: "en-operacion",
};
const t = (kmDesde: number, kmHasta: number) => ({ kmDesde, kmHasta });

describe("corregir una fila del listado", () => {
  it("REQ-RED-004: cambia solo lo que se manda, y un dato opcional se puede dejar sin dato", () => {
    expect(corregirFila(fila, { kmHasta: 45 })).toEqual({ ...fila, kmHasta: 45 });
    expect(corregirFila(fila, { entre: null, vias: null, kmViaImpreso: null })).toEqual({
      ...fila,
      entre: null,
      vias: null,
      kmViaImpreso: null,
    });
  });

  it("REQ-RED-004: los km van al metro, y no admite una fila sin largo ni una corrección que no cambia nada", () => {
    expect(() => corregirFila(fila, { kmDesde: 50.0004 })).toThrow(
      expect.objectContaining({ codigo: "fila-invalida" }),
    );
    expect(corregirFila(fila, { kmHasta: 45.0001 }).kmHasta).toBe(45);
    expect(() => corregirFila(fila, { longitudImpresa: -1 })).toThrow(
      expect.objectContaining({ codigo: "fila-invalida" }),
    );
    expect(() => corregirFila(fila, { kmHasta: 50 })).toThrow(expect.objectContaining({ codigo: "conflicto" }));
  });

  it("REQ-RED-002: en lugar de los tramos superpuestos, todos y solo esos", () => {
    const superpuestos = [
      { tramoId: "1", ...t(0, 10) },
      { tramoId: "2", ...t(10, 20) },
    ];
    expect(() => exigirLosQueSeSuperponen(superpuestos, ["1", "2"])).not.toThrow();
    expect(() => exigirLosQueSeSuperponen(superpuestos, ["1"])).toThrow(
      expect.objectContaining({
        codigo: "tramo-superpuesto",
        errores: [{ campo: "fila", mensaje: expect.any(String) }],
      }),
    );
    expect(() => exigirLosQueSeSuperponen(superpuestos, ["1", "2", "3"])).toThrow(
      expect.objectContaining({ codigo: "conflicto" }),
    );
  });
});

describe("lo que queda sin tramo", () => {
  it("REQ-RED-007: los km de un segmento que solo cubría el tramo que sale", () => {
    expect(kmQueQuedanSinTramo(t(10, 20), [t(0, 50)], [])).toEqual(t(10, 20));
    expect(kmQueQuedanSinTramo(t(20, 10), [t(50, 0)], [t(0, 15)])).toEqual(t(15, 20));
    // Entre dos tramos que siguen, y el primer pedazo si son dos.
    expect(kmQueQuedanSinTramo(t(0, 50), [t(0, 50)], [t(0, 10), t(40, 50)])).toEqual(t(10, 40));
    expect(kmQueQuedanSinTramo(t(0, 50), [t(0, 50)], [t(10, 40)])).toEqual(t(0, 10));
  });

  it("REQ-RED-007: no cuenta lo que ya estaba fuera de todo tramo ni lo que solo toca el extremo", () => {
    expect(kmQueQuedanSinTramo(t(10, 20), [t(0, 50)], [t(0, 30)])).toBeNull();
    expect(kmQueQuedanSinTramo(t(60, 70), [t(0, 50)], [])).toBeNull();
    expect(kmQueQuedanSinTramo(t(50, 70), [t(0, 50)], [])).toBeNull();
    expect(kmQueQuedanSinTramo(t(40, 70), [t(0, 50)], [])).toEqual(t(40, 50));
  });
});

describe("importar otra vez una fila ya decidida", () => {
  const contenido = (...filas: string[]) =>
    ["pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion", ...filas, ""].join("\n");
  const impresa = "21;1;UC;A – B;0,000;50,000;50,000;1;50,000;en operación";

  it("REQ-RED-004: la corregida vale como quedó y se observa; la que ya viene corregida no se toca", () => {
    const vigente = { ...fila, kmHasta: 40, longitudImpresa: 40, kmViaImpreso: 40 };
    const analizar = (texto: string) =>
      analizarListadoDeRamales({ archivo: "r.csv", contenido: contenido(texto) }, [], () => ({
        original: fila,
        vigente,
        tramoId: "7",
        tramoDadoDeBaja: false,
        superpuestaCon: null,
      }));
    const vieja = analizar(impresa);
    expect(vieja.tramos).toMatchObject([{ codigoDeRamal: "UC", kmHasta: 40, longitud: 40, texto: impresa }]);
    expect(vieja.entradas.map((x) => x.motivo)).toEqual(["fila-corregida"]);
    const nueva = analizar("21;1;UC;A – B;0,000;40,000;40,000;1;40,000;en operación");
    expect(nueva.tramos).toMatchObject([{ kmHasta: 40 }]);
    expect(nueva.entradas).toEqual([]);
  });

  it("REQ-RED-002: la que se quedó sin tramo no le ocupa los km a otra del mismo archivo", () => {
    const cuerpo = contenido(impresa, "21;2;UC;A – C;0,000;55,000;55,000;;;en operación");
    const sinDecidir = analizarListadoDeRamales({ archivo: "r.csv", contenido: cuerpo }, []);
    expect(sinDecidir.entradas).toMatchObject([{ fila: 2, motivo: "superposicion" }]);
    const decidida = analizarListadoDeRamales({ archivo: "r.csv", contenido: cuerpo }, [], ({ fila: n }) =>
      n === 1
        ? { original: fila, vigente: fila, tramoId: null, tramoDadoDeBaja: true, superpuestaCon: null }
        : undefined,
    );
    expect(decidida.entradas).toMatchObject([{ fila: 1, motivo: "fila-sin-tramo" }]);
    expect(decidida.tramos).toMatchObject([{ origen: { fila: 2 } }]);
  });
});
