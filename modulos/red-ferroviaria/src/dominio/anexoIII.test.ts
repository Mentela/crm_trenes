import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { analizarAnexoIII, cerrarInformeDelAnexoIII, columnasDelAnexoIII } from "./anexoIII.ts";

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const BELGRANO =
  "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_concesionario";
const MINIMA =
  "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima";

const analizar = (linea: string, filas: string[], encabezado = linea === "belgrano" ? BELGRANO : MINIMA) =>
  analizarAnexoIII({ linea, archivo: "anexo III", contenido: [encabezado, ...filas].join("\n") });

describe("columnasDelAnexoIII", () => {
  it("REQ-RED-009: la clase exigida sale de la columna que corresponde a la línea", () => {
    expect(columnasDelAnexoIII("belgrano").at(-1)).toBe("clase_concesionario");
    expect(columnasDelAnexoIII("san-martin").at(-1)).toBe("clase_minima");
    expect(columnasDelAnexoIII("urquiza").at(-1)).toBe("clase_minima");
    expect(errorDe(() => columnasDelAnexoIII("roca")).codigo).toBe("importacion-invalida");
    // Una planilla de Belgrano con la columna de San Martín y Urquiza no se lee: la exigida no se toma de otra columna.
    expect(errorDe(() => analizar("belgrano", [], MINIMA)).codigo).toBe("planilla-invalida");
    expect(errorDe(() => analizar("urquiza", [], BELGRANO)).codigo).toBe("planilla-invalida");
  });
});

