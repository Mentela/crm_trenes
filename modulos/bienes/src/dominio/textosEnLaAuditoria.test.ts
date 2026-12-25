// Qué textos no copia la auditoría y qué se rechaza en lo que queda en claro (T1-499; Ley 25.326).
import { describe, expect, it } from "vitest";
import { faltasDeLaPersona, sinTextosReservados } from "./textosEnLaAuditoria.ts";

const CAMPOS = { nombre: "representante", cargo: "cargo" };
const faltas = (nombre: string, cargo = "Apoderado") =>
  faltasDeLaPersona({ nombre, cargo }, CAMPOS).map((f) => f.campo);

describe("lo que se audita sin sus textos reservados", () => {
  it("REQ-PLA-003: cada texto reservado queda como «[reservado]», un nulo sigue nulo y el registro original no cambia", () => {
    const relevamiento = {
      id: "rlv_1",
      estadoFisico: "Bueno",
      estadoJuridico: null,
      responsable: "Ana Pérez",
      contratosYGravamenes: [
        { tipo: "contrato", descripcion: "Alquiler", referencia: null },
        { tipo: "gravamen", descripcion: "Servidumbre", referencia: "Expte. 1" },
      ],
    };
    const original = structuredClone(relevamiento);
    expect(sinTextosReservados("relevamiento", relevamiento)).toEqual({
      auditado: {
        id: "rlv_1",
        estadoFisico: "Bueno",
        estadoJuridico: null,
        responsable: "[reservado]",
        contratosYGravamenes: [
          { tipo: "contrato", descripcion: "[reservado]", referencia: null },
          { tipo: "gravamen", descripcion: "[reservado]", referencia: "[reservado]" },
        ],
      },
      textos: [
        { campo: "responsable", ruta: "responsable", texto: "Ana Pérez" },
        { campo: "contratosYGravamenes[].descripcion", ruta: "contratosYGravamenes[0].descripcion", texto: "Alquiler" },
        {
          campo: "contratosYGravamenes[].descripcion",
          ruta: "contratosYGravamenes[1].descripcion",
          texto: "Servidumbre",
        },
        { campo: "contratosYGravamenes[].referencia", ruta: "contratosYGravamenes[1].referencia", texto: "Expte. 1" },
      ],
    });
    expect(relevamiento).toEqual(original);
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
});
