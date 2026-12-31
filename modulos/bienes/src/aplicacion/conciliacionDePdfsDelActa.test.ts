// Intenciones de los PDF del acta del inventario inicial y de sus comunicaciones, y su conciliación con el almacén
// (T1-217; REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0002 y 0017) contra PostgreSQL y MinIO reales (ADR 0006). El PDF se
// sube antes de la transacción que inserta el acta o la comunicación: si esa transacción falla, el archivo queda en el
// almacén COMPLIANCE sin nada que lo nombre. La intención registrada antes de subir lo deja a la vista y la conciliación
// lo marca `huerfana` (o `fallida`, si no llegó), sin borrarlo.

import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { crearDb, crearPool, sql } from "@crm/db";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { cortarAlEmpezarALeer, servirSinTerminar } from "../lecturaLenta.test-utils.ts";
import { escribirDirecto, marcarBorrado } from "../s3Directo.test-utils.ts";
import { CONCILIAR_PDFS_DEL_ACTA, ConfiguracionInvalida, crearTareaDeConciliarPdfsDelActa } from "../worker.ts";
import {
  cargarActaDelInventarioInicial,
  type PedidoDeActa,
  type PedidoDeComunicacion,
  registrarComunicacionDeLaHuella,
} from "./actaDelInventario.ts";
import {
  ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA,
  ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS,
  conciliarPdfsDelActa,
  LECTURAS_VENCIDAS_PARA_ALERTAR,
  TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS,
} from "./conciliacionDePdfsDelActa.ts";

const INICIO = "2027-03-12T12:00:00-03:00";
const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
const delReal = (): AlmacenS3 => (real as NonNullable<typeof real>).almacen;

/** Cómo responde la subida: `real`; `caida`, sin llegar al almacén; `cortada`, llega pero la respuesta no vuelve. */
let subida: "real" | "caida" | "cortada" = "real";
/** Si está, `subir` espera a que lleguen tantas subidas como pide antes de responder (dos cargas a la vez). */
let barrera: { esperadas: number; llegadas: number; abrir: () => void; abierta: Promise<void> } | undefined;

const almacenDeLaApi: Almacen & Pick<AlmacenS3, "versionesDe"> = {
  prepararBucket: () => delReal().prepararBucket(),
  async subir(entrada) {
    if (subida === "caida") throw new Error("El S3 no responde");
    const guardado = await delReal().subir(entrada);
    if (barrera) {
      barrera.llegadas += 1;
      if (barrera.llegadas >= barrera.esperadas) barrera.abrir();
      await barrera.abierta;
    }
    if (subida === "cortada") throw new Error("Se cortó la conexión");
    return guardado;
  },
  leer: (referencia) => delReal().leer(referencia),
  urlFirmada: (referencia) => delReal().urlFirmada(referencia),
  // T1-356: la verificación mira el historial de cada clave.
  versionesDe: (clave, opciones) => delReal().versionesDe(clave, opciones),
};

/** Las claves que consultó la conciliación y las que tienen que fallar (como un S3 con credenciales vencidas). */
const consultadas: string[] = [];
const fallanAlConsultar = new Set<string>();

/** Las claves cuyo contenido pidió leer la conciliación, y las que se leen de otra URL (un S3 lento o sin fin, T1-354). */
const leidas: string[] = [];
const lecturasDesviadas = new Map<string, string>();

const almacenDeLaConciliacion = (): AlmacenS3 => ({
  ...delReal(),
  async consultar(clave) {
    consultadas.push(clave);
    if (fallanAlConsultar.has(clave)) throw new Error("Las credenciales del S3 vencieron");
    return delReal().consultar(clave);
  },
  async urlFirmada(referencia) {
    leidas.push(referencia.clave);
    return lecturasDesviadas.get(referencia.clave) ?? delReal().urlFirmada(referencia);
  },
});

/** Una corrida con su reloj `ms` después de `INICIO` (por omisión, pasada la antigüedad mínima). */
const conciliar = (ms = ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS + MINUTO, log?: { warn: (...a: unknown[]) => void }) =>
  conciliarPdfsDelActa({
    db: entorno.db,
    almacen: almacenDeLaConciliacion(),
    reloj: relojFijo(new Date(new Date(INICIO).getTime() + ms)),
    ...(log ? { log } : {}),
  });

