// Reglas de la remisión a la CNRT (T1-72): qué se exige al registrar un envío, a qué hora cumple y qué sale reservado.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import type { DatosDePersona } from "./personas.ts";
import {
  CAUSAS_DE_ANULACION,
  cumplimientoDeLaRemision,
  datosDelRegistroEmitido,
  type EnvioRegistrado,
  enviosAValidar,
  type FilaParaEmitir,
  validarCausaDeLaAnulacion,
  validarEnvioDelDocumento,
  validarMotivoDeLaAnulacion,
} from "./remisionALaCnrt.ts";

const VENCE = new Date("2027-09-09T23:59:59.999-03:00");
const LUEGO = new Date("2027-09-20T12:00:00-03:00");
const envio = (enviadoEn: string, registradoEn: string, cambios: Partial<EnvioRegistrado> = {}): EnvioRegistrado => ({
  enviadoEn: new Date(enviadoEn),
  registradoEn: new Date(registradoEn),
  conArchivo: true,
  decision: null,
  trasUnRechazo: false,
  anuladoEn: null,
  ...cambios,
});
const estado = (...envios: EnvioRegistrado[]) => {
  const c = cumplimientoDeLaRemision(envios, VENCE, LUEGO);
  return [c.estado, c.cumplidaEn?.toISOString() ?? null, c.aValidarEn?.toISOString() ?? null];
};
const iso = (t: string) => new Date(t).toISOString();

const EN_PLAZO = "2027-09-09T09:00:00-03:00";
const TARDE = "2027-09-10T09:00:00-03:00";

describe("cumplimiento de la remisión", () => {
  it("REQ-SUC-018: sin envíos está pendiente hasta el vencimiento, inclusive, y después vencida", () => {
    expect(cumplimientoDeLaRemision([], VENCE, VENCE).estado).toBe("pendiente");
    expect(cumplimientoDeLaRemision([], VENCE, new Date(VENCE.getTime() + 1)).estado).toBe("vencida");
  });

  it("REQ-SUC-018: el envío registrado en el momento, hasta 15 minutos después, cumple a la hora declarada", () => {
    const enElLimite = envio("2027-09-09T23:55:00-03:00", "2027-09-10T00:10:00-03:00", { conArchivo: false });
    expect(estado(enElLimite)).toEqual(["cumplida", iso("2027-09-09T23:55:00-03:00"), null]);
    const unSegundoDespues = envio("2027-09-09T23:55:00-03:00", "2027-09-10T00:10:01-03:00", { conArchivo: false });
    expect(estado(unSegundoDespues)).toEqual(["cumplida_tarde", iso("2027-09-10T00:10:01-03:00"), null]);
  });

  it("REQ-SUC-014: cargado después del plazo con hora en plazo, queda a validar solo si trae el archivo que lo prueba", () => {
    expect(estado(envio(EN_PLAZO, TARDE))).toEqual(["a_validar", null, iso(EN_PLAZO)]);
    expect(estado(envio(EN_PLAZO, TARDE, { conArchivo: false }))).toEqual(["cumplida_tarde", iso(TARDE), null]);
  });

  it("REQ-SUC-014: aprobado cumple a la hora declarada; rechazado, a la del registro", () => {
    expect(estado(envio(EN_PLAZO, TARDE, { decision: "aprobada" }))).toEqual(["cumplida", iso(EN_PLAZO), null]);
    expect(estado(envio(EN_PLAZO, TARDE, { decision: "rechazada" }))).toEqual(["cumplida_tarde", iso(TARDE), null]);
  });

  it("REQ-SUC-014: después de un rechazo, otro envío cargado tarde del mismo período no queda a validar", () => {
    const rechazado = envio(EN_PLAZO, TARDE, { decision: "rechazada" });
    const otro = envio("2027-09-09T08:00:00-03:00", "2027-09-11T09:00:00-03:00");
    expect(estado(rechazado, otro)).toEqual(["cumplida_tarde", iso(TARDE), null]);
  });

  it("REQ-SUC-018: un reenvío tardío no empeora el envío que ya cumplió en plazo", () => {
    const enPlazo = envio(EN_PLAZO, EN_PLAZO);
    expect(estado(enPlazo, envio(TARDE, TARDE))).toEqual(["cumplida", iso(EN_PLAZO), null]);
  });

  it("REQ-SUC-018: cargado tarde pero dentro del plazo, cumple a la hora del registro sin validar nada", () => {
    expect(estado(envio(EN_PLAZO, "2027-09-09T18:00:00-03:00"))).toEqual([
      "cumplida",
      iso("2027-09-09T18:00:00-03:00"),
      null,
    ]);
  });
});

