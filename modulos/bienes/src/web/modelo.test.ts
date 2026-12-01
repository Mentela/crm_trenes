import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ESTADOS_DE_TRAMO } from "../dominio/capa.ts";
import { EXISTENCIAS } from "../dominio/relevamiento.ts";
import {
  agruparCapa,
  consultaDe,
  descripcionDelRamal,
  fechaCorta,
  fechaDeInstante,
  type ItemDeLaCapa,
  kmCorto,
  MARCA_DE_ESTADO,
  NOMBRE_DE_CLASE,
  NOMBRE_DE_TIPO,
  posicionEn,
  rangoDeKm,
  resumenDeExistencias,
  textoDeSituacion,
  ubicacionDe,
  VISTA_DE_ESTADO,
  VISTA_DE_EXISTENCIA,
} from "./modelo.ts";

const item = (cambios: Partial<ItemDeLaCapa>): ItemDeLaCapa => ({
  bienId: "bie_1",
  clase: "transferido",
  tipo: "via",
  descripcion: "Vía",
  linea: "belgrano",
  ramal: "c3",
  km: 10,
  actoDeAfectacion: null,
  tramo: { tramoId: "trm_c3", kmDesde: 0, kmHasta: 100 },
  situacion: "en-operacion",
  estado: "en_operacion",
  ...cambios,
});

describe("formatos de la Argentina", () => {
  it("km con coma decimal y tres decimales; fechas dd/mm/aaaa", () => {
    expect(kmCorto(150.25)).toBe("150,250");
    expect(kmCorto(1234.5)).toBe("1234,500");
    expect(fechaCorta("2027-03-01")).toBe("01/03/2027");
    expect(fechaCorta(null)).toBe("—");
  });

  it("un instante se lee con la fecha de la Argentina (UTC−3)", () => {
    expect(fechaDeInstante("2027-03-02T02:30:00.000Z")).toBe("01/03/2027");
    expect(fechaDeInstante("2027-03-02T03:00:00.000Z")).toBe("02/03/2027");
  });
});

