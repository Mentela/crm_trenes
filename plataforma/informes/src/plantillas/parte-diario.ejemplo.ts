// Datos de ejemplo del parte diario, con la forma del parte de la demo (ficticios): fijan la huella de la versión 1
// en los tests y sirven para previsualizar la plantilla.
import type { DatosParteDiario } from "./parte-diario.ts";

export const datosDeEjemplo: DatosParteDiario = {
  dia: "2027-03-01",
  linea: "Belgrano",
  accidentes: [
    {
      numero: "SUC-2027-0001",
      hora: "2027-03-01T10:15:00.000Z",
      tipologia: "Arrollamiento en paso a nivel",
      gravedad: "Grave",
      lugar: "Ramal C, km 1.234,500, entre Tostado y Villa Minetti",
      tren: "Tren 4521",
      operador: "Belgrano Cargas y Logística",
      novedad: "Vehículo particular embistió la formación en el PaN 12-345.",
      estado: "En investigación",
    },
  ],
  incidentes: [],
  anteriores: [
    {
      numero: "SUC-2027-0000",
      hora: "2027-02-28T22:40:00.000Z",
      tipologia: "Descarrilamiento",
      gravedad: "Leve",
      lugar: "Ramal C3, km 88,000",
      tren: "Tren 4400",
      operador: "",
      novedad: "Un vagón fuera de vía en playa.",
      estado: "Normalizado",
    },
  ],
  ampliaciones: [
    {
      suceso: "SUC-2027-0001",
      boletin: "B-0007",
      tipo: "Ampliación",
      hora: "2027-03-01T13:00:00.000Z",
      texto: "Se confirma un herido leve.",
    },
  ],
  interrupciones: [
    {
      suceso: "SUC-2027-0001",
      lugar: "Ramal C, km 1.234,500",
      inicio: "2027-03-01T10:15:00.000Z",
      fin: "2027-03-01T12:45:00.000Z",
      horas: 2.5,
    },
    { suceso: "SUC-2027-0002", lugar: "Ramal F, km 12,000", inicio: "2027-03-01T20:00:00.000Z", fin: null, horas: 7 },
  ],
  medidas: [
    {
      suceso: "SUC-2027-0001",
      descripcion: "Reforzar la señalización del PaN 12-345",
      responsable: "Vía y Obras",
      vence: null,
    },
  ],
};
