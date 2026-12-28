// Reglas puras de la importación de los anexos 1 a 3 del PBCP: lectura de la planilla, coordenadas en grados, minutos
// y segundos, claves de duplicado, equipos de la consulta 111 y el bien que sale de cada fila.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  analizarAnexo,
  claveDeInmueble,
  claveDePatente,
  coordenadaDecimal,
  equipoNoConfirmado,
  idDeRamal,
  numeroImpreso,
} from "./anexos.ts";
import { validarBien } from "./bienes.ts";

const fixture = (nombre: string) =>
  readFile(path.resolve(import.meta.dirname, "../../fixtures/anexos", nombre), "utf8");

function errorDe(accion: () => unknown): ErrorDeDominio {
  try {
    accion();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("no lanzó");
}

describe("coordenadas en grados, minutos y segundos", () => {
  it("REQ-BIE-002: convierte grados, minutos y segundos a decimales, al sur y al oeste negativos", () => {
    expect(coordenadaDecimal(`24°40'12" S`, "lat")).toBeCloseTo(-24.67, 6);
    expect(coordenadaDecimal(`65°02'54" W`, "lon")).toBeCloseTo(-(65 + 2 / 60 + 54 / 3600), 9);
    // Segundos con coma decimal, comillas dobles escritas como dos simples, espacios y º en vez de °.
    expect(coordenadaDecimal("25º 29' 36,5'' S", "lat")).toBeCloseTo(-(25 + 29 / 60 + 36.5 / 3600), 9);
    // Sin hemisferio: el anexo da latitud sur y longitud oeste.
    expect(coordenadaDecimal(`24°27'00"`, "lat")).toBeCloseTo(-24.45, 9);
    expect(coordenadaDecimal("68 17 30", "lon")).toBeCloseTo(-(68 + 17 / 60 + 30 / 3600), 9);
    // El hemisferio adelante, con O de oeste, o con signo.
    expect(coordenadaDecimal(`S 24°27'`, "lat")).toBeCloseTo(-24.45, 9);
    expect(coordenadaDecimal(`64°13'48" O`, "lon")).toBeCloseTo(-(64 + 13 / 60 + 48 / 3600), 9);
    expect(coordenadaDecimal(`-24°27'`, "lat")).toBeCloseTo(-24.45, 9);
    // Norte y este quedan positivos (y fuera de la Argentina, lo ataja la validación del bien).
    expect(coordenadaDecimal(`10°30' N`, "lat")).toBeCloseTo(10.5, 9);
    expect(coordenadaDecimal(`10°30' E`, "lon")).toBeCloseTo(10.5, 9);
    // Ya en decimales, con coma o con punto.
    expect(coordenadaDecimal("-24,67", "lat")).toBeCloseTo(-24.67, 9);
    expect(coordenadaDecimal("65.5", "lon")).toBeCloseTo(-65.5, 9);
  });

  it("REQ-BIE-002: lo que no se puede leer no se adivina", () => {
    for (const texto of ["", "   ", "23 grados sur", `24°75'00" S`, `24°10'61" S`, "1°2'3\"4", `181°00' W`]) {
      expect(coordenadaDecimal(texto, "lon"), texto).toBeNull();
    }
    expect(coordenadaDecimal(`91°00' S`, "lat")).toBeNull();
    // Un hemisferio que no es del eje.
    expect(coordenadaDecimal(`24°40' W`, "lat")).toBeNull();
    expect(coordenadaDecimal(`65°40' S`, "lon")).toBeNull();
  });
});

describe("cifras, ramales y claves", () => {
  it("lee los números como los imprime el pliego: punto de miles y coma decimal", () => {
    expect(numeroImpreso("1.057,200")).toBe(1057.2);
    expect(numeroImpreso("973,140")).toBe(973.14);
    expect(numeroImpreso("12")).toBe(12);
    expect(numeroImpreso("")).toBeNull();
    expect(numeroImpreso("doce")).toBeNull();
    expect(numeroImpreso("-3")).toBeNull();
  });

  it("el id del ramal sale del código impreso", () => {
    expect(idDeRamal("C14")).toBe("c14");
    expect(idDeRamal(" Nueva Traza ")).toBe("nueva-traza");
    expect(idDeRamal("—")).toBeNull();
  });

  it("REQ-BIE-002: la patente se compara sin espacios, guiones ni mayúsculas", () => {
    expect(claveDePatente("aa-000-aa")).toBe(claveDePatente("AA000AA"));
    expect(claveDePatente("AB 001 BB")).toBe("patente:AB001BB");
    expect(claveDePatente(" - ")).toBeNull();
  });

  it("REQ-BIE-002: el inmueble se compara por nombre (sin tildes ni mayúsculas) y coordenadas", () => {
    const a = claveDeInmueble("GÜEMES", { lat: -24.67, lon: -65.048333 });
    expect(claveDeInmueble("  Guemes ", { lat: -24.670001, lon: -65.048333 })).toBe(a);
    expect(claveDeInmueble("Güemes", { lat: -24.7, lon: -65.048333 })).not.toBe(a);
    expect(claveDeInmueble("Metán", { lat: -24.67, lon: -65.048333 })).not.toBe(a);
    expect(claveDeInmueble("Güemes", null)).toBeNull();
    expect(claveDeInmueble("", { lat: -24.67, lon: -65.048333 })).toBeNull();
  });

  it("REQ-BIE-002: la consulta 111 no confirma guinche, zorras, vagones vivienda o para maquinaria ni casillas", () => {
    expect(equipoNoConfirmado("GUINCHE PARA DESCARRILAMIENTOS")).toBe("guinche");
    expect(equipoNoConfirmado("Zorra de vía")).toBe("zorra");
    expect(equipoNoConfirmado("VAGÓN VIVIENDA")).toBe("vagón");
    expect(equipoNoConfirmado("vagones para trasladar maquinaria")).toBe("vagón");
    expect(equipoNoConfirmado("casillas del personal")).toBe("casilla");
    // Un vagón cualquiera no es de la consulta, que pregunta solo por los vivienda y los de trasladar maquinaria.
    expect(equipoNoConfirmado("VAGON TOLVA")).toBeNull();
    expect(equipoNoConfirmado("CAMION BIVIAL IVECO")).toBeNull();
  });
});

describe("lectura de un anexo", () => {
  it("REQ-BIE-002: el anexo 2 da un inmueble por fila con su origen y las coordenadas impresas y en decimales", async () => {
    const { filas, entradas } = analizarAnexo(2, await fixture("belgrano-anexo2-p97.csv"), "belgrano");
    expect(filas).toHaveLength(6);
    const [guemes, metan, , sanCarlos, , pichanal] = filas;
    expect(guemes).toMatchObject({
      pagina: 97,
      fila: 1,
      tipo: "inmueble",
      ramal: null,
      km: null,
      coordenadasImpresas: { latitud: `24°40'12" S`, longitud: `65°02'54" W` },
      sinUbicar: null,
      clave: claveDeInmueble("Güemes", { lat: -24.67, lon: -(65 + 2 / 60 + 54 / 3600) }),
    });
    expect(guemes?.coordenadas?.lat).toBeCloseTo(-24.67, 9);
    expect(guemes?.descripcion).toBe(
      "GÜEMES (ramal C, SALTA, OPERATIVO): TALLERES SUPERFICIE TOTAL 386.000 M2 (cotejar)",
    );
    expect(metan?.coordenadas?.lon).toBeCloseTo(-(64 + 58 / 60 + 12 / 3600), 9);
    // Sin coordenadas o con una ilegible: queda sin ubicar, con lo impreso a la vista.
    expect(sanCarlos).toMatchObject({ coordenadas: null, sinUbicar: expect.stringContaining("sin coordenadas") });
    expect(pichanal).toMatchObject({
      coordenadas: null,
      coordenadasImpresas: { latitud: "23 grados sur", longitud: `64°13'48" W` },
      sinUbicar: expect.stringContaining("23 grados sur"),
      clave: null,
    });
    expect(entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [4, "observada", "sin-ubicar"],
      [6, "observada", "sin-ubicar"],
    ]);
  });

  it("REQ-BIE-002: coordenadas legibles pero fuera de la Argentina también quedan sin ubicar", () => {
    const contenido =
      "pagina;fila;nombre;ramal;provincia;estado;latitud;longitud;descripcion\n1;1;X;C;;;10°00' N;65°00' W;";
    const [fila] = analizarAnexo(2, contenido, "belgrano").filas;
    expect(fila).toMatchObject({ coordenadas: null, sinUbicar: expect.stringContaining("fuera de la Argentina") });
    expect(fila?.clave).not.toBeNull();
    expect(fila?.descripcion).toBe("X (ramal C)");
  });

  it("REQ-BIE-002: el anexo 3 da vehículos con patente y máquinas viales", async () => {
    const { filas, entradas } = analizarAnexo(3, await fixture("belgrano-anexo3-p103-105.csv"), "belgrano");
    expect(filas.map((f) => [f.pagina, f.fila, f.tipo, f.clave])).toEqual([
      [103, 1, "vehiculo", "patente:AA000AA"],
      [103, 2, "vehiculo", "patente:AB001BB"],
      [103, 3, "vehiculo", "patente:XAA000"],
      [103, 4, "vehiculo", "patente:AA000AA"],
      [105, 1, "maquina_vial", null],
      [105, 2, "maquina_vial", null],
    ]);
    expect(filas[0]?.descripcion).toBe("CAMION BIVIAL IVECO TECTOR 170E28 2017, patente AA000AA");
    expect(filas[4]?.descripcion).toBe("MOTONIVELADORA CAT 140K, 2 unidades sin número de serie");
    expect(filas[5]?.descripcion).toBe("RETROEXCAVADORA NEW HOLLAND B95B, 1 unidad sin número de serie");
    expect(filas.every((f) => f.ramal === null && f.km === null && f.coordenadas === null && !f.sinUbicar)).toBe(true);
    expect(entradas).toEqual([]);
  });

  const conEquipos = [
    "pagina;fila;rubro;patente;marca;modelo;anio;tipo;cantidad",
    "105;1;MAQUINAS VIALES;;;ZORRA MOTORIZADA;;ZORRA;1",
    "105;2;MAQUINAS VIALES;;;GUINCHE;;GUINCHE PARA DESCARRILAMIENTOS;1",
    "105;3;MAQUINAS VIALES;;CAT;140K;;MOTONIVELADORA;1",
  ].join("\n");

  it("REQ-BIE-002: lo que lista el anexo 3 se carga aunque nombre un equipo de la consulta 111, en cualquier línea", () => {
    for (const linea of ["urquiza", "san-martin"]) {
      const { filas, entradas } = analizarAnexo(3, conEquipos, linea);
      expect(filas.map((f) => [f.fila, f.tipo])).toEqual([
        [1, "maquina_vial"],
        [2, "maquina_vial"],
        [3, "maquina_vial"],
      ]);
      // La consulta 111 es solo de Belgrano: en las otras líneas no hay nada que observar.
      expect(entradas).toEqual([]);
    }
  });

  it("REQ-BIE-002: en Belgrano, el equipo de la consulta 111 que figura en el anexo 3 se carga, observado para conciliar", () => {
    const { filas, entradas } = analizarAnexo(3, conEquipos, "belgrano");
    expect(filas.map((f) => f.fila)).toEqual([1, 2, 3]);
    expect(entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [1, "observada", "consulta-111"],
      [2, "observada", "consulta-111"],
    ]);
    expect(entradas[0]?.detalle).toContain("zorra");
    expect(entradas[0]?.detalle).toContain("consulta 111");
  });

  it("REQ-BIE-002: el anexo 1 da una vía por fila, ubicada por ramal y km desde; el total no es un bien", async () => {
    const { filas, entradas } = analizarAnexo(1, await fixture("belgrano-anexo1-p22.csv"), "belgrano");
    expect(filas.map((f) => [f.fila, f.tipo, f.ramal, f.km, f.sinUbicar])).toEqual([
      [1, "via", "c14", 10, null],
      [2, "via", "c3", 150, null],
      [3, "via", "cc", 648.952, null],
    ]);
    expect(filas[0]?.descripcion).toBe(
      "Vía del ramal C14 (Cerrillos – Campo Quijano (cotejar)), km 10,000 a 30,500, en operación",
    );
    expect(entradas).toMatchObject([{ fila: 60, estado: "excluida", motivo: "fila-de-total" }]);
  });

  it("REQ-BIE-002: en el anexo 1, sin ramal o sin km legible la vía queda sin ubicar", () => {
    const contenido = [
      "pagina;fila;ramal;entre;km_desde;km_hasta;situacion",
      "1;1;—;Sin ramal;1,000;2,000;en operación",
      "1;2;C3;Km ilegible;uno;2,000;",
    ].join("\n");
    const { filas } = analizarAnexo(1, contenido, "belgrano");
    expect(filas.map((f) => [f.ramal, f.km, f.sinUbicar === null])).toEqual([
      [null, null, false],
      [null, null, false],
    ]);
    expect(filas[1]?.descripcion).toBe("Vía del ramal C3 (Km ilegible), km uno a 2,000");
  });

  it("REQ-BIE-002: una fila que no se puede leer queda en el informe con su texto, sin frenar la importación", () => {
    const contenido = [
      "# nota de quien transcribió",
      "pagina;fila;rubro;patente;marca;modelo;anio;tipo;cantidad",
      "",
      "1;1;VEHICULOS DE CALLE;AA000AA;IVECO;X;2017;CAMION",
      "0;2;VEHICULOS DE CALLE;AA000AB;IVECO;X;2017;CAMION;",
      "1;3;VEHICULOS DE CALLE;;IVECO;X;2017;CAMION;",
      "1;3;VEHICULOS DE CALLE;AA000AC;IVECO;X;2017;CAMION;",
      "1;4;OTRA COSA;AA000AD;IVECO;X;2017;CAMION;",
      "1;5;MAQUINAS VIALES;;CAT;D6R;;TOPADORA;",
    ].join("\r\n");
    const { filas, entradas } = analizarAnexo(3, contenido, "belgrano");
    expect(filas.map((f) => [f.fila, f.clave])).toEqual([
      [3, null],
      [5, null],
    ]);
    expect(filas[1]?.descripcion).toBe("TOPADORA CAT D6R, sin número de serie");
    expect(entradas.map((e) => [e.lineaDelArchivo, e.estado, e.motivo])).toEqual([
      [4, "rechazada", "fila-desalineada"],
      [5, "rechazada", "ubicacion-invalida"],
      [6, "observada", "celda-vacia"],
      [7, "rechazada", "fila-repetida"],
      [8, "rechazada", "rubro-invalido"],
    ]);
    expect(entradas[0]?.texto).toBe("1;1;VEHICULOS DE CALLE;AA000AA;IVECO;X;2017;CAMION");
  });

  it("REQ-BIE-002: el recorte de la descripción a 4000 no parte un emoji ni otro carácter de dos unidades (T1-423)", () => {
    const leer = (nombre: string) =>
      analizarAnexo(
        2,
        `pagina;fila;nombre;ramal;provincia;estado;latitud;longitud;descripcion\n1;1;${nombre};;;;;;`,
        "belgrano",
      ).filas[0]?.descripcion;
    for (const caracter of ["🚂", "𝐀"]) {
      // Queda en las unidades 4000 y 4001: entra entero o no entra.
      expect(leer(`${"x".repeat(3999)}${caracter}fin`)).toBe("x".repeat(3999));
      expect(leer(`${"x".repeat(3998)}${caracter}fin`)).toBe(`${"x".repeat(3998)}${caracter}`);
    }
    expect(leer("x".repeat(4001))).toBe("x".repeat(4000));
  });

  it("REQ-BIE-002: un archivo sin el encabezado del anexo se rechaza entero", () => {
    const error = errorDe(() => analizarAnexo(2, "pagina;fila;patente\n1;1;AA000AA", "belgrano"));
    expect(error).toMatchObject({ codigo: "planilla-invalida", estado: 422 });
    expect(errorDe(() => analizarAnexo(2, "# solo notas\n", "belgrano")).codigo).toBe("planilla-invalida");
  });
});

