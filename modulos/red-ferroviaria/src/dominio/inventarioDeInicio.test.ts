import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { huellaDeContenido, jsonCanonico } from "./huella.ts";
import {
  claveDeElemento,
  type ElementoDeLaRed,
  empeoramientos,
  esPeor,
  inicioDelEmpeoramiento,
  lineaDeBase,
  validarActaDeTdP,
  validarCierreDelInformeInicial,
  validarDiscrepancia,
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
      },
      {
        discrepanciaId: "9",
        clave: "paso-a-nivel/3",
        atributo: "proteccion",
        valorNuevo: "senalizacion-pasiva",
        relevadoEl: "2027-02-10",
      },
      {
        discrepanciaId: "8",
        clave: "paso-a-nivel/3",
        atributo: "proteccion",
        valorNuevo: "barrera-manual",
        relevadoEl: "2027-02-05",
      },
      // Un elemento que no está en el inventario o un atributo que no tiene no cambian nada.
      {
        discrepanciaId: "10",
        clave: "tramo/99",
        atributo: "situacion",
        valorNuevo: "sin-operacion",
        relevadoEl: "2027-02-10",
      },
      { discrepanciaId: "11", clave: "tramo/1", atributo: "color", valorNuevo: "rojo", relevadoEl: "2027-02-10" },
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

  it("REQ-RED-023: una foto tomada después de hoy no es fuente del relevamiento", () => {
    const foto = { ...correccion.fuente.fotos[0], tomadaEn: "2027-03-11T10:00:00-03:00" };
    expect(
      campos(() => validarDiscrepancia({ ...correccion, fuente: { ...correccion.fuente, fotos: [foto] } }, HOY)),
    ).toEqual(["fuente/fotos/0/tomadaEn"]);
  });
});
