import { calendarioAdministrativo } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import {
  claseDelOrigen,
  type DatosDePedido,
  erroresDeDocumentoDePedido,
  erroresDePedido,
  estadoDelPedido,
  recibidoSinVencerDesde,
  vencimientoDelPedido,
} from "./pedidos.ts";

const AHORA = new Date("2027-05-10T12:00:00-03:00");

const pedido = (cambios: Partial<DatosDePedido> = {}): DatosDePedido => ({
  recibidoEn: "2027-05-03T10:00:00-03:00",
  requirente: "Gerencia de Medio Ambiente de la AC",
  referencia: "NO-2027-123-APN",
  asunto: "Mapas y actas de las reuniones con vecinos del ramal C3",
  plazo: { cantidad: 10, unidad: "dias_habiles" },
  linea: "belgrano",
  ramal: "c3",
  ...cambios,
});

describe("pedido de información de la AC", () => {
  it("REQ-AMB-017: un pedido con fecha, requirente y plazo es válido", () => {
    expect(erroresDePedido(pedido(), AHORA)).toEqual([]);
    expect(erroresDePedido(pedido({ linea: null, ramal: null, referencia: null }), AHORA)).toEqual([]);
  });

  it("REQ-AMB-017: sin fecha válida, requirente, asunto o plazo, el pedido no entra", () => {
    const errores = erroresDePedido(
      pedido({
        recibidoEn: "2027-05-03",
        requirente: " ",
        asunto: "",
        plazo: { cantidad: 0, unidad: "semanas" as "dias_habiles" },
      }),
      AHORA,
    );
    expect(errores.map((e) => e.campo)).toEqual([
      "recibidoEn",
      "requirente",
      "asunto",
      "plazo.cantidad",
      "plazo.unidad",
    ]);
  });

  it("REQ-AMB-017: un pedido no se recibe en el futuro ni lleva ramal sin línea", () => {
    expect(
      erroresDePedido(pedido({ recibidoEn: "2027-05-11T10:00:00-03:00", linea: null }), AHORA).map((e) => e.campo),
    ).toEqual(["recibidoEn", "linea"]);
  });

  it("REQ-AMB-017: el plazo en días hábiles vence al final del último hábil, sin fines de semana ni feriados", () => {
    // Lunes 3 de mayo de 2027 + 10 hábiles, sin el sábado 8 ni el domingo 9 ni el 15 y 16: vence al final del lunes 17
    // de mayo, hora argentina.
    const vence = vencimientoDelPedido(new Date("2027-05-03T10:00:00-03:00"), { cantidad: 10, unidad: "dias_habiles" });
    expect(vence.toISOString()).toBe("2027-05-18T02:59:59.999Z");
  });

  it("REQ-AMB-017: cuenta con el calendario de hábiles que recibe: un asueto cargado corre el vencimiento", () => {
    const conAsueto = calendarioAdministrativo([
      { anio: 2027, inhabilesAdministrativos: [{ fecha: "2027-05-12", nombre: "Asueto administrativo" }] },
    ]);
    const recibido = new Date("2027-05-03T10:00:00-03:00");
    const plazo = { cantidad: 10, unidad: "dias_habiles" } as const;
    expect(vencimientoDelPedido(recibido, plazo, conAsueto).toISOString()).toBe("2027-05-19T02:59:59.999Z");
    expect(estadoDelPedido(recibido, plazo, new Date("2027-05-18T12:00:00-03:00"), conAsueto)).toBe("por_vencer");
  });

  it("REQ-AMB-017: el plazo en días corridos que cae en un inhábil pasa al hábil siguiente (contrato 1.2.1.15)", () => {
    // Lunes 3 de mayo + 5 corridos = sábado 8 → lunes 10.
    const vence = vencimientoDelPedido(new Date("2027-05-03T10:00:00-03:00"), {
      cantidad: 5,
      unidad: "dias_corridos",
    });
    expect(vence.toISOString()).toBe("2027-05-11T02:59:59.999Z");
  });

  it("REQ-AMB-017: el reloj del pedido está en curso, por vencer en el último cuarto y vencido después", () => {
    const recibido = new Date("2027-05-03T10:00:00-03:00");
    const plazo = { cantidad: 10, unidad: "dias_habiles" } as const;
    expect(estadoDelPedido(recibido, plazo, new Date("2027-05-05T10:00:00-03:00"))).toBe("en_curso");
    expect(estadoDelPedido(recibido, plazo, new Date("2027-05-16T10:00:00-03:00"))).toBe("por_vencer");
    expect(estadoDelPedido(recibido, plazo, new Date("2027-05-18T00:00:00-03:00"))).toBe("vencido");
  });

  it("REQ-AMB-017: desde qué recepción un pedido no venció coincide con su reloj, para cada plazo, calendario y hora", () => {
    const conAsuetos = calendarioAdministrativo([
      {
        anio: 2027,
        inhabilesAdministrativos: ["2027-05-13", "2027-05-14", "2027-05-17"].map((fecha) => ({
          fecha,
          nombre: "Asueto",
        })),
      },
    ]);
    const plazos = [
      { cantidad: 1, unidad: "dias_habiles" },
      { cantidad: 7, unidad: "dias_habiles" },
      { cantidad: 30, unidad: "dias_habiles" },
      { cantidad: 1, unidad: "dias_corridos" },
      { cantidad: 5, unidad: "dias_corridos" },
      { cantidad: 60, unidad: "dias_corridos" },
    ] as const;
    // Horas de consulta: en medio de un día y en los bordes de la medianoche argentina.
    const horas = ["2027-05-20T12:00:00-03:00", "2027-05-19T23:59:59.999-03:00", "2027-05-20T00:00:00-03:00"];
    for (const calendario of [undefined, conAsuetos]) {
      for (const plazo of plazos) {
        for (const hora of horas) {
          const ahora = new Date(hora);
          const desde = recibidoSinVencerDesde(plazo, ahora, calendario);
          // Recepciones de cada día desde febrero, a la medianoche, al mediodía y en el último instante (hora argentina).
          for (let dia = 0; dia < 110; dia++) {
            const fecha = new Date(Date.UTC(2027, 1, 1 + dia)).toISOString().slice(0, 10);
            for (const momento of ["T00:00:00.000-03:00", "T12:00:00.000-03:00", "T23:59:59.999-03:00"]) {
              const recibido = new Date(`${fecha}${momento}`);
              if (recibido.getTime() > ahora.getTime()) continue;
              const vencido = estadoDelPedido(recibido, plazo, ahora, calendario) === "vencido";
              expect({ plazo, hora, recibido: recibido.toISOString(), vencido }).toEqual({
                plazo,
                hora,
                recibido: recibido.toISOString(),
                vencido: recibido.getTime() < desde.getTime(),
              });
            }
          }
        }
      }
    }
  });
});

