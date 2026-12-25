// Reglas puras de la corrección de los datos de una obra de arte (T1-482; REQ-RED-017, REQ-RED-018 y REQ-RED-033).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  CAMPOS_CORREGIBLES_DE_OBRA,
  type CampoCorregibleDeObra,
  calificacionDelEstadoCorregido,
  codigosDe,
  datosDeObra,
  decidirCorreccionDeObra,
  type PedidoDeDatosDeObra,
  type ValoresDeObra,
  validarPedidoDeDatosDeObra,
} from "./datosDeObraDeArte.ts";
import type { TramoDeValor } from "./datosDePaso.ts";
import { CODIGOS_DE_ESTADO } from "./obrasDeArte.ts";

const INICIO = "2026-01-01";
const VALORES: ValoresDeObra = {
  km: "250.300",
  tipo: "puente-metalico",
  tablero: "abierto",
  longitud: null,
  luz: "20.000",
  material: "Acero",
  provincia: "AR-E",
  "estado.tramo": "B",
  "estado.pilares": null,
  "estado.alasYEstribos": "B",
  "estado.general": "B EA",
  observaciones: null,
};
const enElTiempo = (mas: Partial<Record<CampoCorregibleDeObra, TramoDeValor[]>> = {}) =>
  ({
    ...Object.fromEntries(
      CAMPOS_CORREGIBLES_DE_OBRA.map((c) => [c, [{ valor: VALORES[c], vigenteDesde: INICIO, vigenteHasta: null }]]),
    ),
    ...mas,
  }) as Record<CampoCorregibleDeObra, TramoDeValor[]>;
const decidir = (pedido: PedidoDeDatosDeObra, tramos = enElTiempo()) =>
  decidirCorreccionDeObra(validarPedidoDeDatosDeObra(pedido), tramos);