const pdf = (texto: string) => new Uint8Array(Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`));

const CONSTANCIAS = [
  {
    parte: "concesionario",
    representante: "Juan Gómez",
    documento: "DNI 20111222",
    cargo: "Apoderado",
    fecha: "2027-03-10",
  },
  { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
  { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
];

const pedidoDeActa = (texto: string): PedidoDeActa =>
  ({ archivo: { tipo: "application/pdf", contenido: pdf(texto) }, constancias: CONSTANCIAS }) as PedidoDeActa;

const pedidoDeComunicacion = (texto: string): PedidoDeComunicacion =>
  ({
    medio: "carta_documento",
    destinatarios: ["cnrt"],
    fechaDeEnvio: "2027-03-12",
    constanciaDeEnvio: { tipo: "application/pdf", contenido: pdf(texto) },
  }) as PedidoDeComunicacion;

async function crear(url: string, cuerpo: Record<string, unknown>, usuario = USUARIOS.concesionario) {
  const respuesta = await entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    payload: cuerpo,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

type Intencion = {
  id: string;
  inventario_id: string;
  tipo: string;
  documento_id: string;
  archivo_clave: string;
  huella: string;
  tamano: string;
  registrada_por: string;
  estado: string;
};

async function intenciones(): Promise<Intencion[]> {
  return (await entorno.dbAdmin
    .selectFrom("bienes.intenciones_de_pdf_del_acta")
    .select([
      "id",
      "inventario_id",
      "tipo",
      "documento_id",
      "archivo_clave",
      "huella",
      "tamano",
      "registrada_por",
      "estado",
    ])
    .orderBy("registrada_en")
    .orderBy("id")
    .execute()) as Intencion[];
}

const intencion = async (id: string) => (await intenciones()).find((i) => i.id === id);

/** La clave del PDF asentado con el que se comprueba el almacén (T1-400): el último registrado. */
const ultimaAsentada = async () => (await intenciones()).filter((i) => i.estado === "asentada").at(-1)?.archivo_clave;

async function auditados(intencionId: string) {
  const { rows } = await sql<{ accion: string; actor: string; despues: Record<string, unknown> }>`
    select accion, actor, despues from auditoria.registro where recurso = ${`bienes.pdf-del-acta/${intencionId}`}
     order by secuencia`.execute(entorno.dbAdmin);
  return rows;
}

const deLaConciliacion = async (intencionId: string) =>
  (await auditados(intencionId)).filter((r) => r.actor === ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA);

/** Corre `sentencia` como dueño de la base con los triggers apagados: lo que haría quien quiera tapar algo. */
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

/** Registra una comunicación con la subida en el modo dado; devuelve la intención que dejó (la más nueva). */
async function comunicarCon(modo: "caida" | "cortada" | "real", texto: string): Promise<Intencion> {
  const antes = new Set((await intenciones()).map((i) => i.id));
  subida = modo;
  try {
    const intento = registrarComunicacionDeLaHuella(
      entorno.dependencias,
      USUARIOS.concesionario,
      inventarioId,
      pedidoDeComunicacion(texto),
    );
    if (modo === "real") await intento;
    else await expect(intento).rejects.toMatchObject({ codigo: "archivo-no-subido", estado: 502 });
  } finally {
    subida = "real";
  }
  const nuevas = (await intenciones()).filter((i) => !antes.has(i.id));
  expect(nuevas).toHaveLength(1);
  return nuevas[0] as Intencion;
}

let inventarioId: string;

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno(INICIO, { almacen: almacenDeLaApi });
  const bien = await crear("/bienes/inventario", {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: "c3",
    km: 20,
    estado: "bueno",
  });
  await crear("/bienes/relevamientos", {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Bueno",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });
  await crear(
    "/bienes/informes-conjuntos",
    { linea: "belgrano", motivo: "Cierre del informe inicial de Belgrano (contrato 6.1)" },
    USUARIOS.reservado,
  );
  const inventario = await congelarPorHttp(entorno, {
    linea: "belgrano",
    fechaDelActa: "2027-03-10",
    referenciaDelActa: "Acta de TdP Belgrano N.º 1",
  });
  inventarioId = inventario.id;
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

describe("PDF huérfanos del acta del inventario inicial (T1-217)", () => {
  let asentadaDelActa: Intencion;
  let huerfanaDelActa: Intencion;

  it("REQ-BIE-006: la antigüedad mínima pasa lo que puede durar una carga y el actor es el del sistema", () => {
    expect(ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS).toBeGreaterThanOrEqual(HORA);
    expect(ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA).toBe("sistema:bienes.conciliar-pdfs-del-acta");
  });

  it("REQ-BIE-006: dos cargas del acta a la vez dejan una intención asentada y otra pendiente, que la conciliación marca huérfana con la versión y la huella encontradas", async () => {
    let abrir = () => {};
    const abierta = new Promise<void>((r) => {
      abrir = r;
    });
    barrera = { esperadas: 2, llegadas: 0, abrir, abierta };
    let resultados: PromiseSettledResult<unknown>[];
    try {
      resultados = await Promise.allSettled([
        cargarActaDelInventarioInicial(entorno.dependencias, USUARIOS.concesionario, inventarioId, pedidoDeActa("uno")),
        cargarActaDelInventarioInicial(entorno.dependencias, USUARIOS.colega, inventarioId, pedidoDeActa("dos")),
      ]);
    } finally {
      barrera = undefined;
    }
    expect(resultados.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rechazo = resultados.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rechazo.reason).toBeInstanceOf(ErrorDeDominio);
    expect(rechazo.reason).toMatchObject({ estado: 409 });

    const delActa = (await intenciones()).filter((i) => i.tipo === "acta");
    expect(delActa).toHaveLength(2);
    const acta = await entorno.dbAdmin
      .selectFrom("bienes.actas_de_inventario_inicial")
      .select(["id", "archivo_clave"])
      .where("inventario_id", "=", inventarioId)
      .executeTakeFirstOrThrow();
    asentadaDelActa = delActa.find((i) => i.estado === "asentada") as Intencion;
    huerfanaDelActa = delActa.find((i) => i.estado === "pendiente") as Intencion;
    expect(asentadaDelActa).toMatchObject({
      inventario_id: inventarioId,
      documento_id: acta.id,
      archivo_clave: acta.archivo_clave,
    });
    expect(huerfanaDelActa.archivo_clave).not.toBe(acta.archivo_clave);
    expect(huerfanaDelActa.registrada_por).toMatch(/^usuario:u-(concesionario|colega)$/);
    // El PDF de la carga rechazada llegó al almacén y nada en el acta lo nombra.
    const enElAlmacen = await delReal().consultar(huerfanaDelActa.archivo_clave);
    expect(enElAlmacen?.huella).toBe(huerfanaDelActa.huella);

    const resultado = await conciliar();
    expect(resultado.huerfanas).toEqual([huerfanaDelActa.id]);
    expect(resultado.asentadas).toEqual([]);
    expect((await intencion(huerfanaDelActa.id))?.estado).toBe("huerfana");
    expect((await intencion(asentadaDelActa.id))?.estado).toBe("asentada");
    // El archivo queda en el almacén (ADR 0002) y la auditoría guarda lo encontrado.
    expect(await delReal().consultar(huerfanaDelActa.archivo_clave)).toMatchObject({ version: enElAlmacen?.version });
    const auditoria = await deLaConciliacion(huerfanaDelActa.id);
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({
      accion: "marcar-pdf-huerfano",
      despues: {
        intencion: { id: huerfanaDelActa.id, clave: huerfanaDelActa.archivo_clave, huella: huerfanaDelActa.huella },
        encontrado: { version: enElAlmacen?.version, huella: enElAlmacen?.huella },
      },
    });
  });

  it("REQ-BIE-006: la intención se registra y se audita antes de subir, y la verificación del inventario no cambia por un PDF huérfano", async () => {
    const auditoria = await auditados(asentadaDelActa.id);
    expect(auditoria[0]).toMatchObject({
      accion: "registrar-intencion-de-pdf",
      despues: { tipo: "acta", clave: asentadaDelActa.archivo_clave, huella: asentadaDelActa.huella },
    });
    const respuesta = await entorno.app.inject({
      method: "POST",
      url: `/bienes/inventarios-iniciales/${inventarioId}/verificacion`,
      headers: { authorization: `Bearer ${await entorno.token(USUARIOS.cnrt)}` },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({ integro: true, actaCargada: true });
    expect(respuesta.body).not.toContain(huerfanaDelActa.archivo_clave);
  });

  it("REQ-BIE-006: una comunicación asentada no se concilia; una más nueva que la antigüedad mínima no se toca", async () => {
    const asentada = await comunicarCon("real", "comunicación asentada");
    expect(asentada).toMatchObject({ tipo: "constancia-de-envio", estado: "asentada" });
    const cortada = await comunicarCon("cortada", "comunicación cortada");
    expect(cortada.estado).toBe("pendiente");
    consultadas.length = 0;
    const temprano = await conciliar(ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS - MINUTO);
    expect(temprano).toEqual({ asentadas: [], huerfanas: [], fallidas: [], pendientes: [] });
    // Solo la comprobación previa del almacén, con el último PDF asentado (T1-400): por la cortada no se consulta nada.
    const control = await ultimaAsentada();
    expect(consultadas).toEqual([control]);
    expect((await intencion(cortada.id))?.estado).toBe("pendiente");
    // Pasada la antigüedad, la constancia que llegó y nadie nombra queda huérfana.
    consultadas.length = 0;
    const tarde = await conciliar();
    expect(tarde.huerfanas).toEqual([cortada.id]);
    // El control, la cortada al mirar el lote y la cortada al conciliarla.
    expect(consultadas).toEqual([control, cortada.archivo_clave, cortada.archivo_clave]);
  });

  it("REQ-BIE-006: el archivo no está: la intención pasa a fallida", async () => {
    const caida = await comunicarCon("caida", "comunicación caída");
    expect(await delReal().consultar(caida.archivo_clave)).toBeNull();
    const resultado = await conciliar();
    expect(resultado.fallidas).toEqual([caida.id]);
    expect((await intencion(caida.id))?.estado).toBe("fallida");
    expect(await deLaConciliacion(caida.id)).toMatchObject([
      { accion: "marcar-pdf-fallido", despues: { motivo: "archivo-ausente" } },
    ]);
  });

  it("REQ-BIE-006: el archivo está y una fila lo nombra (la transacción se confirmó, la marca no): pasa a asentada", async () => {
    // Como si la transacción del acta se hubiera confirmado sin pasar la intención a asentada.
    await saltandoTriggers("update bienes.intenciones_de_pdf_del_acta set estado = 'pendiente' where id = $1", [
      asentadaDelActa.id,
    ]);
    const resultado = await conciliar();
    expect(resultado.asentadas).toEqual([asentadaDelActa.id]);
    expect((await intencion(asentadaDelActa.id))?.estado).toBe("asentada");
    expect(await deLaConciliacion(asentadaDelActa.id)).toMatchObject([{ accion: "asentar-pdf" }]);
  });

  it("REQ-BIE-006: un error del almacén la deja pendiente para la próxima corrida y sigue con las demás, con un log sin contenido", async () => {
    const conError = await comunicarCon("cortada", "comunicación con error");
    const otra = await comunicarCon("caida", "comunicación que sigue");
    fallanAlConsultar.add(conError.archivo_clave);
    const avisos: unknown[][] = [];
    try {
      const resultado = await conciliar(undefined, { warn: (...a) => avisos.push(a) });
      expect(resultado.pendientes).toEqual([conError.id]);
      expect(resultado.fallidas).toEqual([otra.id]);
    } finally {
      fallanAlConsultar.clear();
    }
    expect((await intencion(conError.id))?.estado).toBe("pendiente");
    expect(await deLaConciliacion(conError.id)).toEqual([]);
    expect(avisos).toHaveLength(1);
    const texto = JSON.stringify(avisos);
    expect(texto).toContain(conError.id);
    expect(texto).not.toContain(Buffer.from(pdf("comunicación con error")).toString("base64"));
    expect(texto).not.toContain("comunicación con error");
    // La próxima corrida la concilia.
    expect((await conciliar()).huerfanas).toEqual([conError.id]);
  });

  it("REQ-BIE-006: dos corridas en paralelo no concilian dos veces la misma intención", async () => {
    const pendientes: { id: string; esperado: string }[] = [];
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const modo = n % 2 ? "caida" : "cortada";
      const { id } = await comunicarCon(modo, `par ${n}`);
      pendientes.push({ id, esperado: modo === "caida" ? "fallida" : "huerfana" });
    }
    const [a, b] = await Promise.all([conciliar(), conciliar()]);
    const todas = (r: typeof a) => [...r.asentadas, ...r.huerfanas, ...r.fallidas, ...r.pendientes];
    const ids = [...todas(a), ...todas(b)].sort();
    expect(ids).toEqual(pendientes.map((p) => p.id).sort());
    for (const p of pendientes) {
      expect((await intencion(p.id))?.estado).toBe(p.esperado);
      expect(await deLaConciliacion(p.id)).toHaveLength(1);
    }
  });

  it("REQ-BIE-006: la tarea programada exige un almacén con consultar y corre fuera de la hora en punto en la hora de Buenos Aires", async () => {
    const { consultar: _, ...sinConsultar } = delReal();
    expect(() => crearTareaDeConciliarPdfsDelActa({ almacen: sinConsultar })).toThrow(ConfiguracionInvalida);
    const tarea = crearTareaDeConciliarPdfsDelActa({
      almacen: almacenDeLaConciliacion(),
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + 2 * HORA)),
    });
    expect(tarea.nombre).toBe(CONCILIAR_PDFS_DEL_ACTA);
    expect(tarea.cron.split(" ")[0]).not.toBe("0");
    expect(tarea.zonaHoraria).toBe("America/Argentina/Buenos_Aires");
    const pendiente = await comunicarCon("caida", "por la tarea");
    await tarea.manejar({
      trabajoId: "t-1",
      db: crearDb<object>(entorno.base.pool),
      senal: new AbortController().signal,
    });
    expect((await intencion(pendiente.id))?.estado).toBe("fallida");
  });
});

describe("PDF del acta borrados, con otra huella o que llegaron tarde (T1-299)", () => {
  /** Lo que la corrida dejó en el log, por nivel. */
  type Registro = { nivel: "warn" | "error"; objeto: object; mensaje?: string };
  let registros: Registro[] = [];
  const log = {
    warn: (objeto: object, mensaje?: string) => registros.push({ nivel: "warn", objeto, mensaje }),
    error: (objeto: object, mensaje?: string) => registros.push({ nivel: "error", objeto, mensaje }),
  };
  const conciliarConLog = (ms = ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS + MINUTO) =>
    conciliarPdfsDelActa({
      db: entorno.db,
      almacen: almacenDeLaConciliacion(),
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + ms)),
      log,
    });
  const sha256 = (contenido: Uint8Array) => createHash("sha256").update(contenido).digest("hex");
  const directo = () => (real as NonNullable<typeof real>).directo;
  const alertasDe = (intencionId: string) =>
    registros.filter((r) => r.nivel === "error" && JSON.stringify(r.objeto).includes(intencionId));

  it("REQ-BIE-006: una marca de borrado encima de la versión deja la intención borrada-con-retencion, con el VersionId retenido, la huella recalculada de esa versión y una alerta sin el contenido", async () => {
    const cortada = await comunicarCon("cortada", "constancia que alguien tapó");
    const retenida = await delReal().consultar(cortada.archivo_clave);
    expect(retenida?.huella).toBe(cortada.huella);
    await marcarBorrado(directo(), cortada.archivo_clave);
    expect(await delReal().consultar(cortada.archivo_clave)).toBeNull();

    registros = [];
    const resultado = await conciliarConLog();
    expect(resultado.borradasConRetencion).toEqual([cortada.id]);
    expect(resultado.fallidas).not.toContain(cortada.id);
    expect(resultado.huerfanas).not.toContain(cortada.id);
    expect((await intencion(cortada.id))?.estado).toBe("borrada-con-retencion");
    expect(await deLaConciliacion(cortada.id)).toMatchObject([
      {
        accion: "marcar-pdf-borrado-con-retencion",
        despues: {
          estado: "borrada-con-retencion",
          intencion: { id: cortada.id, clave: cortada.archivo_clave, huella: cortada.huella },
          retenida: { version: retenida?.version, huella: cortada.huella },
        },
      },
    ]);
    const alertas = alertasDe(cortada.id);
    expect(alertas).toHaveLength(1);
    const texto = JSON.stringify(alertas);
    expect(texto).toContain(cortada.archivo_clave);
    expect(texto).toContain(retenida?.version);
    expect(texto).not.toContain("constancia que alguien tapó");
    expect(texto).not.toContain(Buffer.from(pdf("constancia que alguien tapó")).toString("base64"));

    // Es final: la corrida siguiente no la vuelve a tocar.
    registros = [];
    const siguiente = await conciliarConLog();
    expect(siguiente.borradasConRetencion ?? []).not.toContain(cortada.id);
    expect(await deLaConciliacion(cortada.id)).toHaveLength(1);
    expect(alertasDe(cortada.id)).toEqual([]);
  });

  it("REQ-BIE-006: un objeto con el metadato sha256 de la intención y otro contenido queda huella-distinta con la huella recalculada, aunque una fila lo nombre: nunca asentada", async () => {
    const asentada = await comunicarCon("real", "constancia original");
    const otro = pdf("constancia cambiada por escritura directa");
    // Una escritura directa en la clave, con el metadato que habría puesto `subir`, deja otra versión encima.
    await escribirDirecto(directo(), asentada.archivo_clave, otro, {
      tipo: "application/pdf",
      sha256: asentada.huella,
    });
    expect((await delReal().consultar(asentada.archivo_clave))?.huella).toBe(asentada.huella);
    // Como si la transacción se hubiera confirmado sin pasar la intención a asentada.
    await saltandoTriggers("update bienes.intenciones_de_pdf_del_acta set estado = 'pendiente' where id = $1", [
      asentada.id,
    ]);

    registros = [];
    const resultado = await conciliarConLog();
    expect(resultado.huellasDistintas).toEqual([asentada.id]);
    expect(resultado.asentadas).not.toContain(asentada.id);
    expect((await intencion(asentada.id))?.estado).toBe("huella-distinta");
    expect(await deLaConciliacion(asentada.id)).toMatchObject([
      {
        accion: "marcar-pdf-con-huella-distinta",
        despues: {
          estado: "huella-distinta",
          intencion: { huella: asentada.huella },
          encontrado: { huella: sha256(otro), huellaDelMetadato: asentada.huella },
        },
      },
    ]);
    const alertas = alertasDe(asentada.id);
    expect(alertas).toHaveLength(1);
    expect(JSON.stringify(alertas)).toContain(sha256(otro));
    expect(JSON.stringify(alertas)).not.toContain("constancia cambiada");
  });

  it("REQ-BIE-006: el contenido correcto con el metadato de otra huella, o sin metadato, se resuelve por el contenido", async () => {
    const conOtroMetadato = await comunicarCon("caida", "contenido correcto, metadato falso");
    await escribirDirecto(directo(), conOtroMetadato.archivo_clave, pdf("contenido correcto, metadato falso"), {
      tipo: "application/pdf",
      sha256: "f".repeat(64),
    });
    const sinMetadato = await comunicarCon("caida", "contenido correcto, sin metadato");
    await escribirDirecto(directo(), sinMetadato.archivo_clave, pdf("contenido correcto, sin metadato"), {
      tipo: "application/pdf",
    });

    registros = [];
    const resultado = await conciliarConLog();
    // Las dos se registran a la misma hora (reloj fijo): el orden entre ellas es el de sus ids.
    expect([...resultado.huerfanas].sort()).toEqual([conOtroMetadato.id, sinMetadato.id].sort());
    expect(resultado.huellasDistintas ?? []).toEqual([]);
    expect(await deLaConciliacion(conOtroMetadato.id)).toMatchObject([
      {
        accion: "marcar-pdf-huerfano",
        despues: {
          encontrado: { huella: conOtroMetadato.huella, huellaDelMetadato: "f".repeat(64) },
        },
      },
    ]);
    expect(await deLaConciliacion(sinMetadato.id)).toMatchObject([
      {
        accion: "marcar-pdf-huerfano",
        despues: { motivo: "archivo-sin-huella", encontrado: { huella: sinMetadato.huella, huellaDelMetadato: null } },
      },
    ]);
    expect(registros.filter((r) => r.nivel === "error")).toEqual([]);
  });

  it("REQ-BIE-006: una intención fallida cuyo archivo llega después se resuelve en la corrida siguiente", async () => {
    const tardia = await comunicarCon("caida", "subida que llegó tarde");
    expect((await conciliarConLog()).fallidas).toEqual([tardia.id]);
    expect((await intencion(tardia.id))?.estado).toBe("fallida");

    // El PUT terminó en el servidor después de que la carga se dio por caída.
    await delReal().subir({
      clave: tardia.archivo_clave,
      tipo: "application/pdf",
      contenido: pdf("subida que llegó tarde"),
    });
    const resultado = await conciliarConLog(ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS + 2 * HORA);
    expect(resultado.huerfanas).toEqual([tardia.id]);
    expect((await intencion(tardia.id))?.estado).toBe("huerfana");
    expect(await deLaConciliacion(tardia.id)).toMatchObject([
      { accion: "marcar-pdf-fallido" },
      { accion: "marcar-pdf-huerfano", despues: { estadoAnterior: "fallida", encontrado: { huella: tardia.huella } } },
    ]);
  });

  it("REQ-BIE-006: una fallida reexaminada que sigue ausente no se audita, no se reporta ni se cuenta de nuevo", async () => {
    const ausente = await comunicarCon("caida", "nunca llegó");
    registros = [];
    const primera = await conciliarConLog();
    expect(primera.fallidas).toEqual([ausente.id]);
    const auditadasDespuesDeLaPrimera = (await deLaConciliacion(ausente.id)).length;
    const registrosDespuesDeLaPrimera = registros.length;
    expect(auditadasDespuesDeLaPrimera).toBe(1);

    consultadas.length = 0;
    for (const ms of [2 * HORA, 3 * HORA]) {
      const otra = await conciliarConLog(ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS + ms);
      const todas = [
        ...otra.asentadas,
        ...otra.huerfanas,
        ...otra.fallidas,
        ...otra.pendientes,
        ...(otra.borradasConRetencion ?? []),
        ...(otra.huellasDistintas ?? []),
      ];
      expect(todas).not.toContain(ausente.id);
    }
    // La miró (no es final) y no dejó rastro.
    expect(consultadas).toContain(ausente.archivo_clave);
    expect(await deLaConciliacion(ausente.id)).toHaveLength(auditadasDespuesDeLaPrimera);
    expect(registros).toHaveLength(registrosDespuesDeLaPrimera);
    expect((await intencion(ausente.id))?.estado).toBe("fallida");
  });

  it("REQ-BIE-006: una fallida más vieja que el tope ya no se reexamina: queda final", async () => {
    expect(TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS).toBeGreaterThan(ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS);
    const vieja = await comunicarCon("caida", "fallida vieja");
    expect((await conciliarConLog()).fallidas).toEqual([vieja.id]);
    await delReal().subir({ clave: vieja.archivo_clave, tipo: "application/pdf", contenido: pdf("fallida vieja") });
    consultadas.length = 0;
    await conciliarConLog(TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS + HORA);
    expect(consultadas).not.toContain(vieja.archivo_clave);
    expect((await intencion(vieja.id))?.estado).toBe("fallida");
  });

  it("REQ-BIE-006: la tarea programada exige además versionesDe, para ver una marca de borrado", () => {
    const { versionesDe: _, ...sinVersiones } = delReal();
    expect(() => crearTareaDeConciliarPdfsDelActa({ almacen: sinVersiones })).toThrow(ConfiguracionInvalida);
  });

  it("REQ-BIE-006: la base acepta los estados nuevos como finales y deja reabrir solo una fallida hacia un estado con el archivo encontrado", async () => {
    const marcar = (id: string, estado: string) =>
      entorno.base.poolApp.query("update bienes.intenciones_de_pdf_del_acta set estado = $2 where id = $1", [
        id,
        estado,
      ]);
    const a = await comunicarCon("caida", "estados a");
    const b = await comunicarCon("caida", "estados b");
    const c = await comunicarCon("caida", "estados c");
    await marcar(a.id, "borrada-con-retencion");
    await marcar(b.id, "huella-distinta");
    await marcar(c.id, "fallida");
    await expect(marcar(a.id, "asentada")).rejects.toMatchObject({ code: "42501" });
    await expect(marcar(b.id, "huerfana")).rejects.toMatchObject({ code: "42501" });
    await expect(marcar(c.id, "pendiente")).rejects.toMatchObject({ code: "42501" });
    await marcar(c.id, "huella-distinta");
    expect((await intencion(c.id))?.estado).toBe("huella-distinta");
  });
});

describe("PDF del acta re-subidos, que no se leen en plazo o con más de 100 versiones (T1-354)", () => {
  type Registro = { nivel: "warn" | "error"; objeto: object; mensaje?: string };
  let registros: Registro[] = [];
  const log = {
    warn: (objeto: object, mensaje?: string) => registros.push({ nivel: "warn", objeto, mensaje }),
    error: (objeto: object, mensaje?: string) => registros.push({ nivel: "error", objeto, mensaje }),
  };
  const corrida = (
    opciones: { plazoDeLectura?: number; senal?: AbortSignal; ms?: number; tamanoMaximoDeArchivo?: number } = {},
  ) =>
    conciliarPdfsDelActa({
      db: entorno.db,
      almacen: almacenDeLaConciliacion(),
      reloj: relojFijo(
        new Date(new Date(INICIO).getTime() + (opciones.ms ?? ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS + MINUTO)),
      ),
      log,
      ...(opciones.plazoDeLectura ? { plazoDeLectura: opciones.plazoDeLectura } : {}),
      ...(opciones.senal ? { senal: opciones.senal } : {}),
      ...(opciones.tamanoMaximoDeArchivo ? { tamanoMaximoDeArchivo: opciones.tamanoMaximoDeArchivo } : {}),
    });
  const directo = () => (real as NonNullable<typeof real>).directo;
  const deNivel = (nivel: Registro["nivel"], intencionId: string) =>
    registros.filter((r) => r.nivel === nivel && JSON.stringify(r.objeto).includes(intencionId));
  const lecturasVencidas = async (id: string) =>
    Number(
      (
        await entorno.dbAdmin
          .selectFrom("bienes.intenciones_de_pdf_del_acta")
          .select("lecturas_vencidas")
          .where("id", "=", id)
          .executeTakeFirstOrThrow()
      ).lecturas_vencidas,
    );

  /** Un S3 de mentira para leer el contenido: `colgado` manda las cabeceras y nunca el cuerpo; `sin-fin` no termina. */
  let servidor: Server;
  let urlDelServidor: string;
  let bytesServidos = 0;
  beforeAll(async () => {
    servidor = createServer((pedido, respuesta) => {
      respuesta.writeHead(200, { "content-type": "application/pdf" });
      if (pedido.url === "/colgado") {
        respuesta.flushHeaders();
        return;
      }
      const trozo = Buffer.alloc(64 * 1024, 0x41);
      const escribir = () => {
        while (!respuesta.destroyed) {
          bytesServidos += trozo.length;
          if (!respuesta.write(trozo)) return void respuesta.once("drain", escribir);
        }
      };
      escribir();
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    urlDelServidor = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    servidor?.closeAllConnections();
    await new Promise((r) => servidor?.close(r));
  });

  it("REQ-BIE-006: una re-subida con los mismos bytes después de una marca de borrado queda borrada-con-retencion con una alerta, no huérfana", async () => {
    const tapada = await comunicarCon("cortada", "constancia borrada y vuelta a subir");
    const original = await delReal().consultar(tapada.archivo_clave);
    await marcarBorrado(directo(), tapada.archivo_clave);
    const nueva = await escribirDirecto(directo(), tapada.archivo_clave, pdf("constancia borrada y vuelta a subir"), {
      tipo: "application/pdf",
      sha256: tapada.huella,
    });
    expect(nueva).not.toBe(original?.version);

    registros = [];
    const resultado = await corrida();
    expect(resultado.borradasConRetencion).toEqual([tapada.id]);
    expect(resultado.huerfanas).not.toContain(tapada.id);
    expect((await intencion(tapada.id))?.estado).toBe("borrada-con-retencion");
    expect(await deLaConciliacion(tapada.id)).toMatchObject([
      {
        accion: "marcar-pdf-borrado-con-retencion",
        despues: {
          motivo: "re-subida-despues-de-un-borrado",
          encontrado: { version: nueva, huella: tapada.huella },
        },
      },
    ]);
    const historial = JSON.stringify((await deLaConciliacion(tapada.id))[0]?.despues);
    expect(historial).toContain(original?.version);
    const alertas = deNivel("error", tapada.id);
    expect(alertas).toHaveLength(1);
    expect(JSON.stringify(alertas)).not.toContain("constancia borrada y vuelta a subir");
  });

  it("REQ-BIE-006: el archivo está con la huella de la intención pero no es la versión que registró la fila que lo nombra: huella-distinta con alerta, nunca asentada", async () => {
    const asentada = await comunicarCon("real", "constancia con otra versión registrada");
    await saltandoTriggers("update bienes.intenciones_de_pdf_del_acta set estado = 'pendiente' where id = $1", [
      asentada.id,
    ]);
    await saltandoTriggers("update bienes.comunicaciones_de_la_huella set constancia_version = $2 where id = $1", [
      asentada.documento_id,
      "version-que-no-esta",
    ]);

    registros = [];
    const resultado = await corrida();
    expect(resultado.huellasDistintas).toEqual([asentada.id]);
    expect(resultado.asentadas).not.toContain(asentada.id);
    expect(await deLaConciliacion(asentada.id)).toMatchObject([
      {
        accion: "marcar-pdf-con-huella-distinta",
        despues: {
          motivo: "no-es-la-version-registrada",
          registrado: { documentoId: asentada.documento_id, version: "version-que-no-esta" },
        },
      },
    ]);
    expect(deNivel("error", asentada.id)).toHaveLength(1);
  });

  it("REQ-BIE-006: un objeto más grande que el tamaño máximo de archivo queda huella-distinta sin bajar su contenido", async () => {
    const intencionDeTamano = await comunicarCon("caida", "constancia del tamaño justo");
    // Con el metadato de la huella de la intención y más bytes que el tope (acá, 4 KiB): `consultar` da el tamaño y basta.
    await escribirDirecto(
      directo(),
      intencionDeTamano.archivo_clave,
      pdf(`constancia del tamaño justo${" relleno".repeat(1000)}`),
      { tipo: "application/pdf", sha256: intencionDeTamano.huella },
    );
    leidas.length = 0;
    registros = [];
    const resultado = await corrida({ tamanoMaximoDeArchivo: 4096 });
    expect(resultado.huellasDistintas).toEqual([intencionDeTamano.id]);
    expect(leidas).not.toContain(intencionDeTamano.archivo_clave);
    expect(await deLaConciliacion(intencionDeTamano.id)).toMatchObject([
      {
        accion: "marcar-pdf-con-huella-distinta",
        despues: { motivo: "tamano-distinto", tamanoDeLaIntencion: Number(intencionDeTamano.tamano) },
      },
    ]);
    expect(deNivel("error", intencionDeTamano.id)).toHaveLength(1);
  });

  it("REQ-BIE-006: un contenido más largo que el de la intención se deja de leer al pasar su tamaño: huella-distinta, sin esperar el plazo", async () => {
    const sinFin = await comunicarCon("caida", "constancia sin fin");
    // Sin metadato, `consultar` no da el tamaño: se lee, y el contenido no termina nunca.
    await escribirDirecto(directo(), sinFin.archivo_clave, pdf("constancia sin fin"), { tipo: "application/pdf" });
    lecturasDesviadas.set(sinFin.archivo_clave, `${urlDelServidor}/sin-fin`);
    bytesServidos = 0;
    registros = [];
    try {
      const resultado = await corrida({ plazoDeLectura: 30_000 });
      expect(resultado.huellasDistintas).toEqual([sinFin.id]);
    } finally {
      lecturasDesviadas.delete(sinFin.archivo_clave);
    }
    expect(bytesServidos).toBeLessThan(16 * 1024 * 1024);
    expect(await deLaConciliacion(sinFin.id)).toMatchObject([
      { accion: "marcar-pdf-con-huella-distinta", despues: { motivo: "tamano-distinto" } },
    ]);
    expect(deNivel("error", sinFin.id)).toHaveLength(1);
  });

  it("REQ-BIE-006: la lectura que vence en varias corridas seguidas da una alerta; la que corta el apagado del worker no cuenta", async () => {
    expect(LECTURAS_VENCIDAS_PARA_ALERTAR).toBeGreaterThan(1);
    const lenta = await comunicarCon("cortada", "constancia que no se lee");
    lecturasDesviadas.set(lenta.archivo_clave, `${urlDelServidor}/colgado`);
    try {
      for (let n = 1; n <= LECTURAS_VENCIDAS_PARA_ALERTAR; n += 1) {
        registros = [];
        const resultado = await corrida({ plazoDeLectura: 200 });
        expect(resultado.pendientes).toEqual([lenta.id]);
        expect(await lecturasVencidas(lenta.id)).toBe(n);
        const alerta = n >= LECTURAS_VENCIDAS_PARA_ALERTAR;
        expect(deNivel("error", lenta.id)).toHaveLength(alerta ? 1 : 0);
        expect(deNivel("warn", lenta.id)).toHaveLength(alerta ? 0 : 1);
      }
      expect(JSON.stringify(deNivel("error", lenta.id))).toContain(
        `"lecturasVencidas":${LECTURAS_VENCIDAS_PARA_ALERTAR}`,
      );
      // El worker se apaga en medio de la lectura: no es un plazo vencido.
      registros = [];
      const corte = cortarAlEmpezarALeer(`${urlDelServidor}/colgado`);
      try {
        await corrida({ plazoDeLectura: 30_000, senal: corte.senal });
      } finally {
        corte.restaurar();
      }
      expect(corte.senal.aborted).toBe(true);
      expect(await lecturasVencidas(lenta.id)).toBe(LECTURAS_VENCIDAS_PARA_ALERTAR);
      expect(deNivel("error", lenta.id)).toEqual([]);
      expect((await intencion(lenta.id))?.estado).toBe("pendiente");
    } finally {
      lecturasDesviadas.delete(lenta.archivo_clave);
    }
    // Cuando se puede leer, se resuelve.
    expect((await corrida()).huerfanas).toEqual([lenta.id]);
  });

  it("REQ-BIE-006: uno sin metadato y más largo que el registrado que no se termina de bajar queda huella-distinta con su alerta en la primera corrida; si el worker se apaga mientras lo lee, no (T1-565)", async () => {
    const larga = await comunicarCon("caida", "constancia lenta y más larga");
    const otro = new Uint8Array(Number(larga.tamano) + 50).fill(0x20);
    await escribirDirecto(directo(), larga.archivo_clave, otro, { tipo: "application/pdf" });
    const sinTerminar = await servirSinTerminar();
    lecturasDesviadas.set(larga.archivo_clave, sinTerminar.url(otro.length));
    try {
      registros = [];
      const corte = cortarAlEmpezarALeer(sinTerminar.url(otro.length));
      try {
        await corrida({ plazoDeLectura: 30_000, senal: corte.senal });
      } finally {
        corte.restaurar();
      }
      expect(corte.senal.aborted).toBe(true);
      expect((await intencion(larga.id))?.estado).toBe("pendiente");
      expect(deNivel("warn", larga.id)).toHaveLength(1);
      expect(deNivel("error", larga.id)).toEqual([]);

      registros = [];
      expect((await corrida({ plazoDeLectura: 200 })).huellasDistintas).toEqual([larga.id]);
      expect(await lecturasVencidas(larga.id)).toBe(0);
      expect(deNivel("error", larga.id)).toHaveLength(1);
      expect((await deLaConciliacion(larga.id)).map((r) => r.despues)).toMatchObject([
        {
          motivo: "tamano-distinto",
          encontrado: { tamano: otro.length, huella: null, lecturaIncompleta: "plazo-vencido" },
        },
      ]);
    } finally {
      lecturasDesviadas.delete(larga.archivo_clave);
      await sinTerminar.cerrar();
    }
  });

  it("REQ-BIE-006: una clave con más de 100 versiones y marcas de borrado da una alerta, no solo un aviso, y la intención sigue pendiente", async () => {
    const repetida = await comunicarCon("caida", "constancia escrita mil veces");
    for (let n = 0; n < 100; n += 1) {
      await escribirDirecto(directo(), repetida.archivo_clave, pdf(`versión ${n}`), { tipo: "application/pdf" });
    }
    await marcarBorrado(directo(), repetida.archivo_clave);

    registros = [];
    const resultado = await corrida();
    expect(resultado.pendientes).toEqual([repetida.id]);
    expect((await intencion(repetida.id))?.estado).toBe("pendiente");
    const alertas = deNivel("error", repetida.id);
    expect(alertas).toHaveLength(1);
    expect(alertas[0]?.objeto).toMatchObject({ motivo: "demasiadas-versiones", clave: repetida.archivo_clave });
    expect(deNivel("warn", repetida.id)).toEqual([]);
  });

  it("REQ-BIE-006: la base deja sumar de a una lectura vencida sin cambiar de estado, y nada más", async () => {
    const actualizar = (sentencia: string, id: string) =>
      entorno.base.poolApp.query(`update bienes.intenciones_de_pdf_del_acta set ${sentencia} where id = $1`, [id]);
    const una = await comunicarCon("caida", "contador de lecturas");
    await actualizar("lecturas_vencidas = lecturas_vencidas + 1", una.id);
    expect(await lecturasVencidas(una.id)).toBe(1);
    await expect(actualizar("lecturas_vencidas = lecturas_vencidas + 2", una.id)).rejects.toMatchObject({
      code: "42501",
    });
    await expect(actualizar("lecturas_vencidas = 0", una.id)).rejects.toMatchObject({ code: "42501" });
    await expect(
      actualizar("estado = 'huerfana', lecturas_vencidas = lecturas_vencidas + 1", una.id),
    ).rejects.toMatchObject({ code: "42501" });
    await actualizar("estado = 'fallida'", una.id);
    expect(await lecturasVencidas(una.id)).toBe(1);
  });
});

describe("el tope de tamaño configurado es menor que un PDF que ya se había aceptado (T1-533)", () => {
  const alertas: unknown[] = [];
  const log = { warn: () => {}, error: (objeto: object) => void alertas.push(objeto) };
  const alertasDe = (id: string) => alertas.filter((a) => JSON.stringify(a).includes(id));
  const conTope = (tamanoMaximoDeArchivo: number) =>
    conciliarPdfsDelActa({
      db: entorno.db,
      almacen: almacenDeLaConciliacion(),
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS + MINUTO)),
      log,
      tamanoMaximoDeArchivo,
    });
  const directo = () => (real as NonNullable<typeof real>).directo;

  it("REQ-BIE-006: se baja el tope con cargas cortadas pendientes: los PDF legítimos quedan huérfano y asentado por su huella, sin alerta", async () => {
    const cortada = await comunicarCon("cortada", "aceptada con el tope anterior");
    // La transacción de la comunicación se confirmó y la marca de su intención no.
    const nombrada = await comunicarCon("real", "aceptada con el tope anterior y nombrada");
    await saltandoTriggers("update bienes.intenciones_de_pdf_del_acta set estado = 'pendiente' where id = $1", [
      nombrada.id,
    ]);
    const tope = Number(cortada.tamano) - 1;
    entorno.dependencias.tamanoMaximoDeArchivo = tope;
    try {
      // La API ya no acepta uno de ese tamaño.
      await expect(
        registrarComunicacionDeLaHuella(
          entorno.dependencias,
          USUARIOS.concesionario,
          inventarioId,
          pedidoDeComunicacion("aceptada con el tope anterior"),
        ),
      ).rejects.toMatchObject({ codigo: "archivo-demasiado-grande", estado: 413 });
      const resultado = await conTope(tope);
      expect(resultado.huellasDistintas ?? []).toEqual([]);
      expect(resultado.huerfanas).toContain(cortada.id);
      expect(resultado.asentadas).toContain(nombrada.id);
    } finally {
      delete entorno.dependencias.tamanoMaximoDeArchivo;
    }
    expect((await intencion(cortada.id))?.estado).toBe("huerfana");
    expect((await intencion(nombrada.id))?.estado).toBe("asentada");
    expect(await deLaConciliacion(cortada.id)).toMatchObject([
      { accion: "marcar-pdf-huerfano", despues: { encontrado: { huella: cortada.huella } } },
    ]);
    expect([...alertasDe(cortada.id), ...alertasDe(nombrada.id)]).toEqual([]);
  });

  it("REQ-BIE-006: el worker tiene un tope menor que la API: su tarea no marca como distinto un PDF que la API aceptó", async () => {
    const cortada = await comunicarCon("cortada", "aceptada por la API con un tope mayor");
    const tarea = crearTareaDeConciliarPdfsDelActa({
      almacen: almacenDeLaConciliacion(),
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + 2 * HORA)),
      tamanoMaximoDeArchivo: Number(cortada.tamano) - 1,
    });
    // Como crm_worker, la credencial con que el worker corre la tarea (T1-304).
    const poolDelWorker = crearPool({ url: entorno.base.urlWorker, max: 2 });
    try {
      await tarea.manejar({
        trabajoId: "t-533",
        db: crearDb<object>(poolDelWorker),
        senal: new AbortController().signal,
        log,
      });
    } finally {
      await poolDelWorker.end();
    }
    expect((await intencion(cortada.id))?.estado).toBe("huerfana");
    expect(alertasDe(cortada.id)).toEqual([]);
  });

  it("REQ-BIE-006: con el tamaño registrado pero otro contenido, queda huella-distinta por su huella recalculada", async () => {
    const pendiente = await comunicarCon("caida", "contenido registrado");
    const otro = pdf("contenido cambiado!!".slice(0, "contenido registrado".length));
    expect(otro.length).toBe(Number(pendiente.tamano));
    await escribirDirecto(directo(), pendiente.archivo_clave, otro, {
      tipo: "application/pdf",
      sha256: pendiente.huella,
    });
    expect((await conTope(otro.length - 1)).huellasDistintas).toEqual([pendiente.id]);
    const huella = createHash("sha256").update(otro).digest("hex");
    expect(await deLaConciliacion(pendiente.id)).toMatchObject([
      { accion: "marcar-pdf-con-huella-distinta", despues: { encontrado: { huella } } },
    ]);
    expect(alertasDe(pendiente.id)).toHaveLength(1);
  });

  it("REQ-BIE-006: un byte más que el configurado y que el registrado sigue siendo huella-distinta con su alerta, sin bajarlo", async () => {
    // El tope que manda es el mayor: primero el registrado y después el configurado.
    for (const [texto, diferencia] of [
      ["manda el registrado", -1],
      ["manda el configurado", 10],
    ] as const) {
      const pendiente = await comunicarCon("caida", texto);
      const tope = Number(pendiente.tamano) + diferencia;
      const mayor = Math.max(tope, Number(pendiente.tamano));
      const grande = new Uint8Array(mayor + 1).fill(0x20);
      grande.set(pdf(texto));
      await escribirDirecto(directo(), pendiente.archivo_clave, grande, {
        tipo: "application/pdf",
        sha256: pendiente.huella,
      });
      leidas.length = 0;
      expect((await conTope(tope)).huellasDistintas).toEqual([pendiente.id]);
      expect(leidas).not.toContain(pendiente.archivo_clave);
      expect(await deLaConciliacion(pendiente.id)).toMatchObject([
        {
          accion: "marcar-pdf-con-huella-distinta",
          despues: { motivo: "tamano-distinto", encontrado: { tamano: mayor + 1 } },
        },
      ]);
      expect(alertasDe(pendiente.id)).toHaveLength(1);
    }
  });

  // Contrato 5.4.2: de otro archivo se guarda la huella si cabe en el tope que recibe la tarea; si no, no se baja. Hacen
  // falta un tope menor y uno mayor que el de omisión (50 MiB): si la tarea dejara de pasarlo, en el menor se bajaría el
  // que lo pasa y en el mayor no se bajaría el que cabe.
  it.each([
    ["menor", 1024 * 1024],
    ["mayor", 51 * 1024 * 1024],
  ])(
    "REQ-BIE-006: con un tope %s que el de omisión, la tarea lee otro archivo del tamaño del tope y no baja uno de un byte más",
    async (cual, tope) => {
      const enElTope = await comunicarCon("caida", `registrada chica, tope ${cual}, otro archivo en el tope`);
      const pasada = await comunicarCon("caida", `registrada chica, tope ${cual}, otro archivo que lo pasa`);
      const otro = new Uint8Array(tope).fill(0x20);
      for (const [pendiente, contenido] of [
        [enElTope, otro],
        [pasada, new Uint8Array(tope + 1).fill(0x20)],
      ] as const) {
        await escribirDirecto(directo(), pendiente.archivo_clave, contenido, {
          tipo: "application/pdf",
          sha256: pendiente.huella,
        });
      }
      leidas.length = 0;
      await crearTareaDeConciliarPdfsDelActa({
        almacen: almacenDeLaConciliacion(),
        reloj: relojFijo(new Date(new Date(INICIO).getTime() + 2 * HORA)),
        tamanoMaximoDeArchivo: tope,
      }).manejar({ trabajoId: "t-533", db: entorno.db as never, senal: new AbortController().signal, log });

      expect((await intencion(enElTope.id))?.estado).toBe("huella-distinta");
      expect(leidas).toContain(enElTope.archivo_clave);
      const [leida, ...masDeLaLeida] = await deLaConciliacion(enElTope.id);
      expect(masDeLaLeida).toEqual([]);
      const huella = createHash("sha256").update(otro).digest("hex");
      expect(leida).toMatchObject({
        accion: "marcar-pdf-con-huella-distinta",
        despues: { encontrado: { huella } },
      });
      expect(leida?.despues).not.toHaveProperty("motivo", "tamano-distinto");
      expect(alertasDe(enElTope.id)).toHaveLength(1);

      expect((await intencion(pasada.id))?.estado).toBe("huella-distinta");
      expect(leidas).not.toContain(pasada.archivo_clave);
      expect(await deLaConciliacion(pasada.id)).toMatchObject([
        {
          accion: "marcar-pdf-con-huella-distinta",
          despues: { motivo: "tamano-distinto", encontrado: { tamano: tope + 1 } },
        },
      ]);
      expect(alertasDe(pasada.id)).toHaveLength(1);
    },
  );

  it("REQ-BIE-006: la lectura de uno del tamaño registrado tiene límite: si el contenido no termina, se corta al pasarlo", async () => {
    const pendiente = await comunicarCon("cortada", "del tamaño registrado y sin fin");
    let servidos = 0;
    const servidor = createServer((_, respuesta) => {
      respuesta.writeHead(200, { "content-type": "application/pdf" });
      const trozo = Buffer.alloc(64 * 1024, 0x41);
      const escribir = () => {
        while (!respuesta.destroyed) {
          servidos += trozo.length;
          if (!respuesta.write(trozo)) return void respuesta.once("drain", escribir);
        }
      };
      escribir();
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    lecturasDesviadas.set(
      pendiente.archivo_clave,
      `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/sin-fin`,
    );
    leidas.length = 0;
    try {
      expect((await conTope(Number(pendiente.tamano) - 1)).huellasDistintas).toEqual([pendiente.id]);
    } finally {
      lecturasDesviadas.delete(pendiente.archivo_clave);
      servidor.closeAllConnections();
      await new Promise((r) => servidor.close(r));
    }
    expect(leidas).toContain(pendiente.archivo_clave);
    expect(servidos).toBeLessThan(16 * 1024 * 1024);
    expect(alertasDe(pendiente.id)).toHaveLength(1);
  });
});
