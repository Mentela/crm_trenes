import { describe, expect, it } from "vitest";
import { configuracionDesdeEntorno, RETENCION_PREDETERMINADA_DIAS } from "./configuracion.ts";

describe("configuracionDesdeEntorno", () => {
  it("lee bucket, endpoint, credenciales, retención y límites del entorno", () => {
    const config = configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: "http://127.0.0.1:9000",
      ARCHIVOS_S3_REGION: "sa-east-1",
      ARCHIVOS_S3_BUCKET: "crm-evidencias",
      ARCHIVOS_S3_ACCESS_KEY_ID: "clave",
      ARCHIVOS_S3_SECRET_ACCESS_KEY: "secreto",
      ARCHIVOS_RETENCION_DIAS: "30",
      ARCHIVOS_TAMANO_MAXIMO_MB: "5",
      ARCHIVOS_TIPOS_PERMITIDOS: "application/pdf, image/png",
    });
    expect(config).toMatchObject({
      endpoint: "http://127.0.0.1:9000",
      region: "sa-east-1",
      bucket: "crm-evidencias",
      credenciales: { accessKeyId: "clave", secretAccessKey: "secreto" },
      retencionDias: 30,
      tamanoMaximo: 5 * 1024 * 1024,
      tiposPermitidos: ["application/pdf", "image/png"],
    });
  });

  it("usa la retención de toda la concesión y la cadena de credenciales del SDK si no se indican", () => {
    const config = configuracionDesdeEntorno({ ARCHIVOS_S3_BUCKET: "crm-evidencias" });
    expect(config.retencionDias).toBe(RETENCION_PREDETERMINADA_DIAS);
    expect(config.credenciales).toBeUndefined();
    expect(config.endpoint).toBeUndefined();
    expect(config.region).toBe("us-east-1");
    expect(config.tiposPermitidos).toEqual(["application/pdf", "image/png", "image/jpeg"]);
  });

  it("exige el bucket", () => {
    expect(() => configuracionDesdeEntorno({})).toThrow("ARCHIVOS_S3_BUCKET");
  });

  it("exige las dos credenciales juntas", () => {
    expect(() =>
      configuracionDesdeEntorno({ ARCHIVOS_S3_BUCKET: "b", ARCHIVOS_S3_ACCESS_KEY_ID: "solo-la-clave" }),
    ).toThrow("ARCHIVOS_S3_SECRET_ACCESS_KEY");
  });

  it.each([
    ["ARCHIVOS_RETENCION_DIAS", "0"],
    ["ARCHIVOS_RETENCION_DIAS", "diez"],
    ["ARCHIVOS_TAMANO_MAXIMO_MB", "-1"],
    ["ARCHIVOS_TIPOS_PERMITIDOS", "application/pdf,text/html"],
  ])("rechaza %s=%s", (variable, valor) => {
    expect(() => configuracionDesdeEntorno({ ARCHIVOS_S3_BUCKET: "b", [variable]: valor })).toThrow(variable);
  });
});
