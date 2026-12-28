// Lo que dejó abierto la revisión de seguridad de T1-75 (T1-189), contra PostgreSQL y S3 reales (ADR 0006) con
// `fastify.inject`:
// - Expediente para una autoridad (REQ-SUC-017; técnico 8.4.2; contrato 7.6.4.2): un límite de exportaciones en curso
//   (429 con `retry-after`) y de tamaño total de las evidencias (413), sin armar el paquete; y sus caminos de error 409
//   (una evidencia que no coincide con su huella: no sale nada y queda auditado el intento) y 503 (hay evidencias y la
//   API no tiene almacén).
// - Exportación general (REQ-SUC-016; Ley 25.326, arts. 2, 4 y 10): sin el rol `datos_reservados`, también salen como
//   «[reservado]» la descripción y el nombre de archivo de las evidencias, los textos libres del suceso y de los daños,
//   y las huellas de los textos reservados (la de un texto de plantilla con un nombre adentro se recupera probando).
//   El escenario usa archivos chicos: `tamanoMaximoDeArchivo` de 100 bytes, así el tope del expediente es de 400.
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  exportarExpedienteParaAutoridad,
  MULTIPLO_DEL_TOPE_DEL_EXPEDIENTE,
  topeDeEvidenciasDelExpediente,
} from "../aplicacion/index.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { MAXIMO_DE_EXPEDIENTES_EN_CURSO } from "./exportacion.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const TAMANO_MAXIMO = 100;
const RESERVADO = "[reservado]";

const A = concesionarioDe("exp-res-a");
const A_RESERVADOS: Usuario = { ...A, id: "u-exp-res-a-res", roles: ["concesionario", "datos_reservados"] };

const OTROS_DATOS = "El vecino Ramón Ortiz Exportado avisó del apedreo";
const FUNDAMENTO_DEL_DESCARTE = "El herido Julio Sosa Exportado es un tercero con lesión leve atendida en el lugar";
const NOMBRE_DE_ARCHIVO = "foto-de-ramon-ortiz.png";
const DESCRIPCION_DE_LA_EVIDENCIA = "Ramón Ortiz Exportado junto al parabrisas";
const DESCRIPCION_DEL_DANO = "Rotura del cerco de la casa de Ramón Ortiz Exportado";
const DESCRIPCION_DEL_BIEN = "Cerco del domicilio de Ramón Ortiz Exportado";

const PEDIDO_DE_LA_JST = {
  autoridad: "Junta de Seguridad en el Transporte",
  motivo: "Nota JST 2027-131: investigación del suceso",
  formato: "json",
};

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const sha256 = (dato: string | Uint8Array) => createHash("sha256").update(dato).digest("hex");
const FIRMA_PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Un PNG de 72 bytes: entra en el tamaño máximo del escenario. */
const png = () => new Uint8Array(Buffer.concat([FIRMA_PNG, randomBytes(64)]));

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

