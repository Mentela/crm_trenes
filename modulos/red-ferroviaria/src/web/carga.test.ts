import { describe, expect, it } from "vitest";
import {
  cifrasDe,
  entradasDelInforme,
  filasParaRelevar,
  filtrarEntradas,
  huecosDelInforme,
  importacionDeLaRuta,
  rutaDelInforme,
  textoDeMotivo,
  totalesDelInforme,
  vistaDeTotal,
} from "./carga.ts";
import { HUECOS, informeDeRamales, SIN_DATO } from "./datosDelMapa.test-utils.ts";

describe("el informe de carga: del informe guardado a la pantalla", () => {
  const { informe } = informeDeRamales();

  it("REQ-RED-004: las filas rechazadas y observadas, con su motivo en palabras y filtradas por estado", () => {
    const entradas = entradasDelInforme(informe);
    expect(entradas.map((e) => [e.lineaDelArchivo, e.estado, textoDeMotivo(e.motivo)])).toEqual([
      [3, "rechazada", "Sin ramal"],
      [7, "observada", "La longitud impresa no cierra"],
    ]);
    expect(filtrarEntradas(entradas, "observada").map((e) => e.lineaDelArchivo)).toEqual([7]);
    expect(filtrarEntradas(entradas, "todas")).toHaveLength(2);
    // Un informe sin entradas o con basura no rompe la pantalla.
    expect(entradasDelInforme({ entradas: [null, { estado: "otra" }] })).toEqual([]);
    expect(entradasDelInforme({})).toEqual([]);
    expect(textoDeMotivo("motivo-nuevo")).toBe("motivo-nuevo");
  });

  it("REQ-RED-004: los totales impresos contra los calculados dicen si cierran", () => {
    const totales = totalesDelInforme(informe);
    expect(totales.map((t) => [t.nombre, t.impreso, t.calculado, vistaDeTotal(t).texto])).toEqual([
      ["Km de ramal en operación", 120.5, 120.5, "Cierra"],
      ["Km de ramal", 300, 299.25, "No cierra"],
      ["Km de vía", null, 310, "Sin total impreso"],
    ]);
    expect(vistaDeTotal({ impreso: 3, calculado: null, diferencia: null }).texto).toBe("Sin calcular");
    expect(totalesDelInforme({ totales: 3 })).toEqual([]);
  });

  it("REQ-RED-004: los huecos entre tramos y las cifras del resumen en su orden", () => {
    expect(huecosDelInforme(informe)).toEqual([{ ramal: "c3", kmDesde: 40, kmHasta: 45, longitud: 5 }]);
    expect(huecosDelInforme({ huecos: "no" })).toEqual([]);
    expect(cifrasDe({ rechazadas: 1, leidas: 10, cargadas: 8, observadas: 1, nuevas: 2 }).map((c) => c.nombre)).toEqual(
      ["Leídas", "Cargadas", "Observadas", "Rechazadas", "nuevas"],
    );
  });

  it("la dirección del informe lleva el id y solo acepta ids de la API", () => {
    expect(rutaDelInforme("12")).toBe("/modulos/red/carga/12");
    expect(importacionDeLaRuta({ importacionId: "12" })).toBe("12");
    expect(importacionDeLaRuta({ importacionId: "x" })).toBeNull();
    expect(importacionDeLaRuta({})).toBeNull();
  });

  it("REQ-RED-008: lo que falta relevar en una tabla, sin las filas en cero", () => {
    const filas = filasParaRelevar(HUECOS, SIN_DATO);
    expect(filas.map((f) => [f.que, f.linea, f.cantidad, f.km])).toEqual([
      ["Km sin clase de vía", "belgrano", 1, 40],
      ["Km sin jurisdicción", null, 1, 10],
      ["Km con la superestructura sin dato", "belgrano", 1, 12.5],
      ["Pasos a nivel con datos sin relevar", "belgrano", 2, null],
    ]);
    expect(filas[3]?.items.map((i) => [i.ramal, i.kmDesde, i.detalle])).toEqual([
      ["c3", 12.3, "proteccion"],
      ["c3", 15, "tipo, caracter"],
    ]);
    expect(filas[2]?.items[0]?.detalle).toBe("Vía ascendente");
  });
});
