// El Acta de Toma de Posesión por HTTP (T1-421; REQ-RED-022; contrato 5.4.1, 5.4.2, 6.1.4 a 6.1.6 y 9.6.7): la registra
// una persona, la confirma otra y recién ahí se congela la red. Contra PostgreSQL con el rol `crm_app` y el MinIO de
// `@crm/archivos/pruebas`. El puerto de bienes, que implementa la composición, acá es una función que devuelve `deBienes`.
import { type Almacen, type AlmacenS3, configuracionDesdeEntorno, crearAlmacen, huellaSha256 } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { crearDb, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import type { KyselyPlugin } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmarActa, type DependenciasDelActa } from "../aplicacion/actaDeTdP.ts";
import { darDeBajaPasoANivel } from "../aplicacion/bajaDePasoANivel.ts";
import { candadoDe, inventarioDeInicio, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { obrasDeArteALaFecha } from "../aplicacion/obrasDeArte.ts";
import { pasosANivelALaFecha } from "../aplicacion/pasosANivel.ts";
import type { LeerActaDeBienes } from "../contratos.ts";
import {
  ANEXO_2_DE_URQUIZA,
  crearEntorno,
  type Entorno,
  estacion,
  HOY,
  importacion,
  OBRAS_DE_URQUIZA,
  PASOS_DE_URQUIZA,
  RAMALES_DE_BELGRANO,
  RAMALES_DE_URQUIZA,
  USUARIOS,
} from "./entorno.test-utils.ts";

const { concesionario, otroConcesionario, tercerConcesionario, concesionarioEnMayusculas, cnrt } = USUARIOS;
const ACTAS = "/red/actas-de-tdp";
const CARGA = "/red/carga-inicial";
const CORRIGE = "/red/correcciones";
const TOPE = 4096;
const RAMALES_DE_SAN_MARTIN = importacion(
  "san-martin",
  "san-martin-ramales.csv",
  [
    "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
    "20;1;SM1;Junín – Rufino;255,000;420,000;165,000;;;en operación",
    "",
  ].join("\n"),
);

/** Una fila observada: imprime 9 km y sus progresivas dan 10. */
const RAMAL_OBSERVADO = importacion(
  "urquiza",
  "urquiza-ramales-p23.csv",
  [
    "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
    "23;1;U7;Basavilbaso – Villaguay;10,000;20,000;9,000;;;en operación",
    "",
  ].join("\n"),
);

/** Una fila de cada listado de capas, en km que no se enciman con lo que cargan los casos. */
const ANEXO_III_DE_URQUIZA = importacion(
  "urquiza",
  "urquiza-anexo3.csv",
  [
    "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
    "528;1;UC;Federal – Garupá;;350,000;500,000;150,000;20;15;I;Renovación;IV",
    "",
  ].join("\n"),
);
const ACTIVOS_LINEALES_DE_URQUIZA = importacion(
  "urquiza",
  "urquiza-lineales.csv",
  [
    "pagina;fila;ramal;via;km_desde;km_hasta;longitud;division;corredor;categoria;nombre;conservacion;balasto;perfil_riel;durmientes_por_km;toneladas_por_eje",
    "24;1;UC;;231,000;350,000;119,000;5;Troncal;U.(B);Concordia – Federal;Bueno;Piedra;42,18;1.500;20",
    "",
  ].join("\n"),
);

const PDF = "%PDF-1.7\nActa de TdP. Firma: Juana Pérez, DNI 20111222\n%%EOF\n";
const comoPdf = (texto = PDF) => ({ tipo: "application/pdf", contenido: Buffer.from(texto).toString("base64") });
const actaDe = (linea: string, mas: object = {}) => ({
  linea,
  fechaDelActa: HOY,
  referenciaDelActa: `Acta de TdP ${linea} N.º 1`,
  archivo: comoPdf(),
  ...mas,
});

let s3: Awaited<ReturnType<typeof levantarS3DePrueba>>;
let real: AlmacenS3;
const subidas: { clave: string; version: string }[] = [];
/** Si está, el almacén lee esto en lugar de lo que se le pide: el PDF reemplazado o perdido. */
let leerEsto: { clave: string; version: string } | undefined;
let caido = false;
const almacen: Almacen = {
  prepararBucket: () => real.prepararBucket(),
  async subir(entrada) {
    if (caido) throw new Error("ECONNREFUSED");
    const guardado = await real.subir(entrada);
    subidas.push(guardado);
    return guardado;
  },
  async leer(referencia) {
    if (caido) throw new Error("ECONNREFUSED");
    return real.leer(leerEsto ?? referencia);
  },
  urlFirmada: (referencia) => real.urlFirmada(referencia),
};
/** El acta con que se congeló el inventario inicial de bienes de una línea. */
const deBienes = new Map<string, NonNullable<Awaited<ReturnType<LeerActaDeBienes>>>>();
const actaDeBienes: LeerActaDeBienes = async (_conexion, { empresa, linea }) =>
  deBienes.get(`${empresa}/${linea}`) ?? null;
let ahora = `${HOY}T15:00:00Z`;
const reloj = { ahora: () => new Date(ahora) };

async function sembrar() {
  const e = await crearEntorno({ almacen, actaDeBienes, reloj, tamanoMaximoDeArchivo: TOPE });
  for (const [codigo, nombre] of [
    ["urquiza", "Urquiza"],
    ["belgrano", "Belgrano"],
    ["san-martin", "San Martín"],
  ]) {
    await e.escribir(`${CARGA}/lineas`, { codigo, nombre });
  }
  for (const listado of [RAMALES_DE_URQUIZA, RAMALES_DE_BELGRANO, RAMALES_DE_SAN_MARTIN]) {
    await e.escribir(`${CARGA}/listados-de-ramales`, listado);
  }
  return e;
}

beforeAll(async () => {
  s3 = await levantarS3DePrueba();
  real = crearAlmacen(
    configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: s3.endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
      ARCHIVOS_S3_BUCKET: "crm-pruebas-red-actas",
      ARCHIVOS_RETENCION_DIAS: "1",
    }),
  );
  await real.prepararBucket();
});
afterAll(() => s3?.detener());
beforeEach(() => {
  leerEsto = undefined;
  caido = false;
  deBienes.clear();
  ahora = `${HOY}T15:00:00Z`;
});

const registrar = (e: Entorno, linea: string, mas: object = {}, quien: Usuario = concesionario) =>
  e.escribir(ACTAS, actaDe(linea, mas), quien);
const confirmar = (e: Entorno, actaId: string, quien: Usuario = otroConcesionario) =>
  e.pedir("POST", quien, `${ACTAS}/${actaId}/confirmacion`);
const descartar = (e: Entorno, actaId: string, quien: Usuario = otroConcesionario) =>
  e.escribir(`${ACTAS}/${actaId}/descarte`, { motivo: "Se registra de nuevo" }, quien);
const congelada = async (e: Entorno, linea: string) => (await inventarioDeInicio(e.base.db, { linea })) !== null;

