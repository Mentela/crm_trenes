import { describe, expect, it } from "vitest";
import { ErrorDeConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";

const PRODUCCION = {
  NODE_ENV: "production",
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
  CONCESION_FIN: "2077-02-28",
  ARCHIVOS_S3_BUCKET: "crm-evidencias",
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

describe("configuración de los módulos que monta la API", () => {
  it("en desarrollo, sin variables, usa la concesión de ejemplo y el MinIO de `pnpm infra --profile archivos`", () => {
    const { concesion, archivos } = leerConfiguracionDeLosModulos({});
    expect(concesion).toEqual({
      empresa: "concesionaria",
      tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"),
      finDeConcesion: "2077-02-28",
    });
    expect(archivos).toMatchObject({
      endpoint: "http://localhost:9000",
      bucket: "crm-evidencias",
      credenciales: { accessKeyId: "crm", secretAccessKey: "crm-desarrollo" },
    });
  });

  it("toma la concesión y el almacén del entorno", () => {
    const { concesion, archivos } = leerConfiguracionDeLosModulos({
      ...PRODUCCION,
      CONCESION_EMPRESA: "trenes-argentinos-cargas",
      CONCESION_TOMA_DE_POSESION: "2027-06-15T08:30:00-03:00",
      CONCESION_FIN: "2077-06-14",
      ARCHIVOS_S3_REGION: "sa-east-1",
    });
    expect(concesion).toEqual({
      empresa: "trenes-argentinos-cargas",
      tomaDePosesion: new Date("2027-06-15T11:30:00Z"),
      finDeConcesion: "2077-06-14",
    });
    // En producción no hay endpoint ni credenciales por omisión: AWS S3 con la cadena estándar del SDK.
    expect(archivos).toMatchObject({ bucket: "crm-evidencias", region: "sa-east-1" });
    expect(archivos.endpoint).toBeUndefined();
    expect(archivos.credenciales).toBeUndefined();
  });

  it("en producción, la concesión y el bucket son obligatorios y los nombra todos juntos", () => {
    const error = errorDe({ NODE_ENV: "production" });
    expect(error.problemas).toEqual([
      "CONCESION_EMPRESA: obligatoria en producción",
      "CONCESION_TOMA_DE_POSESION: obligatoria en producción",
      "CONCESION_FIN: obligatoria en producción",
      "ARCHIVOS_S3_BUCKET: obligatoria en producción",
    ]);
  });

  it("rechaza fechas inválidas, una TdP sin zona horaria y un fin anterior a la TdP", () => {
    expect(
      errorDe({
        CONCESION_TOMA_DE_POSESION: "2027-03-01",
        CONCESION_FIN: "2077-02-30",
        CONCESION_EMPRESA: "con espacio",
      }).problemas,
    ).toEqual([
      "CONCESION_EMPRESA: no puede tener espacios",
      "CONCESION_TOMA_DE_POSESION: tiene que ser una fecha y hora ISO 8601 con zona horaria (2027-03-01T00:00:00-03:00)",
      "CONCESION_FIN: tiene que ser una fecha AAAA-MM-DD",
    ]);
    expect(
      errorDe({ CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00", CONCESION_FIN: "2027-02-28" }).problemas,
    ).toEqual(["CONCESION_FIN: tiene que ser posterior a la toma de posesión"]);
  });

  it("REQ-PLA-011: el almacén de exportaciones usa el bucket del almacén, con 30 días de vencimiento y SSE-S3 por omisión", () => {
    expect(leerConfiguracionDeLosModulos({}).exportaciones).toEqual({ vencimientoDias: 30, kmsKeyId: undefined });
    expect(
      leerConfiguracionDeLosModulos({
        ...PRODUCCION,
        ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "7",
        ARCHIVOS_S3_KMS_KEY_ID: "clave-kms",
      }).exportaciones,
    ).toEqual({ vencimientoDias: 7, kmsKeyId: "clave-kms" });
  });

  it("REQ-PLA-011: en producción la API no arranca sin el almacén de exportaciones ni con su vencimiento inválido", () => {
    const { ARCHIVOS_S3_BUCKET: _, ...sinBucket } = PRODUCCION;
    expect(errorDe(sinBucket).problemas).toEqual(["ARCHIVOS_S3_BUCKET: obligatoria en producción"]);
    expect(errorDe({ ...PRODUCCION, ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "cero" }).problemas).toEqual([
      "ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS debe ser un entero positivo",
    ]);
    expect(errorDe({ ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "-1" }).problemas).toEqual([
      "ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS debe ser un entero positivo",
    ]);
  });

  it("un error del almacén se nombra sin mostrar las credenciales", () => {
    const error = errorDe({ ARCHIVOS_S3_ACCESS_KEY_ID: "clave-secreta" });
    expect(error.problemas).toEqual(["ARCHIVOS_S3_ACCESS_KEY_ID y ARCHIVOS_S3_SECRET_ACCESS_KEY van juntas"]);
    expect(error.message).not.toContain("clave-secreta");
  });
});