function errorDe(hacer: () => unknown): ErrorDeDominio {
  try {
    hacer();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("validarPedidoDeDatosDeObra", () => {
  it("REQ-RED-017: deja cada valor como se guarda", () => {
    const { valores } = validarPedidoDeDatosDeObra({
      caso: "mal-cargado",
      km: 250.7,
      longitud: 12.5,
      luz: null,
      material: " Hormigón ",
      provincia: "Entre Ríos",
      estados: { general: "MB", tramo: "B-EA" },
      observaciones: " Con guardarriel ",
    });
    expect(valores).toEqual({
      km: "250.700",
      longitud: "12.500",
      luz: null,
      material: "Hormigón",
      provincia: "AR-E",
      "estado.general": "MB",
      "estado.tramo": codigosDe("B-EA"),
      observaciones: "Con guardarriel",
    });
  });

  it("REQ-RED-017: rechaza con todos los problemas juntos lo que el listado no admite", () => {
    const error = errorDe(() =>
      validarPedidoDeDatosDeObra({
        caso: "mal-cargado",
        tipo: "acueducto",
        tablero: "a medias",
        longitud: 0,
        luz: -3,
        material: "sin datos",
        provincia: "Atlántida",
        estados: { general: "XX" },
        observaciones: "  ",
      }),
    );
    expect(error).toMatchObject({ estado: 422, codigo: "obra-de-arte-invalida" });
    expect(error.errores?.map((x) => x.campo).sort()).toEqual(
      ["tipo", "tablero", "longitud", "luz", "material", "provincia", "estado.general", "observaciones"].sort(),
    );
    expect(errorDe(() => validarPedidoDeDatosDeObra({ caso: "mal-cargado" })).estado).toBe(422);
  });

  it("REQ-RED-033: «sin dato» va solo con «mal-cargado»", () => {
    const pedido = { material: null, vigenteDesde: "2026-03-01" };
    expect(errorDe(() => validarPedidoDeDatosDeObra({ ...pedido, caso: "cambio" })).estado).toBe(422);
  });
});

describe("decidirCorreccionDeObra", () => {
  it("REQ-RED-033: lo mal cargado vale desde el principio y un cambio desde su día", () => {
    const regla = { campo: "km", anterior: "250.300", valor: "251.000", vigenteHasta: null };
    expect(decidir({ caso: "mal-cargado", km: 251 })).toEqual([{ ...regla, vigenteDesde: INICIO }]);
    expect(decidir({ caso: "cambio", km: 251, vigenteDesde: "2026-04-01" })).toEqual([
      { ...regla, vigenteDesde: "2026-04-01" },
    ]);
  });

  it("REQ-RED-017: lo que está sin dato se registra desde cualquier día, también el primero", () => {
    const largo = { campo: "longitud", anterior: null, valor: "12.000", vigenteHasta: null };
    expect(decidir({ caso: "mal-cargado", longitud: 12 })).toEqual([{ ...largo, vigenteDesde: INICIO }]);
    for (const vigenteDesde of [INICIO, "2026-04-01"]) {
      expect(decidir({ caso: "cambio", longitud: 12, vigenteDesde })).toEqual([{ ...largo, vigenteDesde }]);
    }
  });

  it("REQ-RED-033: antes de que rija la obra, 422 y lo dice de la obra; si no cambia nada, 409", () => {
    const antes = errorDe(() => decidir({ caso: "cambio", km: 251, vigenteDesde: "2025-12-31" }));
    expect(antes.errores).toEqual([{ campo: "vigenteDesde", mensaje: `La obra de arte rige desde el ${INICIO}` }]);
    expect(errorDe(() => decidir({ caso: "cambio", km: 251, vigenteDesde: INICIO })).estado).toBe(422);
    expect(errorDe(() => decidir({ caso: "mal-cargado", km: 250.3, material: "Acero" })).estado).toBe(409);
  });

  it("REQ-RED-017: una clase sin tablero no lo admite, salvo que se corrija también la clase", () => {
    const alcantarilla = [{ valor: "alcantarilla", vigenteDesde: INICIO, vigenteHasta: null }];
    const tramos = enElTiempo({
      tipo: alcantarilla,
      tablero: [{ valor: null, vigenteDesde: INICIO, vigenteHasta: null }],
    });
    const pedido = { caso: "mal-cargado", tablero: "cerrado" } as const;
    expect(errorDe(() => decidir(pedido, tramos)).errores).toMatchObject([{ campo: "tablero" }]);
    expect(decidir({ ...pedido, tipo: "puente-de-hormigon" }, tramos).map((c) => c.campo)).toEqual(["tipo", "tablero"]);
    // Al revés: pasa a una clase sin tablero y pide uno.
    expect(errorDe(() => decidir({ ...pedido, tipo: "tunel" })).estado).toBe(422);
  });

  it("REQ-RED-017: el tablero pedido se controla con la clase que queda, aunque sea el que ya estaba guardado", () => {
    const igual = { caso: "mal-cargado", tablero: "abierto" } as const;
    const desdeAbril = { ...igual, caso: "cambio", vigenteDesde: "2026-04-01" } as const;
    for (const pedido of [igual, desdeAbril]) {
      expect(errorDe(() => decidir({ ...pedido, tipo: "tunel" })).errores).toMatchObject([{ campo: "tablero" }]);
      expect(decidir({ ...pedido, tipo: "viaducto" }).map((c) => c.campo)).toEqual(["tipo"]);
    }
    // Sin tocar la clase: alcantarilla desde marzo, con el tablero del puente que era antes.
    const tramos = enElTiempo({
      tipo: [
        { valor: "puente-metalico", vigenteDesde: INICIO, vigenteHasta: "2026-03-01" },
        { valor: "alcantarilla", vigenteDesde: "2026-03-01", vigenteHasta: null },
      ],
    });
    expect(errorDe(() => decidir({ ...desdeAbril, material: "Hierro" }, tramos)).estado).toBe(422);
    expect(decidir({ ...igual, material: "Hierro" }, tramos).map((c) => c.campo)).toEqual(["material"]);
    // Con otra clase sin tablero desde marzo, el de antes no la salva.
    expect(errorDe(() => decidir({ ...igual, tipo: "tunel" }, tramos)).estado).toBe(422);
  });
});

describe("lo que se lee", () => {
  it("REQ-RED-017: `null` es «sin dato», con el texto del anexo si lo hay; el estado sale con su significado", () => {
    const datos = datosDeObra(VALORES, { longitud: "s/d" });
    expect(datos).toMatchObject({
      tipo: "puente-metalico",
      tablero: "abierto",
      longitud: { sinDato: true, texto: "s/d" },
      luz: 20,
      observaciones: null,
    });
    expect(datos.estados.pilares).toEqual({ sinDato: true, texto: "" });
    expect(datos.estados.general).toMatchObject({ codigos: [{ significado: "bueno" }, { codigo: "EA" }] });
  });

  it("REQ-RED-017: el tablero sigue a la clase: ninguno en la que no tiene, «sin dato» en la que tiene y no se sabe", () => {
    expect(datosDeObra({ ...VALORES, tipo: "alcantarilla" }, {}).tablero).toBeNull();
    expect(datosDeObra({ ...VALORES, tablero: null }, {}).tablero).toEqual({ sinDato: true, texto: "" });
  });

  it("REQ-RED-018: la calificación inicial sale del estado general corregido, con «MB» como bueno", () => {
    expect(calificacionDelEstadoCorregido("MB")).toEqual({ calificacion: "bueno", valorOriginal: "MB" });
    expect(calificacionDelEstadoCorregido("M EA")).toEqual({ calificacion: "malo", valorOriginal: "M" });
    for (const nada of ["EA", null]) expect(calificacionDelEstadoCorregido(nada)).toBeNull();
  });

  it("REQ-RED-017: cada código del anexo se guarda y se vuelve a leer igual", () => {
    const codigos = Object.keys(CODIGOS_DE_ESTADO);
    for (const codigo of codigos) expect(codigosDe(codigo)).toBe(codigo);
    const todos = codigosDe(codigos.join(" "));
    expect(codigosDe(todos as string)).toBe(todos);
  });
});