describe("registrar el acta", () => {
  let e: Entorno;
  beforeAll(async () => {
    e = await sembrar();
  });
  afterAll(() => e?.cerrar());

  it("REQ-RED-022: solo el concesionario con alcance sobre la línea entera la registra, la confirma y la descarta (403)", async () => {
    const { actaId } = await registrar(e, "urquiza");
    const antes = await e.asentados();
    const subidasAntes = subidas.length;
    const { operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2 } = USUARIOS;
    for (const quien of [cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2]) {
      await e.rechazar(403, ACTAS, actaDe("urquiza"), quien);
      await e.rechazar(403, `${ACTAS}/${actaId}/confirmacion`, {}, quien);
      await e.rechazar(403, `${ACTAS}/${actaId}/descarte`, { motivo: "No va" }, quien);
    }
    await e.rechazar(401, ACTAS, actaDe("urquiza"), null);
    expect(await e.asentados()).toEqual(antes);
    expect(subidas).toHaveLength(subidasAntes);
    await descartar(e, actaId);
  });

  it("REQ-RED-022: sin fecha, sin referencia o sin el PDF responde 422 con todas las faltas, y no sube nada", async () => {
    const antes = subidas.length;
    const todo = await e.rechazar(422, ACTAS, { linea: "urquiza" });
    expect(todo.errores.map((x: { campo: string }) => x.campo)).toEqual([
      "fechaDelActa",
      "referenciaDelActa",
      "archivo/contenido",
    ]);
    for (const mas of [
      { referenciaDelActa: "  " },
      { archivo: undefined },
      { archivo: { tipo: "application/pdf", contenido: "no es base64!" } },
    ]) {
      expect((await e.rechazar(422, ACTAS, actaDe("urquiza", mas))).codigo).toBe("acta-de-tdp-incompleta");
    }
    await e.rechazar(415, ACTAS, actaDe("urquiza", { archivo: { ...comoPdf(), tipo: "image/jpeg" } }));
    await e.rechazar(415, ACTAS, actaDe("urquiza", { archivo: comoPdf("esto no es un PDF") }));
    await e.rechazar(413, ACTAS, actaDe("urquiza", { archivo: comoPdf(PDF.padEnd(TOPE + 1)) }));
    await e.rechazar(400, ACTAS, actaDe("urquiza", { referenciaDelActa: 7 }));
    await e.rechazar(400, ACTAS, actaDe("urquiza", { referenciaDelActa: "Acta\u0000" }));
    expect(subidas).toHaveLength(antes);
  });

  it("REQ-RED-022: una fecha posterior a hoy responde 422, con el día argentino", async () => {
    // Las 23 del 15 de junio en la Argentina ya son el 16 en UTC.
    ahora = "2026-06-16T02:00:00Z";
    const problema = await e.rechazar(422, ACTAS, actaDe("urquiza", { fechaDelActa: "2026-06-16" }));
    expect(problema.errores).toMatchObject([{ campo: "fechaDelActa" }]);
    await descartar(e, (await registrar(e, "urquiza", { fechaDelActa: HOY })).actaId);
  });

  it("REQ-RED-022: una línea que no está responde 404, y una sin red ese día, 422", async () => {
    await e.rechazar(404, ACTAS, actaDe("mitre"));
    const problema = await e.rechazar(422, ACTAS, actaDe("urquiza", { fechaDelActa: "2025-06-15" }));
    expect(problema.codigo).toBe("inventario-de-inicio-vacio");
  });

  it("REQ-RED-022: pendiente no congela ni cierra la carga; se ve como pendiente y no entra otra", async () => {
    const acta = await registrar(e, "belgrano");
    expect(acta).toMatchObject({
      linea: "belgrano",
      fechaDelActa: HOY,
      referenciaDelActa: "Acta de TdP belgrano N.º 1",
      estado: "pendiente",
      pdf: { huella: huellaSha256(Buffer.from(PDF)), tamano: PDF.length + 1 },
      registradaPorVos: true,
      respondidaEn: null,
      inventarioId: null,
    });
    expect(await congelada(e, "belgrano")).toBe(false);
    await e.escribir(`${CARGA}/ramales`, { id: "c-nuevo", linea: "belgrano", nombre: "Ramal nuevo" });
    // La lee cualquier rol con la línea en su alcance; quien tiene un solo ramal o no la tiene, no.
    const { actas } = await e.leer(`${ACTAS}?linea=belgrano&estado=pendiente`, cnrt);
    expect(actas).toMatchObject([{ actaId: acta.actaId, estado: "pendiente", registradaPorVos: false }]);
    expect((await e.leer(ACTAS, USUARIOS.soloU2)).actas).toEqual([]);
    expect((await e.pedir("GET", USUARIOS.soloU2, `${ACTAS}/${acta.actaId}`)).statusCode).toBe(404);

    const otra = await e.rechazar(409, ACTAS, actaDe("belgrano"), tercerConcesionario);
    expect(otra.codigo).toBe("acta-de-tdp-pendiente");
    await descartar(e, acta.actaId);
  });

  it("REQ-RED-022: audita y publica en la misma transacción, sin el usuario ni lo que figura en el PDF en el evento", async () => {
    const antes = await e.asentados();
    const acta = await registrar(e, "belgrano");
    // Dos registros: el del PDF, antes de subirlo, y el del acta.
    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 2 });
    const evento = await e.ultimoEvento();
    expect(evento).toEqual({
      tipo: "red-ferroviaria.acta-de-tdp-registrada",
      datos: {
        actaId: acta.actaId,
        linea: "belgrano",
        fechaDelActa: HOY,
        referenciaDelActa: "Acta de TdP belgrano N.º 1",
        huellaDelPdf: acta.pdf.huella,
      },
    });
    const subida = subidas.at(-1)?.clave;
    const [delPdf] = await e.auditoriaDe(`red-ferroviaria.pdf-del-acta-de-tdp/${subida}`);
    expect(delPdf).toMatchObject({ actor: "usuario:u-concesionario", despues: { huella: acta.pdf.huella } });
    await descartar(e, acta.actaId);
    expect(JSON.stringify(await e.ultimoEvento())).not.toContain("usuario:");
  });

  it("REQ-RED-022: si el almacén no guarda el PDF responde 502, no queda acta y la clave queda auditada", async () => {
    caido = true;
    const antes = await e.asentados();
    await e.rechazar(502, ACTAS, actaDe("belgrano"));
    expect(await e.asentados()).toEqual({ eventos: antes.eventos, auditorias: antes.auditorias + 1 });
    expect((await e.leer(`${ACTAS}?linea=belgrano&estado=pendiente`)).actas).toEqual([]);
  });
});

