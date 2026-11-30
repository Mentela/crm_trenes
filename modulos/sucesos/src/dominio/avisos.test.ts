import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  contieneDatosReservados,
  exigeValidacionDeDifusion,
  huellaDelTexto,
  TIPOS_DE_AVISO_REGISTRABLES,
  validarAviso,
} from "./avisos.ts";
import { DESTINOS, type Destino } from "./derivacion.ts";

const SUCESO = new Date("2027-07-06T10:00:00-03:00");
const AHORA = new Date("2027-07-06T12:00:00-03:00");

describe("constancia del aviso", () => {
  it("REQ-SUC-003: la constancia es la huella SHA-256 del texto enviado, tal cual", () => {
    const texto = "Descarrilamiento en C3 km 210,500: vía interrumpida.";
    expect(huellaDelTexto(texto)).toBe(createHash("sha256").update(texto, "utf8").digest("hex"));
    expect(huellaDelTexto(texto)).not.toBe(huellaDelTexto(`${texto} `));
  });

  it("REQ-SUC-003: un aviso necesita destinatario, canal conocido, texto y una hora entre el suceso y ahora", () => {
    expect(() =>
      validarAviso(
        {
          destinatario: "Comisaría 3ra",
          canal: "telefono",
          enviadoEn: new Date("2027-07-06T10:20:00-03:00"),
          texto: "x",
        },
        { horaSuceso: SUCESO, ahora: AHORA },
      ),
    ).not.toThrow();
    try {
      validarAviso(
        { destinatario: " ", canal: "paloma", enviadoEn: new Date("2027-07-06T09:00:00-03:00"), texto: "" },
        { horaSuceso: SUCESO, ahora: AHORA },
      );
      expect.unreachable();
    } catch (error) {
      expect((error as { errores: { campo: string }[] }).errores.map((e) => e.campo)).toEqual([
        "destinatario",
        "canal",
        "texto",
        "enviadoEn",
      ]);
    }
    expect(() =>
      validarAviso(
        { destinatario: "x", canal: "radio", enviadoEn: new Date("2027-07-06T13:00:00-03:00"), texto: "x" },
        { horaSuceso: SUCESO, ahora: AHORA },
      ),
    ).toThrow(/no es válido/);
  });

  it("REQ-SUC-006: el hecho relevante no se registra como aviso: es la comunicación de T1-73", () => {
    expect(TIPOS_DE_AVISO_REGISTRABLES).not.toContain("hecho_relevante");
  });
});

describe("difusión validada", () => {
  it("REQ-SUC-025: solo lo externo que no va a una autoridad exige la validación de Seguridad Operacional", () => {
    const exigen = (Object.keys(DESTINOS) as Destino[]).filter(exigeValidacionDeDifusion);
    expect(exigen.sort()).toEqual(["art", "operador", "operador_pasajeros", "operadores_ramal", "seguros"]);
    for (const destino of ["policia", "cnrt", "concedente", "jefe_up", "gpl"] as const) {
      expect(exigeValidacionDeDifusion(destino), destino).toBe(false);
    }
  });

  it("REQ-SUC-025: encuentra un dato reservado en el texto sin importar mayúsculas, acentos ni espacios", () => {
    const reservados = ["Ramón  Quiroga", "LEG-77123", null, "ab"];
    expect(contieneDatosReservados("Conductor RAMON quiroga, herido leve", reservados)).toBe(true);
    expect(contieneDatosReservados("Legajo leg-77123", reservados)).toBe(true);
    expect(contieneDatosReservados("Hubo un herido leve; se lo trasladó al hospital", reservados)).toBe(false);
    // Un dato de menos de 3 caracteres no se busca: «ab» no hace saltar a «abierto».
    expect(contieneDatosReservados("Paso a nivel abierto", reservados)).toBe(false);
  });
});