describe("remisión con envíos anulados (T1-452)", () => {
  const ANULADO = new Date("2027-09-10T10:00:00-03:00");
  const anulado = (cambios: Partial<EnvioRegistrado> = {}) =>
    envio(EN_PLAZO, EN_PLAZO, { anuladoEn: ANULADO, ...cambios });

  it("REQ-SUC-018: con todos los envíos anulados vuelve a pendiente, y a vencida pasado el plazo", () => {
    expect(cumplimientoDeLaRemision([anulado()], VENCE, VENCE)).toEqual({
      estado: "pendiente",
      cumplidaEn: null,
      aValidarEn: null,
    });
    expect(estado(anulado())).toEqual(["vencida", null, null]);
    expect(estado(anulado({ registradoEn: new Date(TARDE), decision: "aprobada" }))).toEqual(["vencida", null, null]);
  });

  it("REQ-SUC-014: cumple con el envío que sigue valiendo, a su hora y no a la del anulado", () => {
    expect(estado(anulado(), envio(TARDE, TARDE))).toEqual(["cumplida_tarde", iso(TARDE), null]);
  });

  it("REQ-SUC-014: un envío a validar que se anula deja de estarlo", () => {
    const tardio = envio(EN_PLAZO, TARDE, { anuladoEn: ANULADO });
    expect(enviosAValidar([tardio], VENCE)).toEqual([]);
    expect(estado(tardio)).toEqual(["vencida", null, null]);
  });

  describe("tras un rechazo (T1-474)", () => {
    const DESPUES = "2027-09-11T09:00:00-03:00";
    const rechazado = envio(EN_PLAZO, TARDE, { decision: "rechazada", anuladoEn: ANULADO });
    const nuevo = envio(EN_PLAZO, DESPUES);

    it("REQ-SUC-014: anulado el envío rechazado, el que se registra después queda a validar", () => {
      expect(estado(rechazado, nuevo)).toEqual(["a_validar", null, iso(EN_PLAZO)]);
      expect(enviosAValidar([rechazado, nuevo], VENCE)).toEqual([nuevo]);
      expect(estado(rechazado, { ...nuevo, decision: "aprobada", trasUnRechazo: true })).toEqual([
        "cumplida",
        iso(EN_PLAZO),
        null,
      ]);
    });

    it("REQ-SUC-014: sin anular el rechazado, o registrado antes de anularlo, no queda a validar", () => {
      expect(estado({ ...rechazado, anuladoEn: null }, nuevo)).toEqual(["cumplida_tarde", iso(TARDE), null]);
      const deAntes = envio(EN_PLAZO, "2027-09-10T09:59:59.999-03:00");
      expect(estado(rechazado, deAntes)).toEqual(["cumplida_tarde", iso("2027-09-10T09:59:59.999-03:00"), null]);
      // Con los dos, se valida solo el nuevo.
      expect(enviosAValidar([rechazado, deAntes, nuevo], VENCE)).toEqual([nuevo]);
    });

    it("REQ-SUC-014: es una sola más: con otra decisión tras el rechazo, aprobada o rechazada, no hay otra", () => {
      for (const decision of ["aprobada", "rechazada"] as const) {
        const segundo = envio(EN_PLAZO, DESPUES, {
          decision,
          trasUnRechazo: true,
          anuladoEn: new Date("2027-09-12T09:00:00-03:00"),
        });
        const tercero = envio(EN_PLAZO, "2027-09-13T09:00:00-03:00");
        expect(estado(rechazado, segundo, tercero)).toEqual(["cumplida_tarde", iso("2027-09-13T09:00:00-03:00"), null]);
      }
    });
  });

  it("REQ-SUC-014: la causa es obligatoria y de la lista", () => {
    expect(CAUSAS_DE_ANULACION).toEqual(["rebotado", "cargado_por_error", "documento_equivocado", "otra"]);
    for (const causa of CAUSAS_DE_ANULACION) expect(validarCausaDeLaAnulacion(causa)).toBe(causa);
    for (const mala of [undefined, null, "", "rebotó", "sin_dato", "toString"]) {
      expect(() => validarCausaDeLaAnulacion(mala)).toThrow(
        expect.objectContaining({ estado: 422, codigo: "anulacion-sin-causa" }),
      );
    }
  });

  it("REQ-SUC-014: el motivo es obligatorio y se explica", () => {
    expect(validarMotivoDeLaAnulacion("  El correo rebotó: casilla inexistente  ")).toBe(
      "El correo rebotó: casilla inexistente",
    );
    for (const malo of [undefined, "", "   ", "rebotó"]) {
      expect(() => validarMotivoDeLaAnulacion(malo)).toThrow(
        expect.objectContaining({ estado: 422, codigo: "anulacion-sin-motivo" }),
      );
    }
  });
});