it("REQ-RED-022: un PDF de más de 1 MiB entra solo si la composición pasa el tamaño máximo", async () => {
  const deDosMegas = { archivo: comoPdf(PDF.padEnd(2 * 1024 * 1024 - 1)) };
  for (const [opciones, esperado] of [
    [{ tamanoMaximoDeArchivo: 2 * 1024 * 1024 }, 201],
    [{}, 413],
  ] as const) {
    const e = await crearEntorno({ almacen, ...opciones });
    try {
      await e.escribir(`${CARGA}/lineas`, { codigo: "belgrano", nombre: "Belgrano" });
      await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_BELGRANO);
      const r = await e.pedir("POST", concesionario, ACTAS, actaDe("belgrano", deDosMegas));
      expect(r.statusCode, r.body).toBe(esperado);
    } finally {
      await e.cerrar();
    }
  }
});

describe("responder el acta", () => {
  let e: Entorno;
  beforeAll(async () => {
    e = await sembrar();
    await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS_DE_URQUIZA);
    await e.escribir(`${CARGA}/obras-de-arte`, OBRAS_DE_URQUIZA);
    await e.escribir(`${CARGA}/listados-de-ramales`, RAMAL_OBSERVADO);
  });
  afterAll(() => e?.cerrar());

  it("REQ-RED-022: quien registra no confirma (403), tampoco con el id escrito de otra manera", async () => {
    const { actaId } = await registrar(e, "urquiza");
    for (const quien of [concesionario, concesionarioEnMayusculas]) {
      const r = await confirmar(e, actaId, quien);
      expect(r.statusCode, r.body).toBe(403);
      expect(r.json().codigo).toBe("separacion-de-funciones");
    }
    expect(await congelada(e, "urquiza")).toBe(false);
    await descartar(e, actaId);
  });

  it("REQ-RED-022: un acta equivocada se descarta con motivo, también por quien la registró; queda guardada y entra otra", async () => {
    const { actaId } = await registrar(e, "urquiza");
    for (const cuerpo of [{}, { motivo: "  " }]) {
      expect((await e.rechazar(422, `${ACTAS}/${actaId}/descarte`, cuerpo)).codigo).toBe("motivo-obligatorio");
    }
    const descartada = await e.escribir(`${ACTAS}/${actaId}/descarte`, { motivo: " Referencia mal escrita " });
    expect(descartada).toMatchObject({ estado: "descartada", motivoDelDescarte: "Referencia mal escrita" });
    expect((await confirmar(e, actaId)).statusCode).toBe(409);
    await e.rechazar(409, `${ACTAS}/${actaId}/descarte`, { motivo: "Otra vez" });
    expect(await e.leer(`${ACTAS}/${actaId}`)).toMatchObject({ estado: "descartada", seCongela: null });
    await e.rechazar(404, `${ACTAS}/999999/descarte`, { motivo: "No existe" });

    const otra = await registrar(e, "urquiza");
    // Paginado de la más nueva a la más vieja.
    const primera = await e.leer(`${ACTAS}?linea=urquiza&limite=1`);
    expect(primera.actas).toMatchObject([{ actaId: otra.actaId }]);
    const segunda = await e.leer(`${ACTAS}?linea=urquiza&limite=1&cursor=${primera.siguiente}`);
    expect(segunda.actas).toMatchObject([{ actaId }]);
    await descartar(e, otra.actaId);
  });

  it("REQ-RED-022: antes de confirmar se ve qué se congela: cantidades, filas observadas y datos «sin dato»", async () => {
    const { actaId } = await registrar(e, "urquiza");
    const { importaciones } = await e.leer("/red/importaciones?linea=urquiza");
    const sinDato = await e.leer(`/red/relevar/sin-dato?linea=urquiza&fecha=${HOY}`);
    const acta = await e.leer(`${ACTAS}/${actaId}`, cnrt);
    expect(acta.seCongela).toEqual({
      cantidades: { tramo: 4, "segmento-de-capa": 0, "paso-a-nivel": 2, "obra-de-arte": 1 },
      estacionesMasAllaDelLimite: [],
      cambioLaRed: false,
      filas: { observadas: 1, rechazadas: 0 },
      importaciones,
      sinDato: {
        // Los km de los cuatro tramos: 351,4 + 15,799 + 18,678 + 10. No hay ninguna capa cargada.
        kmDeClaseRecibida: 395.877,
        kmDeVelocidad: 395.877,
        kmDeCargaPorEje: 395.877,
        kmDeSuperestructura: sinDato.superestructura[0].km,
        pasosANivel: 2,
        pasosSinCondicionLegal: 2,
        obrasDeArte: 0,
      },
      actaDeBienes: "sin-congelar",
    });
    await descartar(e, actaId);
  });

  it("REQ-RED-014: antes de confirmar se cuentan los pasos sin condición legal: baja con una cargada y sube si vuelve a «sin dato»", async () => {
    const [paso] = await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" });
    for (const [condicion, esperados] of [
      ["no-autorizado", 1],
      ["sin-dato", 2],
    ] as const) {
      const pasoANivelId = paso?.pasoANivelId;
      await e.escribir(`${CORRIGE}/condicion-legal-de-pasos-a-nivel`, {
        pasoANivelId,
        caso: "mal-cargado",
        condicion,
        motivo: "Mal cargado",
      });
      const { actaId } = await registrar(e, "urquiza");
      const { sinDato } = (await e.leer(`${ACTAS}/${actaId}`, cnrt)).seCongela;
      expect(sinDato, condicion).toMatchObject({ pasosANivel: 2, pasosSinCondicionLegal: esperados });
      await descartar(e, actaId);
    }
  });

  it("REQ-RED-022: los km sin clase recibida, velocidad o carga por eje bajan con lo que se carga", async () => {
    const segmento = (capa: string, valor: object) => ({
      ramal: "u7",
      capa,
      kmDesde: 10,
      kmHasta: 14,
      valor,
      vigenteDesde: "2026-01-01",
      fundamento: "Acta de TdP, anexo de vía",
    });
    const { segmentoId, versionId } = await e.escribir(
      `${CARGA}/segmentos-de-capa`,
      segmento("clase", { actual: "II" }),
    );
    await e.escribir(`${CARGA}/segmentos-de-capa`, segmento("velocidad", { kmPorHora: 30 }));
    const { actaId } = await registrar(e, "urquiza");
    const sinDato = async () => (await e.leer(`${ACTAS}/${actaId}`, cnrt)).seCongela.sinDato;
    // El segmento de clase está, pero sin la recibida, que es la que hay que mantener (contrato 9.6.7).
    expect(await sinDato()).toMatchObject({
      kmDeClaseRecibida: 395.877,
      kmDeVelocidad: 391.877,
      kmDeCargaPorEje: 395.877,
    });
    const recibida = { versionId, recibida: "II", fundamento: "Acta de TdP, anexo de vía" };
    expect(await e.escribir(`${CARGA}/clase-de-via-recibida`, recibida)).toMatchObject({ segmentoId });
    expect(await sinDato()).toMatchObject({ kmDeClaseRecibida: 391.877 });
    await descartar(e, actaId);
  });

  it("REQ-RED-022: repetir una importación que no cambia nada no invalida el acta ni cuenta dos veces sus filas observadas", async () => {
    const { actaId } = await registrar(e, "urquiza");
    expect(await e.escribir(`${CARGA}/listados-de-ramales`, RAMAL_OBSERVADO)).toMatchObject({ nuevos: 0 });
    expect(await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS_DE_URQUIZA)).toMatchObject({ nuevos: 0 });
    const { seCongela } = await e.leer(`${ACTAS}/${actaId}`, cnrt);
    expect(seCongela).toMatchObject({ cambioLaRed: false, filas: { observadas: 1, rechazadas: 0 } });
    // Las dos veces quedan en la lista de importaciones.
    const huellas = seCongela.importaciones.map((i: { huella: string }) => i.huella);
    expect(huellas).toHaveLength(new Set(huellas).size + 2);
    await descartar(e, actaId);
  });

  it("REQ-RED-022: el PDF lo abre quien confirma con un enlace de vida corta; los que solo leen, no", async () => {
    const { actaId } = await registrar(e, "urquiza");
    const r = await e.pedir("GET", otroConcesionario, `${ACTAS}/${actaId}/pdf`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(await (await fetch(r.json().url)).text()).toBe(PDF);
    expect((await e.pedir("GET", cnrt, `${ACTAS}/${actaId}/pdf`)).statusCode).toBe(403);
    await descartar(e, actaId);
  });

  it("REQ-RED-022: cada enlace al PDF queda auditado, sin el enlace; sin auditoría no se entrega", async () => {
    const { actaId } = await registrar(e, "urquiza");
    const suPdf = subidas.at(-1) as { clave: string; version: string };
    const recurso = `red-ferroviaria.acta-de-tdp/${actaId}`;
    const pedirPdf = (quien: Usuario) => e.pedir("GET", quien, `${ACTAS}/${actaId}/pdf`);
    const r = await pedirPdf(otroConcesionario);
    expect(r.statusCode, r.body).toBe(200);
    const [, delPdf, ...resto] = await e.auditoriaDe(recurso);
    expect(resto).toEqual([]);
    // Ley 25.326: queda quién lo pidió y qué archivo, no el enlace ni lo que figura en el PDF.
    expect(delPdf).toEqual({
      actor: "usuario:u-otro",
      accion: "pedir-enlace-al-pdf-del-acta-de-tdp",
      antes: null,
      despues: { clave: suPdf.clave, version: suPdf.version, urlVenceEn: `${HOY}T15:05:00.000Z` },
    });

    const antes = await e.asentados();
    expect((await pedirPdf(cnrt)).statusCode).toBe(403);
    expect((await pedirPdf(USUARIOS.soloU2)).statusCode).toBe(404);
    await e.base.pool.query("revoke insert on auditoria.registro from crm_app");
    try {
      const sinAuditar = await pedirPdf(otroConcesionario);
      expect(sinAuditar.statusCode).toBe(500);
      expect(sinAuditar.body).not.toContain("X-Amz-Signature");
    } finally {
      await e.base.pool.query("grant insert on auditoria.registro to crm_app");
    }
    expect(await e.asentados()).toEqual(antes);
    await descartar(e, actaId);
  });

  it("REQ-RED-022: con el PDF perdido o reemplazado en el almacén responde 409, y caído, 502: no congela nada", async () => {
    const { actaId } = await registrar(e, "urquiza");
    const suPdf = subidas.at(-1) as { clave: string; version: string };
    const otroPdf = await real.subir({
      clave: `red-ferroviaria/pruebas/${crypto.randomUUID()}.pdf`,
      tipo: "application/pdf",
      contenido: new Uint8Array(Buffer.from("%PDF-1.7\nOtra acta\n%%EOF\n")),
    });
    for (const referencia of [otroPdf, { ...suPdf, clave: `${suPdf.clave}.perdido` }]) {
      leerEsto = referencia;
      const r = await confirmar(e, actaId);
      expect(r.statusCode, r.body).toBe(409);
      expect(r.json().codigo).toBe("pdf-del-acta-alterado");
    }
    caido = true;
    expect((await confirmar(e, actaId)).statusCode).toBe(502);
    expect(await congelada(e, "urquiza")).toBe(false);
    await descartar(e, actaId);
  });

  it("REQ-RED-022: el acta es la misma que la del inventario inicial de bienes de esa línea (409 si no)", async () => {
    const { actaId, referenciaDelActa } = await registrar(e, "urquiza");
    const estadoContraBienes = async () => (await e.leer(`${ACTAS}/${actaId}`)).seCongela.actaDeBienes;
    // La de otra línea no cuenta.
    deBienes.set("concesionaria/belgrano", { fechaDelActa: "2026-06-01", referenciaDelActa: "Otra" });
    expect(await estadoContraBienes()).toBe("sin-congelar");
    for (const distinta of [
      { fechaDelActa: "2026-06-14", referenciaDelActa },
      { fechaDelActa: HOY, referenciaDelActa: "Acta de TdP urquiza N.º 2" },
    ]) {
      deBienes.set("concesionaria/urquiza", distinta);
      expect(await estadoContraBienes()).toBe("no-coincide");
      const r = await confirmar(e, actaId);
      expect(r.statusCode, r.body).toBe(409);
      expect(r.json().codigo).toBe("acta-distinta-de-la-de-bienes");
    }
    expect(await congelada(e, "urquiza")).toBe(false);
    await descartar(e, actaId);
    // Con bienes ya congelado, una distinta ni se registra ni sube su PDF.
    const antes = subidas.length;
    await e.rechazar(409, ACTAS, actaDe("urquiza"));
    expect(subidas).toHaveLength(antes);
    deBienes.set("concesionaria/urquiza", { fechaDelActa: HOY, referenciaDelActa });
    const igual = await registrar(e, "urquiza");
    expect((await e.leer(`${ACTAS}/${igual.actaId}`)).seCongela.actaDeBienes).toBe("coincide");
    await descartar(e, igual.actaId);
  });

  it("REQ-RED-022: sin la lectura de bienes o sin el almacén conectados responde 503 y no congela nada", async () => {
    const { actaId } = await registrar(e, "urquiza");
    const db = crearDb(e.base.poolApp) as unknown as DependenciasDelActa["db"];
    const deps = { db, empresaConcesionaria: "concesionaria", reloj };
    await expect(confirmarActa({ ...deps, almacen }, otroConcesionario, actaId)).rejects.toMatchObject({
      estado: 503,
      codigo: "acta-de-bienes-sin-conexion",
    });
    await expect(confirmarActa({ ...deps, actaDeBienes }, otroConcesionario, actaId)).rejects.toMatchObject({
      estado: 503,
      codigo: "almacen-no-configurado",
    });
    expect(await e.leer(`${ACTAS}/${actaId}`)).toMatchObject({ estado: "pendiente" });
    expect(await congelada(e, "urquiza")).toBe(false);
    await descartar(e, actaId);
  });
});

