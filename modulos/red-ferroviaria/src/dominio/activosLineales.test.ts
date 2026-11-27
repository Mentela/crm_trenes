import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  analizarActivosLineales,
  cerrarInformeDeActivosLineales,
  columnasDeActivosLineales,
  leerCampoDeSuperestructura,
  superestructuraSinDatoPorLinea,
} from "./activosLineales.ts";

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const encabezado = (linea: string) => columnasDeActivosLineales(linea).join(";");

const analizar = (linea: string, filas: string[]) =>
  analizarActivosLineales({
    linea,
    archivo: "activos lineales",
    contenido: [encabezado(linea), ...filas].join("\n"),
  });

describe("columnasDeActivosLineales", () => {
  it("REQ-RED-011: cada línea tiene las columnas que imprime su listado de activos lineales", () => {
    expect(columnasDeActivosLineales("belgrano")).toEqual([
      "pagina",
      "fila",
      "ramal",
      "via",
      "km_desde",
      "km_hasta",
      "longitud",
      "tramo",
      "situacion",
      "tipo_durmiente",
      "fijaciones",
      "perfil_riel",
      "largo_barra",
      "balasto",
      "toneladas_por_eje",
    ]);
    expect(columnasDeActivosLineales("san-martin")).toContain("division");
    expect(columnasDeActivosLineales("urquiza")).toEqual(
      expect.arrayContaining(["conservacion", "durmientes_por_km", "categoria", "corredor"]),
    );
    expect(errorDe(() => columnasDeActivosLineales("roca")).codigo).toBe("importacion-invalida");
    // El encabezado de otra línea no se lee: no se adivina qué columna es cuál.
    expect(
      errorDe(() =>
        analizarActivosLineales({ linea: "urquiza", archivo: "x", contenido: `${encabezado("belgrano")}\n` }),
      ).codigo,
    ).toBe("planilla-invalida");
  });
});

describe("leerCampoDeSuperestructura", () => {
  it("REQ-RED-011: «No Informa» y la celda vacía quedan «sin dato» con el texto original; el resto, como se imprime", () => {
    expect(leerCampoDeSuperestructura("Hormigón")).toBe("Hormigón");
    expect(leerCampoDeSuperestructura("  50,6 kg/m ")).toBe("50,6 kg/m");
    expect(leerCampoDeSuperestructura("No Informa")).toEqual({ sinDato: true, texto: "No Informa" });
    expect(leerCampoDeSuperestructura("NO INFORMA")).toEqual({ sinDato: true, texto: "NO INFORMA" });
    expect(leerCampoDeSuperestructura("S/D")).toEqual({ sinDato: true, texto: "S/D" });
    expect(leerCampoDeSuperestructura("-")).toEqual({ sinDato: true, texto: "-" });
    expect(leerCampoDeSuperestructura("")).toEqual({ sinDato: true, texto: "" });
  });
});

