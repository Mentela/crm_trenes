import { describe, expect, it, vi } from "vitest";
import {
  dondeQueda,
  limitesQueToca,
  MAXIMO_DE_OMISIONES,
  NO_SE_SABE,
  omitirTextos,
  type RedRecibida,
  responsablesPorDefecto,
  textosCorregidos,
  validarOmisiones,
} from "./redRecibida.ts";

const tramos = [{ ramal: "uc", kmDesde: 0, kmHasta: 100 }];
const limites = [{ limiteId: "1", ramal: "uc", km: 100 }];
const en = (km: number, patio?: [number, number], ramal = "uc") => ({
  ramal,
  km,
  limitesDePatio: patio ? { kmInicio: patio[0], kmFin: patio[1] } : null,
});

describe("qué estación es de la concesión", () => {
  it("REQ-RED-022: la que está justo en el límite entra, la que lo pasa por un metro no, y el patio que lo cruza entra entero", () => {
    expect(dondeQueda(en(100), tramos, limites)).toBe("en-la-concesion");
    expect(dondeQueda(en(100.001), tramos, limites)).toBe("mas-alla-del-limite");
    expect(dondeQueda(en(101, [99, 102]), tramos, limites)).toBe("en-la-concesion");
    // Un patio que empieza en el límite no tiene vías en la concesión.
    expect(dondeQueda(en(101, [100, 102]), tramos, limites)).toBe("mas-alla-del-limite");
    // Sin un límite que la deje afuera, no se sabe dónde va: no se omite en silencio.
    expect(dondeQueda(en(101), tramos, [])).toBe("fuera-de-tramo");
    expect(dondeQueda(en(50, undefined, "u2"), tramos, limites)).toBe("fuera-de-tramo");
  });

  it("REQ-RED-022: se dice en qué límite está y cuál queda adentro del patio", () => {
    expect(limitesQueToca(en(100), limites)).toEqual([{ limiteId: "1", donde: "en-el-limite" }]);
    expect(limitesQueToca(en(99, [98, 102]), limites)).toEqual([{ limiteId: "1", donde: "cruza-el-patio" }]);
    expect(limitesQueToca(en(99, [98, 100]), limites)).toEqual([]);
    expect(limitesQueToca(en(100, undefined, "u2"), limites)).toEqual([]);
  });
});

it("REQ-RED-006: el concesionario por defecto queda en los km que no tienen otro para esa función", () => {
  const rige = { vigenteDesde: "2026-01-01", vigenteHasta: null };
  const deTramos = tramos.map((t) => ({ ...t, ...rige, tramoId: "1" }));
  const otro = { ramal: "uc", kmDesde: 20, kmHasta: 30, funcion: "circulacion" as const, ...rige };
  const huecos = responsablesPorDefecto(deTramos, [otro], "2026-06-01").map((r) => [r.funcion, r.kmDesde, r.kmHasta]);
  expect(huecos).toEqual([
    ["mantenimiento", 0, 100],
    ["circulacion", 0, 20],
    ["circulacion", 30, 100],
  ]);
});