describe("si cambió la red desde el registro", () => {
  let e: Entorno;
  let federal: string;
  beforeAll(async () => {
    e = await sembrar();
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion("Concordia", 231), estacion("Federral", 351)],
    });
    federal = estaciones[1].estacionId;
    await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS_DE_URQUIZA);
  });
  afterAll(() => e?.cerrar());

  it("REQ-RED-022: cualquier alta o corrección que rige el día del acta responde 409 y no congela nada", async () => {
    const { tramos } = await e.leer(`/red/tramos?fecha=${HOY}&linea=urquiza`);
    const tramoDe = (ramal: string) => tramos.find((t: { ramal: string }) => t.ramal === ramal).tramoId;
    const pasos = await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" });
    const paso = (km: number) => pasos.find((p) => p.km === km)?.pasoANivelId;
    const motivo = "Mal cargado";
    const situacion = {
      tramoId: tramoDe("uc"),
      situacion: "sin-circulacion",
      causa: "Convenio 1",
      acto: "Convenio 1/2026",
      actoFecha: "2026-02-01",
      fundamento: motivo,
    };
    const cambios: [ruta: string, cuerpo: object][] = [
      [`${CARGA}/ramales`, { id: "u9", linea: "urquiza", nombre: "Ramal U9" }],
      [`${CARGA}/estaciones`, { linea: "urquiza", estaciones: [estacion("Yuquerí", 236)] }],
      [`${CARGA}/coordenadas-de-estaciones`, ANEXO_2_DE_URQUIZA],
      [
        `${CARGA}/limites`,
        { ramal: "uc", km: 598.199, tipo: "fin-de-concesion", fuente: "Circular 5, C62", vigenteDesde: "2026-01-01" },
      ],
      [`${CARGA}/obras-de-arte`, OBRAS_DE_URQUIZA],
      [
        `${CARGA}/ejes`,
        {
          ramal: "u2",
          vertices: [
            [-58, -31.2],
            [-58, -31.36],
          ],
          kmInicial: 3.35,
          kmFinal: 22.028,
          vigenteDesde: "2026-01-01",
          fundamento: "Relevamiento GPS",
        },
      ],
      [`${CARGA}/situaciones`, situacion],
      // La misma situación con otra causa: lo congelado sería igual, pero la red ya no es la que se registró.
      [`${CARGA}/situaciones`, { ...situacion, causa: "Convenio 2", vigenteDesde: "2026-03-01" }],
      [
        `${CARGA}/responsables`,
        {
          ramal: "uc",
          kmDesde: 231,
          kmHasta: 300,
          funcion: "mantenimiento",
          empresa: "vias-sa",
          tipo: "subcontratista",
          fundamento: "Lo que rige al cargar",
          acto: "Subcontrato 4/2026",
          actoFecha: "2026-01-02",
          vigenteDesde: "2026-02-01",
          autorizacion: { acto: "Nota AC 9/2026", fecha: "2026-01-20" },
        },
      ],
      [`${CORRIGE}/nombres`, { de: "linea", id: "urquiza", nombre: "General Urquiza", motivo }],
      [`${CORRIGE}/nombres`, { de: "ramal", id: "uc", nombre: "Troncal", motivo }],
      [`${CORRIGE}/nombres`, { de: "estacion", id: federal, nombre: "Federal", motivo }],
      [`${CORRIGE}/km-de-estaciones`, { estacionId: federal, km: 352, vigenteDesde: "2026-05-01", motivo }],
      [
        `${CORRIGE}/progresivas`,
        {
          tramoId: tramoDe("u2"),
          kmDesde: 3.36,
          kmHasta: 22.038,
          acto: "Nota AC 8/2026",
          actoFecha: "2026-05-01",
          motivo,
        },
      ],
      [
        `${CORRIGE}/pasos-a-nivel`,
        { pasoANivelId: paso(240.5), proteccion: "barrera-manual", vigenteDesde: "2026-05-01", motivo },
      ],
      [
        `${CORRIGE}/datos-sin-dato-de-pasos-a-nivel`,
        { pasoANivelId: paso(241.5), denominacion: "Calle Rural 3", motivo },
      ],
      [
        `${CORRIGE}/datos-de-pasos-a-nivel`,
        { pasoANivelId: paso(240.5), caso: "mal-cargado", tipo: "peatonal", motivo },
      ],
      [
        `${CORRIGE}/datos-de-pasos-a-nivel`,
        { pasoANivelId: paso(240.5), caso: "cambio", vigenteDesde: "2026-05-01", km: 240.6, motivo },
      ],
      // No va en el inventario congelado, pero decide si el paso se expone a la multa (anexo IV 5.3.3).
      [
        `${CORRIGE}/condicion-legal-de-pasos-a-nivel`,
        { pasoANivelId: paso(241.5), condicion: "no-autorizado", vigenteDesde: "2026-02-01", motivo },
      ],
    ];
    // Las capas de la vía (T1-444). La versión que pide cada corrección se lee en el momento.
    const cargado = (capa: string, valor: object) => ({
      ramal: "uc",
      capa,
      kmDesde: 240,
      kmHasta: 250,
      valor,
      vigenteDesde: "2026-01-01",
      fundamento: "Acta de TdP, anexo de vía",
    });
    const segmentos = `${CARGA}/segmentos-de-capa`;
    const corrige = `${CORRIGE}/segmentos-de-capa`;
    const versionDe = async (capa: string) =>
      (await e.leer(`/red/segmentos-de-capa?ramal=uc&fecha=${HOY}&capa=${capa}`)).segmentos[0].versionId;
    const deCapas: [ruta: string, cuerpo: () => Promise<object>][] = [
      [`${CARGA}/anexo-iii`, async () => ANEXO_III_DE_URQUIZA],
      [`${CARGA}/activos-lineales`, async () => ACTIVOS_LINEALES_DE_URQUIZA],
      [segmentos, async () => cargado("clase", { actual: "II" })],
      // Partir no cambia ningún km, pero se congelarían dos segmentos donde se registró uno (T1-468).
      [
        `${CARGA}/particiones-de-segmentos-de-clase`,
        async () => ({ versionId: await versionDe("clase"), km: 245, motivo }),
      ],
      [segmentos, async () => cargado("velocidad", { kmPorHora: 30 })],
      [segmentos, async () => cargado("carga-por-eje", { toneladas: 20 })],
      [
        `${CARGA}/clase-de-via-recibida`,
        async () => ({ versionId: await versionDe("clase"), recibida: "II", fundamento: "Acta de TdP, anexo de vía" }),
      ],
      [
        corrige,
        async () => ({
          versionId: await versionDe("clase"),
          caso: "cambio",
          vigenteDesde: "2026-05-01",
          valor: { actual: "I" },
          motivo,
        }),
      ],
      [
        corrige,
        async () => ({
          versionId: await versionDe("velocidad"),
          caso: "mal-cargado",
          valor: { kmPorHora: 35 },
          motivo,
          acto: "Nota AC 9/2026",
          actoFecha: "2026-01-01",
        }),
      ],
      [
        corrige,
        async () => ({
          versionId: await versionDe("superestructura"),
          caso: "mal-cargado",
          valor: { balasto: "Ripio" },
          motivo,
        }),
      ],
      [
        corrige,
        async () => ({
          versionId: await versionDe("velocidad"),
          caso: "mal-cargado",
          inicio: "2026-02-01",
          motivo,
        }),
      ],
      [
        `${CORRIGE}/inicio-de-importaciones`,
        async () => ({
          importacionId: (await e.leer("/red/importaciones?linea=urquiza&listado=activos-lineales")).importaciones[0]
            .importacionId,
          inicioAnterior: "2026-01-01",
          inicio: "2026-02-01",
          motivo,
        }),
      ],
    ];
    const todos = [...cambios.map(([ruta, cuerpo]) => [ruta, async () => cuerpo] as const), ...deCapas];
    for (const [ruta, armar] of todos) {
      const { actaId } = await registrar(e, "urquiza");
      const cuerpo = await armar();
      await e.escribir(ruta, cuerpo);
      expect((await e.leer(`${ACTAS}/${actaId}`)).seCongela.cambioLaRed, ruta).toBe(true);
      const r = await confirmar(e, actaId);
      expect(r.statusCode, `${ruta}: ${r.body}`).toBe(409);
      expect(r.json().codigo, ruta).toBe("red-cambiada");
      await descartar(e, actaId);
    }
    expect(await congelada(e, "urquiza")).toBe(false);
  });

  it("REQ-RED-014: corregir la condición legal que rige el día del acta frena la confirmación, también si va y vuelve", async () => {
    const [paso] = await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" });
    const corregirCondicion = (datos: object) =>
      e.escribir(`${CORRIGE}/condicion-legal-de-pasos-a-nivel`, {
        pasoANivelId: paso?.pasoANivelId,
        caso: "mal-cargado",
        motivo: "Mal cargado",
        ...datos,
      });
    const autorizado = { condicion: "autorizado", antecedente: "Res. SETOP 7/1981" };
    await corregirCondicion(autorizado);
    // Cambia el inventario; vuelve a «sin dato»; y un ida y vuelta, que deja el mismo inventario con otro respaldo.
    for (const correcciones of [
      [{ condicion: "no-autorizado" }],
      [{ condicion: "sin-dato" }],
      [autorizado, { condicion: "sin-dato" }],
    ]) {
      const { actaId, huellaDelInventario } = await registrar(e, "urquiza");
      for (const datos of correcciones) await corregirCondicion(datos);
      expect((await e.leer(`${ACTAS}/${actaId}`)).huellaDelInventario).toBe(huellaDelInventario);
      const r = await confirmar(e, actaId);
      expect(r.statusCode, r.body).toBe(409);
      expect(r.json().codigo).toBe("red-cambiada");
      await descartar(e, actaId);
    }
    expect(await congelada(e, "urquiza")).toBe(false);
  });

  it("REQ-RED-022: corregir una obra de arte que rige el día del acta frena la confirmación, también si va y vuelve", async () => {
    const [obra] = await obrasDeArteALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" });
    const corregirObra = (datos: object) =>
      e.escribir(`${CORRIGE}/datos-de-obras-de-arte`, {
        obraDeArteId: obra?.obraDeArteId,
        motivo: "Mal cargado",
        ...datos,
      });
    // Un km mal cargado, un dato que cambió antes del acta, y un ida y vuelta que deja el mismo inventario.
    for (const correcciones of [
      [{ caso: "mal-cargado", km: 250.4 }],
      [{ caso: "cambio", vigenteDesde: "2026-05-01", material: "Hormigón" }],
      [
        { caso: "mal-cargado", km: 250.5 },
        { caso: "mal-cargado", km: 250.4 },
      ],
    ]) {
      const { actaId, huellaDelInventario } = await registrar(e, "urquiza");
      for (const datos of correcciones) await corregirObra(datos);
      const leida = await e.leer(`${ACTAS}/${actaId}`);
      expect(leida.huellaDelInventario).toBe(huellaDelInventario);
      expect(leida.seCongela.cambioLaRed).toBe(true);
      const r = await confirmar(e, actaId);
      expect(r.statusCode, r.body).toBe(409);
      expect(r.json().codigo).toBe("red-cambiada");
      await descartar(e, actaId);
    }
    expect(await congelada(e, "urquiza")).toBe(false);
  });

  it("REQ-RED-007: dar de baja un límite que rige el día del acta frena la confirmación, aunque lo congelado sea igual", async () => {
    // Más allá del km 610 no hay nada: el inventario es el mismo con el límite, sin él o con otro igual.
    const limite = { km: 610, tipo: "frontera", fuente: "Circular 5, C62", vigenteDesde: "2026-01-01" };
    const baja = { ramal: "uc", km: limite.km, vigenteDesde: limite.vigenteDesde, motivo: "Mal cargado" };
    await e.escribir(`${CARGA}/limites`, { ramal: "uc", ...limite });
    for (const datos of [{ ...baja, enSuLugar: limite }, baja]) {
      const { actaId, huellaDelInventario } = await registrar(e, "urquiza");
      await e.escribir(`${CARGA}/bajas-de-limites`, datos);
      const leida = await e.leer(`${ACTAS}/${actaId}`);
      expect(leida.huellaDelInventario).toBe(huellaDelInventario);
      expect(leida.seCongela.cambioLaRed).toBe(true);
      const r = await confirmar(e, actaId);
      expect(r.statusCode, r.body).toBe(409);
      expect(r.json().codigo).toBe("red-cambiada");
      await descartar(e, actaId);
    }
    expect(await congelada(e, "urquiza")).toBe(false);
  });

  it("REQ-RED-007: la baja de un límite que todavía no rige el día del acta frena si entran tramos que sí rigen; si no, no", async () => {
    // Las dos bajas son de límites que empiezan a regir después del acta. Los tramos rigen desde su importación.
    const fechaDelActa = "2026-03-01";
    const limite = (km: number) => ({ ramal: "sm1", km, vigenteDesde: "2026-05-01" });
    const cargarLimite = (km: number) =>
      e.escribir(`${CARGA}/limites`, { ...limite(km), tipo: "frontera", fuente: "Circular 5, C62" });
    await cargarLimite(420);
    const masAlla = RAMALES_DE_SAN_MARTIN.contenido.replace(
      "20;1;SM1;Junín – Rufino;255,000;420,000;165,000",
      "20;2;SM1;Rufino – Laboulaye;420,000;500,000;80,000",
    );
    await e.escribir(`${CARGA}/listados-de-ramales`, { ...RAMALES_DE_SAN_MARTIN, contenido: masAlla });

    const conTramos = await registrar(e, "san-martin", { fechaDelActa });
    const pedido = { ...limite(420), motivo: "Mal cargado", incorporarTramos: true };
    expect((await e.escribir(`${CARGA}/bajas-de-limites`, pedido)).tramosIncorporados).toHaveLength(1);
    expect((await e.leer(`${ACTAS}/${conTramos.actaId}`)).seCongela.cambioLaRed).toBe(true);
    const frenada = await confirmar(e, conTramos.actaId);
    expect(frenada.statusCode, frenada.body).toBe(409);
    expect(frenada.json().codigo).toBe("red-cambiada");
    await descartar(e, conTramos.actaId);

    await cargarLimite(500);
    const sinTramos = await registrar(e, "san-martin", { fechaDelActa });
    const otra = await e.escribir(`${CARGA}/bajas-de-limites`, { ...limite(500), motivo: "Mal cargado" });
    expect(otra.tramosIncorporados).toEqual([]);
    expect((await e.leer(`${ACTAS}/${sinTramos.actaId}`)).seCongela.cambioLaRed).toBe(false);
    const confirmada = await confirmar(e, sinTramos.actaId);
    expect(confirmada.statusCode, confirmada.body).toBeLessThan(300);
    expect(await congelada(e, "san-martin")).toBe(true);
  });

  it("REQ-RED-022: una corrección de una capa que va y vuelve también frena: lo congelado sería igual, pero no es lo que se registró", async () => {
    const { actaId, huellaDelInventario } = await registrar(e, "urquiza");
    const leer = async () => (await e.leer(`/red/segmentos-de-capa?ramal=uc&fecha=${HOY}&capa=velocidad`)).segmentos[0];
    const { valor } = await leer();
    for (const kmPorHora of [valor.kmPorHora + 5, valor.kmPorHora]) {
      const { versionId } = await leer();
      await e.escribir(`${CORRIGE}/segmentos-de-capa`, {
        versionId,
        caso: "mal-cargado",
        valor: { kmPorHora },
        motivo: "Mal cargado",
        acto: "Nota AC 9/2026",
        actoFecha: "2026-01-01",
      });
    }
    expect((await leer()).valor).toEqual(valor);
    expect((await e.leer(`${ACTAS}/${actaId}`)).huellaDelInventario).toBe(huellaDelInventario);
    const r = await confirmar(e, actaId);
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json().codigo).toBe("red-cambiada");
    await descartar(e, actaId);
  });

  it("REQ-RED-022: un paso a nivel dado de baja entre las dos lecturas de la confirmación responde 409 y no congela nada", async () => {
    const { actaId } = await registrar(e, "urquiza");
    const [paso] = await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" });
    // El worker da de baja un paso sin el candado de la línea: acá, justo después de que la confirmación los leyó.
    let bajas = 0;
    const bajaTrasLaPrimeraLectura: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        if (bajas === 0 && result.rows.some((fila) => "proteccion" in fila && fila.id === paso?.pasoANivelId)) {
          bajas++;
          await darDeBajaPasoANivel(
            e.base.db,
            { pasoANivelId: paso?.pasoANivelId as string, vigenteDesde: HOY, fundamento: "Cierre del paso" },
            { actor: "sistema:worker" },
            reloj,
          );
        }
        return result;
      },
    };
    const db = crearDb(e.base.poolApp).withPlugin(bajaTrasLaPrimeraLectura) as unknown as DependenciasDelActa["db"];
    const deps = { db, empresaConcesionaria: "concesionaria", reloj, almacen, actaDeBienes };
    await expect(confirmarActa(deps, otroConcesionario, actaId)).rejects.toMatchObject({
      estado: 409,
      codigo: "red-cambiada",
    });
    expect(bajas).toBe(1);
    expect(await congelada(e, "urquiza")).toBe(false);
    expect(await e.leer(`${ACTAS}/${actaId}`)).toMatchObject({ estado: "pendiente", inventarioId: null });
    await descartar(e, actaId);
  });

  it("REQ-RED-022: lo que cambia en otra línea, o rige desde después del acta, no frena la confirmación", async () => {
    // Una carga por eje que rige el día del acta y ya tiene su baja, para el 10 de junio.
    const corregirCarga = async (fecha: string, vigenteDesde: string, toneladas: number) => {
      const { segmentos } = await e.leer(`/red/segmentos-de-capa?ramal=u2&fecha=${fecha}&capa=carga-por-eje`);
      const { versionId } = segmentos[0];
      const valor = { toneladas };
      await e.escribir(`${CORRIGE}/segmentos-de-capa`, {
        versionId,
        caso: "cambio",
        vigenteDesde,
        valor,
        motivo: "Bajó",
      });
    };
    await e.escribir(`${CARGA}/segmentos-de-capa`, {
      ramal: "u2",
      capa: "carga-por-eje",
      kmDesde: 5,
      kmHasta: 10,
      valor: { toneladas: 20 },
      vigenteDesde: "2026-05-10",
      fundamento: "Relevamiento",
    });
    await corregirCarga("2026-06-10", "2026-06-10", 15);
    const { actaId } = await registrar(e, "urquiza", { fechaDelActa: "2026-06-01" });
    // Cambia la que rige el día del acta, pero desde después: lo de ese día es lo mismo.
    await corregirCarga("2026-06-01", "2026-06-05", 18);
    // Un archivo ya cargado que se importa otra vez no cambia nada (REQ-RED-004).
    await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
    await e.escribir(`${CARGA}/ramales`, { id: "c9", linea: "belgrano", nombre: "Ramal C9" });
    await e.escribir(`${CORRIGE}/km-de-estaciones`, {
      estacionId: federal,
      km: 353,
      vigenteDesde: "2026-06-10",
      motivo: "Relevado de nuevo",
    });
    // La condición legal cambia desde después del acta: la de ese día es la misma.
    const [paso] = await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" });
    await e.escribir(`${CORRIGE}/condicion-legal-de-pasos-a-nivel`, {
      pasoANivelId: paso?.pasoANivelId,
      caso: "cambio",
      condicion: "autorizado",
      antecedente: "Res. SETOP 7/1981",
      vigenteDesde: "2026-06-02",
      motivo: "Relevado de nuevo",
    });
    // Y el material de una obra de arte.
    const [obra] = await obrasDeArteALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" });
    await e.escribir(`${CORRIGE}/datos-de-obras-de-arte`, {
      obraDeArteId: obra?.obraDeArteId,
      caso: "cambio",
      material: "Hierro",
      vigenteDesde: "2026-06-02",
      motivo: "Relevado de nuevo",
    });
    const r = await confirmar(e, actaId);
    expect(r.statusCode, r.body).toBe(201);
  });
});

