import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  buscarResponsableSuperpuesto,
  type DatosDeResponsable,
  kmFueraDeLaConcesion,
  ramalesDeLaEmpresa,
  responsableEn,
  validarResponsable,
} from "./responsables.ts";

const OPCIONES = { autor: "usuario:vyo-1", hoy: "2027-03-10" };
const AUTORIZACION = { acto: "Resolución MT 45/2027", fecha: "2027-03-01" };

const datos = (cambios: Partial<DatosDeResponsable> = {}): DatosDeResponsable => ({
  ramal: "a",
  kmDesde: 10,
  kmHasta: 50,
  funcion: "mantenimiento",
  empresa: "via-norte",
  tipo: "subcontratista",
  acto: "Contrato de subcontratación 7/2027",
  actoFecha: "2027-03-10",
  autorizacion: AUTORIZACION,
  ...cambios,
});

function errorDe(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const tramo = (ramal: string, kmDesde: number, kmHasta: number, linea = "san-martin") => ({
  tramoId: `t-${ramal}-${kmDesde}`,
  linea,
  ramal,
  kmDesde,
  kmHasta,
  vigenteDesde: "2026-01-01",
  vigenteHasta: null,
});

const asignacion = (cambios: Partial<ReturnType<typeof validarResponsable>> = {}) => ({
  ...validarResponsable(datos(), OPCIONES),
  linea: "san-martin",
  ...cambios,
});

describe("validarResponsable", () => {
  it("REQ-RED-006: la asignación queda con el instrumento que la respalda, su vigencia y la autorización del Concedente", () => {
    expect(validarResponsable(datos({ kmDesde: "50,000", kmHasta: 10 }), OPCIONES)).toEqual({
      ramal: "a",
      kmDesde: 50,
      kmHasta: 10,
      funcion: "mantenimiento",
      empresa: "via-norte",
      tipo: "subcontratista",
      autorizacion: AUTORIZACION,
      vigenteDesde: "2027-03-10",
      vigenteHasta: null,
      cambio: {
        vigenteDesde: "2027-03-10",
        acto: "Contrato de subcontratación 7/2027",
        actoFecha: "2027-03-10",
        fundamento: null,
        autor: "usuario:vyo-1",
        retroactivo: false,
      },
    });
  });

  it("REQ-RED-006: asignar un subcontratista exige la autorización del Concedente registrada y previa", () => {
    const sin = errorDe(() => validarResponsable(datos({ autorizacion: null }), OPCIONES));
    expect(sin).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(sin.errores?.map((e) => e.campo)).toEqual(["autorizacion"]);
    const posterior = errorDe(() =>
      validarResponsable(datos({ autorizacion: { ...AUTORIZACION, fecha: "2027-03-20" } }), OPCIONES),
    );
    expect(posterior.errores?.map((e) => e.campo)).toEqual(["autorizacion.fecha"]);
    // SOFSA en Pilar–Cabred (PBCP San Martín anexo 1, p. 24, nota 1) no es un subcontratista: no la necesita.
    const sofsa = validarResponsable(
      datos({ tipo: "operador-de-pasajeros", empresa: "sofsa", autorizacion: null }),
      OPCIONES,
    );
    expect(sofsa.autorizacion).toBeNull();
  });

  it("REQ-RED-006: sin instrumento, con km, función, tipo o empresa inválidos se rechaza con todos los errores", () => {
    const error = errorDe(() =>
      validarResponsable(
        datos({
          acto: "",
          actoFecha: undefined as never,
          kmDesde: 5,
          kmHasta: 5,
          funcion: "limpieza" as never,
          tipo: "otro" as never,
          empresa: "Vía Norte",
        }),
        OPCIONES,
      ),
    );
    expect(error.errores?.map((e) => e.campo).sort()).toEqual([
      "acto",
      "actoFecha",
      "empresa",
      "funcion",
      "kmHasta",
      "tipo",
    ]);
  });
});

describe("responsables en la red", () => {
  it("REQ-RED-006: dos responsables de la misma función en los mismos km a la vez se superponen; de otra función no", () => {
    const vigente = asignacion();
    expect(buscarResponsableSuperpuesto([vigente], { ...vigente, kmDesde: 40, kmHasta: 80 })).toBe(vigente);
    expect(buscarResponsableSuperpuesto([vigente], { ...vigente, funcion: "circulacion" })).toBeUndefined();
    expect(buscarResponsableSuperpuesto([vigente], { ...vigente, kmDesde: 50, kmHasta: 80 })).toBeUndefined();
  });

  it("REQ-RED-006: una asignación solo vale dentro de la red concesionada", () => {
    const tramos = [tramo("a", 0, 30), tramo("a", 30, 45)];
    expect(kmFueraDeLaConcesion({ ...asignacion(), kmDesde: 10, kmHasta: 45 }, tramos)).toEqual([]);
    expect(kmFueraDeLaConcesion(asignacion(), tramos)).toEqual([{ kmDesde: 45, kmHasta: 50 }]);
  });

  it("REQ-RED-006: la asignación de la función que rige en el km, si hay", () => {
    const vigente = asignacion();
    expect(responsableEn([vigente], "mantenimiento", { ramal: "a", km: 50, fecha: "2027-06-01" })).toBe(vigente);
    expect(responsableEn([vigente], "circulacion", { ramal: "a", km: 20, fecha: "2027-06-01" })).toBeUndefined();
    expect(responsableEn([vigente], "mantenimiento", { ramal: "a", km: 20, fecha: "2027-01-01" })).toBeUndefined();
  });

  it("REQ-RED-006: los ramales de una empresa a una fecha, y los de la concesionaria por defecto", () => {
    const tramos = [tramo("a", 0, 100), tramo("b", 0, 20), tramo("u1", 0, 10, "urquiza")];
    const asignaciones = [
      asignacion({ kmDesde: 0, kmHasta: 20, ramal: "b" }),
      asignacion({ kmDesde: 0, kmHasta: 20, ramal: "b", funcion: "circulacion" }),
      asignacion({ kmDesde: 0, kmHasta: 10, ramal: "a", empresa: "sofsa", tipo: "operador-de-pasajeros" }),
    ];
    const consulta = { fecha: "2027-06-01", empresaConcesionaria: "concesionaria" };
    expect(ramalesDeLaEmpresa(tramos, asignaciones, { ...consulta, empresa: "via-norte" })).toEqual([
      { linea: "san-martin", ramal: "b" },
    ]);
    expect(ramalesDeLaEmpresa(tramos, asignaciones, { ...consulta, empresa: "concesionaria" })).toEqual([
      { linea: "san-martin", ramal: "a" },
      { linea: "urquiza", ramal: "u1" },
    ]);
    expect(
      ramalesDeLaEmpresa(tramos, asignaciones, { ...consulta, empresa: "via-norte", fecha: "2027-01-01" }),
    ).toEqual([]);
  });
});
