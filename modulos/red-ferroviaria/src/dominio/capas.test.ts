import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  atributosEn,
  buscarSegmentoSuperpuesto,
  CAPAS,
  type DatosDeSegmentoDeCapa,
  huecosDeCapas,
  type SegmentoDeCapa,
  SIN_DATO,
  validarSegmentoDeCapa,
} from "./capas.ts";

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const datos = (cambios: Partial<DatosDeSegmentoDeCapa> = {}): DatosDeSegmentoDeCapa =>
  ({
    capa: "velocidad",
    ramal: "c",
    kmDesde: "973,140",
    kmHasta: 976.203,
    valor: { kmPorHora: 30 },
    vigenteDesde: "2026-07-01",
    ...cambios,
  }) as DatosDeSegmentoDeCapa;

type Extension = Pick<
  SegmentoDeCapa,
  "capa" | "ramal" | "via" | "kmDesde" | "kmHasta" | "valor" | "vigenteDesde" | "vigenteHasta"
>;

const segmento = (capa: Extension["capa"], kmDesde: number, kmHasta: number, cambios: Partial<Extension> = {}) =>
  ({
    capa,
    ramal: "c",
    via: "unica",
    kmDesde,
    kmHasta,
    valor: { kmPorHora: 30 },
    vigenteDesde: "2026-01-01",
    vigenteHasta: null,
    ...cambios,
  }) as Extension;

describe("validarSegmentoDeCapa", () => {
  it("REQ-RED-008: cada capa (clase, velocidad, carga, superestructura, intervención, régimen) tiene su valor", () => {
    expect(CAPAS).toEqual(["clase", "velocidad", "carga-por-eje", "superestructura", "intervencion", "regimen"]);
    expect(validarSegmentoDeCapa(datos())).toEqual({
      capa: "velocidad",
      ramal: "c",
      via: "unica",
      kmDesde: 973.14,
      kmHasta: 976.203,
      valor: { kmPorHora: 30 },
      vigenteDesde: "2026-07-01",
      vigenteHasta: null,
    });
    const valores = {
      clase: { recibida: null, actual: "III", exigida: "IV" },
      "carga-por-eje": { toneladas: 20 },
      superestructura: { durmiente: "Hormigón", perfil: "54 E1" },
      intervencion: { intervencion: "mejoramiento-liviano" },
      regimen: { regimen: "tarifa-no-regulada-por-operacion-especial" },
    } as const;
    for (const [capa, valor] of Object.entries(valores)) {
      expect(validarSegmentoDeCapa(datos({ capa, valor } as Partial<DatosDeSegmentoDeCapa>)).valor).toEqual(valor);
    }
  });

  it("REQ-RED-008: rechaza la capa, el valor, los km o la vía que no corresponden, con todos los errores juntos", () => {
    const error = errorDe(() =>
      validarSegmentoDeCapa(
        datos({ capa: "color" as never, kmDesde: "abc", kmHasta: 1, via: "lateral" as never, vigenteDesde: "ayer" }),
      ),
    );
    expect(error.codigo).toBe("segmento-invalido");
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo)).toEqual(["capa", "via", "kmDesde", "vigenteDesde"]);

    const sinLargo = errorDe(() => validarSegmentoDeCapa(datos({ kmDesde: 5, kmHasta: "5,000" })));
    expect(sinLargo.errores?.map((e) => e.campo)).toEqual(["kmHasta"]);

    const malos: Partial<DatosDeSegmentoDeCapa>[] = [
      { valor: { kmPorHora: 0 } },
      { valor: { kmPorHora: 30.5 } },
      { capa: "clase", valor: { recibida: null, actual: "V", exigida: "IV" } },
      { capa: "clase", valor: { recibida: null, actual: null, exigida: null } },
      { capa: "carga-por-eje", valor: { toneladas: -1 } },
      { capa: "superestructura", valor: {} },
      { capa: "intervencion", valor: { intervencion: "pintura" } },
      { capa: "regimen", valor: { regimen: "libre" } },
    ] as Partial<DatosDeSegmentoDeCapa>[];
    for (const malo of malos) {
      expect(errorDe(() => validarSegmentoDeCapa(datos(malo))).errores?.map((e) => e.campo)).toEqual(["valor"]);
    }
  });
});

