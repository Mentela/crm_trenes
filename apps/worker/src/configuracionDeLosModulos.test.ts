import { describe, expect, it } from "vitest";
import { componerModulos } from "./composicion.ts";
import { ErrorDeConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDeLosModulos, leerConfiguracionDelArranque } from "./configuracionDeLosModulos.ts";

const PRODUCCION = {
  NODE_ENV: "production",
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
  CONCESION_FIN: "2077-02-28",
  CONCESION_FIRMA_DEL_CONTRATO: "2026-11-01",
  ARCHIVOS_S3_BUCKET: "crm-archivos",
};

function errorDe(
  entorno: Record<string, string | undefined>,
  leer: (entorno: Record<string, string | undefined>) => unknown = leerConfiguracionDeLosModulos,
): ErrorDeConfiguracion {
  try {
    leer(entorno);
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

  it.each([20, 50, 51])("REQ-BIE-006: con un tamaño máximo de archivo de %i MB arranca, y ese es el tope", (mb) => {
    const entorno = { ...PRODUCCION, ARCHIVOS_TAMANO_MAXIMO_MB: String(mb) };
    expect(leerConfiguracionDeLosModulos(entorno).archivos.tamanoMaximo).toBe(mb * 1024 * 1024);
    expect(leerConfiguracionDelArranque(entorno).archivos.tamanoMaximo).toBe(mb * 1024 * 1024);
  });

  it("REQ-BIE-006: sin tamaño máximo de archivo, el tope es de 50 MB, como en la API", () => {
    for (const vacio of [{}, { ARCHIVOS_TAMANO_MAXIMO_MB: "" }]) {
      expect(leerConfiguracionDelArranque({ ...PRODUCCION, ...vacio }).archivos.tamanoMaximo).toBe(50 * 1024 * 1024);
    }
  });

  // El último es un entero, pero en bytes ya no se puede contar con exactitud: la tarea lo rechazaría al componer.
  it.each(["0", "-1", "1.5", "50MB", "cincuenta", "9007199254740991"])(
    "REQ-BIE-006: un tamaño máximo de archivo de %s no arranca, y nombra solo esa variable",
    (valor) => {
      const { problemas } = errorDe({ ...PRODUCCION, ARCHIVOS_TAMANO_MAXIMO_MB: valor }, leerConfiguracionDelArranque);
      expect(problemas).toEqual([expect.stringMatching(/^ARCHIVOS_TAMANO_MAXIMO_MB\b/)]);
    },
  );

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

describe("configuración con la que arranca el worker (T1-414)", () => {
  const TDP_NO_POSTERIOR =
    "CONCESION_TOMA_DE_POSESION: el día, en hora argentina, tiene que ser posterior al de CONCESION_FIRMA_DEL_CONTRATO";
  const LINEA_AJENA = "CONCESION_LINEAS: solo admite líneas de la concesión (belgrano,san-martin,urquiza)";
  const problemasDelArranque = (entorno: Record<string, string | undefined>) =>
    errorDe({ ...PRODUCCION, ...entorno }, leerConfiguracionDelArranque).problemas;

  it("REQ-TRA-002: con la firma y la TdP el mismo día argentino no se lee, y nombra las dos variables", () => {
    expect(problemasDelArranque({ CONCESION_FIRMA_DEL_CONTRATO: "2027-03-01" })).toEqual([TDP_NO_POSTERIOR]);
    // A la 1 de la mañana UTC del 1 de marzo, en la Argentina todavía es 28 de febrero.
    expect(
      problemasDelArranque({
        CONCESION_TOMA_DE_POSESION: "2027-03-01T01:00:00Z",
        CONCESION_FIRMA_DEL_CONTRATO: "2027-02-28",
      }),
    ).toEqual([TDP_NO_POSTERIOR]);
  });

  it("REQ-TRA-002: con una línea que no es de la concesión no se lee, y nombra la variable sin mostrar el valor", () => {
    const problemas = problemasDelArranque({ CONCESION_LINEAS: "belgrano,mitre" });
    expect(problemas).toEqual([LINEA_AJENA]);
    expect(problemas.join()).not.toContain("mitre");
  });

  it("REQ-TRA-002: los dos errores salen juntos con los demás problemas de la configuración", () => {
    expect(
      problemasDelArranque({
        CONCESION_FIN: "",
        CONCESION_FIRMA_DEL_CONTRATO: "2027-03-01",
        CONCESION_LINEAS: "mitre",
        ARCHIVOS_S3_BUCKET: "",
      }),
    ).toEqual([
      "CONCESION_FIN: obligatoria en producción",
      "ARCHIVOS_S3_BUCKET: obligatoria en producción",
      TDP_NO_POSTERIOR,
      LINEA_AJENA,
    ]);
  });

  it("REQ-TRA-002: un dato que ya tiene su problema no suma un segundo mensaje por lo mismo", () => {
    expect(problemasDelArranque({ CONCESION_FIRMA_DEL_CONTRATO: "2027-03-02" })).toEqual([
      "CONCESION_FIRMA_DEL_CONTRATO: no puede ser posterior a la toma de posesión",
    ]);
    expect(problemasDelArranque({ CONCESION_LINEAS: "San Martín" })).toEqual([
      "CONCESION_LINEAS: códigos de línea separados por coma (belgrano,san-martin,urquiza)",
    ]);
    expect(problemasDelArranque({ CONCESION_FIRMA_DEL_CONTRATO: "2027-02-30" })).toEqual([
      "CONCESION_FIRMA_DEL_CONTRATO: tiene que ser una fecha AAAA-MM-DD",
    ]);
    // Una hora que no existe no tiene día: se informa como fecha mal escrita, no como un error del proceso.
    expect(problemasDelArranque({ CONCESION_TOMA_DE_POSESION: "2027-03-01T25:00:00-03:00" })).toEqual([
      "CONCESION_TOMA_DE_POSESION: tiene que ser una fecha y hora ISO 8601 con zona horaria (2027-03-01T00:00:00-03:00)",
    ]);
  });

  it("REQ-TRA-002: con datos válidos lee lo mismo que leerConfiguracionDeLosModulos", () => {
    for (const entorno of [{}, PRODUCCION, { ...PRODUCCION, CONCESION_LINEAS: "urquiza" }]) {
      expect(leerConfiguracionDelArranque(entorno)).toEqual(leerConfiguracionDeLosModulos(entorno));
    }
  });

  // La regla es la de `crearTareasDeTrafico`: si alguna vez se separan, lo que se lee y lo que se compone no coinciden.
  it.each([
    { firma: "2027-02-28", tdp: "2027-03-01T00:00:00-03:00", lineas: "belgrano,san-martin,urquiza", vale: true },
    { firma: "2027-02-28", tdp: "2027-03-01T03:00:00Z", lineas: "urquiza", vale: true },
    { firma: "2027-02-28", tdp: "2027-03-01T02:59:59Z", lineas: "urquiza", vale: false },
    { firma: "2027-03-01", tdp: "2027-03-01T23:59:00-03:00", lineas: "belgrano", vale: false },
    // El día escrito es el de la firma, pero en la Argentina ya es el siguiente.
    { firma: "2027-03-01", tdp: "2027-03-01T23:00:00-05:00", lineas: "belgrano", vale: true },
    { firma: "2026-11-01", tdp: "2027-03-01T00:00:00-03:00", lineas: "san-martin,mitre", vale: false },
    { firma: "2026-11-01", tdp: "2027-03-01T00:00:00-03:00", lineas: "roca", vale: false },
  ])("REQ-TRA-002: firma $firma, TdP $tdp y líneas $lineas: leer y componer deciden lo mismo ($vale)", (caso) => {
    const entorno = {
      ...PRODUCCION,
      CONCESION_FIRMA_DEL_CONTRATO: caso.firma,
      CONCESION_TOMA_DE_POSESION: caso.tdp,
      CONCESION_LINEAS: caso.lineas,
    };
    const falla = (accion: () => unknown) => {
      try {
        accion();
        return false;
      } catch {
        return true;
      }
    };
    expect(falla(() => leerConfiguracionDelArranque(entorno))).toBe(!caso.vale);
    expect(falla(() => componerModulos({ configuracion: leerConfiguracionDeLosModulos(entorno) }))).toBe(!caso.vale);
  });
});
