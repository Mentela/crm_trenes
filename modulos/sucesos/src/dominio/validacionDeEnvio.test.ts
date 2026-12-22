// Reglas de la validación de un envío retroactivo «a validar» (T1-358; REQ-SUC-006; contrato 24.3.1).
import type { CargoOcupado, Rol, Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  cumplimientoTrasLaValidacion,
  type EnvioConDecision,
  exigirEnvioValidable,
  exigirOtroValidador,
  horaValidaDelEnvio,
  validarFundamentoDeLaDecision,
  veElFundamento,
} from "./validacionDeEnvio.ts";

const VENCE = new Date("2027-07-08T06:10:00-03:00");
const DECLARADA = new Date("2027-07-07T20:00:00-03:00");
const REGISTRO = new Date("2027-07-08T12:00:00-03:00");

const errorDe = (f: () => unknown): ErrorDeDominio => {
  try {
    f();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("No lanzó");
};

const envio = (destino: string, cambios: Partial<EnvioConDecision> = {}): EnvioConDecision => ({
  destino,
  enviadaEn: DECLARADA,
  registradoEn: REGISTRO,
  decision: null,
  ...cambios,
});

describe("hora válida de un envío", () => {
  it("REQ-SUC-006: aprobado cuenta a la hora declarada, rechazado a la del registro y sin decidir no cuenta", () => {
    expect(horaValidaDelEnvio(envio("cnrt", { decision: "aprobada" }), VENCE)).toEqual(DECLARADA);
    expect(horaValidaDelEnvio(envio("cnrt", { decision: "rechazada" }), VENCE)).toEqual(REGISTRO);
    expect(horaValidaDelEnvio(envio("cnrt"), VENCE)).toBeNull();
  });

  it("REQ-SUC-006: el no retroactivo cuenta a su hora y el registrado hasta el vencimiento inclusive, a la del registro, sin decisión", () => {
    const aTiempo = new Date("2027-07-07T20:10:00-03:00");
    expect(horaValidaDelEnvio(envio("cnrt", { registradoEn: aTiempo }), VENCE)).toEqual(DECLARADA);
    expect(horaValidaDelEnvio(envio("cnrt", { registradoEn: VENCE }), VENCE)).toEqual(VENCE);
    expect(horaValidaDelEnvio(envio("cnrt", { registradoEn: new Date(VENCE.getTime() + 1) }), VENCE)).toBeNull();
  });
});

describe("cumplimiento tras la validación", () => {
  it("REQ-SUC-006: cumple recién con un envío válido a cada destino exigido, y a la hora del último", () => {
    const aprobado = envio("concedente", { decision: "aprobada" });
    expect(cumplimientoTrasLaValidacion([aprobado], VENCE)).toBeNull();
    expect(cumplimientoTrasLaValidacion([aprobado, envio("cnrt")], VENCE)).toBeNull();
    const masTarde = new Date("2027-07-07T22:00:00-03:00");
    expect(
      cumplimientoTrasLaValidacion([aprobado, envio("cnrt", { decision: "aprobada", enviadaEn: masTarde })], VENCE),
    ).toEqual({ cumplidoEn: masTarde, motivo: "validacion_aprobada" });
  });

  it("REQ-SUC-006: con un destino rechazado y el otro aprobado cumple a la hora del registro", () => {
    expect(
      cumplimientoTrasLaValidacion(
        [envio("concedente", { decision: "rechazada" }), envio("cnrt", { decision: "aprobada" })],
        VENCE,
      ),
    ).toEqual({ cumplidoEn: REGISTRO, motivo: "validacion_rechazada" });
  });

  it("REQ-SUC-006: con un destino rechazado y el otro sin decidir ya está fuera de plazo, a la hora del registro", () => {
    const rechazado = envio("concedente", { decision: "rechazada" });
    expect(cumplimientoTrasLaValidacion([rechazado, envio("cnrt")], VENCE)).toEqual({
      cumplidoEn: REGISTRO,
      motivo: "validacion_rechazada",
    });
    // Sin envío al otro destino no hay cumplimiento, ni tardío.
    expect(cumplimientoTrasLaValidacion([rechazado], VENCE)).toBeNull();
  });
});

describe("qué se valida y quién", () => {
  const validable = {
    tipo: "hecho_relevante",
    destino: "cnrt",
    enviadaEn: DECLARADA,
    registradoEn: REGISTRO,
    evidencias: 1,
  };

  it("REQ-SUC-006: solo un envío retroactivo del hecho relevante con evidencia se puede validar (422)", () => {
    expect(() => exigirEnvioValidable(validable)).not.toThrow();
    for (const cambio of [
      { tipo: "arrollamiento" },
      { destino: null },
      { enviadaEn: null },
      { registradoEn: DECLARADA },
      { evidencias: 0 },
    ]) {
      const error = errorDe(() => exigirEnvioValidable({ ...validable, ...cambio }));
      expect([error.codigo, error.estado], JSON.stringify(cambio)).toEqual(["envio-no-validable", 422]);
    }
  });

  it("REQ-SUC-006: no valida quien registró el envío, ni quien cargó o asoció alguna de sus evidencias (403)", () => {
    const e = {
      registradoPor: "usuario:registra",
      evidencias: [
        { cargadaPor: "usuario:carga", asociadaPor: "usuario:registra" },
        { cargadaPor: "usuario:registra", asociadaPor: "usuario:asocia" },
      ],
    };
    for (const actor of ["usuario:registra", "usuario:carga", "usuario:asocia"]) {
      expect(errorDe(() => exigirOtroValidador(actor, e)).estado, actor).toBe(403);
    }
    expect(() => exigirOtroValidador("usuario:otro", e)).not.toThrow();
  });

  it("REQ-SUC-006: la decisión exige un fundamento escrito (422)", () => {
    for (const vacio of ["", "   ", "ok", `${" ".repeat(30)}ok`]) {
      expect(errorDe(() => validarFundamentoDeLaDecision(vacio))).toMatchObject({
        estado: 422,
        errores: [expect.objectContaining({ campo: "fundamento" })],
      });
    }
    expect(validarFundamentoDeLaDecision("  El acuse trae la hora del servidor de correo.  ")).toBe(
      "El acuse trae la hora del servidor de correo.",
    );
  });
});

describe("quién ve el fundamento de la decisión (contrato 24.3.1; decisión del 2026-12-22)", () => {
  const SUCESO = { empresa: "concesionaria", linea: "belgrano", ramal: "c3" };
  const VALIDACION = { decididaPor: "usuario:u-jefe" };
  const quien = (rol: Rol, cargos: CargoOcupado[] = [], cambios: Partial<Usuario> = {}): Usuario => ({
    id: "u-otro",
    nombre: "Otro",
    empresa: "concesionaria",
    roles: [rol],
    alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: ["c3"] },
    cargos,
    ...cambios,
  });
  const ve = (usuario: Usuario) => veElFundamento(`usuario:${usuario.id}`, usuario, VALIDACION, SUCESO);

  it.each<[string, Usuario]>([
    ["quien validó, aunque ya no ocupe el cargo", quien("concesionario", [], { id: "u-jefe" })],
    [
      "el concesionario con un cargo en el ramal",
      quien("concesionario", [{ cargo: "referente_so", linea: "belgrano", ramal: "c3" }]),
    ],
    [
      "el concesionario con un cargo en toda la línea",
      quien("concesionario", [{ cargo: "jefe_via_y_obras", linea: "belgrano" }]),
    ],
    [
      "el concesionario con un cargo en toda la concesión",
      quien("concesionario", [{ cargo: "responsable_concesionario" }]),
    ],
    ["la CNRT", quien("cnrt", [], { empresa: "cnrt" })],
  ])("REQ-SUC-006: lo ve %s", (_, usuario) => {
    expect(ve(usuario)).toBe(true);
  });

  const JEFE_UP: CargoOcupado = { cargo: "jefe_up", linea: "belgrano" };
  it.each<[string, Usuario]>([
    ["el concesionario sin cargo", quien("concesionario")],
    [
      "el concesionario con cargo en otro ramal",
      quien("concesionario", [{ ...JEFE_UP, linea: "belgrano", ramal: "c14" }]),
    ],
    ["el concesionario con cargo en otra línea", quien("concesionario", [{ cargo: "jefe_up", linea: "san-martin" }])],
    ["el concesionario con el cargo del operador", quien("concesionario", [{ cargo: "responsable_operador" }])],
    ["el concesionario de otra empresa", quien("concesionario", [JEFE_UP], { empresa: "otra" })],
    [
      "el concesionario que combina otro rol",
      quien("concesionario", [JEFE_UP], { roles: ["concesionario", "operador"] }),
    ],
    [
      "el rol de datos reservados sin cargo",
      quien("concesionario", [], { roles: ["concesionario", "datos_reservados"] }),
    ],
    ["un subcontratista, aunque traiga un cargo", quien("subcontratista", [JEFE_UP])],
    ["un operador, aunque traiga su cargo", quien("operador", [{ cargo: "responsable_operador" }, JEFE_UP])],
    ["la CNRT combinada con un subcontratista", quien("cnrt", [], { roles: ["cnrt", "subcontratista"] })],
  ])("REQ-SUC-006: no lo ve %s", (_, usuario) => {
    expect(ve(usuario)).toBe(false);
  });
});