describe("envío del documento", () => {
  const emitidoEn = new Date("2027-09-09T08:30:40-03:00");
  const ahora = new Date("2027-09-09T09:00:00-03:00");
  const bueno = {
    enviadoEn: new Date("2027-09-09T08:45:00-03:00"),
    canal: "correo_electronico",
    destinatario: " partes@cnrt.example ",
    constancia: " Acuse 123 ",
  };
  const campos = (cambios: Partial<typeof bueno>) => {
    try {
      validarEnvioDelDocumento({ ...bueno, ...cambios }, { emitidoEn, ahora });
      return [];
    } catch (error) {
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).estado).toBe(422);
      return (error as ErrorDeDominio).errores?.map((e) => e.campo);
    }
  };

  it("REQ-SUC-014: exige canal escrito, destinatario, constancia y una hora entre la emisión y ahora", () => {
    expect(validarEnvioDelDocumento(bueno, { emitidoEn, ahora })).toEqual({
      canal: "correo_electronico",
      destinatario: "partes@cnrt.example",
      constancia: "Acuse 123",
    });
    expect(campos({ canal: "telefono", destinatario: " ", constancia: " " })).toEqual([
      "canal",
      "destinatario",
      "constancia",
    ]);
    // El mismo minuto de la emisión vale: un correo muestra la hora al minuto.
    expect(campos({ enviadoEn: new Date("2027-09-09T08:30:00-03:00") })).toEqual([]);
    expect(campos({ enviadoEn: new Date("2027-09-09T08:29:59-03:00") })).toEqual(["enviadoEn"]);
    expect(campos({ enviadoEn: new Date("2027-09-09T09:15:00-03:00") })).toEqual([]);
    expect(campos({ enviadoEn: new Date("2027-09-09T09:15:01-03:00") })).toEqual(["enviadoEn"]);
  });
});

