import type { UsuarioWeb } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { TAMANO_MAXIMO_DEL_ACUSE } from "../aplicacion/documentosALaCnrt.ts";
import { CANALES_DE_COMUNICACION } from "../dominio/comunicaciones.ts";
import { LARGO_MINIMO_DEL_FUNDAMENTO } from "../dominio/hechoRelevante.ts";
import { CAUSAS_DE_ANULACION } from "../dominio/remisionALaCnrt.ts";
import { DECISIONES_SOBRE_EL_ENVIO } from "../dominio/validacionDeEnvio.ts";
import { documentoConEnvios, nuevaValidacion } from "../http/esquemasDeDocumentosALaCnrt.ts";
import { documentoDeEjemplo, envioDeEjemplo } from "./remision.test-utils.ts";
import {
  ACUSE_MAXIMO,
  CANALES_DEL_ENVIO,
  CAUSAS_DE_LA_ANULACION,
  causaDe,
  comoQuedo,
  DECISIONES,
  ENVIO_VACIO,
  ESTADOS_DE_LA_REMISION,
  esDelConcesionario,
  fallaDe,
  faltasDelEnvio,
  LARGO_MAXIMO,
  LARGO_MINIMO,
  leerDocumentos,
  lineasEnteras,
  pdfDe,
  porQueNoDecide,
  puedePresentar,
  renglonesReservados,
} from "./remision.ts";

const jefe: UsuarioWeb = { id: "u-jefe", nombre: "Jefe de UP", empresa: "concesionaria", roles: ["concesionario"] };
const cnrt: UsuarioWeb = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] };

describe("los catálogos y los topes de la pantalla son los de la API", () => {
  it("REQ-SUC-014: canales, causas, decisiones, estados y topes coinciden con el dominio", () => {
    expect(CANALES_DEL_ENVIO).toEqual(CANALES_DE_COMUNICACION);
    expect(Object.keys(CAUSAS_DE_LA_ANULACION)).toEqual([...CAUSAS_DE_ANULACION]);
    expect(Object.keys(DECISIONES)).toEqual([...DECISIONES_SOBRE_EL_ENVIO]);
    expect(Object.keys(ESTADOS_DE_LA_REMISION).sort()).toEqual(
      [...documentoConEnvios.properties.remision.properties.estado.enum].sort(),
    );
    expect(LARGO_MINIMO).toBe(LARGO_MINIMO_DEL_FUNDAMENTO);
    expect(LARGO_MAXIMO).toBe(nuevaValidacion.properties.fundamento.maxLength);
    expect(ACUSE_MAXIMO).toBe(TAMANO_MAXIMO_DEL_ACUSE);
  });
});

describe("quién presenta y quién decide", () => {
  const documento = documentoDeEjemplo();

  it("REQ-SUC-014: presenta el concesionario de la empresa del documento; no la CNRT, otra empresa ni un rol vedado", () => {
    expect(puedePresentar(jefe, documento)).toBe(true);
    expect(puedePresentar(cnrt, documento)).toBe(false);
    expect(puedePresentar({ ...jefe, empresa: "otra" }, documento)).toBe(false);
    expect(esDelConcesionario({ ...jefe, roles: ["concesionario", "operador"] })).toBe(false);
    expect(esDelConcesionario({ ...jefe, roles: ["subcontratista"] })).toBe(false);
    expect(esDelConcesionario(null)).toBe(false);
  });

  it("REQ-SUC-014: no decide quien registró el envío ni, tras un rechazo, quien registró el rechazado, aunque sea de otro documento", () => {
    const rechazado = envioDeEjemplo({ id: "env_rechazado", documentoId: "inf_otro", registradoPor: "usuario:u-jefe" });
    const nuevo = envioDeEjemplo({
      id: "env_nuevo",
      aValidar: true,
      rechazoAnterior: {
        id: "vec_1",
        envioId: "env_rechazado",
        documentoId: "inf_otro",
        decididaEn: "2027-09-12T12:00:00.000Z",
        fundamento: null,
      },
    });
    expect(porQueNoDecide(jefe, documento, nuevo, [rechazado, nuevo])).toContain("se rechazó antes");
    const puede = { ...nuevo, puedeValidar: true };
    expect(porQueNoDecide({ ...jefe, id: "u-3" }, documento, puede, [rechazado, puede])).toBeNull();
    const propio = envioDeEjemplo({ aValidar: true, registradoPor: "usuario:u-jefe" });
    expect(porQueNoDecide(jefe, documento, propio, [propio])).toContain("Lo registraste vos");
    expect(porQueNoDecide(cnrt, documento, propio, [propio])).toBe("Lo decide un Jefe de UP de la línea.");
    // Un concesionario sin el cargo: lo dice la API con `puedeValidar`.
    const ajeno = envioDeEjemplo({ aValidar: true });
    expect(porQueNoDecide(jefe, documento, ajeno, [ajeno])).toBe("Lo decide un Jefe de UP de la línea.");
  });

  it("REQ-SUC-018: el documento es de la línea entera: con los ramales limitados no se ve ninguna", () => {
    expect(lineasEnteras({ lineas: "sin-restriccion", ramales: "sin-restriccion" }).map((l) => l.id)).toEqual([
      "belgrano",
      "san-martin",
      "urquiza",
    ]);
    expect(lineasEnteras({ lineas: ["urquiza"], ramales: "sin-restriccion" }).map((l) => l.id)).toEqual(["urquiza"]);
    expect(lineasEnteras({ lineas: "sin-restriccion", ramales: ["c3"] })).toEqual([]);
  });
});

