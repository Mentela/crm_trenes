// Lo que contesta el almacén no llega al log, a la base ni a una respuesta (T1-557; REQ-PLA-003; Ley 25.326, arts. 4 y
// 9): un permiso negado nombra al usuario del almacén, y si la firma no coincide S3 devuelve la clave de acceso y lo que
// se firmó. Cada camino del módulo por el que pasa un error del almacén, por ruta o por la tarea del worker, contra
// PostgreSQL (atendido con crm_app) y MinIO reales (ADR 0006). Se busca en todo lo escrito al log y en toda la base.
import { inspect } from "node:util";
import { type AlmacenS3, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { crearTareaDeConciliarFotos, crearTareaDeConciliarPdfsDelActa } from "../worker.ts";

const HORA = 60 * 60 * 1000;
const PEDIDO = "4442587FB7D0A2F9";
const PERSONA = "juana.perez";
const ACCESO = "AKIAIOSFODNN7EXAMPLE";
const FIRMADO = "AWS4-HMAC-SHA256-lo-que-se-firmo";
const AJENA = "clave/que/contesto/el/almacen.pdf";
const EXTENDIDO = "Uuag1LuByRx9e6j5Onimru9pO4ZVKnJ2Qz7";
const PROHIBIDO = [PERSONA, ACCESO, FIRMADO, AJENA, EXTENDIDO];

/** El de una firma que no coincide: el cliente S3 copia en el error todos los campos de la respuesta. */
const deS3 = (cambios: object = {}) =>
  Object.assign(new Error(`User: arn:aws:iam::123456789012:user/${PERSONA} is not authorized on ${AJENA}`), {
    name: "SignatureDoesNotMatch",
    $fault: "client",
    $metadata: { httpStatusCode: 403, requestId: PEDIDO, extendedRequestId: EXTENDIDO, cfId: ACCESO },
    Code: "SignatureDoesNotMatch",
    AWSAccessKeyId: ACCESO,
    Key: AJENA,
    StringToSign: FIRMADO,
    StringToSignBytes: Buffer.from(FIRMADO),
    ...cambios,
  });
const DE_S3 = { codigo: "SignatureDoesNotMatch", estado: 403, pedido: PEDIDO };
type Resumen = { codigo: string | null; estado: number | null; pedido: string | null };
const VARIANTES: [string, () => Error, Resumen][] = [
  ["solo", deS3, DE_S3],
  ["como causa de otro", () => new Error(`falló ${AJENA}`, { cause: deS3() }), DE_S3],
  ["en un AggregateError", () => new AggregateError([new Error(PERSONA), deS3()], ACCESO), DE_S3],
  [
    "con un código, un estado y un pedido que no lo son",
    () =>
      deS3({
        name: `PUT /${AJENA}`,
        code: ACCESO,
        codigo: PERSONA,
        $metadata: { httpStatusCode: ACCESO, requestId: ACCESO },
      }),
    { codigo: null, estado: null, pedido: null },
  ],
  [
    "de una respuesta que no es HTTP",
    () =>
      Object.assign(new TypeError(`fetch failed ${AJENA}`), {
        cause: Object.assign(new Error(FIRMADO), {
          code: "HPE_INVALID_CONSTANT",
          data: PERSONA,
          rawPacket: Buffer.from(ACCESO),
        }),
      }),
    { codigo: "HPE_INVALID_CONSTANT", estado: null, pedido: null },
  ],
];

type Operacion = "consultar" | "leer" | "versionesDe" | "urlFirmada" | "subir";
type Pieza = { id: string; clave: string };

let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let entorno: Entorno;
/** El error que da el almacén al hacer esa operación sobre esa clave (`null`: sobre cualquiera). */
let falla: { operacion: Operacion; clave: string | null; error: Error } | null = null;
/** Las claves que el almacén contesta que no tiene. */
const ausentes = new Set<string>();
let subida: "real" | "cortada" = "real";
/** Todo lo escrito al log, como objeto: el de las rutas (pino) y el de las tareas. */
let avisos: Record<string, unknown>[] = [];
/** Lo mismo como texto, y los errores que llegan a la app o a pg-boss con todo lo que cuelga de ellos. */
let escrito: string[] = [];

const todo = (valor: unknown) =>
  `${JSON.stringify(valor)}\n${inspect(valor, { showHidden: true, depth: Number.POSITIVE_INFINITY, maxStringLength: null, maxArrayLength: null })}`;
const anotar = (objeto: object, mensaje?: string) => {
  avisos.push({ ...objeto, mensaje });
  escrito.push(todo(objeto), String(mensaje));
};
const LOG = { warn: anotar, error: anotar };
const elReal = () => (real as NonNullable<typeof real>).almacen;

const fallando = (operacion: Operacion, clave: string) => {
  if (falla?.operacion === operacion && (falla.clave === null || falla.clave === clave)) throw falla.error;
};
const almacen = (): AlmacenS3 => ({
  ...elReal(),
  async consultar(clave) {
    fallando("consultar", clave);
    return ausentes.has(clave) ? null : elReal().consultar(clave);
  },
  async leer(referencia) {
    fallando("leer", referencia.clave);
    return elReal().leer(referencia);
  },
  async versionesDe(clave, opciones) {
    fallando("versionesDe", clave);
    return elReal().versionesDe(clave, opciones);
  },
  async urlFirmada(referencia) {
    fallando("urlFirmada", referencia.clave);
    return elReal().urlFirmada(referencia);
  },
  async subir(entrada) {
    fallando("subir", entrada.clave);
    const guardado = await elReal().subir(entrada);
    if (subida === "cortada") throw new Error("Se cortó la conexión");
    return guardado;
  },
});

async function pedir(url: string, cuerpo?: object, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
  escrito.push(respuesta.body, JSON.stringify(respuesta.headers));
  return respuesta;
}
async function crear(url: string, cuerpo: object, usuario?: Usuario, esperado = 201) {
  const respuesta = await pedir(url, cuerpo, usuario);
  expect(respuesta.statusCode, respuesta.body).toBe(esperado);
  return respuesta.json<{ id: string }>();
}

let numero = 0;
const foto = () => ({
  tipo: "image/jpeg",
  contenido: Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${++numero}`)]).toString("base64"),
  nombre: "foto.jpg",
  autor: "Inspección",
  capturadaEn: "2027-03-09T10:30:00-03:00",
});
const pdf = () => ({
  tipo: "application/pdf",
  contenido: Buffer.from(`%PDF-1.7\ndocumento ${++numero}\n%%EOF\n`).toString("base64"),
});

const bienEn = (linea: string, ramal: string) =>
  crear("/bienes/inventario", {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: "Estación de prueba",
    ramal,
    km: 10,
    estado: "bueno",
  });

let observacionId: string;
let inventarioId: string;
let reclamoId: string;
/** En orden: una guardada, una pendiente que llegó al almacén y otra guardada, la más reciente. */
let fotos: { anterior: Pieza; pendiente: Pieza; ultima: Pieza };
let pdfs: { asentado: Pieza; pendiente: Pieza };
let constatacion: Pieza;

async function cargarFoto(modo: typeof subida): Promise<Pieza> {
  entorno.reloj.avanzar(60_000);
  subida = modo;
  await crear(
    `/bienes/observaciones/${observacionId}/fotos`,
    { fotos: [foto()] },
    undefined,
    modo === "real" ? 200 : 502,
  );
  subida = "real";
  const { rows } = await entorno.base.pool.query<Pieza>(
    "select id, archivo_clave as clave from bienes.fotos_de_observacion order by intentada_en desc limit 1",
  );
  return rows[0] as Pieza;
}
const comunicacion = () => ({
  medio: "carta_documento",
  destinatarios: ["cnrt"],
  fechaDeEnvio: "2027-03-10",
  constanciaDeEnvio: pdf(),
});
async function ultimoPdf(): Promise<Pieza> {
  const { rows } = await entorno.base.pool.query<Pieza>(
    "select id, archivo_clave as clave from bienes.intenciones_de_pdf_del_acta order by registrada_en desc limit 1",
  );
  return rows[0] as Pieza;
}

async function prepararLasFotos() {
  const bien = await bienEn("belgrano", "c3");
  const observacion = { bienId: bien.id, texto: "El andén", datoDelAnexo: { campo: "estado", valor: "Bueno" } };
  observacionId = (await crear("/bienes/observaciones", observacion)).id;
  fotos = {
    anterior: await cargarFoto("real"),
    pendiente: await cargarFoto("cortada"),
    ultima: await cargarFoto("real"),
  };
}

async function prepararLosPdf() {
  const bien = await bienEn("urquiza", "u1");
  await crear("/bienes/relevamientos", {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Bueno",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Inspección (CNRT)",
  });
  await crear("/bienes/informes-conjuntos", { linea: "urquiza", motivo: "Cierre (contrato 6.1)" }, USUARIOS.reservado);
  inventarioId = (
    await congelarPorHttp(entorno, {
      linea: "urquiza",
      fechaDelActa: "2027-03-10",
      referenciaDelActa: "Acta de TdP N.º 1",
    })
  ).id;
  const constancias = ["concesionario", "concedente", "bcyl"].map((parte) => ({
    parte,
    representante: "Representante",
    cargo: "Apoderado",
    fecha: "2027-03-10",
  }));
  await crear(`/bienes/inventarios-iniciales/${inventarioId}/acta`, { archivo: pdf(), constancias });
  const asentado = await ultimoPdf();
  entorno.reloj.avanzar(60_000);
  subida = "cortada";
  await crear(`/bienes/inventarios-iniciales/${inventarioId}/comunicaciones`, comunicacion(), undefined, 502);
  subida = "real";
  pdfs = { asentado, pendiente: await ultimoPdf() };

  const reclamo = {
    bienId: bien.id,
    fecha: "2027-03-10",
    referencia: "Nota 12/2027",
    descripcion: "Andén en mal estado",
    estadoConstatado: "regular",
  };
  reclamoId = (await crear("/bienes/reclamos", reclamo)).id;
  await crear(`/bienes/reclamos/${reclamoId}/constatacion`, {
    estadoConstatado: "regular",
    constatadaPor: { nombre: "Inspección", cargo: "CNRT" },
    fechaDeConstatacion: "2027-03-10",
    archivo: pdf(),
  });
  const { rows } = await entorno.base.pool.query<Pieza>(
    "select id, archivo_clave as clave from bienes.constataciones_de_reclamo",
  );
  constatacion = rows[0] as Pieza;
}

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", {
    almacen: almacen(),
    logger: {
      level: "warn",
      stream: {
        write(linea: string) {
          escrito.push(linea);
          avisos.push(JSON.parse(linea));
        },
      },
    },
    // Como `apps/api`, y también los de dominio: si otro log los escribe, tampoco llevan la causa.
    alFallar(error, log) {
      escrito.push(todo(error));
      log.error({ err: error }, "error no controlado");
    },
  });
  await prepararLasFotos();
  await prepararLosPdf();
  entorno.reloj.avanzar(2 * HORA);
});
afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});
beforeEach(() => {
  falla = null;
  ausentes.clear();
  avisos = [];
  escrito = [];
});

/** Las tablas de toda la base que tienen `valor` en alguna fila. */
async function tablasCon(valor: string): Promise<string[]> {
  const { pool } = entorno.base;
  const { rows } = await pool.query<{ tabla: string }>(
    `select format('%I.%I', schemaname, tablename) as tabla from pg_tables
      where schemaname not in ('pg_catalog', 'information_schema') order by 1`,
  );
  const con: string[] = [];
  for (const { tabla } of rows) {
    const consulta = `select 1 from ${tabla} t where position($1 in to_jsonb(t)::text) > 0 limit 1`;
    if ((await pool.query(consulta, [valor])).rowCount) con.push(tabla);
  }
  return con;
}
async function sinRastros() {
  for (const parte of PROHIBIDO) {
    expect(escrito.filter((texto) => texto.includes(parte))).toEqual([]);
    expect({ parte, tablas: await tablasCon(parte) }).toEqual({ parte, tablas: [] });
  }
}

/** La tarea del worker, con lo que lanza: pg-boss y el log del worker reciben ese error. */
async function correr(tarea: ReturnType<typeof crearTareaDeConciliarFotos>) {
  await tarea
    .manejar({ trabajoId: "t1", db: entorno.db as never, senal: new AbortController().signal, log: LOG })
    .catch((error: unknown) => void escrito.push(todo(error)));
}
const conciliarFotos = (con: AlmacenS3 = almacen()) =>
  correr(crearTareaDeConciliarFotos({ almacen: con, reloj: entorno.reloj }));
const conciliarPdfs = (con: AlmacenS3 = almacen()) =>
  correr(crearTareaDeConciliarPdfsDelActa({ almacen: con, reloj: entorno.reloj }));
const cerrarFoto = () =>
  crear("/bienes/cierres-de-fotos", { motivo: "Se perdió", fotos: [fotos.pendiente.id] }, undefined, 503);
const cerrarPdf = () =>
  crear("/bienes/cierres-de-pdf", { motivo: "Se perdió", intencionId: pdfs.pendiente.id }, undefined, 503);

async function estados() {
  const { rows } = await entorno.base.pool.query<{ id: string; estado: string }>(
    `select id, estado from bienes.fotos_de_observacion union all
     select id, estado from bienes.intenciones_de_pdf_del_acta`,
  );
  return [fotos.pendiente, pdfs.pendiente].map(({ id }) => rows.find((r) => r.id === id)?.estado);
}

type Camino = {
  operacion: Operacion;
  pieza: () => Pieza;
  correr: () => Promise<unknown> /** Las que el almacén contesta que no tiene. */;
  perdidas?: () => Pieza[];
};
const LUGARES: [string, Camino][] = [
  [
    "la conciliación de fotos, con la guardada más reciente",
    { operacion: "consultar", pieza: () => fotos.ultima, correr: conciliarFotos },
  ],
  [
    "la conciliación de fotos, con la guardada más cercana",
    {
      operacion: "consultar",
      pieza: () => fotos.anterior,
      correr: conciliarFotos,
      // Si estuviera, se asentaría: con el control fallido solo no se marca.
      perdidas: () => [fotos.pendiente],
    },
  ],
  [
    "la conciliación de fotos, al consultar la pendiente",
    { operacion: "consultar", pieza: () => fotos.pendiente, correr: conciliarFotos },
  ],
  [
    "la conciliación de fotos, al leer la pendiente",
    { operacion: "leer", pieza: () => fotos.pendiente, correr: conciliarFotos },
  ],
  [
    "la conciliación de PDF, con el asentado",
    { operacion: "consultar", pieza: () => pdfs.asentado, correr: conciliarPdfs },
  ],
  [
    "la conciliación de PDF, al consultar el pendiente",
    { operacion: "consultar", pieza: () => pdfs.pendiente, correr: conciliarPdfs },
  ],
  [
    "la conciliación de PDF, al leer el pendiente",
    { operacion: "urlFirmada", pieza: () => pdfs.pendiente, correr: conciliarPdfs },
  ],
  [
    "la conciliación de PDF, al mirar el historial",
    { operacion: "versionesDe", pieza: () => pdfs.pendiente, correr: conciliarPdfs },
  ],
  [
    "el cierre manual de fotos, al consultar la pedida",
    { operacion: "consultar", pieza: () => fotos.pendiente, correr: cerrarFoto, perdidas: () => [fotos.anterior] },
  ],
  [
    "el cierre manual de fotos, al leer la pedida (T1-536)",
    { operacion: "urlFirmada", pieza: () => fotos.pendiente, correr: cerrarFoto, perdidas: () => [fotos.anterior] },
  ],
  [
    "el cierre manual de fotos, con la guardada más reciente",
    { operacion: "consultar", pieza: () => fotos.ultima, correr: cerrarFoto },
  ],
  [
    "el cierre manual de PDF, al consultar el pedido",
    { operacion: "consultar", pieza: () => pdfs.pendiente, correr: cerrarPdf },
  ],
  [
    "el cierre manual de PDF, al leer el pedido",
    { operacion: "urlFirmada", pieza: () => pdfs.pendiente, correr: cerrarPdf },
  ],
  [
    "el cierre manual de PDF, con el asentado",
    { operacion: "consultar", pieza: () => pdfs.asentado, correr: cerrarPdf },
  ],
];

const verificarInventario = () =>
  crear(`/bienes/inventarios-iniciales/${inventarioId}/verificacion`, {}, USUARIOS.cnrt, 500);
const VERIFICACIONES: [string, Camino][] = [
  [
    "la verificación del inventario, al leer el acta",
    { operacion: "leer", pieza: () => pdfs.asentado, correr: verificarInventario },
  ],
  [
    "la verificación del inventario, al mirar el historial",
    { operacion: "versionesDe", pieza: () => pdfs.asentado, correr: verificarInventario },
  ],
  [
    "la verificación de la constatación, al leer el acta",
    {
      operacion: "leer",
      pieza: () => constatacion,
      correr: () => crear(`/bienes/reclamos/${reclamoId}/verificacion`, {}, USUARIOS.cnrt, 500),
    },
  ],
];

const fallar = ({ operacion, pieza, perdidas }: Camino, error: Error) => {
  falla = { operacion, clave: pieza().clave, error };
  for (const { clave } of perdidas?.() ?? []) ausentes.add(clave);
};

describe.each(VARIANTES)("un error del almacén %s (T1-557)", (_variante, error, resumen) => {
  it.each(LUGARES)(
    "REQ-PLA-003: %s: quedan el código, el estado, el pedido y la clave del objeto",
    async (_l, camino) => {
      fallar(camino, error());
      await camino.correr();
      const suyos = avisos.filter((a) => a.clave === camino.pieza().clave);
      expect(suyos.length).toBeGreaterThan(0);
      for (const aviso of suyos) expect(aviso.error).toEqual(resumen);
      await sinRastros();
      expect(await estados()).toEqual(["pendiente", "pendiente"]);
    },
  );

  it.each(VERIFICACIONES)("REQ-PLA-003: %s: el 500 llega al log de la API sin lo que contestó", async (_l, camino) => {
    fallar(camino, error());
    await camino.correr();
    const suyos = avisos.filter((a) => a.mensaje === undefined && "err" in a);
    expect(suyos).toHaveLength(1);
    expect(suyos[0]?.err).toMatchObject({ type: "ErrorDelAlmacen", clave: camino.pieza().clave, ...resumen });
    await sinRastros();
  });

  it.each([
    ["una foto", () => `/bienes/observaciones/${observacionId}/fotos`, () => ({ fotos: [foto()] })],
    [
      "el PDF de una comunicación",
      () => `/bienes/inventarios-iniciales/${inventarioId}/comunicaciones`,
      () => comunicacion(),
    ],
    [
      "la constancia de un reclamo, con su auditoría",
      () => `/bienes/reclamos/${reclamoId}/constatacion/comunicaciones`,
      () => ({ ...comunicacion(), medio: "nota_con_cargo" }),
    ],
  ] as const)(
    "REQ-PLA-003: al subir %s, el 502 y lo que queda en la base no llevan lo que contestó",
    async (_q, url, cuerpo) => {
      falla = { operacion: "subir", clave: null, error: error() };
      await crear(url(), cuerpo(), undefined, 502);
      await sinRastros();
    },
  );
});

describe("con el S3 real y la clave secreta equivocada (T1-557)", () => {
  const PEDIDO_REAL = expect.stringMatching(/^[0-9A-Z]{16}$/);
  let equivocado: AlmacenS3;
  beforeAll(() => {
    const { directo } = real as NonNullable<typeof real>;
    equivocado = crearAlmacen(
      configuracionDesdeEntorno({
        ARCHIVOS_S3_ENDPOINT: directo.endpoint,
        ARCHIVOS_S3_ACCESS_KEY_ID: directo.accessKeyId,
        ARCHIVOS_S3_SECRET_ACCESS_KEY: "una-clave-secreta-que-no-es",
        ARCHIVOS_S3_BUCKET: directo.bucket,
        ARCHIVOS_RETENCION_DIAS: "1",
      }),
    );
  });
  const nadaDelBucket = () => {
    const { bucket } = (real as NonNullable<typeof real>).directo;
    expect(escrito.filter((texto) => texto.includes(bucket))).toEqual([]);
  };

  it("REQ-PLA-003: al leer una foto quedan el código, el 403 y el id del pedido, y nada más", async () => {
    await conciliarFotos({ ...almacen(), leer: (referencia) => equivocado.leer(referencia) });
    expect(avisos).toEqual([
      {
        fotoId: fotos.pendiente.id,
        clave: fotos.pendiente.clave,
        codigo: "SignatureDoesNotMatch",
        error: { codigo: "SignatureDoesNotMatch", estado: 403, pedido: PEDIDO_REAL },
        mensaje: expect.stringContaining("El almacén rechazó la consulta de la foto"),
      },
    ]);
    nadaDelBucket();
    expect(await estados()).toEqual(["pendiente", "pendiente"]);
  });

  it("REQ-PLA-003: al leer un PDF por su URL firmada, también, y la URL no queda en ningún lado", async () => {
    await conciliarPdfs({ ...almacen(), urlFirmada: (referencia) => equivocado.urlFirmada(referencia) });
    expect(avisos).toEqual([
      {
        intencionId: pdfs.pendiente.id,
        clave: pdfs.pendiente.clave,
        estado: "pendiente",
        motivo: "almacen",
        error: { codigo: "LecturaRechazada", estado: 403, pedido: PEDIDO_REAL },
        mensaje: expect.stringContaining("No se pudo conciliar el PDF del acta"),
      },
    ]);
    nadaDelBucket();
    expect(escrito.join()).not.toContain("X-Amz-");
    expect(await estados()).toEqual(["pendiente", "pendiente"]);
  });
});