describe("analizarActivosLineales", () => {
  it("REQ-RED-011: cada fila da un segmento de superestructura que conserva todos los campos impresos", () => {
    const texto =
      "24;1;C;;973,140;976,203;3,063;Rosario de la Frontera – Metán;Operativo;Madera;Tirafondo;UIC54E1;RLS;Piedra;20";
    const { filas, entradas } = analizar("belgrano", [texto]);
    expect(entradas).toEqual([]);
    expect(filas).toEqual([
      {
        lineaDelArchivo: 2,
        texto,
        origen: { archivo: "activos lineales", pagina: 24, fila: 1 },
        codigoDeRamal: "C",
        ramal: "c",
        via: "unica",
        kmDesde: 973.14,
        kmHasta: 976.203,
        longitud: 3.063,
        longitudImpresa: 3.063,
        valor: {
          tramo: "Rosario de la Frontera – Metán",
          situacion: "Operativo",
          "tipo-durmiente": "Madera",
          fijaciones: "Tirafondo",
          "perfil-riel": "UIC54E1",
          "largo-barra": "RLS",
          balasto: "Piedra",
          "toneladas-por-eje": "20",
        },
        observaciones: [],
      },
    ]);
  });

  it("REQ-RED-011: un campo de la superestructura sin dato se carga observado, con su texto original en el informe", () => {
    const { filas, entradas } = analizar("urquiza", [
      "24;3;UC;;100,000;120,000;20,000;3;Troncal;U.(B);Federal – Chajarí;Bueno;Piedra;42,18;1.500;No Informa",
      "24;4;UC;;120,000;130,000;;3;Troncal;U.(B);Chajarí – Monte Caseros;;Piedra;42,18;;20",
    ]);
    expect(filas.map((f) => f.valor["toneladas-por-eje"])).toEqual([{ sinDato: true, texto: "No Informa" }, "20"]);
    expect(filas[1]?.valor.conservacion).toEqual({ sinDato: true, texto: "" });
    expect(filas.map((f) => f.observaciones)).toEqual([["valor-no-reconocido"], ["sin-dato"]]);
    expect(entradas.map((e) => [e.fila, e.estado, e.motivo, e.detalle])).toEqual([
      [3, "observada", "valor-no-reconocido", "Toneladas por eje: «No Informa» queda sin dato"],
      [4, "observada", "sin-dato", "Conservación: celda vacía; Durmientes por km: celda vacía"],
    ]);
  });

  it("REQ-RED-011: rechaza la fila sin ramal, con progresivas inválidas, de largo cero, con otra vía o superpuesta", () => {
    const { filas, entradas } = analizar("san-martin", [
      "26;1;SM;;0,000;10,000;;31;Retiro – Pilar;Operativo;Hormigón;W14;54E1;RLS;Piedra;20",
      "26;2;;;10,000;20,000;;31;Sin ramal;Operativo;Madera;Clavo;;;;",
      "26;3;SM;;diez;20,000;;31;Progresivas;Operativo;Madera;Clavo;;;;",
      "26;4;SM;;20,000;20,000;;31;Largo cero;Operativo;Madera;Clavo;;;;",
      "26;5;SM;par;20,000;30,000;;31;Vía rara;Operativo;Madera;Clavo;;;;",
      "26;6;SM;;5,000;15,000;;31;Superpuesta;Operativo;Madera;Clavo;;;;",
      "26;7;SM;asc;10,000;20,000;;32;Doble vía ascendente;Operativo;Madera;Clavo;45;18 m;Piedra;20",
      "26;8;SM;desc;10,000;20,000;;32;Doble vía descendente;Operativo;Madera;Clavo;45;18 m;Piedra;20",
    ]);
    expect(filas.map((f) => [f.origen.fila, f.via])).toEqual([
      [1, "unica"],
      [7, "ascendente"],
      [8, "descendente"],
    ]);
    expect(entradas.filter((e) => e.estado === "rechazada").map((e) => [e.fila, e.motivo])).toEqual([
      [2, "sin-ramal"],
      [3, "progresiva-invalida"],
      [4, "longitud-cero"],
      [5, "valor-no-reconocido"],
      [6, "superposicion"],
    ]);
  });

  it("REQ-RED-011: el informe cuenta las filas leídas, cargadas, observadas y rechazadas, y saca las que rechazó la base", () => {
    const analizado = analizar("belgrano", [
      "24;1;C;;0,000;10,000;10,000;A – B;Operativo;Madera;Clavo;45;18 m;Piedra;20",
      "24;2;C;;10,000;20,000;9,000;B – C;Operativo;Madera;Clavo;No Informa;18 m;Piedra;20",
      "24;3;;;20,000;30,000;10,000;Sin ramal;Operativo;Madera;Clavo;45;18 m;Piedra;20",
    ]);
    const { filas, informe } = cerrarInformeDeActivosLineales(analizado, [
      { lineaDelArchivo: 2, motivo: "ramal-desconocido", detalle: "El ramal c no está en la red" },
    ]);
    expect(filas.map((f) => f.origen.fila)).toEqual([2]);
    expect(informe).toMatchObject({
      archivo: "activos lineales",
      linea: "belgrano",
      filas: { leidas: 3, cargadas: 1, observadas: 1, rechazadas: 2 },
    });
    expect(informe.entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [1, "rechazada", "ramal-desconocido"],
      [2, "observada", "longitud-distinta"],
      [2, "observada", "valor-no-reconocido"],
      [3, "rechazada", "sin-ramal"],
    ]);
  });
});

