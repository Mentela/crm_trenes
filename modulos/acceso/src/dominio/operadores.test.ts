import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  type DatosDeOperador,
  erroresDeOperador,
  erroresDeVinculacion,
  exigirSinErrores,
  faltaParaAprobar,
  inscripcionVigente,
} from "./operadores.ts";

const operador = (cambios: Partial<DatosDeOperador> = {}): DatosDeOperador => ({
  razonSocial: "Cargas del Norte SA",
  linea: "belgrano",
  inscripcion: {
    numero: "RNOF-0042",
    inscriptoEl: "2026-05-10",
    constancia: "Disposición ANSF 12/2026",
    venceEl: null,
  },
  vinculacion: {
    vinculado: false,
    causa: null,
    vigenteDesde: "2026-05-10",
    fundamento: "Declaración jurada del operador",
  },
  ...cambios,
});

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

describe("alta de un operador", () => {
  it("REQ-ACC-001: un operador inscripto en el RNOF con fecha, constancia y marca «no vinculado» entra", () => {
    expect(erroresDeOperador(operador(), { esLaConcesionaria: false })).toEqual([]);
  });

  it("REQ-ACC-001: sin número, fecha o constancia de inscripción en el RNOF no entra, con todas las faltas juntas", () => {
    const errores = erroresDeOperador(
      operador({
        razonSocial: " ",
        linea: "Belgrano!",
        inscripcion: { numero: " ", inscriptoEl: "2026-02-30", constancia: "", venceEl: null },
      }),
      { esLaConcesionaria: false },
    );
    expect(campos(errores)).toEqual([
      "razonSocial",
      "linea",
      "inscripcion.numero",
      "inscripcion.inscriptoEl",
      "inscripcion.constancia",
    ]);
  });

  it("REQ-ACC-001: el vencimiento de la inscripción es posterior a la inscripción", () => {
    const errores = erroresDeOperador(
      operador({ inscripcion: { numero: "R-1", inscriptoEl: "2026-05-10", constancia: "c", venceEl: "2026-05-10" } }),
      { esLaConcesionaria: false },
    );
    expect(campos(errores)).toEqual(["inscripcion.venceEl"]);
    const invalida = erroresDeOperador(
      operador({ inscripcion: { numero: "R-1", inscriptoEl: "2026-05-10", constancia: "c", venceEl: "mañana" } }),
      { esLaConcesionaria: false },
    );
    expect(campos(invalida)).toEqual(["inscripcion.venceEl"]);
  });

  it("REQ-ACC-001: la marca «vinculado» exige su causa y «no vinculado» no lleva causa", () => {
    const sinCausa = operador({
      vinculacion: { vinculado: true, causa: null, vigenteDesde: "2026-05-10", fundamento: "Mismo grupo" },
    });
    expect(campos(erroresDeOperador(sinCausa, { esLaConcesionaria: false }))).toEqual(["vinculacion.causa"]);
    const conCausa = operador({
      vinculacion: { vinculado: false, causa: "controlada", vigenteDesde: "2026-05-10", fundamento: "x" },
    });
    expect(campos(erroresDeOperador(conCausa, { esLaConcesionaria: false }))).toEqual(["vinculacion.causa"]);
    const causaInvalida = operador({
      vinculacion: { vinculado: true, causa: "amiga" as never, vigenteDesde: "2026-05-10", fundamento: "x" },
    });
    expect(campos(erroresDeOperador(causaInvalida, { esLaConcesionaria: false }))).toEqual(["vinculacion.causa"]);
  });

  it("REQ-ACC-001: la marca lleva vigencia y fundamento", () => {
    const errores = erroresDeOperador(
      operador({ vinculacion: { vinculado: false, causa: null, vigenteDesde: "10/05/2026", fundamento: "  " } }),
      { esLaConcesionaria: false },
    );
    expect(campos(errores)).toEqual(["vinculacion.vigenteDesde", "vinculacion.fundamento"]);
  });

  it("REQ-ACC-001: la causa «concesionario» es solo de la propia concesionaria inscripta como operador", () => {
    const ajeno = operador({
      vinculacion: { vinculado: true, causa: "concesionario", vigenteDesde: "2026-05-10", fundamento: "x" },
    });
    expect(campos(erroresDeOperador(ajeno, { esLaConcesionaria: false }))).toEqual(["vinculacion.causa"]);
    expect(erroresDeOperador(ajeno, { esLaConcesionaria: true })).toEqual([]);
  });

  it("REQ-ACC-001: la concesionaria inscripta como operador queda «vinculado» por ser el concesionario (contrato 7.2.3.4)", () => {
    const noVinculada = operador();
    expect(erroresDeOperador(noVinculada, { esLaConcesionaria: true })).toEqual([
      { campo: "vinculacion.causa", mensaje: expect.stringContaining("concesionario") },
    ]);
    const otraCausa = operador({
      vinculacion: { vinculado: true, causa: "mismo_grupo", vigenteDesde: "2026-05-10", fundamento: "x" },
    });
    expect(campos(erroresDeOperador(otraCausa, { esLaConcesionaria: true }))).toEqual(["vinculacion.causa"]);
  });
});