/** Un suceso en Belgrano C3 con terceros y un herido leve (hecho relevante), con su expediente. */
async function suceso(usuario: Usuario, km: number): Promise<{ id: string; version: number }> {
  const alta = await ok(
    pedir(usuario, "POST", "/sucesos", {
      linea: "belgrano",
      ramal: "c3",
      km,
      horaSuceso: "2027-07-08T06:00:00-03:00",
      horaConocimiento: "2027-07-08T06:10:00-03:00",
      clase: "accidente",
      categoria: "otros",
      subtipo: "vandalismo_hurto",
      gravedad: "accidente_leve",
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
      conTerceros: true,
      interrumpe: false,
      afectaViaPrincipal: true,
      marcas: { incendio: false, derrame: false, danoAmbiental: false },
      tren: "Tren 2045",
      locomotora: "GT22 9015",
      origen: "Tucumán",
      destino: "Rosario",
      magnitud: { vagones: [], detalle: "Pedrada al parabrisas" },
      danosViaM: 0,
      clima: "Despejado",
      accesoVehicular: true,
      otrosDatos: OTROS_DATOS,
    }),
    201,
  );
  await ok(
    pedir(usuario, "POST", `/sucesos/${alta.id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null }),
    201,
  );
  return { id: alta.id, version: alta.version };
}

async function evidencia(usuario: Usuario, sucesoId: string, archivo = png()) {
  return ok(
    pedir(usuario, "POST", `/sucesos/${sucesoId}/evidencias`, {
      archivo: { tipo: "image/png", contenido: Buffer.from(archivo).toString("base64") },
      capturadaEn: "2027-07-08T06:30:00-03:00",
      origenDeCaptura: "dispositivo",
      autor: "dispositivo:camara-12",
      nombreDeArchivo: NOMBRE_DE_ARCHIVO,
      descripcion: DESCRIPCION_DE_LA_EVIDENCIA,
    }),
    201,
  );
}

/** Cambia una fila saltando los triggers de inalterabilidad: alguien que tocó la base por fuera de la aplicación. */
async function saltandoTriggers(sentencia: string, parametros: unknown[]) {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("set session_replication_role = replica");
    await cliente.query(sentencia, parametros);
  } finally {
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

const auditoriaDe = async (recurso: string, accion: string) =>
  (
    await sql<{ actor: string; despues: Record<string, unknown> }>`
      select actor, despues from auditoria.registro where recurso = ${recurso} and accion = ${accion}
      order by secuencia`.execute(entorno.db)
  ).rows;

type Archivo = { archivo: string; contenido: string; codificacion: "utf8" | "base64" };
type Exportacion = {
  textosLibres?: "completos" | "reservados";
  manifiesto: { excluidos: { columnas: string[] } };
  archivos: Archivo[];
};

const filas = (exportacion: Exportacion, tabla: string): Record<string, unknown>[] => {
  const archivo = exportacion.archivos.find((a) => a.archivo === `${tabla}.json`);
  if (!archivo) throw new Error(`La exportación no tiene ${tabla}.json`);
  return JSON.parse(archivo.contenido);
};

/** Corre `trabajo` con una carpeta temporal y devuelve, además, lo que quedó escrito en ella. */
async function conCarpeta<T>(trabajo: (destino: string) => Promise<T>) {
  const destino = await mkdtemp(path.join(tmpdir(), "crm-sucesos-limites-"));
  try {
    const resultado: { valor?: T; error?: unknown } = await trabajo(destino).then(
      (valor) => ({ valor }),
      (error: unknown) => ({ error }),
    );
    return { ...resultado, escritos: await readdir(destino) };
  } finally {
    await rm(destino, { recursive: true, force: true });
  }
}

let completo: { id: string; avisoTexto: string };

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo(HOY),
    conAlmacen: true,
    empresaConcesionaria: A.empresa,
    opciones: { tamanoMaximoDeArchivo: TAMANO_MAXIMO },
  });

  // Un suceso con todos los textos libres: la evidencia, el daño con su bien, la comunicación y el aviso.
  const { id } = await suceso(A, 210.5);
  await evidencia(A, id);
  const dano = await ok(pedir(A, "POST", `/sucesos/${id}/dano`, { descripcion: DESCRIPCION_DEL_DANO }), 201);
  await ok(
    pedir(A, "POST", `/sucesos/danos/${dano.id}/bienes`, {
      tipo: "cerco",
      descripcion: DESCRIPCION_DEL_BIEN,
      km: 210.5,
    }),
    201,
  );
  const { comunicaciones } = await ok(pedir(A, "GET", `/sucesos/${id}/comunicaciones`));
  const hecho = comunicaciones.find((c: { tipo: string }) => c.tipo === "hecho_relevante");
  await ok(
    pedir(A, "POST", `/sucesos/${id}/comunicaciones`, {
      tipo: "hecho_relevante",
      huella: hecho.huella,
      canal: "correo_electronico",
      enviadaEn: "2027-07-08T11:30:00-03:00",
      envios: [
        { destino: "concedente", destinatario: "mesa-de-entradas@concedente.gob.ar" },
        { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar" },
      ],
    }),
    201,
  );
  const avisoTexto = "Herido leve: Julio Sosa Exportado, vecino. Se solicita presencia policial.";
  await ok(
    pedir(A, "POST", `/sucesos/${id}/avisos`, {
      tipo: "derivacion",
      destino: "policia",
      destinatario: "Comisaría 3ra",
      canal: "telefono",
      enviadoEn: "2027-07-08T06:20:00-03:00",
      texto: avisoTexto,
    }),
    201,
  );
  completo = { id, avisoTexto };

  // Otro con el hecho relevante descartado: su fundamento también es un texto libre.
  const descartado = await suceso(A, 211);
  await ok(
    pedir(A, "POST", `/sucesos/${descartado.id}/hecho-relevante/descarte`, {
      fundamento: FUNDAMENTO_DEL_DESCARTE,
      version: descartado.version,
    }),
  );
}, 120_000);

afterAll(() => entorno?.cerrar());

describe("exportación general: textos libres y huellas reservados (Ley 25.326)", () => {
  it("REQ-SUC-016: sin el rol de datos reservados, la descripción y el nombre de archivo de las evidencias, los textos libres del suceso y de los daños y las huellas de los textos reservados salen como «[reservado]»", async () => {
    const conRol = (await ok(pedir(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json"))) as Exportacion;
    const huellasReservadas = [
      ...filas(conRol, "comunicaciones_del_suceso").map((c) => c.huella),
      ...filas(conRol, "avisos_del_suceso").map((a) => a.huella),
    ].filter((h): h is string => typeof h === "string");
    // La del aviso es la del texto enviado: quien sospecha el nombre la recupera probando candidatos.
    expect(huellasReservadas).toContain(sha256(completo.avisoTexto));

    const r = await pedir(A, "GET", "/sucesos/exportacion?formato=json");
    expect(r.statusCode, r.body).toBe(200);
    const sinRol = r.json() as Exportacion;
    expect(sinRol.textosLibres).toBe("reservados");

    const evidencias = filas(sinRol, "evidencias_del_suceso");
    expect(evidencias).toHaveLength(1);
    for (const e of evidencias) {
      expect([e.descripcion, e.nombre_de_archivo]).toEqual([RESERVADO, RESERVADO]);
      // La huella de la evidencia es la de su archivo, no la de un texto: sigue saliendo para verificarlo.
      expect(e.huella).toMatch(/^[0-9a-f]{64}$/);
    }
    const sucesos = filas(sinRol, "sucesos");
    expect(sucesos.find((s) => s.id === completo.id)?.otros_datos).toBe(RESERVADO);
    // La migración 0037 marca la columna `reservado` (T1-532): no sale, ni como «[reservado]».
    for (const s of sucesos) expect(s).not.toHaveProperty("descarte_de_hecho_relevante");
    expect(sinRol.manifiesto.excluidos.columnas).toContain("sucesos.descarte_de_hecho_relevante");
    expect(filas(sinRol, "danos_de_terceros").map((d) => d.descripcion)).toEqual([RESERVADO]);
    expect(filas(sinRol, "bienes_afectados_del_dano").map((b) => b.descripcion)).toEqual([RESERVADO]);
    const comunicaciones = filas(sinRol, "comunicaciones_del_suceso");
    expect(comunicaciones.length).toBeGreaterThan(0);
    for (const c of comunicaciones) expect(c.huella).toBe(RESERVADO);
    const avisos = filas(sinRol, "avisos_del_suceso").filter((a) => a.enviado_en !== null);
    expect(avisos).toHaveLength(1);
    for (const a of avisos) expect(a.huella).toBe(RESERVADO);

    // Ningún archivo, tampoco el manifiesto, lleva los textos ni la huella individual de un campo reservado.
    const todo = sinRol.archivos.map((a) => a.contenido).join("\n");
    for (const texto of [
      OTROS_DATOS,
      FUNDAMENTO_DEL_DESCARTE,
      NOMBRE_DE_ARCHIVO,
      DESCRIPCION_DE_LA_EVIDENCIA,
      DESCRIPCION_DEL_DANO,
      DESCRIPCION_DEL_BIEN,
      ...huellasReservadas,
    ]) {
      expect(todo).not.toContain(texto);
    }
  });

  it("REQ-SUC-016: con el rol de datos reservados, esos textos y las huellas de los textos salen completos", async () => {
    const exportacion = (await ok(pedir(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json"))) as Exportacion;
    expect(exportacion.textosLibres).toBe("completos");
    expect(filas(exportacion, "evidencias_del_suceso")).toEqual([
      expect.objectContaining({ descripcion: DESCRIPCION_DE_LA_EVIDENCIA, nombre_de_archivo: NOMBRE_DE_ARCHIVO }),
    ]);
    const sucesos = filas(exportacion, "sucesos");
    expect(sucesos.find((s) => s.id === completo.id)?.otros_datos).toBe(OTROS_DATOS);
    // El fundamento del descarte está marcado `reservado` en su migración (T1-532): sale solo en el expediente con los reservados.
    for (const s of sucesos) expect(s).not.toHaveProperty("descarte_de_hecho_relevante");
    expect(exportacion.manifiesto.excluidos.columnas).toContain("sucesos.descarte_de_hecho_relevante");
    expect(JSON.stringify(exportacion)).not.toContain(FUNDAMENTO_DEL_DESCARTE);
    expect(filas(exportacion, "danos_de_terceros").map((d) => d.descripcion)).toEqual([DESCRIPCION_DEL_DANO]);
    expect(filas(exportacion, "bienes_afectados_del_dano").map((b) => b.descripcion)).toEqual([DESCRIPCION_DEL_BIEN]);
    for (const c of filas(exportacion, "comunicaciones_del_suceso")) expect(c.huella).toMatch(/^[0-9a-f]{64}$/);
    expect(filas(exportacion, "avisos_del_suceso").map((a) => a.huella)).toContain(sha256(completo.avisoTexto));
  });

  it("REQ-SUC-016: en CSV, sin el rol, la huella de las comunicaciones tampoco sale", async () => {
    const exportacion = (await ok(pedir(A, "GET", "/sucesos/exportacion"))) as Exportacion;
    const comunicaciones = exportacion.archivos.find((a) => a.archivo === "comunicaciones_del_suceso.csv");
    expect(comunicaciones?.contenido).toBeDefined();
    expect(comunicaciones?.contenido).not.toMatch(/[0-9a-f]{64}/);
    const avisos = exportacion.archivos.find((a) => a.archivo === "avisos_del_suceso.csv")?.contenido ?? "";
    expect(avisos).not.toContain(sha256(completo.avisoTexto));
  });
});

describe("expediente para una autoridad: límites y errores", () => {
  it("REQ-SUC-017: si una evidencia no coincide con la huella registrada responde 409, no sale el paquete y queda auditado el intento", async () => {
    const { id } = await suceso(A, 212);
    const archivoBueno = png();
    await evidencia(A, id, archivoBueno);
    const alterada = await evidencia(A, id);
    // Alguien cambió la huella registrada de la segunda, saltando los triggers.
    await saltandoTriggers("update sucesos.evidencias_del_suceso set huella = $1 where id = $2", [
      "0".repeat(64),
      alterada.id,
    ]);

    const r = await pedir(A, "POST", `/sucesos/${id}/exportacion`, PEDIDO_DE_LA_JST);
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json()).toMatchObject({ codigo: "evidencia-alterada", detail: alterada.id });
    expect(r.json()).not.toHaveProperty("archivos");
    expect(r.body).not.toContain(Buffer.from(archivoBueno).toString("base64"));

    expect(await auditoriaDe(`sucesos.suceso/${id}`, "exportar")).toEqual([]);
    const rechazadas = await auditoriaDe(`sucesos.suceso/${id}`, "exportar-rechazada");
    expect(rechazadas).toEqual([
      {
        actor: `usuario:${A.id}`,
        despues: {
          autoridad: "[reservado]",
          motivo: "[reservado]",
          textosGuardados: [
            { campo: "autoridad", id: expect.stringMatching(/^tau_/) },
            { campo: "motivo", id: expect.stringMatching(/^tau_/) },
          ],
          formato: "json",
          incluyeReservados: false,
          codigo: "evidencia-alterada",
          evidenciaId: alterada.id,
        },
      },
    ]);
    expect(await entorno.textosGuardados(rechazadas[0]?.despues)).toEqual({
      autoridad: PEDIDO_DE_LA_JST.autoridad,
      motivo: PEDIDO_DE_LA_JST.motivo,
    });
  });

  it("REQ-SUC-017: si hay evidencias y la API no tiene almacén responde 503 sin armar el paquete; sin evidencias, se exporta igual", async () => {
    const { id } = await suceso(A, 213);
    await evidencia(A, id);
    const { almacen: _sinAlmacen, ...sinAlmacen } = entorno.dependencias;

    const conEvidencias = await conCarpeta((destino) =>
      exportarExpedienteParaAutoridad(sinAlmacen, A, id, { ...PEDIDO_DE_LA_JST, formato: "json", destino }),
    );
    expect(conEvidencias.error).toBeInstanceOf(ErrorDeDominio);
    expect(conEvidencias.error).toMatchObject({ estado: 503, codigo: "almacen-no-configurado" });
    expect(conEvidencias.escritos).toEqual([]);
    expect(await auditoriaDe(`sucesos.suceso/${id}`, "exportar")).toEqual([]);

    const vacio = await suceso(A, 214);
    const sinEvidencias = await conCarpeta((destino) =>
      exportarExpedienteParaAutoridad(sinAlmacen, A, vacio.id, { ...PEDIDO_DE_LA_JST, formato: "json", destino }),
    );
    expect(sinEvidencias.valor?.evidencias).toEqual([]);
    expect(sinEvidencias.escritos).toContain("manifiesto.json");
    expect(await auditoriaDe(`sucesos.suceso/${vacio.id}`, "exportar")).toHaveLength(1);
  });

  it("REQ-SUC-017: si las evidencias suman más que el tope (un múltiplo del tamaño máximo de archivo) responde 413 sin armar el paquete", async () => {
    const tope = topeDeEvidenciasDelExpediente(entorno.dependencias);
    expect(tope).toBe(MULTIPLO_DEL_TOPE_DEL_EXPEDIENTE * TAMANO_MAXIMO);
    const { id } = await suceso(A, 215);
    // Cada PNG pesa 72 bytes: con las que entran en el tope todavía se exporta; con una más, ya no.
    const entran = Math.floor(tope / png().length);
    for (let i = 0; i < entran; i++) await evidencia(A, id);
    const r = await pedir(A, "POST", `/sucesos/${id}/exportacion`, PEDIDO_DE_LA_JST);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().evidencias).toHaveLength(entran);

    await evidencia(A, id);
    const excedido = await pedir(A, "POST", `/sucesos/${id}/exportacion`, PEDIDO_DE_LA_JST);
    expect(excedido.statusCode, excedido.body).toBe(413);
    expect(excedido.json()).toMatchObject({ codigo: "expediente-demasiado-grande" });
    expect(excedido.json().detail).toContain(String(tope));
    expect(await auditoriaDe(`sucesos.suceso/${id}`, "exportar")).toHaveLength(1);

    const enCarpeta = await conCarpeta((destino) =>
      exportarExpedienteParaAutoridad(entorno.dependencias, A, id, { ...PEDIDO_DE_LA_JST, formato: "json", destino }),
    );
    expect(enCarpeta.error).toMatchObject({ estado: 413, codigo: "expediente-demasiado-grande" });
    expect(enCarpeta.escritos).toEqual([]);
  });

  it("REQ-SUC-017: con el máximo de exportaciones del expediente en curso, la siguiente responde 429 con retry-after y no se audita", async () => {
    const { id } = await suceso(A, 216);
    await evidencia(A, id);
    const antes = (await auditoriaDe(`sucesos.suceso/${id}`, "exportar")).length;
    const respuestas = await Promise.all(
      Array.from({ length: MAXIMO_DE_EXPEDIENTES_EN_CURSO + 1 }, () =>
        pedir(A, "POST", `/sucesos/${id}/exportacion`, PEDIDO_DE_LA_JST),
      ),
    );
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([
      ...Array.from({ length: MAXIMO_DE_EXPEDIENTES_EN_CURSO }, () => 200),
      429,
    ]);
    const rechazada = respuestas.find((r) => r.statusCode === 429);
    expect(rechazada?.headers["retry-after"]).toBe("30");
    expect(rechazada?.json()).toMatchObject({ codigo: "exportacion-en-curso" });
    expect(await auditoriaDe(`sucesos.suceso/${id}`, "exportar")).toHaveLength(antes + MAXIMO_DE_EXPEDIENTES_EN_CURSO);

    // Terminadas, el cupo vuelve.
    expect((await pedir(A, "POST", `/sucesos/${id}/exportacion`, PEDIDO_DE_LA_JST)).statusCode).toBe(200);
  });
});