describe("un bien sin ubicar", () => {
  const inmueble = { clase: "transferido", linea: "belgrano", tipo: "inmueble", descripcion: "Empalme" } as const;

  it("REQ-BIE-002: un inmueble o una vía de un anexo entran sin ubicar, por línea, marcados", () => {
    expect(validarBien({ ...inmueble, sinUbicar: true }, "2027-03-01")).toMatchObject({
      ramal: null,
      km: null,
      coordenadas: null,
      sinUbicar: true,
    });
    expect(validarBien({ ...inmueble, tipo: "via", sinUbicar: true }, "2027-03-01").sinUbicar).toBe(true);
  });

  it("REQ-BIE-002: en cuanto tiene ubicación deja de estar sin ubicar; un vehículo nunca lo está", () => {
    const ubicado = validarBien({ ...inmueble, sinUbicar: true, coordenadas: { lat: -24, lon: -65 } }, "2027-03-01");
    expect(ubicado).not.toHaveProperty("sinUbicar");
    expect(validarBien({ ...inmueble, tipo: "vehiculo", sinUbicar: true }, "2027-03-01")).not.toHaveProperty(
      "sinUbicar",
    );
    // Sin la marca, la falta de ubicación sigue siendo un error del maestro.
    expect(errorDe(() => validarBien(inmueble, "2027-03-01")).codigo).toBe("bien-invalido");
    // Con la marca y media ubicación, también.
    expect(errorDe(() => validarBien({ ...inmueble, sinUbicar: true, ramal: "c3" }, "2027-03-01")).codigo).toBe(
      "bien-invalido",
    );
  });
});
