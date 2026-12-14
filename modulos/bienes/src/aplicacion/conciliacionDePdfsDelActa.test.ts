// Intenciones de los PDF del acta del inventario inicial y de sus comunicaciones, y su conciliación con el almacén
// (T1-217; REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0002 y 0017) contra PostgreSQL y MinIO reales (ADR 0006). El PDF se
// sube antes de la transacción que inserta el acta o la comunicación: si esa transacción falla, el archivo queda en el
// almacén COMPLIANCE sin nada que lo nombre. La intención registrada antes de subir lo deja a la vista y la conciliación
// lo marca `huerfana` (o `fallida`, si no llegó), sin borrarlo.
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { crearDb, sql } from "@crm/db";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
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

const almacenDeLaApi: Almacen = {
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
};

/** Las claves que consultó la conciliación y las que tienen que fallar (como un S3 con credenciales vencidas). */
const consultadas: string[] = [];
const fallanAlConsultar = new Set<string>();

const almacenDeLaConciliacion = (): AlmacenS3 => ({
  ...delReal(),
  async consultar(clave) {
    consultadas.push(clave);
    if (fallanAlConsultar.has(clave)) throw new Error("Las credenciales del S3 vencieron");
    return delReal().consultar(clave);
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
  { parte: "concesionario", representante: "Juan Gómez, DNI 20111222", cargo: "Apoderado", fecha: "2027-03-10" },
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
  const inventario = await crear("/bienes/inventarios-iniciales", {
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
    expect(consultadas).toEqual([]);
    expect((await intencion(cortada.id))?.estado).toBe("pendiente");
    // Pasada la antigüedad, la constancia que llegó y nadie nombra queda huérfana.
    const tarde = await conciliar();
    expect(tarde.huerfanas).toEqual([cortada.id]);
    expect(consultadas).toEqual([cortada.archivo_clave]);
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
