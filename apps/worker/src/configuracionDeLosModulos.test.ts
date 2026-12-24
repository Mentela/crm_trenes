import { describe, expect, it } from "vitest";
import { ErrorDeConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";

const PRODUCCION = {
  NODE_ENV: "production",
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
  CONCESION_FIN: "2077-02-28",
  CONCESION_FIRMA_DEL_CONTRATO: "2026-11-01",
  ARCHIVOS_S3_BUCKET: "crm-archivos",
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
      firmaDelContrato: "2026-11-01",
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
        CONCESION_FIRMA_DEL_CONTRATO: "2027-02-15",
      }).concesion,
    ).toEqual({
      empresa: "trenes-argentinos-cargas",
      tomaDePosesion: new Date("2027-06-15T11:30:00Z"),
      finDeConcesion: "2077-06-14",
      lineas: ["belgrano", "urquiza"],
      firmaDelContrato: "2027-02-15",
    });
  });

  it("REQ-BIE-005: en desarrollo, sin variables, el almacén es el MinIO de `pnpm infra --profile archivos`", () => {
    expect(leerConfiguracionDeLosModulos({}).archivos).toMatchObject({
      endpoint: "http://localhost:9000",
      bucket: "crm-evidencias",
      credenciales: { accessKeyId: "crm", secretAccessKey: "crm-desarrollo" },
    });
  });

  it("REQ-BIE-005: en producción toma el almacén del entorno, sin los valores de desarrollo", () => {
    const { archivos } = leerConfiguracionDeLosModulos({ ...PRODUCCION, ARCHIVOS_S3_REGION: "sa-east-1" });
    expect(archivos).toMatchObject({ bucket: "crm-archivos", region: "sa-east-1" });
    expect(archivos.endpoint).toBeUndefined();
    expect(archivos.credenciales).toBeUndefined();
  });

  it("REQ-BIE-005: en producción, sin el almacén, la configuración no se lee y nombra la variable", () => {
    const { ARCHIVOS_S3_BUCKET: _, ...sinBucket } = PRODUCCION;
    expect(errorDe(sinBucket).problemas).toEqual(["ARCHIVOS_S3_BUCKET: obligatoria en producción"]);
    // Una mal escrita también se nombra, sin mostrar su valor.
    expect(errorDe({ ...PRODUCCION, ARCHIVOS_S3_ACCESS_KEY_ID: "clave-secreta" }).problemas).toEqual([
      "ARCHIVOS_S3_ACCESS_KEY_ID y ARCHIVOS_S3_SECRET_ACCESS_KEY van juntas",
    ]);
  });

  it.each(["20", "51"])("REQ-BIE-006: con un tamaño máximo de archivo de %s MB no arranca, y dice por qué", (mb) => {
    expect(() => leerConfiguracionDeLosModulos({ ARCHIVOS_TAMANO_MAXIMO_MB: mb })).toThrow(
      /ARCHIVOS_TAMANO_MAXIMO_MB: por ahora tiene que ser 50/,
    );
    expect(() => leerConfiguracionDeLosModulos({ ARCHIVOS_TAMANO_MAXIMO_MB: "50" })).not.toThrow();
  });

  it("en producción, la concesión es obligatoria y nombra todas las variables juntas", () => {
    expect(errorDe({ NODE_ENV: "production" }).problemas).toEqual([
      "CONCESION_EMPRESA: obligatoria en producción",
      "CONCESION_TOMA_DE_POSESION: obligatoria en producción",
      "CONCESION_FIN: obligatoria en producción",
      "CONCESION_FIRMA_DEL_CONTRATO: obligatoria en producción",
      "ARCHIVOS_S3_BUCKET: obligatoria en producción",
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

  it("REQ-BIE-003: en producción, sin la firma del contrato, la configuración no se lee y la nombra", () => {
    const { CONCESION_FIRMA_DEL_CONTRATO: _, ...sinFirma } = PRODUCCION;
    expect(errorDe(sinFirma).problemas).toEqual(["CONCESION_FIRMA_DEL_CONTRATO: obligatoria en producción"]);
    expect(errorDe({ ...PRODUCCION, CONCESION_FIRMA_DEL_CONTRATO: "" }).problemas).toEqual([
      "CONCESION_FIRMA_DEL_CONTRATO: obligatoria en producción",
    ]);
  });

  it("REQ-BIE-003: la firma del contrato tiene que ser una fecha civil AAAA-MM-DD", () => {
    for (const firma of ["2027-02-30", "2027-2-1", "01/02/2027", "2027-02-01T00:00:00-03:00"]) {
      expect(errorDe({ ...PRODUCCION, CONCESION_FIRMA_DEL_CONTRATO: firma }).problemas, firma).toEqual([
        "CONCESION_FIRMA_DEL_CONTRATO: tiene que ser una fecha AAAA-MM-DD",
      ]);
    }
  });

  it("REQ-BIE-003: la firma del contrato no puede ser posterior a la toma de posesión (contrato 5.2.1)", () => {
    expect(errorDe({ ...PRODUCCION, CONCESION_FIRMA_DEL_CONTRATO: "2027-03-02" }).problemas).toEqual([
      "CONCESION_FIRMA_DEL_CONTRATO: no puede ser posterior a la toma de posesión",
    ]);
    // Anterior o igual: el mismo día de la TdP (la fecha en su zona) vale.
    expect(
      leerConfiguracionDeLosModulos({ ...PRODUCCION, CONCESION_FIRMA_DEL_CONTRATO: "2027-03-01" }).concesion
        .firmaDelContrato,
    ).toBe("2027-03-01");
  });

  it("REQ-BIE-003: fuera de producción, la firma de desarrollo queda 120 días antes de la TdP", () => {
    const { firmaDelContrato, tomaDePosesion } = leerConfiguracionDeLosModulos({}).concesion;
    const dias = (Date.parse("2027-03-01") - Date.parse(firmaDelContrato)) / 86_400_000;
    expect(dias).toBe(120);
    expect(tomaDePosesion).toEqual(new Date("2027-03-01T00:00:00-03:00"));
    // Si en desarrollo se cambia solo la TdP, la firma de desarrollo la acompaña (el día de la TdP en su zona).
    expect(
      leerConfiguracionDeLosModulos({ CONCESION_TOMA_DE_POSESION: "2024-12-31T22:00:00-03:00" }).concesion
        .firmaDelContrato,
    ).toBe("2024-09-02");
  });
});