describe("lo que se dice", () => {
  it("REQ-SUC-014: agrupa por suceso lo que salió «[reservado]»", () => {
    expect(
      renglonesReservados([
        { numero: "BEL-1", campo: "causas" },
        { numero: "BEL-1", campo: "medidas" },
        { numero: "BEL-2 (via-norte)", campo: "medidas" },
      ]),
    ).toEqual(["BEL-1: causas presuntas y medidas adoptadas", "BEL-2 (via-norte): medidas adoptadas"]);
  });

  it("REQ-SUC-014: una anulación sin causa dice «Sin dato», no una inventada", () => {
    expect(causaDe(null)).toBe("Sin dato");
    expect(causaDe("rebotado")).toBe("Rebotó");
  });

  it("REQ-SUC-018: dice cómo quedó la remisión con la hora argentina", () => {
    const vence = "2027-09-11T02:59:59.999Z";
    const cumplidaEn = "2027-09-11T12:00:00.000Z";
    expect(comoQuedo({ estado: "cumplida_tarde", vence, cumplidaEn, aValidarEn: null })).toBe(
      "La remisión quedó cumplida con atraso, el 11/09/2027 09:00: vencía el 10/09/2027 23:59.",
    );
    expect(comoQuedo({ estado: "vencida", vence, cumplidaEn: null, aValidarEn: null })).toContain("vencida desde");
  });

  it("REQ-SUC-014: los nombres de archivo distinguen dos cortes del mismo período", () => {
    const uno = pdfDe(documentoDeEjemplo({ id: "inf_00000000-0000-4000-8000-0000000000a1" }));
    const otro = pdfDe(documentoDeEjemplo({ id: "inf_00000000-0000-4000-8000-0000000000b2" }));
    expect(uno.nombre).toBe("parte-diario-belgrano-2027-09-09-0000a1.pdf");
    expect(otro.nombre).not.toBe(uno.nombre);
  });
});

