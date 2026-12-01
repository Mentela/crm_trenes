import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  analizarPasosANivel,
  CAMPOS_DE_PASO_A_NIVEL,
  COLUMNAS_DE_PASOS_A_NIVEL,
  camposSinDato,
  cerrarInformeDePasosANivel,
  leerProvincia,
  pasosANivelEntre,
  provinciaDistinta,
  rechazarSiYaTieneValor,
  validarCambioDeAtributos,
  validarCompletadoDeDatosFijos,
} from "./pasosANivel.ts";

const ENCABEZADO = COLUMNAS_DE_PASOS_A_NIVEL.join(";");
const planilla = (...filas: string[]) => [ENCABEZADO, ...filas].join("\n");
const analizar = (...filas: string[]) =>
  analizarPasosANivel({ linea: "urquiza", archivo: "pan.csv", contenido: planilla(...filas) });

function errorDe(trabajo: () => unknown) {
  try {
    trabajo();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("analizarPasosANivel", () => {
  it("REQ-RED-013: cada PaN trae ramal, km, denominación, provincia, tipo, carácter, protección, zona urbana y P.1 y P.3", () => {
    const { filas, entradas } = analizar(
      "40;1;UC;245,300;Ruta Nacional 14;Entre Ríos;Vehicular;Público;Barrera automática;Sí;sí;No",
    );
    expect(entradas).toEqual([]);
    expect(filas).toEqual([
      {
        lineaDelArchivo: 2,
        pagina: 40,
        fila: 1,
        texto: "40;1;UC;245,300;Ruta Nacional 14;Entre Ríos;Vehicular;Público;Barrera automática;Sí;sí;No",
        origen: { archivo: "pan.csv", pagina: 40, fila: 1 },
        codigoDeRamal: "UC",
        ramal: "uc",
        km: 245.3,
        fijos: { denominacion: "Ruta Nacional 14", provincia: "AR-E", tipo: "vehicular", caracter: "publico" },
        atributos: { proteccion: "barrera-automatica", zonaUrbana: true, senalP1: true, senalP3: false },
      },
    ]);
  });

  it("REQ-RED-013: lo que el anexo no trae (la protección en Urquiza, la zona urbana, P.1 y P.3) queda «sin dato» con su texto, sin observar la fila", () => {
    const { filas, entradas } = analizar("40;2;UC;250,000;Calle Belgrano;;Peatonal;;;;No Informa;S/D");
    expect(entradas).toEqual([]);
    expect(filas[0]?.fijos).toEqual({
      denominacion: "Calle Belgrano",
      provincia: { sinDato: true, texto: "" },
      tipo: "peatonal",
      caracter: { sinDato: true, texto: "" },
    });
    expect(filas[0]?.atributos).toEqual({
      proteccion: { sinDato: true, texto: "" },
      zonaUrbana: { sinDato: true, texto: "" },
      senalP1: { sinDato: true, texto: "No Informa" },
      senalP3: { sinDato: true, texto: "S/D" },
    });
  });

  it("REQ-RED-013: reconoce las cuatro protecciones del pliego como las imprime San Martín", () => {
    const { filas } = analizar(
      "35;1;SB;130,000;Público;;;;Señalización pasiva;;;",
      "35;2;SB;131,000;Público;;;;BARRERA MANUAL;;;",
      "35;3;SB;132,000;Público;;;;Barreras automáticas;;;",
      "35;4;SB;133,000;Público;;;;Fonoluminosa;;;",
    );
    expect(filas.map((f) => f.atributos.proteccion)).toEqual([
      "senalizacion-pasiva",
      "barrera-manual",
      "barrera-automatica",
      "fonoluminosa",
    ]);
  });

  it("REQ-RED-013: un valor que no se reconoce queda «sin dato» con su texto y la fila se carga observada", () => {
    const { filas, entradas } = analizar(
      "40;3;UC;251,000;Calle Ceballos;Entre Rios;Vehicular;Público;Semiautomática;quizás;;",
    );
    expect(filas[0]?.atributos.proteccion).toEqual({ sinDato: true, texto: "Semiautomática" });
    expect(filas[0]?.atributos.zonaUrbana).toEqual({ sinDato: true, texto: "quizás" });
    expect(filas[0]?.fijos.provincia).toBe("AR-E");
    expect(entradas).toEqual([
      expect.objectContaining({
        lineaDelArchivo: 2,
        estado: "observada",
        motivo: "valor-no-reconocido",
        detalle: "protección: «Semiautomática»; zona urbana: «quizás»",
      }),
    ]);
  });

  it("REQ-RED-004: rechaza la fila sin ramal, con un km inválido y el PaN que ya vino en el archivo", () => {
    const { filas, entradas } = analizar(
      "40;4;;10,000;Calle 1;;;;;;;",
      "40;5;UC;diez;Calle 2;;;;;;;",
      "40;6;UC;260,000;Calle 3;;;;;;;",
      "40;7;UC;260,000;CALLE 3;;;;;;;",
      "40;8;UC;260,000;Calle 4;;;;;;;",
    );
    expect(filas.map((f) => f.origen.fila)).toEqual([6, 8]);
    expect(entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [4, "rechazada", "sin-ramal"],
      [5, "rechazada", "progresiva-invalida"],
      [7, "rechazada", "duplicado"],
    ]);
  });
});

describe("analizarPasosANivel: la columna tipo de Urquiza", () => {
  it("REQ-RED-013: «paso a nivel» se carga sin observar la fila, con tipo y carácter «sin dato» para relevar", () => {
    const { filas, entradas } = analizar("40;1;UC;236,450;Av. San Lorenzo;Entre Ríos;Paso a nivel;;;;;");
    expect(entradas).toEqual([]);
    expect(filas[0]?.fijos).toEqual({
      denominacion: "Av. San Lorenzo",
      provincia: "AR-E",
      tipo: { sinDato: true, texto: "Paso a nivel" },
      caracter: { sinDato: true, texto: "" },
    });
    const [fila] = filas;
    if (!fila) throw new Error("se esperaba la fila");
    expect(camposSinDato({ ...fila.fijos, ...fila.atributos })).toEqual(
      expect.arrayContaining([
        { campo: "tipo", texto: "Paso a nivel" },
        { campo: "caracter", texto: "" },
      ]),
    );
  });

  it("REQ-RED-013: «eje de estación» no se carga como paso a nivel: sale en el informe como referencia", () => {
    const analizado = analizar(
      "41;2;UC;270,000;Ver;Corrientes;Eje de estación;;;;;",
      "41;3;UC;270,000;Calle Belgrano;Corrientes;PASO A NIVEL;;;;;",
    );
    expect(analizado.filas.map((f) => f.origen.fila)).toEqual([3]);
    expect(analizado.ejesDeEstacion).toEqual([
      expect.objectContaining({ lineaDelArchivo: 2, codigoDeRamal: "UC", ramal: "uc", km: 270 }),
    ]);
    expect(analizado.entradas).toEqual([
      expect.objectContaining({
        lineaDelArchivo: 2,
        pagina: 41,
        fila: 2,
        estado: "rechazada",
        motivo: "eje-de-estacion",
        texto: "41;2;UC;270,000;Ver;Corrientes;Eje de estación;;;;;",
      }),
    ]);
    const { informe } = cerrarInformeDePasosANivel(analizado, [], []);
    expect(informe.filas).toEqual({ leidas: 2, cargadas: 1, observadas: 0, rechazadas: 0, referencias: 1 });
    expect(informe.entradas.map((e) => [e.fila, e.motivo])).toEqual([[2, "eje-de-estacion"]]);
  });
});

describe("validarCompletadoDeDatosFijos", () => {
  it("REQ-RED-013: completa la denominación, la provincia, el tipo o el carácter con un valor del pliego y un fundamento", () => {
    expect(
      validarCompletadoDeDatosFijos({
        tipo: "vehicular",
        caracter: "publico",
        provincia: "Entre Ríos",
        denominacion: "  Ruta 14 ",
        fundamento: " Relevamiento de campo 3/2026 ",
      }),
    ).toEqual({
      campos: { denominacion: "Ruta 14", provincia: "AR-E", tipo: "vehicular", caracter: "publico" },
      fundamento: "Relevamiento de campo 3/2026",
    });
    expect(validarCompletadoDeDatosFijos({ provincia: "AR-W", fundamento: "Relevamiento" }).campos).toEqual({
      provincia: "AR-W",
    });
  });

  it("REQ-RED-013: rechaza un completado sin campos, sin fundamento o con valores que no son del pliego, con todos los problemas juntos", () => {
    const vacio = errorDe(() => validarCompletadoDeDatosFijos({ fundamento: "Relevamiento" }));
    expect([vacio.codigo, vacio.estado]).toEqual(["paso-a-nivel-invalido", 422]);
    const error = errorDe(() =>
      validarCompletadoDeDatosFijos({
        tipo: "ferroviario" as never,
        caracter: "privado" as never,
        provincia: "Atlántida",
        denominacion: " ",
        fundamento: "",
      }),
    );
    expect(error.errores?.map((e) => e.campo)).toEqual(["denominacion", "provincia", "tipo", "caracter", "fundamento"]);
  });
});

describe("rechazarSiYaTieneValor", () => {
  const fijos = {
    denominacion: "Ruta 14",
    provincia: { sinDato: true as const, texto: "" },
    tipo: { sinDato: true as const, texto: "Paso a nivel" },
    caracter: "publico" as const,
  };

  it("REQ-RED-013: un campo «sin dato» se completa; uno ya cargado no se pisa", () => {
    expect(() => rechazarSiYaTieneValor(fijos, { provincia: "AR-E", tipo: "vehicular" })).not.toThrow();
    const error = errorDe(() =>
      rechazarSiYaTieneValor(fijos, { tipo: "vehicular", caracter: "particular", denominacion: "Ruta 14" }),
    );
    expect([error.codigo, error.estado]).toEqual(["paso-a-nivel-invalido", 422]);
    expect(error.errores?.map((e) => e.campo)).toEqual(["denominacion", "caracter"]);
  });
});

describe("leerProvincia", () => {
  it("REQ-RED-013: lee la provincia del anexo por su nombre (sin tildes ni mayúsculas) o su código ISO", () => {
    expect(leerProvincia("ENTRE RIOS")).toBe("AR-E");
    expect(leerProvincia("Santiago del Estero")).toBe("AR-G");
    expect(leerProvincia("AR-W")).toBe("AR-W");
    expect(leerProvincia("Capital Federal")).toBe("AR-C");
    expect(leerProvincia("Bs. As.")).toBe("AR-B");
    expect(leerProvincia("Uruguay")).toBeNull();
  });
});

describe("provinciaDistinta", () => {
  const [fila] = analizar("40;1;UC;245,300;Ruta 14;Entre Ríos;Vehicular;Público;;;;").filas;

  it("REQ-RED-020: un PaN cuya provincia del anexo no es la de la jurisdicción del km se observa con las dos", () => {
    expect(provinciaDistinta(fila as never, { provincia: { codigo: "AR-W", nombre: "Corrientes" } })).toBe(
      "El anexo dice Entre Ríos y el km 245,300 del ramal UC cae en Corrientes",
    );
  });

  it("REQ-RED-020: coincide, no hay jurisdicción cargada o el anexo no trae la provincia: no se observa", () => {
    expect(provinciaDistinta(fila as never, { provincia: { codigo: "AR-E", nombre: "Entre Ríos" } })).toBeNull();
    expect(provinciaDistinta(fila as never, undefined)).toBeNull();
    const [sinProvincia] = analizar("40;1;UC;245,300;Ruta 14;;;;;;;").filas;
    expect(
      provinciaDistinta(sinProvincia as never, { provincia: { codigo: "AR-W", nombre: "Corrientes" } }),
    ).toBeNull();
  });
});

describe("cerrarInformeDePasosANivel", () => {
  it("REQ-RED-004: saca las filas rechazadas con datos de la base, suma las observaciones y cuenta las filas", () => {
    const analizado = analizar(
      "40;1;UC;245,300;Ruta 14;Entre Ríos;;;;;;",
      "40;2;ZZ;10,000;Calle 1;;;;;;;",
      "40;3;UC;246,000;Calle 2;;;;Barrera rara;;;",
    );
    const { filas, informe } = cerrarInformeDePasosANivel(
      analizado,
      [{ lineaDelArchivo: 3, motivo: "ramal-desconocido", detalle: "El ramal ZZ no está en la red" }],
      [{ lineaDelArchivo: 2, motivo: "provincia-distinta", detalle: "El anexo dice Entre Ríos y …" }],
    );
    expect(filas.map((f) => f.origen.fila)).toEqual([1, 3]);
    expect(informe.filas).toEqual({ leidas: 3, cargadas: 2, observadas: 2, rechazadas: 1, referencias: 0 });
    expect(informe.entradas.map((e) => [e.lineaDelArchivo, e.estado, e.motivo, e.archivo])).toEqual([
      [2, "observada", "provincia-distinta", "pan.csv"],
      [3, "rechazada", "ramal-desconocido", "pan.csv"],
      [4, "observada", "valor-no-reconocido", "pan.csv"],
    ]);
  });
});

describe("pasosANivelEntre", () => {
  const pasos = [
    { ramal: "uc", km: 10 },
    { ramal: "uc", km: 12.5 },
    { ramal: "uc", km: 20 },
    { ramal: "u2", km: 11 },
  ];

  it("REQ-RED-013: el listado de un tramo devuelve los PaN del ramal entre dos km, con los extremos y en cualquier orden", () => {
    expect(pasosANivelEntre(pasos, { ramal: "uc", kmDesde: 10, kmHasta: 12.5 })).toEqual([pasos[0], pasos[1]]);
    expect(pasosANivelEntre(pasos, { ramal: "uc", kmDesde: 20, kmHasta: 12.5 })).toEqual([pasos[1], pasos[2]]);
    expect(pasosANivelEntre(pasos, { ramal: "uc", kmDesde: 10.001, kmHasta: 12.499 })).toEqual([]);
  });
});

describe("camposSinDato", () => {
  it("REQ-RED-013: lista los campos sin dato de un PaN, con su texto, en el orden de CAMPOS_DE_PASO_A_NIVEL", () => {
    const sinDato = { sinDato: true as const, texto: "" };
    expect(
      camposSinDato({
        denominacion: "Ruta 14",
        provincia: "AR-E",
        tipo: sinDato,
        caracter: "publico",
        proteccion: { sinDato: true, texto: "Semiautomática" },
        zonaUrbana: false,
        senalP1: sinDato,
        senalP3: true,
      }),
    ).toEqual([
      { campo: "tipo", texto: "" },
      { campo: "proteccion", texto: "Semiautomática" },
      { campo: "senalP1", texto: "" },
    ]);
    expect(CAMPOS_DE_PASO_A_NIVEL).toHaveLength(8);
  });
});

describe("validarCambioDeAtributos", () => {
  it("REQ-RED-013: cambia la protección, la zona urbana y la presencia de P.1 y P.3, uno o varios a la vez", () => {
    expect(validarCambioDeAtributos({ proteccion: "barrera-automatica" })).toEqual({
      proteccion: "barrera-automatica",
    });
    expect(validarCambioDeAtributos({ zonaUrbana: true, senalP1: false, senalP3: true })).toEqual({
      zonaUrbana: true,
      senalP1: false,
      senalP3: true,
    });
  });

  it("REQ-RED-013: rechaza un cambio vacío o con valores que no son del pliego, con todos los problemas juntos", () => {
    expect(errorDe(() => validarCambioDeAtributos({})).codigo).toBe("paso-a-nivel-invalido");
    const error = errorDe(() =>
      validarCambioDeAtributos({ proteccion: "semiautomatica" as never, zonaUrbana: "si" as never }),
    );
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo)).toEqual(["proteccion", "zonaUrbana"]);
  });
});