describe("confirmar el acta congela la red", () => {
  let e: Entorno;
  beforeAll(async () => {
    e = await sembrar();
  });
  afterAll(() => e?.cerrar());

  /** Lanza los pedidos con el candado de la línea tomado, en ese orden, y lo suelta cuando esperan todos. */
  async function aLaVez(linea: string, pedidos: (() => ReturnType<Entorno["pedir"]>)[]) {
    const lanzados: ReturnType<Entorno["pedir"]>[] = [];
    await e.base.db.transaction().execute(async (trx) => {
      await candadoDe("inventario-de-inicio", linea).execute(trx);
      for (const pedido of pedidos) {
        const lanzado = pedido();
        // El pedido no sale hasta que alguien lo espera: `then` lo manda.
        lanzado.then(() => {});
        lanzados.push(lanzado);
        await expect
          .poll(
            async () =>
              (
                await e.base.pool.query(
                  "select 1 from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())",
                )
              ).rowCount,
            { timeout: 10_000 },
          )
          .toBe(lanzados.length);
      }
    });
    return Promise.all(lanzados);
  }

  it("REQ-RED-022: congela lo que se registró, cierra esa carga y no la de las otras; audita y publica en la misma transacción", async () => {
    const { actaId, huellaDelInventario } = await registrar(e, "urquiza");
    const antes = await e.asentados();
    const r = await confirmar(e, actaId);
    expect(r.statusCode, r.body).toBe(201);
    const inventario = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    expect(inventario).toMatchObject({
      fechaDeTdP: HOY,
      acta: "Acta de TdP urquiza N.º 1",
      huella: huellaDelInventario,
      autor: "usuario:u-otro",
      verificacion: { coincide: true },
    });
    expect(r.json()).toMatchObject({
      actaId,
      estado: "confirmada",
      inventarioId: inventario?.inventarioId,
      registradaPorVos: false,
    });
    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 2 });
    const evento = await e.ultimoEvento();
    expect(evento).toMatchObject({
      tipo: "red-ferroviaria.inventario-de-inicio-congelado",
      datos: { linea: "urquiza", huella: huellaDelInventario },
    });
    expect(JSON.stringify(evento)).not.toContain("usuario:");
    expect((await e.auditoriaDe(`red-ferroviaria.acta-de-tdp/${actaId}`)).map((x) => [x.accion, x.actor])).toEqual([
      ["registrar-acta-de-tdp", "usuario:u-concesionario"],
      ["confirmar-acta-de-tdp", "usuario:u-otro"],
    ]);

    const ramal = { id: "u10", linea: "urquiza", nombre: "Ramal U10" };
    expect((await e.rechazar(409, `${CARGA}/ramales`, ramal)).codigo).toBe("carga-inicial-cerrada");
    await e.escribir(`${CARGA}/ramales`, { id: "c10", linea: "belgrano", nombre: "Ramal C10" });
    // No tiene vuelta atrás: ni se descarta, ni se confirma otra vez, ni entra otra acta.
    await e.rechazar(409, `${ACTAS}/${actaId}/descarte`, { motivo: "Me equivoqué" });
    expect((await confirmar(e, actaId)).statusCode).toBe(409);
    await e.rechazar(409, ACTAS, actaDe("urquiza"));
  });

  it("REQ-RED-022: una carga o una corrección que entra antes que la confirmación la frena (409)", async () => {
    const { tramos } = await e.leer(`/red/tramos?fecha=${HOY}&linea=belgrano`);
    for (const [ruta, cuerpo] of [
      [`${CARGA}/ramales`, { id: "c11", linea: "belgrano", nombre: "Ramal C11" }],
      [
        `${CORRIGE}/progresivas`,
        {
          tramoId: tramos[0].tramoId,
          kmDesde: 971,
          kmHasta: 1001,
          acto: "Nota AC 8/2026",
          actoFecha: "2026-05-01",
          motivo: "Mal medido",
        },
      ],
    ] as [string, object][]) {
      const { actaId } = await registrar(e, "belgrano");
      const [cambio, confirmacion] = await aLaVez("belgrano", [
        () => e.pedir("POST", tercerConcesionario, ruta, cuerpo),
        () => confirmar(e, actaId),
      ]);
      expect(cambio?.statusCode, cambio?.body).toBe(201);
      expect(confirmacion?.statusCode, ruta).toBe(409);
      expect(confirmacion?.json().codigo).toBe("red-cambiada");
      expect(await congelada(e, "belgrano")).toBe(false);
      await descartar(e, actaId);
    }
  });

  it("REQ-RED-022: detrás de la confirmación, la carga responde 409 y la corrección entra sin tocar lo congelado", async () => {
    const { tramos } = await e.leer(`/red/tramos?fecha=${HOY}&linea=belgrano`);
    const { actaId, huellaDelInventario } = await registrar(e, "belgrano");
    const [confirmacion, carga, correccion] = await aLaVez("belgrano", [
      () => confirmar(e, actaId),
      () =>
        e.pedir("POST", tercerConcesionario, `${CARGA}/ramales`, { id: "c12", linea: "belgrano", nombre: "Ramal C12" }),
      () =>
        e.pedir("POST", tercerConcesionario, `${CORRIGE}/progresivas`, {
          tramoId: tramos[0].tramoId,
          kmDesde: 972,
          kmHasta: 1002,
          acto: "Nota AC 9/2026",
          actoFecha: "2026-06-01",
          motivo: "Mal medido",
        }),
    ]);
    expect(confirmacion?.statusCode, confirmacion?.body).toBe(201);
    expect(carga?.statusCode).toBe(409);
    expect(carga?.json().codigo).toBe("carga-inicial-cerrada");
    expect(correccion?.statusCode, correccion?.body).toBe(201);
    const inventario = await inventarioDeInicio(e.base.db, { linea: "belgrano" });
    expect(inventario).toMatchObject({ huella: huellaDelInventario, verificacion: { coincide: true } });
  });

  it("REQ-RED-022: de dos confirmaciones a la vez, una sola congela y la otra responde 409", async () => {
    const { actaId } = await registrar(e, "san-martin");
    const respuestas = await aLaVez("san-martin", [
      () => confirmar(e, actaId, otroConcesionario),
      () => confirmar(e, actaId, tercerConcesionario),
    ]);
    expect(respuestas.map((r) => r.statusCode)).toEqual([201, 409]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from auditoria.registro
       where accion = 'congelar-inventario-de-inicio' and despues->>'linea' = 'san-martin'`.execute(e.base.db);
    expect(rows).toEqual([{ n: 1 }]);
  });

  it("REQ-RED-022: con la credencial de la aplicación la base no congela una línea sin el acta de otra persona", async () => {
    const base = await sembrar();
    try {
      const db = crearDb(base.base.poolApp);
      const acta = { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP urquiza N.º 1" };
      const congelar = (actor: string) => registrarActaDeTdP(db, acta, { actor }, reloj);
      await expect(congelar("usuario:u-otro")).rejects.toMatchObject({ code: "42501" });
      await registrar(base, "urquiza");
      await expect(congelar("usuario:U-Concesionario ")).rejects.toMatchObject({ code: "42501" });
      expect(await congelada(base, "urquiza")).toBe(false);
    } finally {
      await base.cerrar();
    }
  });
});