describe("textos del dominio", () => {
  it("cada clase y cada tipo tienen su nombre", () => {
    expect(NOMBRE_DE_CLASE.resultante_de_obra).toBe("Resultante de obra");
    expect(NOMBRE_DE_TIPO.maquina_vial).toBe("Máquina vial");
  });

  it("REQ-BIE-008: cada estado del tramo tiene su marca, distinta de las otras: no se distingue solo por el color (WCAG 1.4.1)", () => {
    expect(Object.keys(MARCA_DE_ESTADO)).toEqual([...ESTADOS_DE_TRAMO]);
    expect(new Set(Object.values(MARCA_DE_ESTADO)).size).toBe(ESTADOS_DE_TRAMO.length);
    expect(MARCA_DE_ESTADO.en_operacion).toBe("lisa");
    expect(MARCA_DE_ESTADO.fuera_de_la_concesion).toBe("rombo");
  });

  it("REQ-BIE-008: cada marca tiene su dibujo en bienes.css, con algo más que el color y distinto del de las otras", () => {
    const css = readFileSync(path.join(import.meta.dirname, "bienes.css"), "utf8");
    const reglas = Object.values(MARCA_DE_ESTADO).map((marca) => {
      const regla = css.match(new RegExp(`\\.capa__marca--${marca}\\s*\\{([^}]*)\\}`))?.[1];
      expect(regla, `falta .capa__marca--${marca} en bienes.css`).toBeDefined();
      return [marca, (regla ?? "").replace(/\s+/g, " ").trim()] as const;
    });
    // Solo una marca es un relleno liso; cada una de las otras se dibuja con algo que no es un color: un degradado
    // (rayas o puntos), un contorno o una forma.
    const conDibujo = reglas.filter(([, regla]) => /gradient\(|box-shadow|transform/.test(regla)).map(([m]) => m);
    expect(conDibujo).toEqual(["rayada", "punteada", "rombo", "contorno"]);
    expect(new Set(reglas.map(([, regla]) => regla)).size).toBe(reglas.length);
  });

  it("REQ-BIE-008: cada estado del tramo se dice en palabras y con un tono de insignia", () => {
    expect(VISTA_DE_ESTADO.en_operacion).toEqual({ texto: "En operación", tono: "exito" });
    expect(VISTA_DE_ESTADO.sin_operacion).toEqual({ texto: "Sin operación", tono: "alerta" });
    expect(VISTA_DE_ESTADO.en_traspaso).toEqual({ texto: "En traspaso", tono: "info" });
    expect(VISTA_DE_ESTADO.fuera_de_la_concesion).toEqual({ texto: "Fuera de la concesión", tono: "neutro" });
    expect(VISTA_DE_ESTADO.sin_situacion.texto).toBe("Sin situación registrada");
  });

  it("la existencia del relevamiento se dice en palabras", () => {
    expect(VISTA_DE_EXISTENCIA.no_relevada).toEqual({ texto: "Sin relevar", tono: "neutro" });
    expect(VISTA_DE_EXISTENCIA.faltante.tono).toBe("alerta");
  });
});

describe("ubicación de un bien", () => {
  it("por ramal y km, por coordenadas o por línea", () => {
    expect(ubicacionDe({ linea: "belgrano", ramal: "c3", km: 10.5, coordenadas: null })).toBe("C3 · km 10,500");
    expect(ubicacionDe({ linea: "belgrano", ramal: null, km: null, coordenadas: { lat: -26.8, lon: -65.2 } })).toBe(
      "lat -26,80000 · lon -65,20000",
    );
    expect(ubicacionDe({ linea: "san-martin", ramal: null, km: null, coordenadas: null })).toBe("Línea San Martín");
    expect(ubicacionDe({ linea: "otra", ramal: null, km: null, coordenadas: null })).toBe("Línea otra");
  });
});

describe("consulta a la API", () => {
  it("arma la query sin los filtros vacíos", () => {
    expect(consultaDe({ fecha: "2027-03-01", linea: null, ramal: "c3", clase: "", despuesDe: undefined })).toBe(
      "?fecha=2027-03-01&ramal=c3",
    );
    expect(consultaDe({ linea: null })).toBe("");
  });
});

describe("resumen del relevamiento", () => {
  it("cuenta verificados, faltantes y sin relevar", () => {
    expect(
      resumenDeExistencias([
        { existencia: "verificada" },
        { existencia: "no_relevada" },
        { existencia: "no_relevada" },
      ]),
    ).toEqual({ verificada: 1, faltante: 0, no_relevada: 2 });
  });
});

describe("capa: tramos por ramal", () => {
  it("REQ-BIE-008: agrupa los bienes por línea y ramal y, dentro, por tramo con su estado, en orden de km", () => {
    const ramales = agruparCapa([
      item({ bienId: "b2", km: 150, tramo: { tramoId: "trm_c3b", kmDesde: 100, kmHasta: 200 }, estado: "en_traspaso" }),
      item({ bienId: "b1", km: 10 }),
      item({ bienId: "b3", km: 20 }),
      item({ bienId: "b4", km: 250, tramo: null, situacion: null, estado: "fuera_de_la_concesion" }),
      item({ bienId: "b5", km: 260, tramo: null, situacion: null, estado: "fuera_de_la_concesion" }),
      item({
        bienId: "b6",
        linea: "urquiza",
        ramal: "u1",
        km: 5,
        tramo: { tramoId: "trm_u1", kmDesde: 0, kmHasta: 50 },
      }),
      item({ bienId: "b7", ramal: "c14", km: 1, tramo: { tramoId: "trm_c14", kmDesde: 0, kmHasta: 500 } }),
    ]);
    expect(ramales.map((r) => r.clave)).toEqual(["belgrano|c3", "belgrano|c14", "urquiza|u1"]);
    const c3 = ramales[0];
    expect(c3?.kmDesde).toBe(0);
    expect(c3?.kmHasta).toBe(260);
    expect(c3?.tramos.map((t) => [t.clave, t.estado, t.kmDesde, t.kmHasta, t.bienes.map((b) => b.bienId)])).toEqual([
      ["trm_c3", "en_operacion", 0, 100, ["b1", "b3"]],
      ["trm_c3b", "en_traspaso", 100, 200, ["b2"]],
      ["fuera|c3|250", "fuera_de_la_concesion", 250, 250, ["b4"]],
      ["fuera|c3|260", "fuera_de_la_concesion", 260, 260, ["b5"]],
    ]);
  });

  it("REQ-BIE-008: los bienes fuera de la concesión se muestran por km, sin un rango que tape el tramo concesionado del medio", () => {
    const fuera = { tramo: null, situacion: null, estado: "fuera_de_la_concesion" } as const;
    const [ramal] = agruparCapa([
      item({ bienId: "antes", km: 20, ...fuera }),
      item({ bienId: "otro-antes", km: 20, ...fuera }),
      item({ bienId: "dentro", km: 70, tramo: { tramoId: "trm_c3", kmDesde: 50, kmHasta: 100 } }),
      item({ bienId: "despues", km: 150, ...fuera }),
    ]);
    expect(ramal?.tramos.map((t) => [t.estado, t.kmDesde, t.kmHasta, t.bienes.map((b) => b.bienId)])).toEqual([
      ["fuera_de_la_concesion", 20, 20, ["antes", "otro-antes"]],
      ["en_operacion", 50, 100, ["dentro"]],
      ["fuera_de_la_concesion", 150, 150, ["despues"]],
    ]);
    // Ningún tramo fuera de la concesión se superpone con el concesionado.
    const concesionado = ramal?.tramos.find((t) => t.estado === "en_operacion");
    for (const t of ramal?.tramos.filter((t) => t.estado === "fuera_de_la_concesion") ?? []) {
      expect(t.kmHasta < (concesionado?.kmDesde ?? 0) || t.kmDesde > (concesionado?.kmHasta ?? 0)).toBe(true);
    }
    expect(ramal && descripcionDelRamal(ramal)).toBe(
      "Ramal C3 de Belgrano, del km 20,000 al 150,000: km 20,000 fuera de la concesión (2 bienes); " +
        "km 50,000 a 100,000 en operación (1 bien); km 150,000 fuera de la concesión (1 bien)",
    );
  });

  it("acepta tramos con progresivas descendentes", () => {
    const [ramal] = agruparCapa([item({ km: 30, tramo: { tramoId: "t", kmDesde: 80, kmHasta: 20 } })]);
    expect(ramal?.tramos[0]).toMatchObject({ kmDesde: 20, kmHasta: 80 });
  });

  it("la posición en la tira va de 0 a 100 % y no se sale aunque el ramal mida cero", () => {
    expect(posicionEn(50, 0, 200)).toBe(25);
    expect(posicionEn(-10, 0, 200)).toBe(0);
    expect(posicionEn(300, 0, 200)).toBe(100);
    expect(posicionEn(5, 5, 5)).toBe(50);
  });
});

describe("capa: textos", () => {
  it("un rango de km o un punto", () => {
    expect(rangoDeKm(0, 100)).toBe("km 0,000 a 100,000");
    expect(rangoDeKm(250, 250)).toBe("km 250,000");
  });

  it("la situación de la red en palabras", () => {
    expect(textoDeSituacion({ estado: "sin_operacion", situacion: "clausurado-transitorio" })).toBe(
      "Clausurado transitorio",
    );
    expect(textoDeSituacion({ estado: "fuera_de_la_concesion", situacion: null })).toBe("Fuera del anexo I");
    expect(textoDeSituacion({ estado: "sin_situacion", situacion: null })).toBe("Sin registrar");
    expect(textoDeSituacion({ estado: "en_operacion", situacion: "en-operacion" })).toBe("En operación");
    expect(textoDeSituacion({ estado: "en_traspaso", situacion: "en-traspaso" })).toBe("En proceso de traspaso");
    expect(textoDeSituacion({ estado: "sin_situacion", situacion: "nueva-situacion" })).toBe("nueva-situacion");
  });

  it("REQ-BIE-008: la tira de un ramal dicha en palabras, tramo por tramo", () => {
    const [ramal] = agruparCapa([
      item({ bienId: "b1" }),
      item({ bienId: "b2", km: 300, tramo: null, estado: "fuera_de_la_concesion" }),
    ]);
    expect(ramal && descripcionDelRamal(ramal)).toBe(
      "Ramal C3 de Belgrano, del km 0,000 al 300,000: km 0,000 a 100,000 en operación (1 bien); km 300,000 fuera de la concesión (1 bien)",
    );
  });
});

describe("las pantallas no cargan código del servidor", () => {
  it("los textos cubren los estados y las existencias del dominio, en su orden", () => {
    expect(Object.keys(VISTA_DE_ESTADO)).toEqual([...ESTADOS_DE_TRAMO]);
    expect(Object.keys(VISTA_DE_EXISTENCIA)).toEqual([...EXISTENCIAS]);
  });

  it("de dominio/, aplicacion/ y los contratos de otros módulos solo importan tipos (arrastran node:crypto al navegador)", () => {
    const carpeta = import.meta.dirname;
    const fuentes = readdirSync(carpeta).filter((f) => /\.tsx?$/.test(f) && !/\.test(-utils)?\.tsx?$/.test(f));
    const prohibidos = fuentes.flatMap((archivo) =>
      [...readFileSync(path.join(carpeta, archivo), "utf8").matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gms)]
        .map((m) => m[1] ?? "")
        .filter((origen) => /^\.\.\/(dominio|aplicacion|db|http)\/|^@crm\/(?!ui$)/.test(origen))
        .map((origen) => `${archivo}: ${origen}`),
    );
    expect(prohibidos).toEqual([]);
  });
});