describe("omitir un texto anterior", () => {
  const nombre = (id: number, anterior: string, corregido: string) =>
    ({ correccionId: `nombre/${id}`, campo: "nombre", caso: "mal-cargado", desde: null, anterior, corregido }) as const;
  const red = (nombreDeHoy: string, ...correcciones: ReturnType<typeof nombre>[]): RedRecibida => ({
    elementos: [],
    nombres: { linea: { codigo: "u", nombre: nombreDeHoy, correcciones }, ramales: [] },
    estaciones: [],
    estacionesSinUbicar: [
      {
        ...{ estacionId: "7", nombre: "Persona", ramal: "uc", km: NO_SE_SABE, motivo: "sin-km" },
        correcciones: [nombre(9, "Otra", "Persona")],
      },
    ],
    estacionesMasAllaDelLimite: [],
    limites: [],
    responsables: [],
  });
  const pedida = (correccionId: string) => ({ correccionId, campo: "nombre" as const, motivo: "Era un nombre" });

  it("REQ-RED-022: sale de todas las correcciones de ese dato y de ningún otro", () => {
    const con = red("Urquiza", nombre(1, "Persona", "X"), nombre(2, "X", "Persona"), nombre(3, "Persona", "Urquiza"));
    const sin = omitirTextos(con, [pedida("nombre/1")], { registrada: false });
    const omitido = { omitido: true };
    expect(sin.nombres.linea.correcciones.map((c) => [c.anterior, c.corregido])).toEqual([
      [omitido, "X"],
      ["X", omitido],
      [omitido, "Urquiza"],
    ]);
    expect(sin.estacionesSinUbicar).toEqual(con.estacionesSinUbicar);
    expect(textosCorregidos(con).map((t) => t.correccionId)).toEqual(["nombre/1", "nombre/2", "nombre/3", "nombre/9"]);
  });

  it("REQ-RED-022: un texto que es el que vale no se omite; al volver a armar un acta registrada no se rechaza", () => {
    const con = red("Persona", nombre(1, "Persona", "X"), nombre(2, "X", "Persona"));
    const omitir = (registrada: boolean) => omitirTextos(con, [pedida("nombre/1")], { registrada });
    expect(() => omitir(false)).toThrow(expect.objectContaining({ codigo: "omision-invalida", estado: 422 }));
    expect(omitir(true)).toEqual(con);
  });

  it("REQ-RED-022: las formas del texto omitido se buscan en ese dato y no en otro, y la puntuación no hace otro texto", () => {
    const con = red(
      "Urquiza",
      nombre(1, "Persona", "PERSÓNA"),
      nombre(2, "PERSÓNA", "Per-sona"),
      nombre(3, "Per-sona", "Urquiza"),
    );
    const omitir = (...ids: string[]) => omitirTextos(con, ids.map(pedida), { registrada: false });
    expect(() => omitir("nombre/1")).toThrow(/nombre\/2.*nombre\/3/);
    expect(() => omitir("nombre/1")).not.toThrow(/nombre\/9/);
    expect(() => omitir("nombre/1", "nombre/2")).toThrow(/nombre\/3/);
    const omitido = { omitido: true };
    expect(omitir("nombre/1", "nombre/2", "nombre/3").nombres.linea.correcciones.map((c) => c.corregido)).toEqual([
      ...[omitido, omitido, "Urquiza"],
    ]);
  });

  it("REQ-RED-022: el texto omitido se busca entero y por palabras enteras: ni una parte de una palabra ni un texto más corto", () => {
    const omitir = (otro: string) =>
      omitirTextos(red("Urquiza", nombre(1, "Km 12", otro), nombre(2, otro, "Urquiza")), [pedida("nombre/1")], {
        registrada: false,
      });
    for (const otro of ["Parada KM12", "km.12 (viejo)", "El «Km» 12"])
      expect(() => omitir(otro), otro).toThrow(/nombre\/2/);
    // Lo que tiene menos que el omitido sigue a la vista: lo dice el SPEC.
    for (const otro of ["Km 120", "Hkm 12", "Km", "12 km", "—"]) expect(() => omitir(otro), otro).not.toThrow();
  });

  it("REQ-RED-022: del motivo cuentan dos palabras distintas del texto, juntas o no y sin las partículas; de un texto de una sola palabra, esa", () => {
    const con = (motivo: string, texto: string) => () =>
      omitirTextos(red("Urquiza", nombre(1, texto, "Urquiza")), [{ ...pedida("nombre/1"), motivo }], {
        registrada: false,
      });
    for (const [motivo, texto] of [
      ["Era de la Persona", "Persona"],
      ["Era Persona", "La Persona"],
      ["Era J. Paz", "Casa de J. Paz"],
      ["Era Persona Dos", "Campo de la Persona y Dos"],
      // «del» es parte de la palabra cortada, no una partícula.
      ["Era Gar-del Paz", "Casa de Gardel Paz"],
      // Dos que en el texto no van juntas, en cualquier orden y con otras en el medio.
      ["La parada era de un campo", "Parada Persona del Campo"],
      ["Era Persona Dos, un vecino", "Parada de Persona Uno Dos"],
      ["Era Dos, y de nombre PERSÓNA", "Parada de Persona Uno Dos"],
      ["Era Gar-del, de apellido P a z", "Casa de Gardel Uno Paz"],
      // Una inicial es una palabra; «a», «e», «o» y «u», solo si van al lado de otra del texto.
      ["Era J., de apellido Paz", "Casa de J. Paz"],
      ["Era A. Paz", "Casa de A. Paz"],
      // Con una palabra repetida, o una inicial que puede ser una partícula, el texto tiene una sola.
      ["Era Persona", "Persona de la Persona"],
      ["Era Persona", "A. Persona"],
    ] as const) {
      expect(con(motivo, texto), motivo).toThrow(/El motivo/);
    }
    for (const [motivo, texto] of [
      // Una sola palabra en común no alcanza: quien confirma lee los motivos antes.
      ["Nombraba a Persona", "Parada Persona"],
      // La misma dos veces es una sola.
      ["Nombraba a Persona, una persona", "Parada Persona"],
      // Las partículas no cuentan, juntas o no.
      ["Era el nombre de la casa", "Vuelta de la Persona"],
      ["Era de una casa y un campo, en la vuelta", "La Vuelta de un Persona y una en Uno"],
      ["Nombraba a una persona", "Casa A. Persona"],
      // Un texto sin letras ni números no está en ningún motivo.
      ["Era un guion", "—"],
    ] as const) {
      expect(con(motivo, texto), motivo).not.toThrow();
    }
  });

  it("REQ-RED-022: el motivo no puede decir dos palabras del texto de otra omisión; una de cada texto, sí", () => {
    const con = red(
      "Urquiza",
      nombre(1, "Casa Persona Uno", "Campo Vecino Dos"),
      nombre(2, "Campo Vecino Dos", "Urquiza"),
    );
    const omitir = (motivo: string) =>
      omitirTextos(con, [pedida("nombre/1"), { ...pedida("nombre/2"), motivo }], { registrada: false });
    expect(() => omitir("Era Uno, de la casa")).toThrow(/nombre\/2: El motivo/);
    expect(() => omitir("Era una casa de campo")).not.toThrow();
  });

  it("REQ-RED-022: cada texto y cada motivo se normaliza una sola vez, aunque un dato tenga muchas correcciones", () => {
    const CUANTAS = 40;
    const ids = Array.from({ length: CUANTAS }, (_, i) => i + 1);
    const con = red(
      "Urquiza",
      ...ids.map((i) => nombre(i, `Persona ${i}`, i === CUANTAS ? "Urquiza" : `Persona ${i + 1}`)),
    );
    const omisiones = ids.map((i) => ({ ...pedida(`nombre/${i}`), motivo: `Motivo ${"x".repeat(i)}` }));
    const normalizar = vi.spyOn(String.prototype, "normalize");
    try {
      omitirTextos(con, omisiones, { registrada: false });
      const deCadaUno = new Map<string, number>();
      for (const texto of normalizar.mock.contexts.map(String)) deCadaUno.set(texto, (deCadaUno.get(texto) ?? 0) + 1);
      expect(deCadaUno.size).toBeGreaterThan(2 * CUANTAS);
      expect(Math.max(...["Persona 1", "Persona 40", "Urquiza", "Motivo x"].map((t) => deCadaUno.get(t) ?? 0))).toBe(1);
    } finally {
      normalizar.mockRestore();
    }
  });

  it("REQ-RED-022: el motivo de una omisión tampoco puede decir el texto de otra", () => {
    const con = red("Urquiza", nombre(1, "Persona", "Vecino"), nombre(2, "Vecino", "Urquiza"));
    const omisiones = [pedida("nombre/1"), { ...pedida("nombre/2"), motivo: "Nombraba a la misma persona" }];
    expect(() => omitirTextos(con, omisiones, { registrada: false })).toThrow(/nombre\/2: El motivo/);
  });

  it("REQ-RED-022: van siempre en el mismo orden y hasta el máximo", () => {
    const muchas = Array.from({ length: MAXIMO_DE_OMISIONES }, (_, i) => pedida(`nombre/${i + 1}`));
    expect(validarOmisiones(muchas.toReversed())).toEqual(validarOmisiones(muchas));
    expect(() => validarOmisiones([...muchas, pedida("nombre/501")])).toThrow(
      expect.objectContaining({ codigo: "omision-invalida" }),
    );
    expect(validarOmisiones(undefined)).toEqual([]);
  });
});