describe("validarSegmentoDeCapa: superestructura sin dato", () => {
  it("REQ-RED-011: un campo de la superestructura puede quedar «sin dato» con su texto original, nunca vacío a secas", () => {
    const valor = {
      durmiente: "Madera",
      balasto: { sinDato: true, texto: "No Informa" },
      barra: { sinDato: true, texto: "" },
    };
    expect(
      validarSegmentoDeCapa(datos({ capa: "superestructura", valor } as Partial<DatosDeSegmentoDeCapa>)).valor,
    ).toEqual(valor);
    for (const malo of [{ balasto: "" }, { balasto: { sinDato: false, texto: "x" } }, { balasto: { sinDato: true } }]) {
      const error = errorDe(() =>
        validarSegmentoDeCapa(datos({ capa: "superestructura", valor: malo } as Partial<DatosDeSegmentoDeCapa>)),
      );
      expect(error.errores?.map((e) => e.campo)).toEqual(["valor"]);
    }
  });
});

describe("buscarSegmentoSuperpuesto", () => {
  it("REQ-RED-008: dos segmentos vigentes de la misma capa no se superponen en un ramal; los contiguos valen", () => {
    const existentes = [segmento("velocidad", 0, 10)];
    expect(buscarSegmentoSuperpuesto(existentes, segmento("velocidad", 5, 15))).toBe(existentes[0]);
    // Progresivas descendentes (técnico anexo III, ramal F1).
    expect(buscarSegmentoSuperpuesto(existentes, segmento("velocidad", 12, 9.999))).toBe(existentes[0]);
    expect(buscarSegmentoSuperpuesto(existentes, segmento("velocidad", 10, 20))).toBeUndefined();
    expect(buscarSegmentoSuperpuesto(existentes, segmento("velocidad", 5, 15, { ramal: "cc" }))).toBeUndefined();
    expect(
      buscarSegmentoSuperpuesto(
        existentes,
        segmento("velocidad", 5, 15, { vigenteDesde: "2025-01-01", vigenteHasta: "2026-01-01" }),
      ),
    ).toBeUndefined();
  });

  it("REQ-RED-008: cada capa es independiente: otra capa en los mismos km no choca", () => {
    const existentes = [segmento("velocidad", 0, 10)];
    expect(buscarSegmentoSuperpuesto(existentes, segmento("clase", 2, 8))).toBeUndefined();
    expect(buscarSegmentoSuperpuesto(existentes, segmento("carga-por-eje", 2, 8))).toBeUndefined();
  });

  it("REQ-RED-008: en doble vía la ascendente y la descendente son segmentos distintos; la vía única choca con las dos", () => {
    const existentes = [segmento("clase", 112.5, 223.023, { via: "ascendente" })];
    expect(
      buscarSegmentoSuperpuesto(existentes, segmento("clase", 223.023, 112.5, { via: "descendente" })),
    ).toBeUndefined();
    expect(buscarSegmentoSuperpuesto(existentes, segmento("clase", 150, 160, { via: "ascendente" }))).toBe(
      existentes[0],
    );
    expect(buscarSegmentoSuperpuesto(existentes, segmento("clase", 150, 160))).toBe(existentes[0]);
  });
});

