// Qué textos no copia la auditoría y qué se rechaza en lo que queda en claro (T1-500; Ley 25.326).
import { describe, expect, it } from "vitest";
import { faltasDeLaPersona, sinNombreDeArchivo, sinTextosReservados } from "./textosEnLaAuditoria.ts";

const CAMPOS = { nombre: "representante", cargo: "cargo" };
const faltas = (nombre: string, cargo = "Apoderado") =>
  faltasDeLaPersona({ nombre, cargo }, CAMPOS).map((f) => f.campo);

describe("lo que se audita sin sus textos reservados", () => {
  it("REQ-PLA-003: cada texto reservado queda como «[reservado]», un nulo sigue nulo y el registro original no cambia", () => {
    const desvio = { desvioId: "1", km: 10, titular: "Ana Titular", descripcion: null };
    const discrepancia = {
      discrepanciaId: "2",
      fuente: {
        acta: "Acta 3/2027",
        fotos: [
          { huella: "a", nombre: "ana.jpg" },
          { huella: "b", nombre: "raul.jpg" },
        ],
      },
    };
    const originales = structuredClone([desvio, discrepancia]);
    expect(sinTextosReservados("desvio", desvio)).toEqual({
      auditado: { desvioId: "1", km: 10, titular: "[reservado]", descripcion: null },
      textos: [{ campo: "titular", ruta: "titular", texto: "Ana Titular" }],
    });
    expect(sinTextosReservados("discrepancia", discrepancia)).toEqual({
      auditado: {
        discrepanciaId: "2",
        fuente: {
          acta: "Acta 3/2027",
          fotos: [
            { huella: "a", nombre: "[reservado]" },
            { huella: "b", nombre: "[reservado]" },
          ],
        },
      },
      textos: [
        { campo: "fuente.fotos[].nombre", ruta: "fuente.fotos[0].nombre", texto: "ana.jpg" },
        { campo: "fuente.fotos[].nombre", ruta: "fuente.fotos[1].nombre", texto: "raul.jpg" },
      ],
    });
    expect(sinTextosReservados("calificacion", { calificacion: "malo" })).toEqual({
      auditado: { calificacion: "malo" },
      textos: [],
    });
    expect([desvio, discrepancia]).toEqual(originales);
  });

  it("REQ-PLA-003: el nombre del archivo se tapa a cualquier profundidad, y lo demás queda igual", () => {
    const origen = { linea: "urquiza", archivo: "ana.csv", pagina: 1, fila: 2 };
    const versiones = [
      { valor: { tipo: "II" }, origen },
      { valor: 3, origen: null },
    ];
    expect(sinNombreDeArchivo({ archivo: "ana.csv", versiones, acto: null })).toEqual({
      archivo: "[reservado]",
      versiones: [
        { valor: { tipo: "II" }, origen: { ...origen, archivo: "[reservado]" } },
        { valor: 3, origen: null },
      ],
      acto: null,
    });
    expect(sinNombreDeArchivo({ archivo: null })).toEqual({ archivo: null });
    expect(origen.archivo).toBe("ana.csv");
  });
});

