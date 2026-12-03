// Reglas puras del inventario de obras de arte (REQ-RED-017), su calificación (REQ-RED-018) y el límite de la
// concesión para un punto (REQ-RED-007). Las planillas son inventadas y lo dicen («prueba»).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { limiteSuperado } from "./limites.ts";
import {
  analizarObrasDeArte,
  CODIGOS_DE_ESTADO,
  COLUMNAS_DE_OBRAS_DE_ARTE,
  calificacionDelEstado,
  calificacionVigenteEn,
  camposDeObraSinDato,
  cerrarInformeDeObrasDeArte,
  leerEstado,
  validarCalificacion,
} from "./obrasDeArte.ts";

const ENCABEZADO = COLUMNAS_DE_OBRAS_DE_ARTE.join(";");
const planilla = (...filas: string[]) => [ENCABEZADO, ...filas].join("\n");
const analizar = (contenido: string, limites = [{ ramal: "uc", km: 582.4 }]) =>
  analizarObrasDeArte({ linea: "urquiza", archivo: "prueba.csv", contenido, limites });

function errorDe(accion: () => unknown): ErrorDeDominio {
  try {
    accion();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("analizarObrasDeArte", () => {
  it("REQ-RED-017: lee ramal, km, tipo, tablero, longitud o luz, material, provincia y el estado por componente", () => {
    const { filas, entradas } = analizar(
      planilla("28;1;SB;130,200;Puente metálico;Abierto;;18,00;Acero;Santa Fe;B EA;R;R;MB;Corrosión (prueba)"),
    );
    expect(entradas).toEqual([]);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      ramal: "sb",
      km: 130.2,
      alcance: "concesion",
      datos: {
        tipo: "puente-metalico",
        tablero: "abierto",
        longitud: { sinDato: true, texto: "" },
        luz: 18,
        material: "Acero",
        provincia: "AR-S",
        estados: {
          tramo: {
            texto: "B EA",
            codigos: [
              { codigo: "B", significado: "bueno" },
              { codigo: "EA", significado: "eliminar anclas" },
            ],
          },
          pilares: { texto: "R", codigos: [{ codigo: "R", significado: "regular" }] },
          general: { texto: "MB", codigos: [{ codigo: "MB", significado: "muy bueno" }] },
        },
        observaciones: "Corrosión (prueba)",
      },
      calificacionInicial: { calificacion: "bueno", valorOriginal: "MB" },
    });
  });

  it("REQ-RED-017: los códigos de estado de los anexos se guardan con su significado (B, R, M, MB, EA, CB, FB, CR, ES)", () => {
    expect(Object.fromEntries(Object.entries(CODIGOS_DE_ESTADO).map(([c, v]) => [c, v.significado]))).toEqual({
      B: "bueno",
      R: "regular",
      M: "malo",
      MB: "muy bueno",
      EA: "eliminar anclas",
      CB: "completar perfil de balasto",
      FB: "falta de balasto en cabeceras",
      CR: "material corroído",
      ES: "escurrimiento de balasto",
    });
    expect(leerEstado("CR, FB")?.codigos.map((c) => c.codigo)).toEqual(["CR", "FB"]);
    expect(leerEstado("X")).toBeNull();
  });

  it("REQ-RED-017: las filas de «eje de estación» no se cargan como OdA y quedan como referencia en el informe", () => {
    const analizado = analizar(planilla("30;3;UC;262,000;Eje de estación;;;;;Corrientes;;;;;Estación (prueba)"));
    expect(analizado.filas).toEqual([]);
    expect(analizado.ejesDeEstacion).toMatchObject([{ ramal: "uc", km: 262 }]);
    const { informe } = cerrarInformeDeObrasDeArte(analizado, [], []);
    expect(informe.filas).toEqual({ leidas: 1, cargadas: 0, observadas: 0, rechazadas: 0, referencias: 1 });
    expect(informe.entradas).toMatchObject([{ motivo: "eje-de-estacion", fila: 3 }]);
  });

  it("REQ-RED-007: una OdA más allá de un límite de la concesión se carga marcada «fuera de la concesión» y sale en el informe; la estación de referencia también sale", () => {
    const analizado = analizar(
      planilla(
        "34;1;UC;590,000;Obra de arte;;45,00;;;Misiones;;;;;Puente con Paraguay (prueba)",
        "34;2;UC;598,199;Eje de estación;;;;;Misiones;;;;;Posadas (prueba)",
        "34;3;UC;582,400;Obra de arte;;10,00;;;Misiones;;;;;Justo en el límite (prueba)",
      ),
    );
    expect(analizado.filas.map((f) => [f.km, f.alcance])).toEqual([
      [590, "fuera-de-la-concesion"],
      [582.4, "concesion"],
    ]);
    expect(analizado.entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [1, "observada", "fuera-de-la-concesion"],
      [2, "rechazada", "eje-de-estacion"],
      [2, "rechazada", "fuera-de-la-concesion"],
    ]);
    expect(analizado.entradas[0]?.detalle).toBe(
      "Queda más allá del límite de la concesión del km 582,400: se carga marcada «fuera de la concesión»",
    );
  });

  it("REQ-RED-017: un tipo genérico, la longitud «Solo menores a 10 mt» y lo vacío quedan «sin dato» sin observarse; lo que no se reconoce se observa", () => {
    const { filas, entradas } = analizar(
      planilla(
        "30;2;UC;245,300;Obra de arte;;Solo menores a 10 mt;;;Entre Ríos;;;;;(prueba)",
        "29;2;SM45;40,000;Puente metálico;Semiabierto;;25,00;Acero;;R;B;B;X;(prueba)",
      ),
    );
    expect(filas[0]?.datos).toMatchObject({
      tipo: { sinDato: true, texto: "Obra de arte" },
      tablero: { sinDato: true, texto: "" },
      longitud: { sinDato: true, texto: "Solo menores a 10 mt" },
    });
    expect(entradas).toMatchObject([
      { fila: 2, motivo: "valor-no-reconocido", detalle: "tablero: «Semiabierto»; estado general: «X»" },
    ]);
    expect(filas[1]?.calificacionInicial).toBeNull();
  });

  it("REQ-RED-004: rechaza la fila sin ramal, con km ilegible y la OdA repetida en el archivo", () => {
    const { filas, entradas } = analizar(
      planilla(
        "31;1;UC;236,900;Obra de arte;;12,50;;;Entre Ríos;;;;;(prueba)",
        "31;2;;100,000;Obra de arte;;8,00;;;Entre Ríos;;;;;(prueba)",
        "31;3;UC;2X6,0;Obra de arte;;8,00;;;Entre Ríos;;;;;(prueba)",
        "31;4;UC;236,900;OBRA DE ARTE;;12,50;;;Entre Ríos;;;;;(prueba)",
      ),
    );
    expect(filas).toHaveLength(1);
    expect(entradas.map((e) => [e.fila, e.motivo])).toEqual([
      [2, "sin-ramal"],
      [3, "progresiva-invalida"],
      [4, "duplicado"],
    ]);
  });
});

