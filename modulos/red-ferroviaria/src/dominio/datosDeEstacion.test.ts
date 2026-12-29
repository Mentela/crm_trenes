// Reglas puras de la corrección de una estación (T1-420; REQ-RED-012 y REQ-RED-033; reglamento operativo art. 14).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  atributosDelTexto,
  atributosEnTexto,
  decidirAtributos,
  decidirPosicion,
  exigirKmEntreLosLimites,
  exigirPatioDelMismoLado,
  posicionDelTexto,
  posicionEnTexto,
  primerDiaDeLosDos,
  validarPedidoDeEstacion,
} from "./datosDeEstacion.ts";

const errorDe = (f: () => unknown) => {
  try {
    f();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
};
const campos = (f: () => unknown) => errorDe(f).errores?.map((x) => x.campo);
const mal = { caso: "mal-cargado" } as const;
const desde = (vigenteDesde: string) => ({ caso: "cambio", vigenteDesde }) as const;
const siempre = (valor: string | null) => [{ valor, vigenteDesde: "2026-01-01", vigenteHasta: null }];
const pedida = (p: Parameters<typeof validarPedidoDeEstacion>[0]) =>
  validarPedidoDeEstacion(p, () => ({ dia: "2026-01-02", hoy: "2026-06-15" }));
const RIGE = { primerDia: "2026-01-02", hoy: "2026-06-15" };
const limites = (kmInicio: number, kmFin: number) => ({ kmInicio, kmFin });

describe("los valores como texto", () => {
  it("REQ-RED-033: van y vuelven a la milésima y a la sexta cifra", () => {
    const patio = { tipo: "patio", limitesDePatio: limites(4, 2.5) } as const;
    expect(atributosEnTexto(patio)).toBe("patio 4.000 2.500");
    expect(atributosDelTexto("patio 4.000 2.500")).toEqual(patio);
    expect(atributosDelTexto("puerto")).toEqual({ tipo: "puerto", limitesDePatio: null });
    expect(posicionDelTexto(posicionEnTexto({ latitud: -31.391667, longitud: -58.02 }))).toEqual({
      ...{ latitud: -31.391667, longitud: -58.02 },
    });
    expect(posicionDelTexto(null)).toBeNull();
  });
});

describe("validarPedidoDeEstacion", () => {
  it("REQ-RED-012: junta todos los problemas del pedido", () => {
    expect(
      campos(() =>
        pedida({
          ...{ ...mal, tipo: "playa", limitesDePatio: limites(2, 2), km: 3 },
          posicion: { latitud: "a", longitud: "b" },
        }),
      ),
    ).toEqual(["tipo", "limitesDePatio.kmFin", "km", "posicion.latitud", "posicion.longitud"]);
    expect(campos(() => pedida({ ...desde("2026-05-01"), posicion: null }))).toEqual(["posicion"]);
    expect(campos(() => pedida(mal))).toEqual(["tipo"]);
  });
});

describe("decidirAtributos", () => {
  it("REQ-RED-012: un patio conserva sus límites si solo se corrige el tipo por el mismo, y los pierde al dejar de serlo", () => {
    expect(decidirAtributos(pedida({ ...mal, tipo: "patio" }), siempre("patio 2.000 4.000"))).toBeNull();
    expect(decidirAtributos(pedida({ ...mal, tipo: "puerto" }), siempre("patio 2.000 4.000"))).toMatchObject({
      ...{ anterior: { limitesDePatio: limites(2, 4) }, valor: { tipo: "puerto", limitesDePatio: null } },
      vigenteDesde: "2026-01-01",
    });
    expect(campos(() => decidirAtributos(pedida({ ...mal, tipo: "patio" }), siempre("puerto")))).toEqual([
      "limitesDePatio",
    ]);
  });
});

describe("decidirPosicion", () => {
  const posicion = { latitud: `31°23'30"S`, longitud: `58°01'12"O` };
  it("REQ-RED-012: sin una anterior, un «cambio» vale desde su día, también el primero", () => {
    for (const dia of ["2026-01-01", "2026-05-01"]) {
      const p = pedida({ ...desde(dia), posicion });
      expect(decidirPosicion({ ...p, posicion: p.posicion ?? null }, siempre(null))).toMatchObject({
        ...{ anterior: null, vigenteDesde: dia },
      });
    }
    expect(decidirPosicion({ ...pedida({ ...mal, posicion: null }), posicion: null }, siempre(null))).toBeNull();
    // Con una anterior que empieza ese día, es «mal-cargado», y va aparte porque el km no lo admite.
    const p = pedida({ ...desde("2026-01-01"), posicion, km: 3 });
    const { errores } = errorDe(() =>
      decidirPosicion({ ...p, posicion: p.posicion ?? null }, siempre("-31.000000 -58.000000")),
    );
    expect(errores?.[0]?.mensaje).toContain("en un pedido aparte con «mal-cargado» y `enFecha` 2026-01-01");
  });
});

describe("exigirKmEntreLosLimites", () => {
  const km = (valor: number) => [{ km: valor, vigenteDesde: "2026-01-01", vigenteHasta: null }];
  it("REQ-RED-012: los extremos cuentan y los límites van en cualquier orden", () => {
    for (const valor of [2, 3, 4]) exigirKmEntreLosLimites(siempre("patio 4.000 2.000"), km(valor), "2026-01-01", RIGE);
    expect(campos(() => exigirKmEntreLosLimites(siempre("patio 4.000 2.000"), km(4.001), "2026-01-01", RIGE))).toEqual([
      "km",
    ]);
    exigirKmEntreLosLimites(siempre("estacion"), km(9), "2026-01-01", RIGE);
  });

  it("REQ-RED-012: mira cada día en que cambia el km o el patio, y dice el primero en que queda afuera", () => {
    const atributos = [
      { valor: "patio 2.000 4.000", vigenteDesde: "2026-01-01", vigenteHasta: "2026-05-01" },
      { valor: "patio 6.000 8.000", vigenteDesde: "2026-05-01", vigenteHasta: null },
    ];
    const kms = [
      { km: 3, vigenteDesde: "2026-01-01", vigenteHasta: "2026-04-01" },
      { km: 7, vigenteDesde: "2026-04-01", vigenteHasta: null },
    ];
    expect(errorDe(() => exigirKmEntreLosLimites(atributos, kms, "2026-01-01", RIGE)).errores?.[0]?.mensaje).toContain(
      "2026-04-01",
    );
    exigirKmEntreLosLimites(atributos, kms, "2026-05-01", RIGE);
  });
});

describe("primerDiaDeLosDos", () => {
  const patioHasta = (valor: string, vigenteDesde: string, vigenteHasta: string | null) => ({
    ...{ valor, vigenteDesde, vigenteHasta },
  });
  const atributos = [
    patioHasta("patio 2.000 4.000", "2026-01-01", "2026-03-01"),
    patioHasta("patio 2.000 8.000", "2026-03-01", "2026-05-01"),
    patioHasta("estacion", "2026-05-01", null),
  ];
  it("REQ-RED-012: es el inicio del último patio que deja el km afuera, o el mínimo si ninguno lo deja", () => {
    expect(primerDiaDeLosDos(atributos, "2025-12-01", 7)).toBe("2026-01-01");
    expect(primerDiaDeLosDos(atributos, "2026-01-02", 7)).toBe("2026-01-02");
    expect(primerDiaDeLosDos(atributos, "2026-01-02", 9)).toBe("2026-03-01");
    expect(primerDiaDeLosDos(atributos, "2026-01-02", 3)).toBe("2026-01-02");
  });
  it("REQ-RED-012: sin saber el km cuenta cualquier patio, y no hay día si ya dejó de serlo", () => {
    expect(primerDiaDeLosDos(atributos, "2026-01-02")).toBe("2026-03-01");
    expect(primerDiaDeLosDos(atributos, "2026-05-01")).toBeNull();
    // Los límites de un patio que ya no lo es tienen que incluir el km de esos días.
    const kms = [{ km: 3, vigenteDesde: "2026-01-01", vigenteHasta: null }];
    const { errores } = errorDe(() =>
      exigirKmEntreLosLimites([patioHasta("patio 6.000 8.000", "2026-01-01", "2026-05-01")], kms, "2026-01-01", {
        ...{ primerDia: "2026-05-01", hoy: "2026-06-15" },
      }),
    );
    expect(errores?.[0]?.mensaje).toContain("los límites tienen que incluirlo");
  });
});

describe("exigirPatioDelMismoLado", () => {
  const limite = (vigenteHasta: string | null) => [{ ramal: "uc", km: 10, vigenteDesde: "2020-01-01", vigenteHasta }];
  const corregido = (valor: ReturnType<typeof limites> | null) => ({
    anterior: { tipo: "patio", limitesDePatio: limites(8, 9) } as const,
    valor: { tipo: valor ? "patio" : "puerto", limitesDePatio: valor } as const,
    ...{ vigenteDesde: "2026-01-01", vigenteHasta: null },
  });
  it("REQ-RED-007: no pasa un límite que rige, y sí uno que ya terminó o que ya pasaba", () => {
    const f = (antes: ReturnType<typeof limites>, fin: string | null, valor: ReturnType<typeof limites> | null) => () =>
      exigirPatioDelMismoLado(limite(fin), "uc", antes, corregido(valor));
    expect(errorDe(f(limites(8, 9), null, limites(8, 11))).codigo).toBe("cambio-de-extension");
    f(limites(8, 9), "2025-01-01", limites(8, 11))();
    f(limites(8, 12), null, limites(8, 11))();
    f(limites(8, 9), null, limites(8, 10))();
    f(limites(8, 9), null, null)();
  });

  it("REQ-RED-007: mira los dos sentidos, límite por límite; de afuera es el lado sin tramos, y sin ninguno el de los km mayores", () => {
    const con = (kms: number[], tramos: [number, number][]) => {
      const suyos = kms.flatMap((km) => limite(null).map((l) => ({ ...l, km })));
      const vias = tramos.map(([kmDesde, kmHasta]) => ({ kmDesde, kmHasta, vigenteHasta: null }));
      return (antes: [number, number], valor: [number, number]) => {
        try {
          exigirPatioDelMismoLado(suyos, "uc", limites(...antes), corregido(limites(...valor)), vias);
          return null;
        } catch (error) {
          return error instanceof ErrorDeDominio ? error.errores?.[0]?.mensaje : error;
        }
      };
    };
    const del = (km: number) => expect.stringMatching(new RegExp(` del km ${km}$`));
    const uno = con([10], []);
    expect(uno([10.5, 12], [2, 12])).toEqual(del(10));
    expect(uno([10.5, 12], [10.5, 12.001])).toEqual(del(10));
    expect(uno([10.5, 12], [20, 21.5])).toBeNull();
    expect(uno([10.5, 12], [9, 10])).toEqual(del(10));
    // Los dos extremos: adentro crece, y afuera de cualquiera no.
    const dos = con([10, 30], [[30, 10]]);
    expect(dos([14, 16], [10, 30])).toBeNull();
    expect(dos([9, 16], [8, 16])).toEqual(del(10));
    expect(dos([28, 31], [28, 32])).toEqual(del(30));
    // Un punto justo en el extremo es de la concesión.
    expect(dos([30, 30], [29, 30])).toBeNull();
    expect(dos([30, 30], [30, 31])).toEqual(del(30));
    // Un empalme con tramos de los dos lados: ninguno es de afuera, y ocupar el otro no se puede en ningún sentido.
    const empalme = con(
      [20],
      [
        [10, 20],
        [20, 30],
      ],
    );
    expect(empalme([22, 24], [21, 29])).toBeNull();
    expect(empalme([12, 14], [12, 21])).toEqual(del(20));
    expect(empalme([22, 24], [19, 24])).toEqual(del(20));
  });
});