describe("cambio de la marca de vinculación", () => {
  it("REQ-ACC-001: el cambio valida causa, vigencia y fundamento como el alta", () => {
    expect(
      erroresDeVinculacion(
        { vinculado: true, causa: "controlante", vigenteDesde: "2026-08-01", fundamento: "Compra de acciones" },
        { esLaConcesionaria: false },
      ),
    ).toEqual([]);
    expect(
      campos(
        erroresDeVinculacion(
          { vinculado: true, causa: null, vigenteDesde: "", fundamento: "" },
          { esLaConcesionaria: false },
        ),
      ),
    ).toEqual(["vinculacion.causa", "vinculacion.vigenteDesde", "vinculacion.fundamento"]);
  });

  it("exigirSinErrores no hace nada sin errores y junta todas las faltas en un 422", () => {
    expect(() => exigirSinErrores([], "El operador")).not.toThrow();
    let error: unknown;
    try {
      exigirSinErrores(
        [
          { campo: "a", mensaje: "m" },
          { campo: "b", mensaje: "n" },
        ],
        "El operador",
      );
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({
      estado: 422,
      codigo: "operador-invalido",
      errores: [{ campo: "a" }, { campo: "b" }],
    });
  });
});

describe("inscripción vigente en el RNOF", () => {
  const inscripcion = { numero: "R-1", inscriptoEl: "2026-05-10", constancia: "c", venceEl: "2027-05-10" };

  it("REQ-ACC-001: rige desde la fecha de inscripción hasta su vencimiento, inclusive", () => {
    expect(inscripcionVigente(inscripcion, "2026-05-09")).toBe(false);
    expect(inscripcionVigente(inscripcion, "2026-05-10")).toBe(true);
    expect(inscripcionVigente(inscripcion, "2027-05-10")).toBe(true);
    expect(inscripcionVigente(inscripcion, "2027-05-11")).toBe(false);
    expect(inscripcionVigente({ ...inscripcion, venceEl: null }, "2090-01-01")).toBe(true);
  });

  it("REQ-ACC-001: una solicitud no se aprueba sin operador, sin alta confirmada o sin inscripción vigente", () => {
    const hoy = "2026-06-01";
    expect(faltaParaAprobar(null, hoy)).toMatch(/no está dado de alta/);
    expect(faltaParaAprobar({ inscripcion, altaConfirmada: false }, hoy)).toMatch(/confirm/);
    expect(faltaParaAprobar({ inscripcion, altaConfirmada: true }, "2028-01-01")).toMatch(/inscripción vigente/);
    expect(faltaParaAprobar({ inscripcion, altaConfirmada: true }, hoy)).toBeNull();
  });
});