describe("camposDeObraSinDato", () => {
  it("REQ-RED-017: un puente sin el dato de tablero sale para relevar; una alcantarilla no necesita tablero", () => {
    const base = {
      longitud: { sinDato: true as const, texto: "" },
      luz: 12,
      material: "Hormigón",
      provincia: "AR-S" as const,
    };
    expect(camposDeObraSinDato({ ...base, tipo: "puente-de-hormigon", tablero: { sinDato: true, texto: "" } })).toEqual(
      [{ campo: "tablero", texto: "" }],
    );
    expect(camposDeObraSinDato({ ...base, tipo: "puente-de-hormigon", tablero: "cerrado" })).toEqual([]);
    expect(camposDeObraSinDato({ ...base, tipo: "alcantarilla", tablero: null })).toEqual([]);
    expect(
      camposDeObraSinDato({
        ...base,
        luz: { sinDato: true, texto: "" },
        material: { sinDato: true, texto: "" },
        tipo: { sinDato: true, texto: "Obra de arte" },
        tablero: { sinDato: true, texto: "" },
      }),
    ).toEqual([
      { campo: "tipo", texto: "Obra de arte" },
      { campo: "tablero", texto: "" },
      { campo: "longitud", texto: "" },
      { campo: "material", texto: "" },
    ]);
  });
});

