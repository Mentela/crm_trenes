import { describe, expect, it } from "vitest";
import { ErrorDeConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";

const PRODUCCION = {
  NODE_ENV: "production",
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
  CONCESION_FIN: "2077-02-28",
};

function errorDe(entorno: Record<string, string | undefined>): ErrorDeConfiguracion {
  try {
    leerConfiguracionDeLosModulos(entorno);
  } catch (error) {
    if (error instanceof ErrorDeConfiguracion) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeConfiguracion");
}

describe("configuración de los módulos que registra el worker", () => {
  it("en desarrollo, sin variables, usa la concesión de ejemplo con las tres líneas", () => {
    expect(leerConfiguracionDeLosModulos({}).concesion).toEqual({
      empresa: "concesionaria",
      tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"),
      finDeConcesion: "2077-02-28",
      lineas: ["belgrano", "san-martin", "urquiza"],
    });
  });

  it("toma la concesión y sus líneas del entorno", () => {
    expect(
      leerConfiguracionDeLosModulos({
        ...PRODUCCION,
        CONCESION_EMPRESA: "trenes-argentinos-cargas",
        CONCESION_TOMA_DE_POSESION: "2027-06-15T08:30:00-03:00",
        CONCESION_FIN: "2077-06-14",
        CONCESION_LINEAS: "belgrano, urquiza",
      }).concesion,
    ).toEqual({
      empresa: "trenes-argentinos-cargas",
      tomaDePosesion: new Date("2027-06-15T11:30:00Z"),
      finDeConcesion: "2077-06-14",
      lineas: ["belgrano", "urquiza"],
    });
  });

  it("en producción, la concesión es obligatoria y nombra todas las variables juntas", () => {
    expect(errorDe({ NODE_ENV: "production" }).problemas).toEqual([
      "CONCESION_EMPRESA: obligatoria en producción",
      "CONCESION_TOMA_DE_POSESION: obligatoria en producción",
      "CONCESION_FIN: obligatoria en producción",
    ]);
  });

  it("rechaza fechas inválidas, una TdP sin zona horaria, un fin anterior a la TdP y líneas mal escritas", () => {
    expect(
      errorDe({
        CONCESION_TOMA_DE_POSESION: "2027-03-01",
        CONCESION_FIN: "2077-02-30",
        CONCESION_EMPRESA: "con espacio",
        CONCESION_LINEAS: "belgrano,San Martín",
      }).problemas,
    ).toEqual([
      "CONCESION_EMPRESA: no puede tener espacios",
      "CONCESION_TOMA_DE_POSESION: tiene que ser una fecha y hora ISO 8601 con zona horaria (2027-03-01T00:00:00-03:00)",
      "CONCESION_FIN: tiene que ser una fecha AAAA-MM-DD",
      "CONCESION_LINEAS: códigos de línea separados por coma (belgrano,san-martin,urquiza)",
    ]);
    expect(
      errorDe({ CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00", CONCESION_FIN: "2027-02-28" }).problemas,
    ).toEqual(["CONCESION_FIN: tiene que ser posterior a la toma de posesión"]);
    expect(errorDe({ CONCESION_LINEAS: " , " }).problemas).toEqual([
      "CONCESION_LINEAS: códigos de línea separados por coma (belgrano,san-martin,urquiza)",
    ]);
  });
});
