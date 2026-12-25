// Exportación del expediente de un suceso para la JST u otra autoridad (REQ-SUC-017; técnico 8.4.2; contrato 7.6.4.2)
// y del módulo completo en formato abierto con sus huellas verificables (REQ-SUC-016; técnico 8.4.1.1; contrato
// 7.6.5.2), con la exportación de @crm/db (T1-56). Contra PostgreSQL y S3 reales (ADR 0006) con `fastify.inject`.
// Datos de dos empresas y dos ramales: nadie recibe lo de otra empresa ni lo de otro ramal, tampoco en las tablas hijas,
// en los contenidos de los documentos ni en los archivos de las evidencias. `manifiesto.json` lista todos los archivos
// del paquete con su huella. Las evidencias: en el expediente, la fila y el archivo; en la general, solo la fila. Los
// textos libres (Ley 25.326): «[reservado]» salvo, en el expediente, con `incluirReservados` y, en la general, con el
// rol (T1-359; todos los campos, uno por uno, en `expedienteReservado.test.ts`).
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql, verificarExportacion } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const HORA_DEL_SUCESO = "2027-07-08T06:00:00-03:00";
const CONOCIMIENTO = "2027-07-08T06:10:00-03:00";

const CONDUCTOR = "Juan Pérez Exportado";
const LEGAJO = "L-7741";
const TESTIGO = "Pedro Ibáñez Exportado";
const COMISARIA = "Comisaría 3ra de Tucumán, sumario 4411";
/** Textos libres: el de la comunicación del hecho relevante se arma con el suceso; el destinatario del aviso, a mano. */
const DESTINATARIO_DEL_AVISO = "Oficial Marta Gómez Exportada, Comisaría 3ra";
const RESERVADO = "[reservado]";