describe("analizarAnexoIII", () => {
  it("REQ-RED-008: cada fila da un segmento por capa (clase, velocidad, carga, intervención) con sus km", () => {
    const { filas, entradas } = analizar("urquiza", [
      "527;3;UC;Zárate – San Martín;;12,500;1.034,250;1.021,750;20;45;III;Mant.;III",
    ]);
    expect(entradas).toEqual([]);
    expect(filas).toEqual([
      {
        lineaDelArchivo: 2,
        texto: "527;3;UC;Zárate – San Martín;;12,500;1.034,250;1.021,750;20;45;III;Mant.;III",
        origen: { archivo: "anexo III", pagina: 527, fila: 3 },
        codigoDeRamal: "UC",
        ramal: "uc",
        sector: "Zárate – San Martín",
        via: "unica",
        kmDesde: 12.5,
        kmHasta: 1034.25,
        longitud: 1021.75,
        longitudImpresa: 1021.75,
        valores: {
          clase: { recibida: null, actual: "III", exigida: "III" },
          velocidad: { kmPorHora: 45 },
          "carga-por-eje": { toneladas: 20 },
          intervencion: { intervencion: "mantenimiento" },
        },
        observaciones: [],
      },
    ]);
  });

  it("REQ-RED-009: lee la clase actual, la exigida y cada intervención (Mant., ML, MP, Renov., Vía Renovada)", () => {
    const { filas } = analizar("belgrano", [
      "511;1;C;San Francisco – El Tío;;0;10;10;;20;II;ML;III",
      "511;2;C;;;10;20;10;;30;III;MP;IV",
      "511;3;C;;;20;30;10;;30;III;Renov.;IV",
      "511;4;F4;Circunvalar Santa Fe;;0;5;5;;;;Vía Renovada;IV",
      "511;5;C;;;30;40;10;;30;IV;mantenimiento;ii",
    ]);
    expect(filas.map((f) => [f.valores.clase, f.valores.intervencion?.intervencion])).toEqual([
      [{ recibida: null, actual: "II", exigida: "III" }, "mejoramiento-liviano"],
      [{ recibida: null, actual: "III", exigida: "IV" }, "mejoramiento-pesado"],
      [{ recibida: null, actual: "III", exigida: "IV" }, "renovacion"],
      [{ recibida: null, actual: null, exigida: "IV" }, "via-renovada"],
      [{ recibida: null, actual: "IV", exigida: "II" }, "mantenimiento"],
    ]);
    // Belgrano no imprime toneladas por eje: no es un dato que falte en la fila.
    expect(filas[0]?.observaciones).toEqual([]);
    // Circunvalar Santa Fe en obra: sin velocidad ni clase actual, queda sin dato (observada) y sin capa de velocidad.
    expect(filas[3]?.valores.velocidad).toBeUndefined();
    expect(filas[3]?.observaciones).toEqual(["sin-dato"]);
  });

  it("REQ-RED-008: lo que falta o no se reconoce queda sin dato y en el informe con su texto; la fila se carga igual", () => {
    const { filas, entradas } = analizar("san-martin", [
      "523;1;SME;Pilar – D. Cabred;asc;56,100;112,500;56,400;20;40;Según Mant. SOFSA;Mant.;III",
      "523;2;SME;Pilar – D. Cabred;desc;223,023;112,500;110,523;;35;III;ML;III",
    ]);
    expect(filas.map((f) => f.via)).toEqual(["ascendente", "descendente"]);
    expect(filas[0]?.valores.clase).toEqual({ recibida: null, actual: null, exigida: "III" });
    expect(filas[1]?.valores["carga-por-eje"]).toBeUndefined();
    expect(entradas.map((e) => [e.lineaDelArchivo, e.estado, e.motivo])).toEqual([
      [2, "observada", "valor-no-reconocido"],
      [3, "observada", "sin-dato"],
    ]);
    expect(entradas[0]?.detalle).toContain("Según Mant. SOFSA");
    expect(entradas[0]?.texto).toBe(
      "523;1;SME;Pilar – D. Cabred;asc;56,100;112,500;56,400;20;40;Según Mant. SOFSA;Mant.;III",
    );
  });

  it("REQ-RED-008: rechaza la fila sin ramal, de longitud cero, con progresivas inválidas, sin atributos o superpuesta", () => {
    const { filas, entradas } = analizar("urquiza", [
      "527;1;;Sin código;;0;10;10;20;45;III;Mant.;III",
      "527;2;UC;;;568,000;568,000;0,000;20;45;III;Mant.;III",
      "527;3;UC;;;abc;10;10;20;45;III;Mant.;III",
      "527;4;UG;La Carolina;;0;1,290;1,29;;;;;",
      "527;5;UC;;;0;10;10;20;45;III;Mant.;III",
      "527;6;UC;;;5;15;10;20;45;III;Mant.;III",
      "527;7;UC;;lateral;20;30;10;20;45;III;Mant.;III",
      "527;8;UC;;;30;40;12;20;45;III;Mant.;III",
    ]);
    expect(entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [1, "rechazada", "sin-ramal"],
      [2, "rechazada", "longitud-cero"],
      [3, "rechazada", "progresiva-invalida"],
      [4, "rechazada", "sin-dato"],
      [6, "rechazada", "superposicion"],
      [7, "rechazada", "valor-no-reconocido"],
      [8, "observada", "longitud-distinta"],
    ]);
    expect(filas.map((f) => f.origen.fila)).toEqual([5, 8]);
  });
});

describe("cerrarInformeDelAnexoIII", () => {
  it("REQ-RED-008: el informe cuenta filas y segmentos por capa, con los rechazos que salen de la base", () => {
    const analizado = analizar("urquiza", [
      "527;1;UC;;;0;10;10;20;45;III;Mant.;III",
      "527;2;UC;;;10;20;10;;45;III;Mant.;III",
      "527;3;UX;;;0;10;10;20;45;III;Mant.;III",
    ]);
    const { filas, informe } = cerrarInformeDelAnexoIII(analizado, [
      { lineaDelArchivo: 4, motivo: "ramal-desconocido", detalle: "El ramal ux no está en la red" },
    ]);
    expect(filas.map((f) => f.origen.fila)).toEqual([1, 2]);
    expect(informe).toMatchObject({
      archivo: "anexo III",
      linea: "urquiza",
      filas: { leidas: 3, cargadas: 2, observadas: 1, rechazadas: 1 },
      segmentos: { clase: 2, velocidad: 2, "carga-por-eje": 1, superestructura: 0, intervencion: 2, regimen: 0 },
    });
    expect(informe.entradas.map((e) => [e.archivo, e.fila, e.motivo])).toEqual([
      ["anexo III", 2, "sin-dato"],
      ["anexo III", 3, "ramal-desconocido"],
    ]);
  });
});