describe("calificación", () => {
  it("REQ-RED-018: «MB» se toma como «bueno» y conserva el valor original; EA y los demás códigos de Belgrano no califican", () => {
    expect(calificacionDelEstado(leerEstado("MB") as never)).toEqual({ calificacion: "bueno", valorOriginal: "MB" });
    expect(calificacionDelEstado(leerEstado("EA R") as never)).toEqual({ calificacion: "regular", valorOriginal: "R" });
    expect(calificacionDelEstado(leerEstado("CB") as never)).toBeNull();
    expect(calificacionDelEstado({ sinDato: true, texto: "" })).toBeNull();
    const validada = validarCalificacion(
      { calificacion: "MB", fecha: "2026-03-01", inspector: "Ing. Pérez" },
      "2026-03-01",
    );
    expect(validada).toMatchObject({ calificacion: "bueno", valorOriginal: "MB", inspector: "Ing. Pérez" });
  });

  it("REQ-RED-018: la calificación de una inspección lleva calificación del pliego, fecha no futura e inspector", () => {
    const error = errorDe(() =>
      validarCalificacion({ calificacion: "excelente", fecha: "2026-05-01", inspector: " " }, "2026-04-01"),
    );
    expect(error.codigo).toBe("calificacion-invalida");
    expect(error.errores?.map((e) => e.campo)).toEqual(["calificacion", "fecha", "inspector"]);
  });

  it("REQ-RED-018: la vigente a una fecha es la última anterior a ese día (la del mismo día rige desde el siguiente); a igual fecha, la registrada después", () => {
    const calificaciones = [
      { fecha: "2026-01-01", orden: 1, calificacion: "bueno" },
      { fecha: "2026-06-01", orden: 3, calificacion: "malo" },
      { fecha: "2026-03-01", orden: 2, calificacion: "regular" },
      { fecha: "2026-03-01", orden: 4, calificacion: "malo" },
    ];
    expect(calificacionVigenteEn(calificaciones, "2025-12-31")).toBeNull();
    expect(calificacionVigenteEn(calificaciones, "2026-01-01")).toBeNull();
    expect(calificacionVigenteEn(calificaciones, "2026-01-02")?.calificacion).toBe("bueno");
    expect(calificacionVigenteEn(calificaciones, "2026-03-01")?.calificacion).toBe("bueno");
    expect(calificacionVigenteEn(calificaciones, "2026-03-02")?.orden).toBe(4);
    expect(calificacionVigenteEn(calificaciones, "2026-06-01")?.orden).toBe(4);
    expect(calificacionVigenteEn(calificaciones, "2026-12-31")?.orden).toBe(3);
  });
});

describe("limiteSuperado", () => {
  it("REQ-RED-007: un punto más allá de un límite de su ramal queda fuera; justo en el límite o en otro ramal, dentro", () => {
    const limites = [
      { ramal: "uc", km: 582.4 },
      { ramal: "uc", km: 100 },
      { ramal: "u17", km: 255.043 },
    ];
    expect(limiteSuperado(limites, { ramal: "uc", km: 598.199 })?.km).toBe(582.4);
    expect(limiteSuperado(limites, { ramal: "uc", km: 582.4 })?.km).toBe(100);
    expect(limiteSuperado(limites, { ramal: "uc", km: 50 })).toBeUndefined();
    expect(limiteSuperado(limites, { ramal: "u17", km: 251.4 })).toBeUndefined();
  });
});
