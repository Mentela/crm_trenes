// Las condiciones del entorno (T1-375): solo listas blancas, sin variable ni opción que las saltee. No abren conexiones.
import { afterEach, describe, expect, it, vi } from "vitest";
import { leerEntorno, NegativaDeCarga } from "./entorno.ts";

const LOCAL = { NODE_ENV: "development" };

const motivosDe = (entorno: Record<string, string | undefined>) => {
  try {
    leerEntorno(entorno);
  } catch (error) {
    if (error instanceof NegativaDeCarga) return error.motivos.join("\n");
    throw error;
  }
  return null;
};

describe("entorno que admite la carga", () => {
  it("en desarrollo toma los valores del entorno local: crm_app, crm_migrador y el MinIO de docker-compose", () => {
    const entorno = leerEntorno(LOCAL);
    expect(entorno.baseDeDatos).toBe("crm");
    expect(new URL(entorno.urlApp).username).toBe("crm_app");
    expect(new URL(entorno.urlMigracion).username).toBe("crm_migrador");
    expect(entorno.archivos.endpoint).toBe("http://localhost:9000");
    expect(entorno.archivos.bucket).toBe("crm-pruebas-datos");
    expect(entorno.archivos.retencionDias).toBe(1);
    expect(entorno.concesion.empresa).toBe("concesionaria");
  });

  it.each([
    ["production", "production"],
    ["sin definir (un túnel a localhost no se distingue)", undefined],
    ["vacío", ""],
    ["un valor desconocido", "staging"],
  ])("se niega con NODE_ENV %s", (_caso, NODE_ENV) => {
    expect(
      motivosDe({
        NODE_ENV,
        DATABASE_URL: "postgres://crm_app:x@localhost:5432/crm",
        DATABASE_URL_MIGRACION: "postgres://crm_migrador:x@localhost:5432/crm",
      }),
    ).toContain("NODE_ENV");
  });

  it.each([
    "postgres://crm_app:x@base.example.com:5432/crm",
    "postgres://crm_app:x@10.0.0.5/crm",
    "postgres://crm_app:x@localhost.example.com/crm",
    // `pg` conecta al `host` de la query aunque la URL diga localhost.
    "postgres://crm_app:x@localhost:5432/crm?host=base.example.com",
    "postgres://crm_app:x@localhost:5432/crm?hostaddr=10.0.0.5",
    "postgres://crm_app:x@localhost:5432/crm?host=/run/postgresql&host=base.example.com",
    "postgres://crm_app:x@localhost:5432/crm?port=6000",
    "postgres:///crm",
    "no es una URL",
  ])("se niega si la base no escucha en loopback ni en un socket unix: %s", (url) => {
    expect(motivosDe({ ...LOCAL, DATABASE_URL: url })).toContain("DATABASE_URL:");
    expect(motivosDe({ ...LOCAL, DATABASE_URL_MIGRACION: url })).toContain("DATABASE_URL_MIGRACION:");
  });

  it.each(["localhost:5432", "127.0.0.1", "[::1]:5433"])("acepta la base en loopback: %s", (host) => {
    const url = (rol: string) => `postgres://${rol}:x@${host}/crm_demo`;
    expect(motivosDe({ ...LOCAL, DATABASE_URL: url("crm_app"), DATABASE_URL_MIGRACION: url("crm_migrador") })).toBe(
      null,
    );
  });

  it("acepta un socket unix como `?host=/ruta`", () => {
    const url = (rol: string) => `postgres://${rol}:x@localhost/crm_demo?host=/run/postgresql`;
    expect(motivosDe({ ...LOCAL, DATABASE_URL: url("crm_app"), DATABASE_URL_MIGRACION: url("crm_migrador") })).toBe(
      null,
    );
  });

  it.each(["postgres", "produccion", "crmproduccion", "crm-demo", "crm_", "", "crm%5Fdemo/x"])(
    "se niega si la base no se llama crm ni crm_*: «%s»",
    (nombre) => {
      expect(motivosDe({ ...LOCAL, DATABASE_URL: `postgres://crm_app:x@localhost/${nombre}` })).toContain("crm_*");
    },
  );

  it("se niega si las dos credenciales no apuntan a la misma base", () => {
    expect(motivosDe({ ...LOCAL, DATABASE_URL: "postgres://crm_app:x@localhost:5432/crm_otra" })).toContain(
      "la misma base",
    );
    expect(motivosDe({ ...LOCAL, DATABASE_URL: "postgres://crm_app:x@localhost:6000/crm" })).toContain("la misma base");
  });

  describe("con PGPORT definida, que `pg` usa si la URL no trae puerto", () => {
    afterEach(() => void vi.unstubAllEnvs());

    it("escribe en las dos URL el puerto con que las comparó", () => {
      vi.stubEnv("PGPORT", "6000");
      const sinPuerto = "postgres://crm_app:x%2Fy@localhost/crm";
      const soloLaApp = leerEntorno({ ...LOCAL, PGPORT: "6000", DATABASE_URL: sinPuerto });
      expect(soloLaApp.urlApp).toBe("postgres://crm_app:x%2Fy@localhost:5432/crm");
      expect(new URL(soloLaApp.urlMigracion).port).toBe("5432");
      const ninguna = leerEntorno({
        ...LOCAL,
        DATABASE_URL: "postgres://crm_app:x@localhost/crm?host=/run/postgresql",
        DATABASE_URL_MIGRACION: "postgres://crm_migrador:x@localhost/crm?host=/run/postgresql",
      });
      for (const url of [ninguna.urlApp, ninguna.urlMigracion]) {
        expect(new URL(url).port).toBe("5432");
        expect(new URL(url).search).toBe("?host=/run/postgresql");
      }
    });
  });

  it.each(["crm-evidencias", "crm-exportaciones", "crm-pruebas-", "crm-pruebasx", "otro-crm-pruebas-x"])(
    "se niega si el bucket no es uno de pruebas: %s",
    (bucket) => {
      expect(motivosDe({ ...LOCAL, ARCHIVOS_S3_BUCKET: bucket })).toContain("ARCHIVOS_S3_BUCKET");
    },
  );

  it.each([
    ["otras", { ARCHIVOS_S3_ACCESS_KEY_ID: "AKIAPRODUCCION", ARCHIVOS_S3_SECRET_ACCESS_KEY: "clave-secreta" }],
    ["otra clave", { ARCHIVOS_S3_ACCESS_KEY_ID: "crm", ARCHIVOS_S3_SECRET_ACCESS_KEY: "clave-secreta" }],
    ["la mitad", { ARCHIVOS_S3_ACCESS_KEY_ID: "crm" }],
    [
      "las del S3 de los tests fuera de NODE_ENV=test",
      { ARCHIVOS_S3_ACCESS_KEY_ID: "crm-pruebas", ARCHIVOS_S3_SECRET_ACCESS_KEY: "clave-secreta" },
    ],
  ])("se niega si las credenciales del almacén no son las locales: %s", (_caso, credenciales) => {
    const motivos = motivosDe({ ...LOCAL, ...credenciales });
    expect(motivos).toContain("ARCHIVOS_S3_ACCESS_KEY_ID");
    expect(motivos).not.toContain("clave-secreta");
  });

  it.each(["0", "8", "21915", "1.5", "x"])("se niega con una retención de «%s» días", (dias) => {
    expect(motivosDe({ ...LOCAL, ARCHIVOS_RETENCION_DIAS: dias })).toContain("ARCHIVOS_RETENCION_DIAS");
  });

  it("acepta otro bucket de pruebas y hasta 7 días de retención", () => {
    const { archivos } = leerEntorno({
      ...LOCAL,
      ARCHIVOS_S3_BUCKET: "crm-pruebas-demo-2",
      ARCHIVOS_RETENCION_DIAS: "7",
    });
    expect(archivos).toMatchObject({ bucket: "crm-pruebas-demo-2", retencionDias: 7 });
  });

  it.each(["https://s3.amazonaws.com", "http://minio.example.com:9000", "http://localhost@s3.example.com", "x"])(
    "se niega si el almacén no está en loopback: %s",
    (endpoint) => {
      expect(motivosDe({ ...LOCAL, ARCHIVOS_S3_ENDPOINT: endpoint })).toContain("ARCHIVOS_S3_ENDPOINT");
    },
  );

  it.each(["https://identidad.example.com/realms/crm", "http://10.0.0.8:8080/realms/crm"])(
    "se niega si Keycloak no está en loopback: %s",
    (emisor) => {
      expect(motivosDe({ ...LOCAL, OIDC_EMISOR: emisor })).toContain("OIDC_EMISOR");
    },
  );

  it("dice todos los motivos juntos y nunca las claves", () => {
    const motivos = motivosDe({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://crm_app:clave-secreta@base.example.com/otra",
      ARCHIVOS_S3_ENDPOINT: "https://s3.example.com",
      OIDC_EMISOR: "https://identidad.example.com",
    });
    for (const variable of ["NODE_ENV", "DATABASE_URL", "ARCHIVOS_S3_ENDPOINT", "OIDC_EMISOR"]) {
      expect(motivos).toContain(variable);
    }
    expect(motivos).not.toContain("clave-secreta");
  });
});