describe("el nombre y el cargo que quedan en claro", () => {
  it("REQ-PLA-003: un nombre con documento, teléfono o correo se rechaza, escrito de cualquier forma", () => {
    for (const nombre of [
      "Juan Gómez, DNI 20111222",
      "Juan Gómez (20.111.222)",
      "Juan Gómez 20-20111222-3",
      "Juan Gómez, D.N.I. 20",
      "Juan Gómez, tel. 11 4444-5555",
      "Juan Gómez, teléfono: 4444",
      "Juan Gómez <juan@ejemplo.com>",
    ]) {
      expect(faltas(nombre), nombre).toEqual(["representante"]);
    }
    expect(faltas("Juan Gómez", "Apoderado, CUIL 20-20111222-3")).toEqual(["cargo"]);
    expect(faltas("Juan Gómez", "Apoderado, juan@ejemplo.com")).toEqual(["cargo"]);
  });

  it("REQ-PLA-003: un nombre común pasa, y el cargo puede citar el número de su poder", () => {
    for (const nombre of ["Juan Gómez", "María D'Ángelo Núñez", "Sr. Hotel 2", "Firmante del concesionario"]) {
      expect(faltas(nombre), nombre).toEqual([]);
    }
    expect(faltas("Juan Gómez", "Apoderado, escritura 1234567 del 10/03/2027")).toEqual([]);
    expect(faltasDeLaPersona({ nombre: null, cargo: null }, CAMPOS)).toEqual([]);
  });

  it("REQ-PLA-003: el documento y el teléfono se detectan con su «N.º», sus puntos, su plural o sus letras, en el nombre y en el cargo", () => {
    for (const dato of [
      "DNI N.º 20.111.222",
      "DNI Nº 20111222",
      "DNI N° 20111222",
      "DNI nro. 20111222",
      "DNI Nro: 20.111.222",
      "DNI número 20",
      "DNI núm. 20",
      "DNI No. 20",
      "D.N.I. N° 20.111.222",
      "D. N. I. 20.111.222",
      "DNIs 20 y 21",
      "documento 20111222",
      "Documentos N.º 20.111.222",
      "documento de identidad 20 111 222",
      "documento nacional de identidad N.º 20.111.222",
      "doc. 20111222",
      "Doc. Nº 20.111.222",
      "C.U.I.L. 20-20111222-3",
      "CUIL N.º 20-20111222-3",
      "C.U.I.T. Nº 20-20111222-3",
      "pasaporte AAA123456",
      "Pasaporte N.º AAA 123456",
      "pasaporte 20111222",
      "L.E. 4.111.222",
      "LE N.º 4111222",
      "L.C. 4.111.222",
      "libreta cívica 4.111.222",
      "libreta de enrolamiento Nº 4111222",
      "teléfonos 4444-5555",
      "tel. N° 4444-5555",
      "Tel: (011) 4444-5555",
      "tele\u0301fono 4444",
      "celulares 11 4444-5555",
    ]) {
      expect.soft(faltas("Juan Gómez", `Apoderado, ${dato}`), `cargo: ${dato}`).toEqual(["cargo"]);
      expect.soft(faltas(`Juan Gómez, ${dato}`), `nombre: ${dato}`).toEqual(["representante"]);
    }
  });

  it("REQ-PLA-003: seis cifras en el nombre, o en el cargo después de «documento», se detectan con cualquier separador", () => {
    for (const s of [
      ".",
      " ",
      ",",
      "-",
      "\u2013",
      "\u2014",
      "\u2011",
      "\u2212",
      "\u00b7",
      "'",
      "\u2019",
      "_",
      " \u2013 ",
      ", ",
    ]) {
      const numero = ["20", "111", "222"].join(s);
      expect.soft(faltas(`Juan Gómez (${numero})`), `nombre: ${numero}`).toEqual(["representante"]);
      expect.soft(faltas("Juan Gómez", `Apoderado, documento ${numero}`), `cargo: ${numero}`).toEqual(["cargo"]);
      expect
        .soft(faltas("Juan Gómez", `Apoderado, pasaporte AAB ${numero}`), `pasaporte: ${numero}`)
        .toEqual(["cargo"]);
    }
    for (const numero of ["\uff12\uff10\uff11\uff11\uff11\uff12\uff12\uff12", "20/111/222"]) {
      expect.soft(faltas(`Juan Gómez ${numero}`), `nombre: ${numero}`).toEqual(["representante"]);
    }
    expect(faltas("Juan Gómez", "Apoderado, documento \uff12\uff10\uff11\uff11\uff11\uff12\uff12\uff12")).toEqual([
      "cargo",
    ]);
    expect(faltas("Juan 20 Gómez 111 o 222")).toEqual(["representante"]);
  });

  it("REQ-PLA-003: el CUIT de una empresa en el cargo también se rechaza, y el mensaje lo dice", () => {
    const [falta] = faltasDeLaPersona(
      { nombre: "Juan Gómez", cargo: "Apoderado de Trenes S.A., CUIT 30-71234567-8" },
      CAMPOS,
    );
    expect(falta?.campo).toBe("cargo");
    expect(falta?.mensaje).toContain("CUIT (tampoco el de la empresa)");
  });

  it("REQ-PLA-003: un cargo que cita su poder, su escritura o un expediente, o que se parece a una sigla, pasa", () => {
    for (const cargo of [
      "Apoderado, escritura 1234567",
      "Apoderado, poder N.º 1234567",
      "Apoderado según documento 12/2027",
      "Apoderado según documento del 10.03.2027",
      "Apoderado, doc. del 10.03.2027",
      "Gerente de Documentación",
      "Jefe de Documentación 2",
      "Docente, legajo 1234567",
      "Gerente de Telecomunicaciones 2",
      "Jefe de Celdas 3",
      "Interventor, decreto 1234567",
      "Director, Ley 25326",
      "Apoderado, Documento N.º 12/2027",
      "Interventor, Resolución 123456/2027",
      "Jefe de Distrito 12",
    ]) {
      expect(faltas("Juan Gómez", cargo), cargo).toEqual([]);
    }
  });

  it("REQ-PLA-003: un texto muy largo se resuelve en el acto", () => {
    const empieza = performance.now();
    for (const trozo of [
      "DNI N.º ",
      "documento ",
      "pasaporte N.º AA ",
      "1 . ",
      "20.11 ",
      " ",
      ".",
      "n",
      "L.E. 1.1.1. ",
    ]) {
      faltas(`DNI ${trozo.repeat(20_000)}`, `documento 1${trozo.repeat(20_000)}`);
    }
    expect(performance.now() - empieza).toBeLessThan(2_000);
  });
});