describe("atributosEn", () => {
  const segmentos = [
    segmento("velocidad", 0, 10, { valor: { kmPorHora: 30 } }),
    segmento("velocidad", 10, 20, { valor: { kmPorHora: 45 } }),
    segmento("clase", 0, 20, { valor: { recibida: null, actual: "III", exigida: "IV" } }),
    segmento("intervencion", 0, 5, { valor: { intervencion: "mantenimiento" } }),
    segmento("velocidad", 0, 20, { ramal: "cc", valor: { kmPorHora: 15 } }),
    segmento("velocidad", 20, 30, { valor: { kmPorHora: 6 }, vigenteDesde: "2027-01-01" }),
  ];

  it("REQ-RED-008: la consulta por ramal y km devuelve el valor de cada capa o «sin dato» donde la capa tiene un hueco", () => {
    const atributos = atributosEn(segmentos, { ramal: "c", km: 7, fecha: "2026-07-01" });
    expect(Object.keys(atributos)).toEqual([...CAPAS]);
    expect(atributos.velocidad).toEqual([segmentos[0]]);
    expect(atributos.clase).toEqual([segmentos[2]]);
    expect(atributos.intervencion).toBe(SIN_DATO);
    expect(atributos["carga-por-eje"]).toBe(SIN_DATO);
    expect(atributos.superestructura).toBe(SIN_DATO);
    expect(atributos.regimen).toBe(SIN_DATO);
    // En el km que comparten dos segmentos contiguos va el menor de los dos (T1-638); el último km del último, en él.
    expect(atributosEn(segmentos, { ramal: "c", km: 10, fecha: "2026-07-01" }).velocidad).toEqual([segmentos[0]]);
    expect(atributosEn(segmentos, { ramal: "c", km: 20, fecha: "2026-07-01" }).velocidad).toEqual([segmentos[1]]);
    // A otra fecha rige otra cosa.
    expect(atributosEn(segmentos, { ramal: "c", km: 25, fecha: "2026-07-01" }).velocidad).toBe(SIN_DATO);
    expect(atributosEn(segmentos, { ramal: "c", km: 25, fecha: "2027-01-01" }).velocidad).toEqual([segmentos[5]]);
  });

  it("REQ-RED-008: en doble vía devuelve los dos valores, o el de la vía pedida", () => {
    const dobles = [
      segmento("clase", 0, 10, { via: "ascendente", valor: { recibida: null, actual: "II", exigida: "III" } }),
      segmento("clase", 10, 0, { via: "descendente", valor: { recibida: null, actual: "III", exigida: "III" } }),
    ];
    expect(atributosEn(dobles, { ramal: "c", km: 5, fecha: "2026-07-01" }).clase).toEqual(dobles);
    expect(atributosEn(dobles, { ramal: "c", km: 5, fecha: "2026-07-01", via: "descendente" }).clase).toEqual([
      dobles[1],
    ]);
  });

  it("REQ-RED-008: si valen lo mismo, o la capa no tiene menor ni mayor, en el km que comparten va el que empieza ahí", () => {
    const enElKm = (capa: "intervencion" | "velocidad", antes: Extension["valor"], despues: Extension["valor"]) => {
      const empieza = segmento(capa, 10, 20, { valor: despues });
      const terminan = (["ascendente", "descendente"] as const).map((via) =>
        segmento(capa, 0, 10, { via, valor: antes }),
      );
      const atributos = atributosEn([...terminan, empieza], { ramal: "c", km: 10, fecha: "2026-07-01" });
      return { atributos: atributos[capa], empieza };
    };
    const obra = enElKm("intervencion", { intervencion: "mantenimiento" }, { intervencion: "renovacion" });
    expect(obra.atributos).toEqual([obra.empieza]);
    const igual = enElKm("velocidad", { kmPorHora: 30 }, { kmPorHora: 30 });
    expect(igual.atributos).toEqual([igual.empieza]);
  });

  describe("REQ-RED-010: cuál de dos clases de vía es la menor en el km que comparten", () => {
    type Clase = "I" | "II" | "III" | "IV" | null;
    const clase = (actual: Clase, recibida: Clase, exigida: Clase) => ({ actual, recibida, exigida });
    it.each([
      ["la actual menor, aunque la exigida sea mayor", clase("II", "II", "IV"), clase("III", "I", "I")],
      ["con la misma actual, la recibida menor", clase("II", "I", "IV"), clase("II", "II", "III")],
      ["con las dos primeras iguales, la exigida menor", clase("II", "II", "III"), clase("II", "II", "IV")],
      ["la que tiene la actual, si a la otra le falta", clase("III", null, null), clase(null, "I", "I")],
      ["sin ninguna actual, la recibida menor", clase(null, "I", "IV"), clase(null, "II", "I")],
    ])("REQ-RED-010: %s, desde los dos lados del km", (_caso, menor, mayor) => {
      for (const [uno, otro] of [
        [menor, mayor],
        [mayor, menor],
      ]) {
        const dos = [segmento("clase", 0, 10, { valor: uno }), segmento("clase", 10, 20, { valor: otro })];
        const elegidos = atributosEn(dos, { ramal: "c", km: 10, fecha: "2026-07-01" }).clase;
        expect(elegidos).toMatchObject([{ valor: menor }]);
      }
    });
  });
});