describe("superestructuraSinDatoPorLinea", () => {
  const tramo = (ramal: string, kmDesde: number, kmHasta: number, linea = "urquiza") => ({
    tramoId: `${ramal}-${kmDesde}`,
    linea,
    ramal,
    kmDesde,
    kmHasta,
    vigenteDesde: "2026-01-01",
    vigenteHasta: null,
  });
  const segmento = (
    ramal: string,
    kmDesde: number,
    kmHasta: number,
    valor: Record<string, string | { sinDato: true; texto: string }>,
    via: "unica" | "ascendente" | "descendente" = "unica",
  ) => ({
    segmentoId: `s-${ramal}-${kmDesde}-${via}`,
    capa: "superestructura" as const,
    ramal,
    via,
    kmDesde,
    kmHasta,
    valor,
    vigenteDesde: "2026-01-01",
    vigenteHasta: null,
  });

  it("REQ-RED-011: lista por línea los km operativos con un campo de superestructura sin dato o sin segmento", () => {
    const listado = superestructuraSinDatoPorLinea(
      [tramo("uc", 100, 200), tramo("u2", 0, 10)],
      [
        segmento("uc", 100, 150, { balasto: "Piedra", "toneladas-por-eje": { sinDato: true, texto: "No Informa" } }),
        segmento("uc", 150, 180, { balasto: "Piedra", nombre: { sinDato: true, texto: "" } }),
        // Fuera del tramo operativo: no cuenta.
        segmento("uc", 200, 260, { balasto: { sinDato: true, texto: "" } }),
        segmento("u2", 0, 10, { balasto: "Ripio" }),
      ],
      "2026-06-01",
    );
    expect(listado).toEqual([
      {
        linea: "urquiza",
        km: 70,
        segmentos: [
          {
            tramoId: "uc-100",
            ramal: "uc",
            via: "unica",
            kmDesde: 100,
            kmHasta: 150,
            longitud: 50,
            segmentoId: "s-uc-100-unica",
            motivo: "campos-sin-dato",
            camposSinDato: [{ campo: "toneladas-por-eje", texto: "No Informa" }],
          },
          {
            tramoId: "uc-100",
            ramal: "uc",
            via: null,
            kmDesde: 180,
            kmHasta: 200,
            longitud: 20,
            segmentoId: null,
            motivo: "sin-segmento",
            camposSinDato: [],
          },
        ],
      },
    ]);
  });

  it("REQ-RED-011: una línea con toda su superestructura cargada sale con 0 km; en doble vía cada vía cuenta", () => {
    const listado = superestructuraSinDatoPorLinea(
      [tramo("sm", 0, 10, "san-martin")],
      [
        segmento("sm", 0, 10, { balasto: { sinDato: true, texto: "S/D" } }, "ascendente"),
        segmento("sm", 0, 10, { balasto: { sinDato: true, texto: "S/D" } }, "descendente"),
      ],
      "2026-06-01",
    );
    expect(listado).toMatchObject([{ linea: "san-martin", km: 20 }]);
    expect(
      superestructuraSinDatoPorLinea(
        [tramo("sm", 0, 10, "san-martin")],
        [segmento("sm", 0, 10, { balasto: "P" })],
        "2026-06-01",
      ),
    ).toEqual([{ linea: "san-martin", km: 0, segmentos: [] }]);
  });
});
