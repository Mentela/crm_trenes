// Lo que contesta el almacén o la base no llega al log, a la base ni a una respuesta (T1-558; REQ-PLA-003; Ley 25.326,
// arts. 4 y 9): un permiso negado nombra al usuario del almacén, si la firma no coincide S3 devuelve la clave de acceso y
// lo que se firmó, y un error de PostgreSQL cita el valor que lo causó. Cada camino del módulo, por ruta o por la tarea
// del worker, contra PostgreSQL (atendido con crm_app) y MinIO reales (ADR 0006).
import { inspect } from "node:util";
import { type Almacen, type AlmacenS3, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { type Kysely, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { conflicto, relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { crearTareaDeConciliarCargasDeEvidencia } from "../worker.ts";

const HOY = "2027-07-08T12:00:00-03:00";
const DOS_HORAS_DESPUES = "2027-07-08T14:00:00-03:00";
const PEDIDO = "4442587FB7D0A2F9";
const PERSONA = "juana.perez";
const ACCESO = "AKIAIOSFODNN7EXAMPLE";
const FIRMADO = "AWS4-HMAC-SHA256-lo-que-se-firmo";
const AJENA = "clave/que/contesto/el/almacen.pdf";
const EXTENDIDO = "Uuag1LuByRx9e6j5Onimru9pO4ZVKnJ2Qz7";
/** Lo que cita un error de la base, en el mensaje, el detalle y la sugerencia. */
const NOMBRE = "Nemesia Quiroga";
const PROHIBIDO = [PERSONA, ACCESO, FIRMADO, AJENA, EXTENDIDO, NOMBRE];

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
const NADA = { codigo: null, estado: null, pedido: null };
const VARIANTES: [string, () => unknown, typeof DE_S3 | typeof NADA][] = [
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
    NADA,
  ],
  [
    "que no es un Error",
    () => ({ message: `${PERSONA} ${AJENA}`, AWSAccessKeyId: ACCESO, StringToSign: FIRMADO }),
    NADA,
  ],
];

const EMPRESA = concesionarioDe("emp-avisos-almacen");
/** Con todas las empresas a la vista, que es lo que pide emitir un documento a la CNRT. */
const A: Usuario = { ...EMPRESA, alcance: { ...EMPRESA.alcance, empresas: SIN_RESTRICCION } };
let entorno: Entorno;
/** El error que da el almacén al hacer esa operación. */
let falla: { operacion: "subir" | "leer" | "consultar"; error: unknown } | null = null;
/** Las claves con que se llamó a la operación que falla: las que puso el módulo. */
let pedidas: string[] = [];
/** Todo lo escrito al log, como objeto y como texto, y las respuestas. */
let avisos: Record<string, unknown>[] = [];
let escrito: string[] = [];

const real = () => entorno.almacen as AlmacenS3;
const fallando = (operacion: NonNullable<typeof falla>["operacion"], clave: string) => {
  if (falla?.operacion !== operacion) return;
  pedidas.push(clave);
  throw falla.error;
};
const almacen = (): AlmacenS3 => ({
  ...real(),
  async subir(entrada, opciones) {
    fallando("subir", entrada.clave);
    return real().subir(entrada, opciones);
  },
  async leer(referencia) {
    fallando("leer", referencia.clave);
    return real().leer(referencia);
  },
  async consultar(clave) {
    fallando("consultar", clave);
    return real().consultar(clave);
  },
});

const LOG = {
  warn(objeto: object, mensaje?: string) {
    avisos.push({ ...objeto, msg: mensaje });
    escrito.push(JSON.stringify(objeto), inspect(objeto, { showHidden: true, depth: null }), String(mensaje));
  },
};
/** La tarea del worker, con la credencial de la aplicación. */
const conciliar = (con: AlmacenS3 = almacen()) =>
  crearTareaDeConciliarCargasDeEvidencia({ almacen: con, reloj: relojFijo(DOS_HORAS_DESPUES) }).manejar({
    trabajoId: "t1",
    db: entorno.dependencias.db as unknown as Kysely<Record<string, never>>,
    senal: new AbortController().signal,
    log: LOG,
  } as never);

async function pedir(metodo: "GET" | "POST", url: string, cuerpo?: object): Promise<LightMyRequestResponse> {
  const r = await entorno.pedir(A, metodo, url, cuerpo);
  escrito.push(r.body, JSON.stringify(r.headers));
  return r;
}
async function crear(url: string, cuerpo: object) {
  const r = await pedir("POST", url, cuerpo);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}
const pdf = () => ({ tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7\nprueba\n").toString("base64") });
const evidencia = () => ({ archivo: pdf(), capturadaEn: "2027-07-07T09:00:00-03:00" });
/** Una colisión en un paso a nivel: con otra anterior en el mismo lugar, el tablero busca el paso en la red. */
const nuevoSuceso = (dia: string) =>
  crear("/sucesos", {
    linea: "belgrano",
    ramal: "c3",
    km: 210.5,
    horaSuceso: `${dia}T10:00:00-03:00`,
    horaConocimiento: `${dia}T10:10:00-03:00`,
    clase: "accidente",
    categoria: "colision",
    subtipo: "paso_nivel",
    gravedad: "accidente_leve",
    interrumpe: false,
    conTerceros: true,
  });
const parte = (periodo: string) => ({
  tipo: "parte_diario",
  linea: "belgrano",
  periodo,
  corte: "2027-07-08T11:00:00-03:00",
});
const envio = (huella: string, destinatario: string) => ({
  huella,
  enviadoEn: HOY,
  canal: "correo_electronico",
  destinatario,
  constancia: "Message-ID 1@concesionaria.example",
  archivo: pdf(),
});

let sucesoId: string;
let medidaId: string;
let documento: { id: string; huella: string };
let envioId: string;
let estadoId: string;

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo(HOY),
    conAlmacen: true,
    alEscribirElLog(linea) {
      escrito.push(linea);
      avisos.push(JSON.parse(linea));
    },
  });
  entorno.dependencias.db = entorno.base.dbApp;
  entorno.dependencias.almacen = almacen();
  sucesoId = (await nuevoSuceso("2027-07-06")).id;
  await crear(`/sucesos/${sucesoId}/evidencias`, evidencia());
  medidaId = (
    await crear(`/sucesos/${sucesoId}/medidas`, {
      origen: "cnrt",
      descripcion: "Reemplazar la lámpara de la señal 14",
      responsable: "Jefe de Vía y Obras",
      vence: "2027-08-31",
    })
  ).id;
  await crear(`/sucesos/${sucesoId}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null });
  documento = await crear("/sucesos/documentos-a-la-cnrt", parte("2027-07-06"));
  envioId = (
    await crear(`/sucesos/documentos-a-la-cnrt/${documento.id}/envios`, envio(documento.huella, "a@cnrt.example"))
  ).id;
  estadoId = (await crear("/sucesos/estado-de-situacion", { linea: "belgrano", corte: "2027-07-08T11:00:00-03:00" }))
    .id;
});
afterAll(() => entorno?.cerrar());
beforeEach(() => {
  falla = null;
  pedidas = [];
  avisos = [];
  escrito = [];
});

const enLoEscrito = () => PROHIBIDO.filter((parte) => escrito.some((texto) => texto.includes(parte)));

it("REQ-PLA-003: la API y la tarea de estos tests atienden como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

const SUBIDAS: [string, () => [string, object]][] = [
  ["una evidencia", () => [`/sucesos/${sucesoId}/evidencias`, evidencia()]],
  ["la evidencia de una medida", () => [`/sucesos/medidas/${medidaId}/evidencias`, evidencia()]],
  ["el PDF de un documento a la CNRT", () => ["/sucesos/documentos-a-la-cnrt", parte("2027-07-07")]],
  [
    "la constancia de un envío a la CNRT",
    () => [`/sucesos/documentos-a-la-cnrt/${documento.id}/envios`, envio(documento.huella, "b@cnrt.example")],
  ],
  [
    "el PDF de un estado de situación",
    () => ["/sucesos/estado-de-situacion", { linea: "belgrano", corte: "2027-07-08T10:00:00-03:00" }],
  ],
];
const LECTURAS: [string, () => ["GET" | "POST", string, object?]][] = [
  ["la verificación del expediente", () => ["POST", `/sucesos/${sucesoId}/expediente/verificacion`, {}]],
  [
    "la exportación del expediente",
    () => [
      "POST",
      `/sucesos/${sucesoId}/exportacion`,
      { autoridad: "JST", motivo: "Nota JST 2027-131", formato: "json" },
    ],
  ],
  ["el PDF de un documento a la CNRT", () => ["GET", `/sucesos/documentos-a-la-cnrt/${documento.id}/pdf`]],
  [
    "la verificación de un documento a la CNRT",
    () => ["GET", `/sucesos/documentos-a-la-cnrt/${documento.id}/verificacion`],
  ],
  ["la constancia de un envío a la CNRT", () => ["GET", `/sucesos/envios-a-la-cnrt/${envioId}/archivo`]],
  ["el PDF de un estado de situación", () => ["GET", `/sucesos/estado-de-situacion/${estadoId}/pdf`]],
];

/** Lo que se le responde a quien pidió, igual que antes de T1-558. */
const RESPUESTA = {
  type: "https://crm-ferroviario.ar/problemas/error-interno",
  title: "Error interno",
  status: 500,
  detail: "Ocurrió un error inesperado. Ya quedó registrado.",
  codigo: "error-interno",
};
const SUBIDA_FALLIDA = "No se pudo subir el archivo al almacén";

describe.each(VARIANTES)("un error del almacén %s (T1-558)", (_variante, error, resumen) => {
  it.each(SUBIDAS)(
    "REQ-PLA-003: al subir %s queda un aviso con la clave, el código, el estado y el pedido, y la respuesta no cambia",
    async (_que, pedido) => {
      falla = { operacion: "subir", error: error() };
      const [url, cuerpo] = pedido();
      const r = await pedir("POST", url, cuerpo);
      expect(r.json()).toEqual({ ...RESPUESTA, instance: url });
      expect(pedidas).toHaveLength(1);
      const [clave] = pedidas;
      expect(avisos).toEqual([
        expect.objectContaining({ level: 40, clave, error: resumen, msg: SUBIDA_FALLIDA, reqId: expect.any(String) }),
        expect.objectContaining({
          level: 50,
          err: expect.objectContaining({ type: "ErrorDelAlmacen", clave, ...resumen }),
          msg: "error no controlado",
        }),
      ]);
      expect(enLoEscrito()).toEqual([]);
    },
  );

  it.each(LECTURAS)("REQ-PLA-003: %s: el 500 llega al log de la API sin lo que contestó", async (_que, pedido) => {
    falla = { operacion: "leer", error: error() };
    const [metodo, url, cuerpo] = pedido();
    const r = await pedir(metodo, url, cuerpo);
    expect(r.json()).toEqual({ ...RESPUESTA, instance: url });
    expect(avisos).toEqual([
      expect.objectContaining({
        err: expect.objectContaining({ type: "ErrorDelAlmacen", clave: pedidas[0], ...resumen }),
      }),
    ]);
    expect(enLoEscrito()).toEqual([]);
  });

  it("REQ-PLA-003: la conciliación de cargas deja la carga pendiente, con su clave y sin lo que contestó", async () => {
    falla = { operacion: "consultar", error: error() };
    await conciliar();
    expect(pedidas.length).toBeGreaterThan(0);
    expect(avisos).toEqual(
      pedidas.map((clave) => ({
        cargaId: expect.stringMatching(/^evi_/),
        clave,
        error: resumen,
        msg: "No se pudo conciliar la carga de evidencia con el almacén: sigue pendiente",
      })),
    );
    expect(enLoEscrito()).toEqual([]);
    const { rows } = await sql`select 1 from sucesos.conciliaciones_de_cargas_de_evidencia`.execute(entorno.db);
    expect(rows).toEqual([]);
  });
});

it("REQ-PLA-003: una subida que el almacén rechaza con un error de dominio también deja su aviso, y responde lo mismo", async () => {
  // Un reintento del cliente S3 sobre una subida cuya respuesta se perdió: la clave ya está.
  falla = { operacion: "subir", error: conflicto("Ya existe un archivo con esa clave") };
  const r = await pedir("POST", `/sucesos/${sucesoId}/evidencias`, evidencia());
  expect(r.statusCode).toBe(409);
  expect(r.json()).toMatchObject({ codigo: "conflicto", detail: "Ya existe un archivo con esa clave" });
  expect(avisos).toEqual([
    expect.objectContaining({
      clave: pedidas[0],
      error: { codigo: "conflicto", estado: null, pedido: null },
      msg: SUBIDA_FALLIDA,
    }),
  ]);
});

it("REQ-PLA-003: con el S3 real y la clave secreta equivocada quedan el código, el 403 y el id del pedido, y nada más", async () => {
  const { endpoint, accessKeyId } = entorno.s3 as NonNullable<Entorno["s3"]>;
  const equivocado = crearAlmacen(
    configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: "una-clave-secreta-que-no-es",
      ARCHIVOS_S3_BUCKET: "crm-pruebas-sucesos",
      ARCHIVOS_RETENCION_DIAS: "1",
    }),
  );
  const propio = entorno.dependencias.almacen as Almacen;
  entorno.dependencias.almacen = equivocado;
  try {
    expect((await pedir("POST", `/sucesos/${sucesoId}/evidencias`, evidencia())).statusCode).toBe(500);
  } finally {
    entorno.dependencias.almacen = propio;
  }
  const [aviso] = avisos;
  expect(aviso).toMatchObject({
    clave: expect.stringMatching(new RegExp(`^sucesos/${sucesoId}/evidencias/evi_[0-9a-f-]+\\.pdf$`)),
    error: { codigo: "SignatureDoesNotMatch", estado: 403, pedido: expect.stringMatching(/^[0-9A-Z]{16}$/) },
  });
  expect(avisos).toHaveLength(2);
  expect(escrito.filter((texto) => texto.includes(accessKeyId) || texto.includes("crm-pruebas-sucesos"))).toEqual([]);
});

describe("un error de la base que cita un nombre (T1-558)", () => {
  /** Un trigger que falla como lo haría la base, con el nombre en el mensaje, el detalle y la sugerencia. */
  const alEscribirEn = async (tabla: string, trabajo: () => Promise<unknown>) => {
    await entorno.base.pool.query(`
      create function sucesos.falla_de_prueba_t1_558() returns trigger language plpgsql as $$
      begin
        raise exception 'el valor ${NOMBRE} no entra'
          using errcode = '23514', detail = 'Falla la fila (${NOMBRE})', hint = '${NOMBRE}';
      end $$;
      create trigger falla_de_prueba_t1_558 before insert or update on sucesos.${tabla}
        for each row execute function sucesos.falla_de_prueba_t1_558();`);
    try {
      await trabajo();
    } finally {
      await entorno.base.pool.query("drop function sucesos.falla_de_prueba_t1_558() cascade");
    }
  };
  const error = { nombre: "DatabaseError", codigo: "23514" };

  it("REQ-PLA-003: al marcar una carga queda la clase y el código", async () => {
    await alEscribirEn("conciliaciones_de_cargas_de_evidencia", () => conciliar());
    expect(avisos.length).toBeGreaterThan(0);
    for (const aviso of avisos) {
      expect(aviso).toEqual({
        cargaId: expect.stringMatching(/^evi_/),
        error,
        msg: expect.stringContaining("Falló la conciliación de la carga de evidencia"),
      });
    }
    expect(enLoEscrito()).toEqual([]);
  });

  it("REQ-PLA-003: al mover el cursor queda la clase y el código", async () => {
    falla = { operacion: "consultar", error: deS3() };
    await alEscribirEn("cursor_de_la_conciliacion_de_cargas", () => conciliar());
    expect(avisos.at(-1)).toEqual({ error, msg: expect.stringContaining("No se pudo mover el cursor") });
    expect(enLoEscrito()).toEqual([]);
  });

  it("REQ-PLA-003: al calcular la recurrencia el tablero sigue y en su log queda la clase y el código", async () => {
    await nuevoSuceso("2027-07-05");
    const { consultasDeRed } = entorno.dependencias;
    entorno.dependencias.consultasDeRed = Object.assign(Object.create(consultasDeRed), {
      pasosANivelCercanos: () => sql`select cast(${NOMBRE}::text as integer)`.execute(entorno.dependencias.db),
    });
    try {
      const r = await pedir("GET", "/sucesos/tablero");
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json().sucesos).toHaveLength(2);
    } finally {
      entorno.dependencias.consultasDeRed = consultasDeRed;
    }
    expect(avisos).toEqual([
      expect.objectContaining({
        level: 50,
        error: { nombre: "DatabaseError", codigo: "22P02" },
        msg: "No se pudo calcular la recurrencia: el tablero va sin ese dato",
      }),
    ]);
    expect(enLoEscrito()).toEqual([]);
  });
});

it("REQ-PLA-003: después de todas las fallas, ninguna tabla de la base tiene lo que contestaron", async () => {
  const { pool } = entorno.base;
  const { rows } = await pool.query<{ tabla: string }>(
    `select format('%I.%I', schemaname, tablename) as tabla from pg_tables
      where schemaname not in ('pg_catalog', 'information_schema') order by 1`,
  );
  expect(rows.length).toBeGreaterThan(20);
  const con: string[] = [];
  for (const { tabla } of rows) {
    const consulta = `select 1 from ${tabla} t where to_jsonb(t)::text like any ($1) limit 1`;
    if ((await pool.query(consulta, [PROHIBIDO.map((parte) => `%${parte}%`)])).rowCount) con.push(tabla);
  }
  expect(con).toEqual([]);
});