describe("textos del registro con datos personales", () => {
  const fila = (causas: string[] | null, medidas: string[]): FilaParaEmitir =>
    ({
      sucesoId: "suc_1",
      numero: "BEL-2027-0042",
      fecha: "2027-05-10T13:00:00.000Z",
      lugar: { linea: "belgrano", ramal: "c3", km: 210.5 },
      tipologia: {
        registro: "accidentes",
        clase: "accidente",
        categoria: "descarrilamiento",
        subtipo: null,
        gravedad: "grave",
      },
      causasPresuntas: causas,
      consecuencias: {
        victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
        conTerceros: false,
        interrumpe: false,
        interrupcionMinutos: null,
        danosViaM: null,
        marcas: { incendio: false, derrame: false, danoAmbiental: false },
      },
      medidasAdoptadas: medidas.map((descripcion) => ({
        descripcion,
        cumplidaEn: "2027-05-20T13:00:00.000Z",
        verificadaEn: null,
      })),
      informeConjunto: null,
      empresa: "e",
      normalizadoEn: null,
    }) as unknown as FilaParaEmitir;
  const emitir = (f: FilaParaEmitir, personas: DatosDePersona[]) =>
    datosDelRegistroEmitido([f], {
      empresa: "e",
      linea: "belgrano",
      corte: new Date("2027-09-10T00:00:00Z"),
      leidoEn: new Date("2027-09-10T00:00:00Z"),
      semestre: { numero: 1, desde: "2027-03-01", hasta: "2027-08-31" },
      personasDe: new Map([["suc_1", personas]]),
    });

  it("REQ-SUC-014: una causa o una medida que nombra a una persona del suceso sale «[reservado]» y se informa cuál", () => {
    const f = fila(["Riel fisurado", "Omisión de JUANA pérez"], ["Reemplazo del riel", "Suspender al legajo L-1234"]);
    const { datos, reservados } = emitir(f, [{ nombre: "Juana Perez", documento: null, legajo: "L-1234" }]);
    expect(datos.filas[0]?.causas).toEqual(["Riel fisurado", "[reservado]"]);
    expect(datos.filas[0]?.medidas.map((m) => m.descripcion)).toEqual(["Reemplazo del riel", "[reservado]"]);
    expect(reservados).toEqual([
      { numero: "BEL-2027-0042", campo: "causas" },
      { numero: "BEL-2027-0042", campo: "medidas" },
    ]);
  });

  it("REQ-SUC-014: reserva el dato cargado aunque esté escrito de otra forma, y no lo que solo se le parece", () => {
    const persona = {
      nombre: "Juana Pérez",
      documento: "30123456",
      legajo: "L-1234",
      contacto: "011 4567-8901 / juana@correo.ar",
      domicilio: "Av. San Martín 742, piso 3, Quilmes",
    };
    const causasCon = (persona: DatosDePersona, causas: string[]) =>
      emitir(fila(causas, []), [persona]).datos.filas[0]?.causas;
    const llevan = [
      "Omisión de Pérez, Juana",
      "Omisión del conductor Pérez",
      "Omisión de PEREZ",
      "DNI 30.123.456",
      "DNI30123456",
      "CUIL 20-30123456-3",
      "legajo L1234",
      "legajo 1234",
      "legajo 01234",
      "Llamar al 4567 8901",
      "Escribir a Juana@correo.ar",
      "Vive en San Martín al 742",
    ];
    for (const texto of llevan) expect([texto, causasCon(persona, [texto])]).toEqual([texto, ["[reservado]"]]);
    const noLlevan = [
      "Riel fisurado en el km 210,500 (BEL-2027-0042)",
      "Falta de 742 bulones",
      "Reemplazo de 11.234 durmientes",
      "Legajo L-12345",
      "Error del conductor",
      "Perezoso accionamiento del freno",
    ];
    expect(causasCon(persona, noLlevan)).toEqual(noLlevan);
  });

  it("REQ-SUC-014: un legajo igual a parte del número del suceso o del km no los reserva, pero sí donde se lo nombra", () => {
    const f = fila(["Falla de BEL-2027-0042 en el km 210,500", "Omisión del legajo 0042"], []);
    expect(emitir(f, [{ legajo: "0042" }, { legajo: "500" }]).datos.filas[0]?.causas).toEqual([
      "Falla de BEL-2027-0042 en el km 210,500",
      "[reservado]",
    ]);
  });

  it("REQ-SUC-014: el suceso que cargó otra empresa sale con ella junto al número, y su número sigue siendo público", () => {
    const f = { ...fila(["Falla de BEL-2027-0042", "Omisión del legajo 0042"], []), empresa: "contratista" };
    const { datos, reservados } = emitir(f, [{ legajo: "0042" }]);
    expect(datos.filas[0]).toMatchObject({
      numero: "BEL-2027-0042 (contratista)",
      causas: ["Falla de BEL-2027-0042", "[reservado]"],
    });
    expect(reservados).toEqual([{ numero: "BEL-2027-0042 (contratista)", campo: "causas" }]);
  });

  it("REQ-SUC-014: una persona cargada sin identificar no reserva cada causa que nombra su función", () => {
    const f = fila(["Omisión del conductor", "Omisión del conductor no identificado"], []);
    expect(emitir(f, [{ nombre: "Conductor no identificado" }]).datos.filas[0]?.causas).toEqual([
      "Omisión del conductor",
      "[reservado]",
    ]);
  });

  it("REQ-SUC-014: la investigación sin concluir va como tal, no como una lista vacía", () => {
    expect(emitir(fila(null, []), []).datos.filas[0]?.causas).toBeNull();
  });
});
