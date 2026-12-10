import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { huellaDeContenido, jsonCanonico } from "./huella.ts";
import {
  claveDeElemento,
  conformidadesSinEfecto,
  type ElementoDeLaRed,
  empeoramientos,
  erroresDelValorCorregido,
  esPeor,
  finDelInformeInicial,
  inicioDelEmpeoramiento,
  lineaDeBase,
  PROFUNDIDAD_MAXIMA_DEL_VALOR_NUEVO,
  validarActaDeTdP,
  validarCierreDelInformeInicial,
  validarDiscrepancia,
  valorCorregidoVigente,
} from "./inventarioDeInicio.ts";

const HOY = "2027-03-10";
const HUELLA = "a".repeat(64);

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const campos = (fn: () => unknown) => (errorDe(fn).errores ?? []).map((e) => e.campo);

const elemento = (
  tipo: ElementoDeLaRed["tipo"],
  id: string,
  atributos: Record<string, unknown>,
  extra: Partial<ElementoDeLaRed> = {},
): ElementoDeLaRed => ({
  clave: claveDeElemento(tipo, id),
  tipo,
  id,
  linea: "belgrano",
  ramal: "c",
  kmDesde: 0,
  kmHasta: 10,
  atributos,
  ...extra,
});

describe("huella del inventario de inicio", () => {
  it("REQ-RED-022: el mismo contenido da la misma huella aunque cambie el orden de las claves; otro contenido, otra", () => {
    const a = { linea: "belgrano", elementos: [{ id: "1", atributos: { situacion: "en-operacion", km: 1.5 } }] };
    const b = { elementos: [{ atributos: { km: 1.5, situacion: "en-operacion" }, id: "1" }], linea: "belgrano" };
    expect(jsonCanonico(a)).toBe(jsonCanonico(b));
    expect(huellaDeContenido(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDeContenido(a)).toBe(huellaDeContenido(b));
    expect(huellaDeContenido({ ...a, linea: "urquiza" })).not.toBe(huellaDeContenido(a));
  });

  it("REQ-RED-022: no congela lo que no es JSON puro (una fecha o un número no finito)", () => {
    expect(() => jsonCanonico({ fecha: new Date() })).toThrow(/fecha/);
    expect(() => jsonCanonico({ km: Number.NaN })).toThrow(/finito/);
  });
});

describe("qué atributo empeoró", () => {
  it("REQ-RED-022: empeora la situación que deja de operar, la clase actual, la velocidad, la carga por eje, la protección del PaN, sus señales y la calificación de la OdA", () => {
    expect(esPeor("tramo", "situacion", "en-operacion", "sin-operacion")).toBe(true);
    expect(esPeor("tramo", "situacion", "sin-operacion", "clausurado-definitivo")).toBe(true);
    expect(esPeor("tramo", "situacion", "sin-operacion", "en-operacion")).toBe(false);
    expect(esPeor("tramo", "situacion", "en-operacion", "en-traspaso")).toBe(false);
    const clase = (actual: string | null) => ({ recibida: "III", actual, exigida: "IV" });
    expect(esPeor("segmento-de-capa", "clase", clase("III"), clase("II"))).toBe(true);
    expect(esPeor("segmento-de-capa", "clase", clase("III"), clase("IV"))).toBe(false);
    // Sin clase actual no se puede decir que empeoró.
    expect(esPeor("segmento-de-capa", "clase", clase("III"), clase(null))).toBe(false);
    expect(esPeor("segmento-de-capa", "velocidad", { kmPorHora: 60 }, { kmPorHora: 40 })).toBe(true);
    expect(esPeor("segmento-de-capa", "carga-por-eje", { toneladas: 20 }, { toneladas: 18 })).toBe(true);
    expect(esPeor("paso-a-nivel", "proteccion", "barrera-automatica", "senalizacion-pasiva")).toBe(true);
    expect(esPeor("paso-a-nivel", "proteccion", "senalizacion-pasiva", "barrera-manual")).toBe(false);
    expect(esPeor("paso-a-nivel", "senalP3", true, false)).toBe(true);
    expect(esPeor("paso-a-nivel", "senalP3", { sinDato: true, texto: "" }, false)).toBe(false);
    expect(esPeor("obra-de-arte", "calificacion", "bueno", "malo")).toBe(true);
    expect(esPeor("obra-de-arte", "calificacion", null, "malo")).toBe(false);
    // La superestructura no tiene un orden: un cambio no es un empeoramiento por sí solo.
    expect(esPeor("segmento-de-capa", "superestructura", { perfil: "UIC 54" }, { perfil: "38 kg" })).toBe(false);
  });

  it("REQ-RED-022: lista por elemento los atributos que empeoraron y los que ya no rigen; lo que mejoró o no cambió no sale", () => {
    const inicial = [
      elemento("tramo", "1", { situacion: "en-operacion" }),
      elemento("segmento-de-capa", "2", { capa: "velocidad", via: "unica", velocidad: { kmPorHora: 60 } }),
      elemento("paso-a-nivel", "3", { proteccion: "barrera-manual", senalP1: true, senalP3: true }, { kmHasta: 0 }),
      elemento("obra-de-arte", "4", { calificacion: "regular" }),
      elemento("tramo", "5", { situacion: "en-operacion" }),
    ];
    const actual = [
      elemento("tramo", "1", { situacion: "sin-circulacion" }),
      elemento("segmento-de-capa", "2", { capa: "velocidad", via: "unica", velocidad: { kmPorHora: 80 } }),
      elemento("paso-a-nivel", "3", { proteccion: "barrera-manual", senalP1: false, senalP3: true }, { kmHasta: 0 }),
      elemento("obra-de-arte", "4", { calificacion: "malo" }),
    ];
    const resultado = empeoramientos(inicial, actual);
    expect(resultado.empeorados).toEqual([
      { clave: "tramo/1", atributo: "situacion", inicial: "en-operacion", actual: "sin-circulacion" },
      { clave: "paso-a-nivel/3", atributo: "senalP1", inicial: true, actual: false },
      { clave: "obra-de-arte/4", atributo: "calificacion", inicial: "regular", actual: "malo" },
    ]);
    expect(resultado.sinVigencia).toEqual(["tramo/5"]);
  });

  it("REQ-RED-022: el empeoramiento rige desde el primer día de la racha peor que llega a la fecha", () => {
    const peorQueBueno = (v: unknown) => esPeor("obra-de-arte", "calificacion", "bueno", v);
    const historia = [
      { desde: "2027-01-01", valor: "bueno" },
      { desde: "2027-05-01", valor: "regular" },
      { desde: "2027-07-01", valor: "bueno" },
      { desde: "2027-09-01", valor: "regular" },
      { desde: "2027-11-01", valor: "malo" },
      { desde: "2028-02-01", valor: "regular" },
    ];
    expect(inicioDelEmpeoramiento(historia, peorQueBueno, "2027-12-31")).toBe("2027-09-01");
    expect(inicioDelEmpeoramiento(historia, peorQueBueno, "2027-06-15")).toBe("2027-05-01");
    expect(inicioDelEmpeoramiento(historia, peorQueBueno, "2027-08-01")).toBeNull();
    // Desordenada da lo mismo.
    expect(inicioDelEmpeoramiento([...historia].reverse(), peorQueBueno, "2028-03-01")).toBe("2027-09-01");
  });
});

describe("línea de base: inventario de inicio más informe inicial", () => {
  it("REQ-RED-022: la última corrección asentada en el informe inicial reemplaza el valor del acta; un valor relevado no es un empeoramiento", () => {
    const inicial = [
      elemento("tramo", "1", { situacion: "en-operacion" }),
      elemento("paso-a-nivel", "3", { proteccion: "barrera-automatica", senalP3: true }, { kmHasta: 0 }),
      elemento("obra-de-arte", "4", { calificacion: "bueno" }),
    ];
    const correcciones = [
      {
        discrepanciaId: "7",
        clave: "paso-a-nivel/3",
        atributo: "proteccion",
        valorNuevo: "fonoluminosa",
        relevadoEl: "2027-02-01",
        conforme: true,
      },
      {
        discrepanciaId: "9",
        clave: "paso-a-nivel/3",
        atributo: "proteccion",
        valorNuevo: "senalizacion-pasiva",
        relevadoEl: "2027-02-10",
        conforme: true,
      },
      {
        discrepanciaId: "8",
        clave: "paso-a-nivel/3",
        atributo: "proteccion",
        valorNuevo: "barrera-manual",
        relevadoEl: "2027-02-05",
        conforme: true,
      },
      // Un elemento que no está en el inventario o un atributo que no tiene no cambian nada.
      {
        discrepanciaId: "10",
        clave: "tramo/99",
        atributo: "situacion",
        valorNuevo: "sin-operacion",
        relevadoEl: "2027-02-10",
        conforme: true,
      },
      {
        discrepanciaId: "11",
        clave: "tramo/1",
        atributo: "color",
        valorNuevo: "rojo",
        relevadoEl: "2027-02-10",
        conforme: true,
      },
    ];
    const base = lineaDeBase(inicial, correcciones);
    expect(base.elementos.map((e) => e.atributos)).toEqual([
      { situacion: "en-operacion" },
      { proteccion: "senalizacion-pasiva", senalP3: true },
      { calificacion: "bueno" },
    ]);
    // El inventario congelado no se toca.
    expect(inicial[1]?.atributos.proteccion).toBe("barrera-automatica");
    expect(base.aplicadas).toEqual([
      {
        clave: "paso-a-nivel/3",
        atributo: "proteccion",
        discrepanciaId: "9",
        valorDelActa: "barrera-automatica",
        valorRelevado: "senalizacion-pasiva",
        relevadoEl: "2027-02-10",
      },
    ]);
    const actual = [
      elemento("tramo", "1", { situacion: "en-operacion" }),
      elemento("paso-a-nivel", "3", { proteccion: "senalizacion-pasiva", senalP3: true }, { kmHasta: 0 }),
      elemento("obra-de-arte", "4", { calificacion: "bueno" }),
    ];
    expect(empeoramientos(base.elementos, actual).empeorados).toEqual([]);
  });

  it("REQ-RED-022: una corrección con un valor que no se puede ordenar no apaga el control de ese atributo: queda fuera de la línea de base", () => {
    const clase = { recibida: "III", actual: "III", exigida: "IV" };
    const inicial = [
      elemento("obra-de-arte", "4", { calificacion: "bueno" }),
      elemento("segmento-de-capa", "5", { clase, velocidad: { kmPorHora: 60 } }),
    ];
    const correcciones = [
      {
        discrepanciaId: "1",
        clave: "obra-de-arte/4",
        atributo: "calificacion",
        valorNuevo: "Regular",
        relevadoEl: "2027-02-10",
        conforme: true,
      },
      {
        discrepanciaId: "2",
        clave: "segmento-de-capa/5",
        atributo: "clase",
        valorNuevo: "II",
        relevadoEl: "2027-02-10",
        conforme: true,
      },
      {
        discrepanciaId: "3",
        clave: "segmento-de-capa/5",
        atributo: "velocidad",
        valorNuevo: 40,
        relevadoEl: "2027-02-10",
        conforme: true,
      },
    ];
    const base = lineaDeBase(inicial, correcciones);
    expect(base.elementos).toEqual(inicial);
    expect(base.aplicadas).toEqual([]);
    expect(base.noAplicadas.map((c) => [c.discrepanciaId, c.motivo])).toEqual([
      ["1", "valor-no-comparable"],
      ["2", "valor-no-comparable"],
      ["3", "valor-no-comparable"],
    ]);
    const actual = [
      elemento("obra-de-arte", "4", { calificacion: "malo" }),
      elemento("segmento-de-capa", "5", { clase: { ...clase, actual: "II" }, velocidad: { kmPorHora: 40 } }),
    ];
    expect(empeoramientos(base.elementos, actual).empeorados.map((e) => `${e.clave}:${e.atributo}`)).toEqual([
      "obra-de-arte/4:calificacion",
      "segmento-de-capa/5:clase",
      "segmento-de-capa/5:velocidad",
    ]);
  });

  it("REQ-RED-022: solo entra la corrección del valor que congeló el acta y relevada dentro del plazo del informe inicial", () => {
    const inicial = [elemento("paso-a-nivel", "3", { proteccion: "barrera-automatica" }, { kmHasta: 0 })];
    const correccion = {
      discrepanciaId: "1",
      clave: "paso-a-nivel/3",
      atributo: "proteccion",
      valorNuevo: "senalizacion-pasiva",
      relevadoEl: "2027-02-10",
      conforme: true,
    };
    // Relevada sobre «barrera-manual»: la red cambió antes de la TdP y el acta ya congeló otro valor.
    const sobreOtroValor = lineaDeBase(inicial, [{ ...correccion, valorOriginal: "barrera-manual" }]);
    expect(sobreOtroValor.elementos).toEqual(inicial);
    expect(sobreOtroValor.noAplicadas).toEqual([
      {
        clave: "paso-a-nivel/3",
        atributo: "proteccion",
        discrepanciaId: "1",
        valorDelActa: "barrera-automatica",
        valorRelevado: "senalizacion-pasiva",
        relevadoEl: "2027-02-10",
        motivo: "otro-valor-del-acta",
      },
    ]);
    // Una anterior que sí corrige el valor del acta sigue rigiendo.
    const conUnaValida = lineaDeBase(inicial, [
      {
        ...correccion,
        discrepanciaId: "2",
        valorNuevo: "fonoluminosa",
        valorOriginal: "barrera-automatica",
        relevadoEl: "2027-02-01",
      },
      { ...correccion, valorOriginal: "barrera-manual" },
    ]);
    expect(conUnaValida.elementos[0]?.atributos.proteccion).toBe("fonoluminosa");
    // Contrato 6.1.1 y 6.3.5: pasado el plazo del informe inicial, una corrección no mueve la línea de base.
    expect(finDelInformeInicial("2027-03-01")).toBe("2027-06-29");
    const tarde = lineaDeBase(
      inicial,
      [{ ...correccion, valorOriginal: "barrera-automatica", relevadoEl: "2027-06-30" }],
      { relevadasHasta: finDelInformeInicial("2027-03-01") },
    );
    expect(tarde.elementos).toEqual(inicial);
    expect(tarde.noAplicadas.map((c) => c.motivo)).toEqual(["fuera-de-plazo"]);
    const aTiempo = lineaDeBase(
      inicial,
      [{ ...correccion, valorOriginal: "barrera-automatica", relevadoEl: "2027-06-29" }],
      { relevadasHasta: "2027-06-29" },
    );
    expect(aTiempo.aplicadas.map((c) => c.discrepanciaId)).toEqual(["1"]);
  });

  it("REQ-RED-023: el valor relevado de un atributo comparable es de su dominio y tiene la forma del que corrige", () => {
    const clase = { recibida: "III", actual: "III", exigida: "IV" };
    expect(erroresDelValorCorregido("obra-de-arte", "calificacion", "bueno", "regular")).toEqual([]);
    expect(erroresDelValorCorregido("segmento-de-capa", "clase", clase, { ...clase, actual: "II" })).toEqual([]);
    expect(erroresDelValorCorregido("segmento-de-capa", "velocidad", { kmPorHora: 60 }, { kmPorHora: 40 })).toEqual([]);
    expect(erroresDelValorCorregido("paso-a-nivel", "senalP3", true, false)).toEqual([]);
    for (const [tipo, atributo, original, nuevo] of [
      ["obra-de-arte", "calificacion", "bueno", "Regular"],
      ["obra-de-arte", "calificacion", "bueno", "excelente"],
      ["segmento-de-capa", "clase", clase, "II"],
      ["segmento-de-capa", "clase", clase, { actual: "II" }],
      ["segmento-de-capa", "velocidad", { kmPorHora: 60 }, 40],
      ["segmento-de-capa", "carga-por-eje", { toneladas: 20 }, { toneladas: "20" }],
      ["paso-a-nivel", "senalP3", true, "si"],
      ["tramo", "situacion", "en-operacion", "operativa"],
    ] as const) {
      expect(erroresDelValorCorregido(tipo, atributo, original, nuevo).map((e) => e.campo)).toEqual(["valorNuevo"]);
    }
    // Lo que no tiene orden no se controla.
    expect(erroresDelValorCorregido("segmento-de-capa", "superestructura", { riel: "54" }, "otro")).toEqual([]);
    expect(erroresDelValorCorregido("obra-de-arte", "calificacion", null, "bueno")).toEqual([]);
  });

  it("REQ-RED-023: con el original sin dato (una OdA sin inspección) el valor relevado igual tiene que ser del dominio del atributo", () => {
    expect(erroresDelValorCorregido("obra-de-arte", "calificacion", null, "regular")).toEqual([]);
    expect(erroresDelValorCorregido("segmento-de-capa", "velocidad", null, { kmPorHora: 40 })).toEqual([]);
    for (const [tipo, atributo, nuevo] of [
      ["obra-de-arte", "calificacion", "Regular"],
      ["obra-de-arte", "calificacion", "excelente"],
      ["segmento-de-capa", "velocidad", 40],
      ["segmento-de-capa", "clase", "II"],
      ["tramo", "situacion", "operativa"],
      ["paso-a-nivel", "senalP1", "si"],
    ] as const) {
      expect(erroresDelValorCorregido(tipo, atributo, null, nuevo).map((e) => e.campo)).toEqual(["valorNuevo"]);
    }
    // Un original fuera de dominio tampoco habilita cualquier valor nuevo.
    expect(erroresDelValorCorregido("obra-de-arte", "calificacion", "Bueno", "Malo").map((e) => e.campo)).toEqual([
      "valorNuevo",
    ]);
    // En la línea de base, una corrección así queda fuera aunque tenga la conformidad.
    const inicial = [elemento("obra-de-arte", "4", { calificacion: null })];
    const base = lineaDeBase(inicial, [
      {
        discrepanciaId: "1",
        clave: "obra-de-arte/4",
        atributo: "calificacion",
        valorNuevo: "excelente",
        relevadoEl: "2027-03-10",
        conforme: true,
      },
    ]);
    expect(base.elementos).toEqual(inicial);
    expect(base.noAplicadas.map((c) => c.motivo)).toEqual(["valor-no-comparable"]);
  });

  it("REQ-RED-022: una corrección sin la conformidad de BCyL o de la CNRT queda propuesta y no mueve la línea de base (ADR 0017, A + D)", () => {
    const inicial = [elemento("paso-a-nivel", "3", { proteccion: "barrera-automatica" }, { kmHasta: 0 })];
    const propuesta = {
      discrepanciaId: "1",
      clave: "paso-a-nivel/3",
      atributo: "proteccion",
      valorNuevo: "senalizacion-pasiva",
      valorOriginal: "barrera-automatica",
      relevadoEl: "2027-03-10",
      conforme: false,
    };
    const base = lineaDeBase(inicial, [propuesta], { relevadasHasta: "2027-06-29" });
    expect(base.elementos).toEqual(inicial);
    expect(base.aplicadas).toEqual([]);
    expect(base.noAplicadas).toEqual([
      {
        clave: "paso-a-nivel/3",
        atributo: "proteccion",
        discrepanciaId: "1",
        valorDelActa: "barrera-automatica",
        valorRelevado: "senalizacion-pasiva",
        relevadoEl: "2027-03-10",
        motivo: "sin-conformidad",
      },
    ]);
    // Sin la conformidad, el PaN con señalización pasiva sigue siendo un empeoramiento respecto del acta.
    const actual = [elemento("paso-a-nivel", "3", { proteccion: "senalizacion-pasiva" }, { kmHasta: 0 })];
    expect(empeoramientos(base.elementos, actual).empeorados.map((e) => e.atributo)).toEqual(["proteccion"]);
    // Con la conformidad registrada, la misma corrección entra.
    const conforme = lineaDeBase(inicial, [{ ...propuesta, conforme: true }], { relevadasHasta: "2027-06-29" });
    expect(conforme.aplicadas.map((c) => c.discrepanciaId)).toEqual(["1"]);
    expect(empeoramientos(conforme.elementos, actual).empeorados).toEqual([]);
    // Un defecto de la corrección se informa antes que la falta de conformidad.
    expect(
      lineaDeBase(inicial, [{ ...propuesta, valorOriginal: "barrera-manual" }]).noAplicadas.map((c) => c.motivo),
    ).toEqual(["otro-valor-del-acta"]);
  });

  it("REQ-RED-022: las correcciones encadenan: el valor original se compara con el vigente (el acta con las ya aplicadas), no solo con el acta", () => {
    const inicial = [elemento("paso-a-nivel", "3", { proteccion: "barrera-automatica" }, { kmHasta: 0 })];
    const c = (id: string, relevadoEl: string, valorOriginal: string, valorNuevo: string, conforme = true) => ({
      discrepanciaId: id,
      clave: "paso-a-nivel/3",
      atributo: "proteccion",
      valorOriginal,
      valorNuevo,
      relevadoEl,
      conforme,
    });
    // De barrera automática a fonoluminosa y de fonoluminosa a señalización pasiva: rige la segunda, en cualquier orden
    // de carga.
    const encadenadas = lineaDeBase(inicial, [
      c("2", "2027-03-20", "fonoluminosa", "senalizacion-pasiva"),
      c("1", "2027-03-10", "barrera-automatica", "fonoluminosa"),
    ]);
    expect(encadenadas.elementos[0]?.atributos.proteccion).toBe("senalizacion-pasiva");
    expect(encadenadas.aplicadas).toEqual([
      {
        clave: "paso-a-nivel/3",
        atributo: "proteccion",
        discrepanciaId: "2",
        valorDelActa: "barrera-automatica",
        valorRelevado: "senalizacion-pasiva",
        relevadoEl: "2027-03-20",
      },
    ]);
    expect(encadenadas.noAplicadas).toEqual([]);
    // Una posterior que corrige el valor del acta cuando ya rige otro no encadena: no pisa la aplicada.
    const desfasada = lineaDeBase(inicial, [
      c("1", "2027-03-10", "barrera-automatica", "fonoluminosa"),
      c("2", "2027-03-20", "barrera-automatica", "barrera-manual"),
    ]);
    expect(desfasada.elementos[0]?.atributos.proteccion).toBe("fonoluminosa");
    expect(desfasada.noAplicadas.map((x) => [x.discrepanciaId, x.motivo])).toEqual([["2", "otro-valor-del-acta"]]);
    // Si la primera no tiene la conformidad, el vigente sigue siendo el del acta y la segunda no encadena.
    const sinLaPrimera = lineaDeBase(inicial, [
      c("1", "2027-03-10", "barrera-automatica", "fonoluminosa", false),
      c("2", "2027-03-20", "fonoluminosa", "senalizacion-pasiva"),
    ]);
    expect(sinLaPrimera.elementos).toEqual(inicial);
    expect(sinLaPrimera.noAplicadas.map((x) => [x.discrepanciaId, x.motivo])).toEqual([
      ["1", "sin-conformidad"],
      ["2", "otro-valor-del-acta"],
    ]);
  });

  it("REQ-RED-023: el valor original de una corrección nueva es el vigente en la línea de base: dos correcciones encadenadas del mismo atributo, ambas conformes, se aplican las dos", () => {
    const inicial = [elemento("paso-a-nivel", "3", { proteccion: "barrera-automatica" }, { kmHasta: 0 })];
    const primera = {
      discrepanciaId: "1",
      clave: "paso-a-nivel/3",
      atributo: "proteccion",
      valorOriginal: "barrera-automatica",
      valorNuevo: "fonoluminosa",
      relevadoEl: "2027-03-10",
      conforme: true,
    };
    // Sin correcciones conformes rige el valor del acta: no hay valor corregido.
    expect(valorCorregidoVigente(inicial, [], "paso-a-nivel/3", "proteccion", "2027-03-20")).toBeNull();
    // Con la primera conforme, la segunda se asienta sobre «fonoluminosa», no sobre el valor del acta.
    const vigente = valorCorregidoVigente(inicial, [primera], "paso-a-nivel/3", "proteccion", "2027-03-20");
    expect(vigente).toEqual({ valor: "fonoluminosa" });
    const segunda = {
      discrepanciaId: "2",
      clave: "paso-a-nivel/3",
      atributo: "proteccion",
      valorOriginal: vigente?.valor,
      valorNuevo: "senalizacion-pasiva",
      relevadoEl: "2027-03-20",
      conforme: true,
    };
    const base = lineaDeBase(inicial, [primera, segunda]);
    expect(base.elementos[0]?.atributos.proteccion).toBe("senalizacion-pasiva");
    expect(base.aplicadas.map((a) => a.discrepanciaId)).toEqual(["2"]);
    expect(base.noAplicadas).toEqual([]);
    // Con el valor del acta como original (lo que se asentaba antes) la segunda no se aplicaría nunca.
    expect(
      lineaDeBase(inicial, [primera, { ...segunda, valorOriginal: "barrera-automatica" }]).noAplicadas.map(
        (c) => c.motivo,
      ),
    ).toEqual(["otro-valor-del-acta"]);
    // Una corrección relevada después del día de la nueva no cuenta para su valor original.
    expect(valorCorregidoVigente(inicial, [primera], "paso-a-nivel/3", "proteccion", "2027-03-09")).toBeNull();
    // Una propuesta (sin conformidad) no cambia el vigente: sigue el del acta.
    expect(
      valorCorregidoVigente(inicial, [{ ...primera, conforme: false }], "paso-a-nivel/3", "proteccion", "2027-03-20"),
    ).toBeNull();
    // Otro atributo u otro elemento no se ven afectados.
    expect(valorCorregidoVigente(inicial, [primera], "paso-a-nivel/3", "senalP3", "2027-03-20")).toBeNull();
    expect(valorCorregidoVigente(inicial, [primera], "paso-a-nivel/4", "proteccion", "2027-03-20")).toBeNull();
  });

  it("REQ-RED-022: una conformidad que dejaría la corrección sin efecto, o que dejaría sin efecto otra ya conforme, se detecta antes de registrarla", () => {
    const inicial = [elemento("paso-a-nivel", "3", { proteccion: "barrera-automatica" }, { kmHasta: 0 })];
    // A y B cargadas como propuestas: las dos parten del valor del acta.
    const a = {
      discrepanciaId: "1",
      clave: "paso-a-nivel/3",
      atributo: "proteccion",
      valorOriginal: "barrera-automatica",
      valorNuevo: "fonoluminosa",
      relevadoEl: "2027-03-10",
      conforme: false,
    };
    const b = { ...a, discrepanciaId: "2", valorNuevo: "barrera-manual", relevadoEl: "2027-03-12" };
    const motivos = (r: ReturnType<typeof conformidadesSinEfecto>) => ({
      cubiertas: r.cubiertas.map((c) => [c.discrepanciaId, c.motivo]),
      desplazadas: r.desplazadas.map((c) => [c.discrepanciaId, c.motivo]),
    });
    // Juntas: A se aplica y B no encadena.
    expect(motivos(conformidadesSinEfecto(inicial, [a, b], ["1", "2"]))).toEqual({
      cubiertas: [["2", "otro-valor-del-acta"]],
      desplazadas: [],
    });
    // Primero A: B, cargada antes de esa conformidad, ya no encadena.
    expect(motivos(conformidadesSinEfecto(inicial, [{ ...a, conforme: true }, b], ["2"]))).toEqual({
      cubiertas: [["2", "otro-valor-del-acta"]],
      desplazadas: [],
    });
    // Primero B (sola tiene efecto); después A la dejaría sin efecto.
    expect(motivos(conformidadesSinEfecto(inicial, [a, b], ["2"]))).toEqual({ cubiertas: [], desplazadas: [] });
    expect(motivos(conformidadesSinEfecto(inicial, [a, { ...b, conforme: true }], ["1"]))).toEqual({
      cubiertas: [],
      desplazadas: [["2", "otro-valor-del-acta"]],
    });
    // Encadenadas (B cargada sobre el valor de A conforme): las dos tienen efecto.
    expect(
      motivos(
        conformidadesSinEfecto(
          inicial,
          [
            { ...a, conforme: true },
            { ...b, valorOriginal: "fonoluminosa" },
          ],
          ["2"],
        ),
      ),
    ).toEqual({ cubiertas: [], desplazadas: [] });
    // Una conforme que ya estaba sin efecto no frena una conformidad nueva: no la desplaza esta.
    const c = { ...a, discrepanciaId: "3", valorNuevo: "senalizacion-pasiva", relevadoEl: "2027-03-14" };
    expect(
      motivos(conformidadesSinEfecto(inicial, [{ ...a, conforme: true }, { ...b, conforme: true }, c], ["3"])),
    ).toEqual({ cubiertas: [["3", "otro-valor-del-acta"]], desplazadas: [] });
  });
});

describe("validaciones", () => {
  it("REQ-RED-022: el acta de TdP pide línea, la fecha de la TdP (no futura) y la referencia del acta", () => {
    expect(validarActaDeTdP({ linea: "belgrano", fechaDeTdP: "2027-03-01", acta: " Acta TdP 1/2027 " }, HOY)).toEqual({
      linea: "belgrano",
      fechaDeTdP: "2027-03-01",
      acta: "Acta TdP 1/2027",
    });
    expect(campos(() => validarActaDeTdP({ linea: "", fechaDeTdP: "2027-03-11", acta: "" }, HOY))).toEqual([
      "linea",
      "fechaDeTdP",
      "acta",
    ]);
    expect(errorDe(() => validarActaDeTdP({}, HOY))).toMatchObject({
      codigo: "inventario-de-inicio-invalido",
      estado: 422,
    });
  });

  it("REQ-RED-023: el cierre del informe inicial pide línea, fecha no futura y el acta o la nota", () => {
    expect(validarCierreDelInformeInicial({ linea: "belgrano", cerradoEl: "2027-02-20", acta: "Nota 5" }, HOY)).toEqual(
      { linea: "belgrano", cerradoEl: "2027-02-20", acta: "Nota 5" },
    );
    expect(campos(() => validarCierreDelInformeInicial({ linea: "x", cerradoEl: "2027-03-11" }, HOY))).toEqual([
      "cerradoEl",
      "acta",
    ]);
  });

  const correccion = {
    linea: "belgrano",
    elemento: { tipo: "paso-a-nivel", id: "12" },
    tipo: "correccion",
    atributo: "proteccion",
    valorNuevo: "senalizacion-pasiva",
    relevadoEl: "2027-02-10",
    fuente: {
      acta: "Acta de relevamiento conjunto 3/2027",
      fotos: [
        {
          huella: HUELLA.toUpperCase(),
          nombre: "pan-12.jpg",
          tomadaEn: "2027-02-10T11:00:00-03:00",
          ramal: "c",
          km: "12,5",
        },
      ],
    },
  };

  it("REQ-RED-023: una corrección pide el atributo, el valor nuevo, el día del relevamiento y la fuente con fotos fechadas y ubicadas", () => {
    expect(validarDiscrepancia(correccion, HOY)).toEqual({
      linea: "belgrano",
      elemento: { tipo: "paso-a-nivel", id: "12" },
      tipo: "correccion",
      atributo: "proteccion",
      valorNuevo: "senalizacion-pasiva",
      observacion: null,
      relevadoEl: "2027-02-10",
      fuente: {
        acta: "Acta de relevamiento conjunto 3/2027",
        fotos: [{ huella: HUELLA, nombre: "pan-12.jpg", tomadaEn: "2027-02-10T11:00:00-03:00", ramal: "c", km: 12.5 }],
      },
    });
    expect(
      campos(() =>
        validarDiscrepancia(
          {
            ...correccion,
            atributo: " ",
            valorNuevo: undefined,
            relevadoEl: "2027-03-11",
            fuente: {
              acta: "",
              fotos: [{ huella: "x", nombre: "", tomadaEn: "2027-02-10T11:00", ramal: "", km: "-" }],
            },
          },
          HOY,
        ),
      ),
    ).toEqual([
      "atributo",
      "valorNuevo",
      "relevadoEl",
      "fuente/acta",
      "fuente/fotos/0/huella",
      "fuente/fotos/0/nombre",
      "fuente/fotos/0/tomadaEn",
      "fuente/fotos/0/ramal",
      "fuente/fotos/0/km",
    ]);
  });

  it("REQ-RED-023: una observación de estado pide el texto; el elemento es uno de la red", () => {
    const observacion = {
      ...correccion,
      tipo: "observacion-de-estado",
      atributo: undefined,
      valorNuevo: undefined,
      observacion: " Barrera sin funcionar ",
    };
    expect(validarDiscrepancia(observacion, HOY)).toMatchObject({
      tipo: "observacion-de-estado",
      atributo: null,
      valorNuevo: null,
      observacion: "Barrera sin funcionar",
    });
    expect(
      campos(() =>
        validarDiscrepancia({ ...observacion, observacion: "", elemento: { tipo: "estacion", id: "a" } }, HOY),
      ),
    ).toEqual(["elemento/tipo", "elemento/id", "observacion"]);
    expect(errorDe(() => validarDiscrepancia({ ...correccion, tipo: "otra" }, HOY))).toMatchObject({
      codigo: "discrepancia-invalida",
      estado: 422,
    });
  });

  it("REQ-RED-023: el carácter nulo (U+0000) en un texto se rechaza con el campo (422), no llega a la base", () => {
    expect(
      campos(() =>
        validarDiscrepancia(
          {
            ...correccion,
            valorNuevo: { kmPorHora: 40, "x\u0000": 1 },
            fuente: {
              acta: "Acta\u0000 3/2027",
              fotos: [{ ...correccion.fuente.fotos[0], nombre: "pan\u0000.jpg" }],
            },
          },
          HOY,
        ),
      ),
    ).toEqual(["valorNuevo", "fuente/acta", "fuente/fotos/0/nombre"]);
    expect(
      errorDe(() =>
        validarDiscrepancia(
          {
            ...correccion,
            tipo: "observacion-de-estado",
            atributo: undefined,
            valorNuevo: undefined,
            observacion: "Barrera\u0000",
          },
          HOY,
        ),
      ),
    ).toMatchObject({ codigo: "discrepancia-invalida", estado: 422, errores: [{ campo: "observacion" }] });
    expect(
      errorDe(() => validarActaDeTdP({ linea: "belgrano", fechaDeTdP: "2027-03-01", acta: "Acta\u0000" }, HOY)),
    ).toMatchObject({ codigo: "inventario-de-inicio-invalido", estado: 422, errores: [{ campo: "acta" }] });
    expect(
      errorDe(() =>
        validarCierreDelInformeInicial({ linea: "belgrano", cerradoEl: "2027-03-01", acta: "Nota\u0000" }, HOY),
      ),
    ).toMatchObject({ codigo: "informe-inicial-invalido", estado: 422, errores: [{ campo: "acta" }] });
  });

  it("REQ-RED-023: un surrogate UTF-16 sin pareja en un texto o una clave se rechaza con el campo (422), no llega a la base", () => {
    expect(
      campos(() =>
        validarDiscrepancia(
          {
            ...correccion,
            valorNuevo: { kmPorHora: 40, "x\uDC00": 1 },
            fuente: {
              acta: "Acta \uD800 3/2027",
              fotos: [{ ...correccion.fuente.fotos[0], nombre: "pan\uD800.jpg" }],
            },
          },
          HOY,
        ),
      ),
    ).toEqual(["valorNuevo", "fuente/acta", "fuente/fotos/0/nombre"]);
    expect(errorDe(() => validarDiscrepancia({ ...correccion, valorNuevo: "senalizacion\uD800" }, HOY))).toMatchObject({
      codigo: "discrepancia-invalida",
      estado: 422,
      errores: [{ campo: "valorNuevo" }],
    });
    // Un par bien formado (un emoji) sí se admite.
    expect(
      validarDiscrepancia({ ...correccion, fuente: { ...correccion.fuente, acta: "Acta \u{1F4F7} 3/2027" } }, HOY)
        .fuente.acta,
    ).toBe("Acta \u{1F4F7} 3/2027");
    expect(
      errorDe(() => validarActaDeTdP({ linea: "belgrano", fechaDeTdP: "2027-03-01", acta: "Acta\uDFFF" }, HOY)),
    ).toMatchObject({ codigo: "inventario-de-inicio-invalido", estado: 422, errores: [{ campo: "acta" }] });
    expect(
      errorDe(() =>
        validarCierreDelInformeInicial({ linea: "belgrano", cerradoEl: "2027-03-01", acta: "Nota\uD800" }, HOY),
      ),
    ).toMatchObject({ codigo: "informe-inicial-invalido", estado: 422, errores: [{ campo: "acta" }] });
  });

  it("REQ-RED-023: una entrada anidada a más de 32 niveles se rechaza con el campo (422) en lugar de dejar de revisarla", () => {
    let anidado: unknown = "\u0000";
    for (let i = 0; i < 40; i++) anidado = { a: anidado };
    const error = errorDe(() => validarDiscrepancia({ ...correccion, valorNuevo: anidado }, HOY));
    expect(error).toMatchObject({ codigo: "discrepancia-invalida", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual([`valorNuevo${"/a".repeat(32)}`]);
    expect(error.errores?.[0]?.mensaje).toContain("32");
    // Hasta 32 niveles se revisa entero: el U+0000 del fondo sale con su campo.
    let justo: unknown = "\u0000";
    for (let i = 0; i < 31; i++) justo = { a: justo };
    expect(campos(() => validarDiscrepancia({ ...correccion, valorNuevo: justo }, HOY))).toEqual([
      `valorNuevo${"/a".repeat(31)}`,
    ]);
  });

  it("REQ-RED-023: el valor nuevo de una corrección tiene a lo sumo 4 niveles de anidamiento; más hondo da 422 en valorNuevo", () => {
    expect(PROFUNDIDAD_MAXIMA_DEL_VALOR_NUEVO).toBe(4);
    const anidar = (
      niveles: number,
      hoja: unknown = "senalizacion-pasiva",
      envolver: (v: unknown) => unknown = (v) => ({ a: v }),
    ) => {
      let v = hoja;
      for (let i = 0; i < niveles; i++) v = envolver(v);
      return v;
    };
    // En el tope pasa, en un objeto o en una lista.
    expect(validarDiscrepancia({ ...correccion, valorNuevo: anidar(4) }, HOY)).toMatchObject({
      valorNuevo: anidar(4),
    });
    expect(validarDiscrepancia({ ...correccion, valorNuevo: anidar(4, 1, (v) => [v]) }, HOY)).toMatchObject({
      valorNuevo: [[[[1]]]],
    });
    // Un nivel más, no: en un objeto, en una lista o con la rama honda al lado de una chata.
    for (const valorNuevo of [anidar(5), anidar(5, 1, (v) => [v]), { b: 1, c: anidar(4, [], (v) => [v]) }]) {
      const error = errorDe(() => validarDiscrepancia({ ...correccion, valorNuevo }, HOY));
      expect(error).toMatchObject({ codigo: "discrepancia-invalida", estado: 422 });
      expect(error.errores).toEqual([{ campo: "valorNuevo", mensaje: expect.stringContaining("4 niveles") }]);
    }
    // El resto de la entrada sigue con el tope general.
    expect(validarDiscrepancia({ ...correccion, extra: anidar(10) }, HOY)).toMatchObject({
      valorNuevo: "senalizacion-pasiva",
    });
  });

  it("REQ-RED-023: una foto tomada después de hoy no es fuente del relevamiento", () => {
    const foto = { ...correccion.fuente.fotos[0], tomadaEn: "2027-03-11T10:00:00-03:00" };
    expect(
      campos(() => validarDiscrepancia({ ...correccion, fuente: { ...correccion.fuente, fotos: [foto] } }, HOY)),
    ).toEqual(["fuente/fotos/0/tomadaEn"]);
  });
});
