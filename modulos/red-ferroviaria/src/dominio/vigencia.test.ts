// Patrón de vigencia de los cambios de la red (REQ-RED-033) y cambio de progresivas de un tramo (REQ-RED-003): reglas
// puras, sin base ni reloj.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { traducirKm, validarCambioDeProgresivas } from "./progresivas.ts";
import { type Tramo, validarTramo } from "./tramos.ts";
import { fechaCivilEnArgentina, validarCambio, versionALaFecha } from "./vigencia.ts";

function errorDe(trabajo: () => unknown) {
  try {
    trabajo();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const HOY = "2027-03-10";
const AUTOR = "usuario:vyo-1";

describe("validarCambio", () => {
  it("REQ-RED-033: todo cambio deja fecha de vigencia, acto o fundamento y autor", () => {
    expect(
      validarCambio(
        { vigenteDesde: HOY, acto: " Resolución 3/2027 ", actoFecha: "2027-03-01" },
        { autor: AUTOR, hoy: HOY },
      ),
    ).toEqual({
      vigenteDesde: HOY,
      acto: "Resolución 3/2027",
      actoFecha: "2027-03-01",
      fundamento: null,
      autor: AUTOR,
      retroactivo: false,
    });
    expect(
      validarCambio({ vigenteDesde: "2027-04-01", fundamento: "Relevamiento de vía" }, { autor: AUTOR, hoy: HOY }),
    ).toMatchObject({
      acto: null,
      actoFecha: null,
      fundamento: "Relevamiento de vía",
      retroactivo: false,
    });
    const error = errorDe(() =>
      validarCambio({ vigenteDesde: "2027-13-01", fundamento: "  " }, { autor: " ", hoy: HOY }),
    );
    expect(error).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual(["vigenteDesde", "acto", "autor"]);
  });

  it("REQ-RED-033: un cambio con vigencia retroactiva exige fundamento y queda marcado como tal", () => {
    const sinFundamento = errorDe(() =>
      validarCambio(
        { vigenteDesde: "2027-01-01", acto: "Resolución 3/2027", actoFecha: "2027-03-01" },
        { autor: AUTOR, hoy: HOY },
      ),
    );
    expect(sinFundamento).toMatchObject({ codigo: "cambio-invalido" });
    expect(sinFundamento.errores?.map((e) => e.campo)).toEqual(["fundamento"]);
    const retroactivo = validarCambio(
      {
        vigenteDesde: "2027-01-01",
        acto: "Resolución 3/2027",
        actoFecha: "2027-03-01",
        fundamento: "La AC lo ordena desde enero",
      },
      { autor: AUTOR, hoy: HOY },
    );
    expect(retroactivo).toMatchObject({ retroactivo: true, fundamento: "La AC lo ordena desde enero" });
    // Desde hoy o desde una fecha futura no es retroactivo.
    expect(validarCambio({ vigenteDesde: HOY, fundamento: "x" }, { autor: AUTOR, hoy: HOY }).retroactivo).toBe(false);
  });

  it("el acto va con su fecha, que no puede ser posterior a hoy", () => {
    expect(
      errorDe(() => validarCambio({ vigenteDesde: HOY, acto: "Resolución 3/2027" }, { autor: AUTOR, hoy: HOY }))
        .errores,
    ).toEqual([{ campo: "actoFecha", mensaje: expect.any(String) }]);
    expect(
      errorDe(() =>
        validarCambio(
          { vigenteDesde: HOY, acto: "Resolución 3/2027", actoFecha: "2027-03-11" },
          { autor: AUTOR, hoy: HOY },
        ),
      ).errores,
    ).toEqual([{ campo: "actoFecha", mensaje: expect.stringContaining("posterior") }]);
    expect(
      errorDe(() =>
        validarCambio({ vigenteDesde: HOY, actoFecha: "2027-03-01", fundamento: "x" }, { autor: AUTOR, hoy: HOY }),
      ).errores,
    ).toEqual([{ campo: "acto", mensaje: expect.any(String) }]);
  });

  it("exigirActo pide el acto aunque haya fundamento", () => {
    expect(
      errorDe(() => validarCambio({ vigenteDesde: HOY, fundamento: "x" }, { autor: AUTOR, hoy: HOY, exigirActo: true }))
        .errores,
    ).toEqual([
      { campo: "acto", mensaje: expect.any(String) },
      { campo: "actoFecha", mensaje: expect.any(String) },
    ]);
  });
});

describe("fechas y versiones", () => {
  it("la fecha civil es la de Argentina (UTC−3), no la del servidor", () => {
    expect(fechaCivilEnArgentina(new Date("2027-03-10T02:59:59Z"))).toBe("2027-03-09");
    expect(fechaCivilEnArgentina(new Date("2027-03-10T03:00:00Z"))).toBe("2027-03-10");
  });

  it("REQ-RED-033: versionALaFecha devuelve la versión que regía ese día", () => {
    const versiones = [
      { n: 1, vigenteDesde: "2026-01-01", vigenteHasta: "2027-01-01" },
      { n: 2, vigenteDesde: "2027-01-01", vigenteHasta: "2027-06-01" },
      { n: 3, vigenteDesde: "2027-06-01", vigenteHasta: null },
    ];
    expect(versionALaFecha(versiones, "2025-12-31")).toBeUndefined();
    expect(versionALaFecha(versiones, "2026-12-31")?.n).toBe(1);
    expect(versionALaFecha(versiones, "2027-01-01")?.n).toBe(2);
    expect(versionALaFecha(versiones, "2030-01-01")?.n).toBe(3);
    expect(errorDe(() => versionALaFecha(versiones, "2027-02-30"))).toMatchObject({ codigo: "ubicacion-invalida" });
  });
});

const tramo = (kmDesde: number, kmHasta: number, cambios: Partial<Tramo> = {}): Tramo => ({
  ...validarTramo({
    ramal: "f1",
    kmDesde,
    kmHasta,
    origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 7 },
    vigenteDesde: "2026-01-01",
  }),
  ...cambios,
});

describe("validarCambioDeProgresivas", () => {
  const acto = { acto: "Nota AC 12/2027", actoFecha: "2027-03-01" };

  it("REQ-RED-003: un cambio de progresivas exige el acto que lo ordena y su fecha", () => {
    const error = errorDe(() =>
      validarCambioDeProgresivas(tramo(0, 100), { kmDesde: "10,000", kmHasta: "110,000", fundamento: "x" } as never, {
        autor: AUTOR,
        hoy: HOY,
      }),
    );
    expect(error).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual(["acto", "actoFecha"]);
  });

  it("REQ-RED-003: normaliza los km nuevos y rige desde la fecha del acto si no se dice otra", () => {
    expect(
      validarCambioDeProgresivas(
        tramo(0, 100),
        { kmDesde: "1.010,5", kmHasta: "1.110,5", ...acto, fundamento: "Corrección" },
        { autor: AUTOR, hoy: HOY },
      ),
    ).toEqual({
      kmDesde: 1010.5,
      kmHasta: 1110.5,
      cambio: {
        vigenteDesde: "2027-03-01",
        acto: "Nota AC 12/2027",
        actoFecha: "2027-03-01",
        fundamento: "Corrección",
        autor: AUTOR,
        retroactivo: true,
      },
    });
    expect(
      validarCambioDeProgresivas(
        tramo(0, 100),
        { kmDesde: 100, kmHasta: 0, ...acto, vigenteDesde: "2027-04-01" },
        { autor: AUTOR, hoy: HOY },
      ),
    ).toMatchObject({ kmDesde: 100, kmHasta: 0, cambio: { vigenteDesde: "2027-04-01", retroactivo: false } });
  });

  it("REQ-RED-003: rechaza un cambio sobre una versión que ya tiene su baja, que no rige después de ella o que no cambia nada", () => {
    const opciones = { autor: AUTOR, hoy: HOY };
    const campos = (vigente: Tramo, entrada: object) =>
      errorDe(() =>
        validarCambioDeProgresivas(vigente, { kmDesde: 5, kmHasta: 105, ...acto, ...entrada }, opciones),
      ).errores?.map((e) => e.campo);
    expect(campos(tramo(0, 100, { vigenteHasta: "2027-06-01" }), { vigenteDesde: "2027-04-01" })).toEqual(["tramoId"]);
    expect(campos(tramo(0, 100, { vigenteDesde: "2027-04-01" }), { vigenteDesde: "2027-04-01" })).toEqual([
      "vigenteDesde",
    ]);
    expect(campos(tramo(5, 105), { vigenteDesde: "2027-04-01" })).toEqual(["kmHasta"]);
    expect(campos(tramo(0, 100), { kmHasta: 5, vigenteDesde: "2027-04-01" })).toEqual(["kmHasta"]);
    expect(campos(tramo(0, 100), { kmDesde: "x", vigenteDesde: "2027-04-01" })).toEqual(["kmDesde"]);
  });
});

describe("traducirKm", () => {
  it("REQ-RED-003: traduce una ubicación de la versión anterior a la nueva conservando su lugar en el tramo", () => {
    // Corrimiento: la AC suma 1000 km a todo el tramo.
    expect(traducirKm(tramo(0, 100), tramo(1000, 1100), 37.125)).toBe(1037.125);
    // Inversión del sentido: el tramo pasa a ser descendente.
    expect(traducirKm(tramo(0, 100), tramo(100, 0), 30)).toBe(70);
    // Remedición: el mismo tramo mide 101 km; el punto conserva su fracción del recorrido, al metro.
    expect(traducirKm(tramo(200, 100), tramo(200, 99), 150)).toBe(149.5);
    expect(traducirKm(tramo(0, 3), tramo(0, 1), 1)).toBe(0.333);
    // Los extremos van a los extremos.
    expect(traducirKm(tramo(0, 100), tramo(1000, 1100), 0)).toBe(1000);
    expect(traducirKm(tramo(0, 100), tramo(1000, 1100), 100)).toBe(1100);
  });

  it("rechaza un km que no está en la versión anterior", () => {
    expect(errorDe(() => traducirKm(tramo(0, 100), tramo(1000, 1100), 100.001))).toMatchObject({
      codigo: "ubicacion-invalida",
    });
  });
});