describe("huecosDeCapas", () => {
  it("REQ-RED-008: el km donde cambia la vía no abre ni tapa un hueco", () => {
    const vigente = { vigenteDesde: "2026-01-01", vigenteHasta: null };
    const tramos = [{ tramoId: "1", linea: "belgrano", ramal: "c", kmDesde: 0, kmHasta: 30, ...vigente }];
    const segmentos = [
      segmento("velocidad", 0, 10, { via: "ascendente", valor: { kmPorHora: 90 } }),
      segmento("velocidad", 0, 10, { via: "descendente", valor: { kmPorHora: 90 } }),
      segmento("velocidad", 10, 20),
      segmento("velocidad", 25, 30),
    ];
    expect(huecosDeCapas(tramos, segmentos, "2026-07-01", ["velocidad"])).toMatchObject([
      { km: 5, huecos: [{ kmDesde: 20, kmHasta: 25 }] },
    ]);
  });

  it("REQ-RED-008: el listado de huecos sale por capa y por línea, con sus km", () => {
    const tramos = [
      {
        tramoId: "1",
        linea: "belgrano",
        ramal: "c",
        kmDesde: 0,
        kmHasta: 30,
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
      },
      {
        tramoId: "2",
        linea: "belgrano",
        ramal: "f1",
        kmDesde: 11.63,
        kmHasta: 0.211,
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
      },
      {
        tramoId: "3",
        linea: "urquiza",
        ramal: "uc",
        kmDesde: 0,
        kmHasta: 5,
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
      },
    ];
    const segmentos = [
      segmento("velocidad", 0, 10),
      segmento("velocidad", 20, 25),
      segmento("velocidad", 11.63, 5, { ramal: "f1" }),
      segmento("clase", 0, 30, { valor: { recibida: null, actual: "I", exigida: "I" } }),
      segmento("velocidad", 0, 5, { ramal: "uc" }),
    ];
    const huecos = huecosDeCapas(tramos, segmentos, "2026-07-01", ["velocidad", "clase"]);
    expect(huecos).toEqual([
      {
        capa: "velocidad",
        linea: "belgrano",
        km: 19.789,
        huecos: [
          { tramoId: "1", ramal: "c", kmDesde: 10, kmHasta: 20, longitud: 10 },
          { tramoId: "1", ramal: "c", kmDesde: 25, kmHasta: 30, longitud: 5 },
          { tramoId: "2", ramal: "f1", kmDesde: 0.211, kmHasta: 5, longitud: 4.789 },
        ],
      },
      { capa: "velocidad", linea: "urquiza", km: 0, huecos: [] },
      {
        capa: "clase",
        linea: "belgrano",
        km: 11.419,
        huecos: [{ tramoId: "2", ramal: "f1", kmDesde: 0.211, kmHasta: 11.63, longitud: 11.419 }],
      },
      {
        capa: "clase",
        linea: "urquiza",
        km: 5,
        huecos: [{ tramoId: "3", ramal: "uc", kmDesde: 0, kmHasta: 5, longitud: 5 }],
      },
    ]);
  });
});