const A = concesionarioDe("exp-suc-a");
const B = concesionarioDe("exp-suc-b");
/** De la empresa A, solo el ramal c3 de Belgrano. */
const A_C3 = subcontratistaDe("exp-suc-a", ["c3"]);
/** Concesionario de la empresa A que solo ve el ramal c3 de Belgrano. */
const A_SOLO_C3: Usuario = {
  ...A,
  id: "u-exp-suc-a-c3",
  alcance: { empresas: [A.empresa], lineas: ["belgrano"], ramales: ["c3"] },
};
/** De la empresa A, con el rol de datos personales reservados (T1-86). */
const A_RESERVADOS: Usuario = { ...A, id: "u-exp-suc-a-res", roles: ["concesionario", "datos_reservados"] };
/** Toda la concesión, sin el rol de datos reservados. */
const TODA_LA_CONCESION: Usuario = {
  ...A,
  id: "u-exp-suc-todo",
  alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const sha256 = (dato: string | Uint8Array) => createHash("sha256").update(dato).digest("hex");
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const FIRMA_PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

/** Un suceso en Belgrano con un herido leve (hecho relevante) y el conductor identificado (dato reservado). */
const datosDelSuceso = (ramal: string, km: number) => ({
  linea: "belgrano",
  ramal,
  km,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: CONOCIMIENTO,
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
  conductor: { nombre: CONDUCTOR, legajo: LEGAJO },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Pedrada al parabrisas" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
});

type Cargado = {
  id: string;
  evidencia: { id: string; huella: string; archivo: Uint8Array };
  denuncia: string;
  testigo: string;
  comunicaciones: string[];
};

/** Un suceso con su expediente, una denuncia (reservada), una evidencia y la comunicación del hecho relevante. */
async function cargar(usuario: Usuario, ramal: "c3" | "c14"): Promise<Cargado> {
  const { id } = await ok(pedir(usuario, "POST", "/sucesos", datosDelSuceso(ramal, ramal === "c3" ? 210.5 : 120)), 201);
  await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null }),
    201,
  );
  const denuncia = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, {
      tipo: "denuncia",
      contenido: { comisaria: COMISARIA, fecha: "2027-07-08", numero: "4411" },
    }),
    201,
  );
  const testigo = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/personas`, {
      rol: "testigo",
      nombre: TESTIGO,
      contacto: "+54 381 555-0101",
    }),
    201,
  );
  const archivo = new Uint8Array(Buffer.concat([FIRMA_PNG, randomBytes(64)]));
  const evidencia = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/evidencias`, {
      archivo: { tipo: "image/png", contenido: base64(archivo) },
      capturadaEn: "2027-07-08T06:30:00-03:00",
      origenDeCaptura: "dispositivo",
      autor: "dispositivo:camara-12",
      nombreDeArchivo: "parabrisas.png",
      descripcion: "Parabrisas de la locomotora",
    }),
    201,
  );
  expect(evidencia.huella).toBe(sha256(archivo));
  const { comunicaciones } = await ok(pedir(usuario, "GET", `/sucesos/${id}/comunicaciones`));
  const hecho = comunicaciones.find((c: { tipo: string }) => c.tipo === "hecho_relevante");
  const enviada = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/comunicaciones`, {
      tipo: "hecho_relevante",
      huella: hecho.huella,
      canal: "correo_electronico",
      enviadaEn: "2027-07-08T11:30:00-03:00",
      envios: [
        { destino: "concedente", destinatario: "mesa-de-entradas@concedente.gob.ar" },
        { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar", constancia: "EX-2027-00012345-APN-CNRT" },
      ],
    }),
    201,
  );
  await ok(
    pedir(usuario, "POST", `/sucesos/${id}/avisos`, {
      tipo: "derivacion",
      destino: "policia",
      destinatario: DESTINATARIO_DEL_AVISO,
      canal: "telefono",
      enviadoEn: "2027-07-08T06:20:00-03:00",
      texto: "Pedrada al parabrisas del Tren 2045. Se solicita presencia policial.",
    }),
    201,
  );
  return {
    id,
    evidencia: { id: evidencia.id, huella: evidencia.huella, archivo },
    denuncia: denuncia.id,
    testigo: testigo.id,
    comunicaciones: enviada.envios.map((e: { id: string }) => e.id),
  };
}

type Archivo = { archivo: string; contenido: string; codificacion: "utf8" | "base64" };
type ArchivoDelManifiesto = { archivo: string; huella: string; tipo: string; evidenciaId?: string };
type Exportacion = {
  manifiesto: {
    incluyeReservados: boolean;
    tablas: { tabla: string; archivo: string; filas: number; huella: string }[];
    excluidos: { tablas: string[]; columnas: string[] };
    archivos: ArchivoDelManifiesto[];
  };
  textosLibres?: "completos" | "reservados";
  evidencias?: ArchivoDelManifiesto[];
  archivos: Archivo[];
};

const bytesDe = ({ contenido, codificacion }: Archivo) =>
  codificacion === "base64" ? Buffer.from(contenido, "base64") : Buffer.from(contenido, "utf8");

/** Las filas de una tabla de una exportación en JSON. */
const filas = (exportacion: Exportacion, tabla: string): Record<string, string | null>[] => {
  const archivo = exportacion.archivos.find((a) => a.archivo === `${tabla}.json`);
  if (!archivo) throw new Error(`La exportación no tiene ${tabla}.json`);
  return JSON.parse(archivo.contenido);
};

/**
 * Escribe los archivos recibidos en una carpeta y verifica sus huellas: las tablas con `verificarExportacion` de
 * @crm/db y, además, que `manifiesto.json` liste todos los archivos del paquete (y solo esos) con su huella.
 */
async function verificarRecibida(exportacion: Exportacion) {
  const recibido = exportacion.archivos.find((a) => a.archivo === "manifiesto.json");
  expect(recibido).toBeDefined();
  const manifiesto = JSON.parse(recibido?.contenido ?? "{}") as Exportacion["manifiesto"];
  expect(manifiesto.archivos).toEqual(exportacion.manifiesto.archivos);
  expect(manifiesto.archivos.map((a) => a.archivo).sort()).toEqual(
    exportacion.archivos
      .map((a) => a.archivo)
      .filter((a) => a !== "manifiesto.json")
      .sort(),
  );
  for (const archivo of exportacion.archivos) {
    if (archivo.archivo === "manifiesto.json") continue;
    expect(manifiesto.archivos.find((a) => a.archivo === archivo.archivo)?.huella, archivo.archivo).toBe(
      sha256(bytesDe(archivo)),
    );
  }
  const carpeta = await mkdtemp(path.join(tmpdir(), "crm-sucesos-recibida-"));
  try {
    for (const archivo of exportacion.archivos) await writeFile(path.join(carpeta, archivo.archivo), bytesDe(archivo));
    return await verificarExportacion(carpeta);
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
}

/** Los ids de un suceso cargado y de lo que cuelga de él. */
const idsDe = (c: Cargado) => [c.id, c.evidencia.id, c.denuncia, c.testigo, ...c.comunicaciones];

/**
 * Ningún archivo de la exportación tiene filas de sucesos fuera de `permitidos`, ni de otra empresa; y ningún archivo
 * (tampoco los contenidos de los documentos, el manifiesto ni los de las evidencias) nombra algo de los `ajenos`.
 */
function soloDe(
  exportacion: Exportacion,
  permitidos: readonly string[],
  empresa: string,
  ajenos: readonly Cargado[] = [],
) {
  const todo = exportacion.archivos.map((a) => `${a.archivo}\n${a.contenido}`).join("\n");
  for (const ajeno of ajenos) {
    for (const id of idsDe(ajeno)) expect(todo, id).not.toContain(id);
    expect(todo).not.toContain(base64(ajeno.evidencia.archivo));
  }
  for (const { archivo, contenido, codificacion } of exportacion.archivos) {
    if (archivo === "manifiesto.json" || codificacion === "base64") continue;
    for (const fila of JSON.parse(contenido) as Record<string, string | null>[]) {
      if (archivo === "sucesos.json") expect(permitidos, archivo).toContain(fila.id);
      if ("suceso_id" in fila) expect(permitidos, archivo).toContain(fila.suceso_id);
      if ("empresa_id" in fila) expect(fila.empresa_id, archivo).toBe(empresa);
    }
  }
}

const auditoriaDe = async (recurso: string, accion: string) =>
  (
    await sql<{ actor: string; despues: Record<string, unknown> }>`
      select actor, despues from auditoria.registro where recurso = ${recurso} and accion = ${accion}
      order by secuencia`.execute(entorno.db)
  ).rows;

const PEDIDO_DE_LA_JST = {
  autoridad: "Junta de Seguridad en el Transporte",
  motivo: "Nota JST 2027-118: investigación del suceso",
  formato: "json",
};

let a3: Cargado;
let a14: Cargado;
let b3: Cargado;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true, empresaConcesionaria: A.empresa });
  a3 = await cargar(A, "c3");
  a14 = await cargar(A, "c14");
  b3 = await cargar(B, "c3");
}, 120_000);

afterAll(() => entorno?.cerrar());

describe("exportación del expediente para una autoridad", () => {
  it("REQ-SUC-017: incluye los documentos, las evidencias con su archivo y su huella, las comunicaciones y los avisos con sus textos reservados, sin datos reservados, con todos los archivos en el manifiesto, y queda auditada con la autoridad y el motivo", async () => {
    const r = await pedir(A, "POST", `/sucesos/${a3.id}/exportacion`, PEDIDO_DE_LA_JST);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    const exportacion = r.json() as Exportacion;

    expect(exportacion.manifiesto.incluyeReservados).toBe(false);
    expect(exportacion.manifiesto.excluidos.tablas).toContain("personas_del_suceso");
    expect(filas(exportacion, "sucesos").map((s) => s.id)).toEqual([a3.id]);
    expect(filas(exportacion, "documentos_del_suceso").map((d) => d.id)).toContain(a3.denuncia);
    expect(filas(exportacion, "evidencias_del_suceso")).toEqual([
      expect.objectContaining({ id: a3.evidencia.id, huella: a3.evidencia.huella }),
    ]);
    expect(filas(exportacion, "comunicaciones_del_suceso").map((c) => c.id)).toEqual(
      expect.arrayContaining(a3.comunicaciones),
    );
    // Las versiones de un documento reservado no salen sin el rol: ni su contenido ni su huella.
    expect(filas(exportacion, "versiones_de_documento")).toEqual([]);
    soloDe(exportacion, [a3.id], A.empresa, [a14, b3]);

    // La evidencia va con su archivo, tal como se cargó, y su huella en el manifiesto y en la respuesta.
    const [evidencia] = exportacion.evidencias ?? [];
    expect(exportacion.evidencias).toHaveLength(1);
    expect(evidencia).toMatchObject({ evidenciaId: a3.evidencia.id, huella: a3.evidencia.huella, tipo: "evidencia" });
    const archivo = exportacion.archivos.find((a) => a.archivo === evidencia?.archivo);
    expect(archivo?.codificacion).toBe("base64");
    expect(archivo && bytesDe(archivo).equals(Buffer.from(a3.evidencia.archivo))).toBe(true);
    expect(exportacion.manifiesto.archivos).toEqual(expect.arrayContaining([evidencia]));

    // manifiesto.json lista todos los archivos del paquete con su huella, también los contenidos de los documentos.
    expect(exportacion.manifiesto.archivos.map((a) => a.archivo)).toContain("contenidos_de_documentos.json");
    expect(await verificarRecibida(exportacion)).toEqual({ valida: true, alterados: [], faltantes: [] });

    // Los textos libres salen como «[reservado]»: completos, solo con `incluirReservados` (T1-359; el test que sigue).
    const comunicaciones = filas(exportacion, "comunicaciones_del_suceso");
    expect(comunicaciones.length).toBeGreaterThan(0);
    for (const c of comunicaciones) expect([c.asunto, c.texto]).toEqual([RESERVADO, RESERVADO]);
    expect(filas(exportacion, "avisos_del_suceso").map((a) => a.destinatario)).toContain(RESERVADO);
    expect(exportacion.archivos.map((a) => a.contenido).join("\n")).not.toContain(DESTINATARIO_DEL_AVISO);

    // Sin el historial de auditoría por ahora: el módulo no lee tablas de otro esquema (lo suma T1-188).
    expect(exportacion.archivos.map((a) => a.archivo)).not.toContain("historial_de_auditoria.json");

    const [auditada] = await auditoriaDe(`sucesos.suceso/${a3.id}`, "exportar");
    expect(auditada).toMatchObject({
      actor: `usuario:${A.id}`,
      despues: {
        autoridad: RESERVADO,
        motivo: RESERVADO,
        incluyeReservados: false,
        archivos: expect.arrayContaining([{ archivo: evidencia?.archivo, huella: a3.evidencia.huella }]),
      },
    });
    expect(await entorno.textosGuardados(auditada?.despues)).toEqual({
      autoridad: PEDIDO_DE_LA_JST.autoridad,
      motivo: PEDIDO_DE_LA_JST.motivo,
    });
  });

  it("REQ-SUC-017: con el rol de datos reservados incluye las personas, los documentos reservados y los textos completos de las comunicaciones y los avisos, y lo audita", async () => {
    const r = await pedir(A_RESERVADOS, "POST", `/sucesos/${a3.id}/exportacion`, {
      ...PEDIDO_DE_LA_JST,
      motivo: "Oficio JST 2027-119: identidad del conductor",
      incluirReservados: true,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    const exportacion = r.json() as Exportacion;
    expect(exportacion.manifiesto.incluyeReservados).toBe(true);
    expect(filas(exportacion, "personas_del_suceso")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ suceso_id: a3.id, nombre: CONDUCTOR, legajo: LEGAJO }),
        expect.objectContaining({ id: a3.testigo, suceso_id: a3.id, nombre: TESTIGO }),
      ]),
    );
    const [version] = filas(exportacion, "versiones_de_documento");
    expect(version).toMatchObject({ documento_id: a3.denuncia });
    expect(version?.contenido).toContain(COMISARIA);
    // Los textos libres salen completos: la autoridad los pidió con su motivo y queda auditado.
    const comunicaciones = filas(exportacion, "comunicaciones_del_suceso");
    expect(comunicaciones.length).toBeGreaterThan(0);
    for (const c of comunicaciones) {
      expect(c.texto).not.toBe(RESERVADO);
      expect(c.texto).toContain("Tren 2045");
    }
    expect(filas(exportacion, "avisos_del_suceso").map((a) => a.destinatario)).toContain(DESTINATARIO_DEL_AVISO);
    soloDe(exportacion, [a3.id], A.empresa, [a14, b3]);
    expect(await verificarRecibida(exportacion)).toEqual({ valida: true, alterados: [], faltantes: [] });

    const auditadas = await auditoriaDe(`sucesos.suceso/${a3.id}`, "exportar");
    expect(auditadas.at(-1)).toMatchObject({
      actor: `usuario:${A_RESERVADOS.id}`,
      despues: {
        autoridad: RESERVADO,
        motivo: RESERVADO,
        incluyeReservados: true,
      },
    });
    expect(await entorno.textosGuardados(auditadas.at(-1)?.despues)).toEqual({
      autoridad: PEDIDO_DE_LA_JST.autoridad,
      motivo: "Oficio JST 2027-119: identidad del conductor",
    });
    // La auditoría de la exportación guarda los ids de la autoridad y del motivo y las huellas, nunca los valores reservados.
    expect(JSON.stringify(auditadas.at(-1))).not.toContain(CONDUCTOR);
  });

  it("REQ-SUC-017: sin el rol de datos reservados, pedirlos responde 403 aunque registre la autoridad y el motivo, y no exporta nada", async () => {
    const antes = (await auditoriaDe(`sucesos.suceso/${a14.id}`, "exportar")).length;
    const r = await pedir(A, "POST", `/sucesos/${a14.id}/exportacion`, {
      ...PEDIDO_DE_LA_JST,
      incluirReservados: true,
    });
    expect(r.statusCode, r.body).toBe(403);
    expect(await auditoriaDe(`sucesos.suceso/${a14.id}`, "exportar")).toHaveLength(antes);
  });

  it("REQ-SUC-017: sin la autoridad o sin el motivo no se exporta", async () => {
    for (const falta of ["autoridad", "motivo"] as const) {
      const { [falta]: _quitado, ...cuerpo } = PEDIDO_DE_LA_JST;
      const r = await pedir(A, "POST", `/sucesos/${a14.id}/exportacion`, cuerpo);
      expect(r.statusCode, r.body).toBe(400);
    }
    const r = await pedir(A, "POST", `/sucesos/${a14.id}/exportacion`, { ...PEDIDO_DE_LA_JST, motivo: "   " });
    expect(r.statusCode, r.body).toBe(422);
  });

  it("REQ-SUC-017: el expediente de otra empresa o de otro ramal responde 404, como si no existiera", async () => {
    for (const [usuario, suceso] of [
      [B, a3],
      [A_C3, a14],
      [A, b3],
    ] as const) {
      const r = await pedir(usuario, "POST", `/sucesos/${suceso.id}/exportacion`, PEDIDO_DE_LA_JST);
      expect(r.statusCode, `${usuario.id} ${r.body}`).toBe(404);
    }
    expect(await auditoriaDe(`sucesos.suceso/${b3.id}`, "exportar")).toEqual([]);
  });

  it("REQ-SUC-017: el concesionario que solo ve un ramal recibe el expediente de un suceso suyo sin nada del otro ramal ni de la otra empresa, tampoco en los contenidos, el manifiesto ni las evidencias", async () => {
    for (const [usuario, suceso, empresa, ajenos] of [
      [A_SOLO_C3, a3, A.empresa, [a14, b3]],
      [B, b3, B.empresa, [a3, a14]],
    ] as const) {
      const exportacion = (await ok(
        pedir(usuario, "POST", `/sucesos/${suceso.id}/exportacion`, PEDIDO_DE_LA_JST),
      )) as Exportacion;
      expect(exportacion.evidencias?.map((e) => e.evidenciaId)).toEqual([suceso.evidencia.id]);
      soloDe(exportacion, [suceso.id], empresa, ajenos);
      expect(await verificarRecibida(exportacion)).toEqual({ valida: true, alterados: [], faltantes: [] });
    }
  });
  it("REQ-SUC-017: el expediente lo arma solo el concesionario de la empresa del suceso: un operador, un subcontratista, la CNRT o el concesionario de otra empresa reciben 403 aunque vean el suceso, y no se exporta nada", async () => {
    // Contrato 7.6.4.2 y técnico 8.4.2: el concesionario entrega el expediente a la autoridad; la CNRT lo pide por
    // su vía. El expediente lleva las evidencias completas, así que no basta con poder leer el suceso.
    const otraEmpresaConTodo: Usuario = {
      ...B,
      id: "u-exp-suc-b-todo",
      alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
    };
    const antes = (await auditoriaDe(`sucesos.suceso/${a3.id}`, "exportar")).length;
    for (const usuario of [operadorDe(A.empresa), A_C3, CNRT, otraEmpresaConTodo]) {
      // Todos ven el suceso: la ficha responde 200, así que el 403 es por el rol y no por el alcance.
      const ficha = await pedir(usuario, "GET", `/sucesos/${a3.id}`);
      expect(ficha.statusCode, `${usuario.id} ${ficha.body}`).toBe(200);
      const r = await pedir(usuario, "POST", `/sucesos/${a3.id}/exportacion`, PEDIDO_DE_LA_JST);
      expect(r.statusCode, `${usuario.id} ${r.body}`).toBe(403);
    }
    expect(await auditoriaDe(`sucesos.suceso/${a3.id}`, "exportar")).toHaveLength(antes);

    const r = await pedir(A, "POST", `/sucesos/${a3.id}/exportacion`, PEDIDO_DE_LA_JST);
    expect(r.statusCode, r.body).toBe(200);
    expect(await auditoriaDe(`sucesos.suceso/${a3.id}`, "exportar")).toHaveLength(antes + 1);
  });
});

describe("exportación completa del módulo", () => {
  it("REQ-SUC-016: incluye sucesos, expedientes, evidencias y registros emitidos con huellas verificables, solo del alcance de quien la pide (también en las tablas hijas) y sin datos reservados", async () => {
    const escenarios: [Usuario, Cargado[], string, Cargado[]][] = [
      [A, [a3, a14], A.empresa, [b3]],
      [A_C3, [a3], A.empresa, [a14, b3]],
      [B, [b3], B.empresa, [a3, a14]],
    ];
    for (const [usuario, propios, empresa, ajenos] of escenarios) {
      const r = await pedir(usuario, "GET", "/sucesos/exportacion?formato=json");
      expect(r.statusCode, r.body).toBe(200);
      expect(r.headers["cache-control"]).toBe("no-store");
      const exportacion = r.json() as Exportacion;
      const ids = propios.map((p) => p.id).sort();
      expect(
        filas(exportacion, "sucesos")
          .map((s) => s.id)
          .sort(),
        usuario.id,
      ).toEqual(ids);
      expect(
        filas(exportacion, "expedientes_del_suceso")
          .map((e) => e.suceso_id)
          .sort(),
      ).toEqual(ids);
      expect(
        filas(exportacion, "evidencias_del_suceso")
          .map((e) => e.huella)
          .sort(),
      ).toEqual(propios.map((p) => p.evidencia.huella).sort());
      expect(
        filas(exportacion, "comunicaciones_del_suceso")
          .map((c) => c.id)
          .sort(),
      ).toEqual(propios.flatMap((p) => p.comunicaciones).sort());
      expect(
        filas(exportacion, "documentos_del_suceso")
          .map((d) => d.id)
          .sort(),
      ).toEqual(propios.map((p) => p.denuncia).sort());
      for (const fila of filas(exportacion, "sucesos")) expect(fila.conservar_hasta).toBe("2087-02-28");
      soloDe(exportacion, ids, empresa, ajenos);

      // De las evidencias va solo la fila con su huella: ningún archivo de evidencia.
      expect(exportacion.archivos.filter((a) => a.codificacion === "base64")).toEqual([]);
      expect(exportacion.manifiesto.archivos.filter((a) => a.tipo === "evidencia")).toEqual([]);
      for (const p of propios) {
        expect(exportacion.archivos.map((a) => a.contenido).join("\n")).not.toContain(base64(p.evidencia.archivo));
      }

      // Sin el rol de datos reservados, los textos libres de comunicaciones y avisos salen como «[reservado]».
      expect(exportacion.textosLibres).toBe("reservados");
      const comunicaciones = filas(exportacion, "comunicaciones_del_suceso");
      expect(comunicaciones.length).toBeGreaterThan(0);
      for (const c of comunicaciones) expect([c.asunto, c.texto]).toEqual([RESERVADO, RESERVADO]);
      const avisos = filas(exportacion, "avisos_del_suceso").filter((a) => a.destinatario !== null);
      expect(avisos).toHaveLength(propios.length);
      for (const a of avisos) expect(a.destinatario).toBe(RESERVADO);
      expect(exportacion.archivos.map((a) => a.contenido).join("\n")).not.toContain(DESTINATARIO_DEL_AVISO);

      // Sin datos reservados: ni las personas, ni el contenido ni la huella de los documentos reservados.
      expect(exportacion.manifiesto.incluyeReservados).toBe(false);
      expect(exportacion.manifiesto.excluidos.tablas).toEqual(
        expect.arrayContaining(["personas_del_suceso", "pedidos_de_informe_reservados", "descargos_reservados"]),
      );
      expect(exportacion.archivos.map((a) => a.archivo)).not.toContain("personas_del_suceso.json");
      expect(filas(exportacion, "versiones_de_documento")).toEqual([]);
      const todo = exportacion.archivos.map((a) => a.contenido).join("\n");
      for (const reservado of [CONDUCTOR, LEGAJO, TESTIGO, COMISARIA]) expect(todo).not.toContain(reservado);

      expect(await verificarRecibida(exportacion)).toEqual({ valida: true, alterados: [], faltantes: [] });
    }

    const auditadas = await auditoriaDe("sucesos.exportacion", "exportar");
    expect(auditadas.map((a) => a.actor)).toEqual(
      expect.arrayContaining([`usuario:${A.id}`, `usuario:${A_C3.id}`, `usuario:${B.id}`]),
    );
    expect(auditadas.at(-1)?.despues).toMatchObject({
      incluyeReservados: false,
      formato: "json",
      textosLibres: "reservados",
    });
  });

  it("REQ-SUC-016: con el rol de datos reservados, los textos libres salen completos, siempre del alcance de quien la pide y sin las tablas reservadas", async () => {
    const r = await pedir(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json");
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    const exportacion = r.json() as Exportacion;
    expect(exportacion.textosLibres).toBe("completos");
    expect(exportacion.manifiesto.incluyeReservados).toBe(false);
    expect(exportacion.archivos.map((a) => a.archivo)).not.toContain("personas_del_suceso.json");
    expect(filas(exportacion, "avisos_del_suceso").map((a) => a.destinatario)).toEqual(
      expect.arrayContaining([DESTINATARIO_DEL_AVISO]),
    );
    for (const c of filas(exportacion, "comunicaciones_del_suceso")) expect(c.texto).not.toBe(RESERVADO);
    soloDe(exportacion, [a3.id, a14.id], A.empresa, [b3]);
    expect(await verificarRecibida(exportacion)).toEqual({ valida: true, alterados: [], faltantes: [] });
    const auditadas = await auditoriaDe("sucesos.exportacion", "exportar");
    expect(auditadas.at(-1)).toMatchObject({
      actor: `usuario:${A_RESERVADOS.id}`,
      despues: { textosLibres: "completos" },
    });
  });

  it("REQ-SUC-016: en CSV, sin el rol, los textos libres también salen como «[reservado]» y las huellas se verifican", async () => {
    const exportacion = (await ok(pedir(A, "GET", "/sucesos/exportacion"))) as Exportacion;
    const avisos = exportacion.archivos.find((a) => a.archivo === "avisos_del_suceso.csv")?.contenido ?? "";
    expect(avisos).toContain(RESERVADO);
    expect(avisos).not.toContain(DESTINATARIO_DEL_AVISO);
    expect(await verificarRecibida(exportacion)).toEqual({ valida: true, alterados: [], faltantes: [] });
  });

  it("REQ-SUC-016: corre de a una por proceso: mientras hay otra en curso responde 429", async () => {
    const respuestas = await Promise.all([
      pedir(A, "GET", "/sucesos/exportacion?formato=json"),
      pedir(B, "GET", "/sucesos/exportacion?formato=json"),
    ]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 429]);
    expect(respuestas.find((r) => r.statusCode === 429)?.headers["retry-after"]).toBe("30");
    expect((await pedir(B, "GET", "/sucesos/exportacion?formato=json")).statusCode).toBe(200);
  });

  it("REQ-SUC-016: en CSV, quien ve toda la concesión recibe los sucesos de las dos empresas y las huellas se verifican", async () => {
    const exportacion = (await ok(pedir(TODA_LA_CONCESION, "GET", "/sucesos/exportacion"))) as Exportacion;
    const sucesos = exportacion.archivos.find((a) => a.archivo === "sucesos.csv")?.contenido ?? "";
    for (const { id } of [a3, a14, b3]) expect(sucesos).toContain(id);
    expect(await verificarRecibida(exportacion)).toEqual({ valida: true, alterados: [], faltantes: [] });
  });
});