describe("documentos de la respuesta", () => {
  it("REQ-AMB-017: la clase sale del origen; un documento subido la declara", () => {
    expect(claseDelOrigen("foto_linea_base", null)).toBe("foto");
    expect(claseDelOrigen("licencia", null)).toBe("permiso");
    expect(claseDelOrigen("registro_social", "minuta")).toBe("minuta");
    const descripcion = "Plano del km 2 a 5";
    expect(erroresDeDocumentoDePedido({ origen: "subido", clase: "mapa", conArchivo: true, descripcion })).toEqual([]);
    expect(
      erroresDeDocumentoDePedido({ origen: "licencia", origenId: "lic_1", conArchivo: false, descripcion }),
    ).toEqual([]);
    const campos = (datos: Parameters<typeof erroresDeDocumentoDePedido>[0]) =>
      erroresDeDocumentoDePedido(datos).map((e) => e.campo);
    expect(campos({ origen: "subido", clase: "plano", origenId: "x", conArchivo: false, descripcion: " " })).toEqual([
      "clase",
      "documento",
      "origenId",
      "descripcion",
    ]);
    expect(campos({ origen: "registro_social", clase: "acta", conArchivo: true, descripcion })).toEqual([
      "origenId",
      "clase",
      "documento",
    ]);
    expect(campos({ origen: "planilla", conArchivo: false, descripcion })).toEqual(["origen"]);
  });
});