describe("un rechazo de la API", () => {
  it("REQ-SUC-014: un 422 va a cada campo, con su mensaje; lo que no es de un campo va al mensaje", () => {
    const falla = fallaDe(
      422,
      {
        title: "El envío no es válido",
        detail: "El envío no es válido",
        errores: [
          { campo: "enviadoEn", mensaje: "No puede ser a futuro" },
          { campo: "/archivo/contenido", mensaje: "No es base64" },
          { campo: "huella", mensaje: "Falta la huella" },
        ],
      },
      ["enviadoEn", "archivo"],
    );
    expect(falla.faltas).toEqual({ enviadoEn: "No puede ser a futuro", archivo: "No es base64" });
    expect(falla.mensaje).toContain("El envío no es válido. Falta la huella.");
    expect(falla.recargar).toBe(false);
  });

  it("REQ-SUC-014: el 403 dice el motivo de la API; el 409, el 404 y el 5xx piden mirar de nuevo; el 404 no muestra el id", () => {
    expect(fallaDe(403, { title: "Acción no permitida", detail: "Lo valida otra persona" }, []).mensaje).toContain(
      "Lo valida otra persona.",
    );
    expect(fallaDe(409, { title: "Ya se validó", detail: "Se decide una sola vez" }, [])).toMatchObject({
      titulo: "Ya se validó",
      recargar: true,
    });
    const ausente = fallaDe(404, { title: "Envío no encontrado", detail: "env_123" }, []);
    expect(ausente.recargar).toBe(true);
    expect(ausente.mensaje).not.toContain("env_123");
    expect(fallaDe(503, {}, [])).toMatchObject({ titulo: "No sabemos si se guardó", recargar: true });
    expect(fallaDe(0, {}, []).recargar).toBe(true);
  });

  it("REQ-SUC-014: un 5xx de la API dice su motivo, sin el detalle, que puede nombrar la clave de un archivo", () => {
    const falla = fallaDe(
      500,
      {
        codigo: "huella-no-coincide",
        title: "El archivo no coincide con su huella",
        detail: "El contenido de sucesos/acuse-1 no coincide",
      },
      [],
    );
    expect(falla).toMatchObject({ titulo: "No se guardó", recargar: true });
    expect(falla.mensaje).toContain("El archivo no coincide con su huella.");
    expect(falla.mensaje).toContain("Lo que cargaste sigue en el formulario.");
    expect(falla.mensaje).not.toContain("acuse-1");
  });

  it.each([
    [
      "el 500 genérico de la API",
      500,
      { codigo: "error-interno", title: "Error interno", detail: "Ocurrió un error inesperado. Ya quedó registrado." },
    ],
    ["un 504 que no es de la API", 504, { title: "Gateway Timeout" }],
  ])("REQ-SUC-014: con %s no se sabe si se guardó, y su texto no se muestra", (_, estado, problema) => {
    const falla = fallaDe(estado, problema, []);
    expect(falla).toMatchObject({ titulo: "No sabemos si se guardó", recargar: true });
    // «Ya quedó registrado» habla del error: acá se leería como que se registró el envío.
    expect(falla.mensaje).not.toMatch(/quedó registrado|Error interno|Gateway/);
  });
});

describe("lo que se revisa antes de mandar", () => {
  const completo = {
    ...ENVIO_VACIO,
    enviadoEn: "2027-09-10T08:30",
    canal: "nota",
    destinatario: "Mesa",
    constancia: "N 1",
  };

  it("REQ-SUC-014: exige la lectura de las causas y las medidas solo si el documento las lleva (Ley 25.326)", () => {
    expect(faltasDelEnvio(completo, true)).toEqual({ leido: expect.stringContaining("Leé todas las causas") });
    expect(faltasDelEnvio({ ...completo, leido: true }, true)).toEqual({});
    expect(faltasDelEnvio(completo, false)).toEqual({});
  });

  it("REQ-SUC-014: el acuse es un PDF, JPG o PNG, no vacío y de hasta 700 KiB", () => {
    const de = (contenido: Uint8Array<ArrayBuffer>, type: string) =>
      faltasDelEnvio({ ...completo, archivo: new File([contenido], "acuse", { type }) }, false).archivo;
    expect(de(new Uint8Array(ACUSE_MAXIMO), "application/pdf")).toBeUndefined();
    expect(de(new Uint8Array(ACUSE_MAXIMO + 1), "application/pdf")).toContain("más de 700 KB");
    expect(de(new Uint8Array(3), "text/plain")).toContain("PDF");
    expect(de(new Uint8Array(0), "image/png")).toContain("vacío");
  });
});

it("REQ-SUC-018: lee todos los documentos del período con sus envíos y anota la hora del servidor", async () => {
  const pedidas: string[] = [];
  const uno = documentoDeEjemplo();
  const { veTodasLasEmpresas, documentos, desfaseDelServidor } = await leerDocumentos(
    { tipo: "parte_diario", linea: "belgrano", periodo: "2027-09-09" },
    {
      cliente: async (ruta) => {
        pedidas.push(ruta);
        const cuerpo = ruta.includes("?")
          ? { veTodasLasEmpresas: true, documentos: [{ id: uno.id }], siguiente: null }
          : uno;
        return Response.json(cuerpo, { headers: { date: new Date(Date.now() + 3_600_000).toUTCString() } });
      },
    },
  );
  expect(veTodasLasEmpresas).toBe(true);
  expect(documentos).toEqual([uno]);
  expect(pedidas).toEqual([
    "/api/sucesos/documentos-a-la-cnrt?tipo=parte_diario&linea=belgrano&periodo=2027-09-09&limite=50",
    `/api/sucesos/documentos-a-la-cnrt/${uno.id}`,
  ]);
  expect(Math.abs(desfaseDelServidor - 3_600_000)).toBeLessThan(5_000);
});
