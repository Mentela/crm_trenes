// La conciliación de fotos no marca `fallida` ninguna si el almacén del worker no es el de las fotos (T1-393;
// REQ-BIE-005; contrato 6.1.5 y 6.3.5; ADR 0002), contra PostgreSQL y MinIO reales (ADR 0006). Cada test con su base:
// lo que se prueba depende de qué fotos `guardada` hay.
import { createHash, randomUUID } from "node:crypto";
import { type Almacen, type AlmacenS3, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { relojFijo } from "@crm/nucleo";
import type { KyselyPlugin } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MINIMO_DE_SOSPECHOSAS_PARA_LA_FALLA_SISTEMICA } from "../dominio/fallaSistemica.ts";
import { MAXIMO_DE_FOTOS_POR_PEDIDO } from "../dominio/observacion.ts";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { escribirDirecto, marcarBorrado, type S3Directo } from "../s3Directo.test-utils.ts";
import { crearTareaDeConciliarFotos } from "../worker.ts";
import { AlmacenSinComprobar, FallaSistemicaDelAlmacen } from "./comprobacionDelAlmacen.ts";
import {
  ACTOR_DE_LA_CONCILIACION_DE_FOTOS,
  type AlmacenDeLaConciliacionDeFotos,
  conciliarFotosPendientes,
} from "./conciliacionDeFotos.ts";

const INICIO = "2027-03-10T12:00:00-03:00";
const HORA = 60 * 60 * 1000;
const DESPUES = relojFijo(new Date(new Date(INICIO).getTime() + 2 * HORA));

let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let entorno: Entorno;
let subida: "real" | "caida" | "cortada" = "real";
const elReal = () => real as NonNullable<typeof real>;

/** El almacén al que sube la API: el real o, con la configuración equivocada, el de otro bucket (T1-400). */
let destino: AlmacenS3;

const almacenDeLaApi: Almacen = {
  prepararBucket: () => elReal().almacen.prepararBucket(),
  async subir(entrada) {
    if (subida === "caida") throw new Error("El S3 no responde");
    const guardado = await destino.subir(entrada);
    if (subida === "cortada") throw new Error("Se cortó la conexión");
    return guardado;
  },
  leer: (referencia) => elReal().almacen.leer(referencia),
  urlFirmada: (referencia) => elReal().almacen.urlFirmada(referencia),
};

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
});
beforeEach(async () => {
  subida = "real";
  destino = elReal().almacen;
  entorno = await prepararEntorno(INICIO, { almacen: almacenDeLaApi });
});
afterEach(async () => {
  await entorno?.cerrar();
});
afterAll(async () => {
  await real?.detener();
});

/** Otro bucket del mismo MinIO, con bloqueo de objetos y los mismos días de retención, o los que se le pidan. */
async function otroBucket(retencionDias = "1"): Promise<{ almacen: AlmacenS3; directo: S3Directo }> {
  const directo = { ...elReal().directo, bucket: `crm-otro-${randomUUID()}` };
  const almacen = crearAlmacen(
    configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: directo.endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: directo.accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: directo.secretAccessKey,
      ARCHIVOS_S3_BUCKET: directo.bucket,
      ARCHIVOS_RETENCION_DIAS: retencionDias,
    }),
  );
  await almacen.prepararBucket();
  return { almacen, directo };
}

const contenido = (letra: string) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${letra}`)]);
const huella = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Dónde se carga la foto: la empresa del usuario que la carga y la línea del bien. */
type Lugar = { usuario: keyof typeof USUARIOS; empresaId: string; linea: string; ramal: string };
const BELGRANO: Lugar = { usuario: "concesionario", empresaId: "concesionaria", linea: "belgrano", ramal: "c3" };
const URQUIZA: Lugar = { usuario: "concesionario", empresaId: "concesionaria", linea: "urquiza", ramal: "u1" };
const BELGRANO_DE_OTRA_EMPRESA: Lugar = { ...BELGRANO, usuario: "otraEmpresa", empresaId: "otra-concesionaria" };

async function crear(url: string, cuerpo: object, esperado = 201, usuario: Lugar["usuario"] = "concesionario") {
  const respuesta = await entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(USUARIOS[usuario])}` },
    payload: cuerpo,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(esperado);
  return respuesta.json<{ id: string }>();
}

let kilometro = 0;

/** Un pedido con las fotos `letras` en una observación nueva: `real` las deja guardadas; los otros modos, pendientes. */
const cargar = (modo: typeof subida, ...letras: string[]) => cargarEn(BELGRANO, modo, ...letras);

/** Como `cargar`, en un bien de ese lugar. */
async function cargarEn({ usuario, linea, ramal }: Lugar, modo: typeof subida, ...letras: string[]) {
  kilometro++;
  const bien = await crear(
    "/bienes/inventario",
    {
      clase: "transferido",
      linea,
      tipo: "estacion",
      descripcion: `Estación del km ${20 + kilometro}`,
      ramal,
      km: 20 + kilometro / 10,
    },
    201,
    usuario,
  );
  const observacion = await crear(
    "/bienes/observaciones",
    {
      bienId: bien.id,
      texto: "El andén tiene el borde desprendido en 40 m",
      datoDelAnexo: { campo: "estado", valor: "Bueno" },
      fotos: [],
    },
    201,
    usuario,
  );
  subida = modo;
  try {
    await crear(
      `/bienes/observaciones/${observacion.id}/fotos`,
      {
        fotos: letras.map((letra) => ({
          tipo: "image/jpeg",
          contenido: Buffer.from(contenido(letra)).toString("base64"),
          nombre: `foto-${letra}.jpg`,
          autor: "Ana Pérez (concesionario)",
          capturadaEn: "2027-03-09T10:30:00-03:00",
        })),
      },
      modo === "real" ? 200 : 502,
      usuario,
    );
  } finally {
    subida = "real";
  }
  const filas = await entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "archivo_clave", "huella"])
    .where("observacion_id", "=", observacion.id)
    .execute();
  return letras.map((letra) => {
    const fila = filas.find((f) => f.huella === huella(contenido(letra)));
    if (!fila) throw new Error(`falta la foto ${letra}`);
    return { id: fila.id, clave: String(fila.archivo_clave), contenido: contenido(letra), huella: fila.huella };
  });
}

/** Como `cargar`, con una sola foto. */
async function cargarUna(modo: typeof subida, letra: string, lugar = BELGRANO) {
  const [foto] = await cargarEn(lugar, modo, letra);
  if (!foto) throw new Error("falta la foto");
  return foto;
}

/** Más fotos que un pedido, todas sin llegar al almacén: justo el mínimo de la falla sistémica. */
async function perdidasDesdeElMinimo() {
  const letras = Array.from({ length: MINIMO_DE_SOSPECHOSAS_PARA_LA_FALLA_SISTEMICA }, (_, i) => `perdida-${i}`);
  return [
    ...(await cargar("caida", ...letras.slice(0, MAXIMO_DE_FOTOS_POR_PEDIDO))),
    ...(await cargar("caida", ...letras.slice(MAXIMO_DE_FOTOS_POR_PEDIDO))),
  ];
}

async function estados(fotos: { id: string }[]) {
  const filas = await entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "estado"])
    .where(
      "id",
      "in",
      fotos.map((f) => f.id),
    )
    .execute();
  return fotos.map((f) => filas.find((fila) => fila.id === f.id)?.estado);
}

/** Lo que la conciliación escribió en la auditoría. */
async function auditadas() {
  const { rows } = await entorno.base.pool.query<{ accion: string }>(
    "select accion from auditoria.registro where actor = $1 order by secuencia",
    [ACTOR_DE_LA_CONCILIACION_DE_FOTOS],
  );
  return rows.map((r) => r.accion);
}

function correr(almacen: AlmacenDeLaConciliacionDeFotos, opciones: { senal?: AbortSignal; db?: Entorno["db"] } = {}) {
  const log = { warn: [] as unknown[][], error: [] as unknown[][] };
  const corrida = conciliarFotosPendientes({
    db: entorno.db,
    almacen,
    reloj: DESPUES,
    log: { warn: (...a: unknown[]) => log.warn.push(a), error: (...a: unknown[]) => log.error.push(a) },
    ...opciones,
  }).then(
    (resultado) => ({ resultado, error: null }),
    (error: unknown) => ({ resultado: null, error }),
  );
  return corrida.then((r) => ({ ...r, log }));
}

/** Como `correr`, y cuenta las consultas SQL que buscan guardadas de control (las únicas con `cross join lateral`). */
async function correrContando(almacen: AlmacenDeLaConciliacionDeFotos) {
  let consultasDeControles = 0;
  const contar: KyselyPlugin = {
    transformQuery({ node }) {
      if (JSON.stringify(node).includes("cross join lateral")) consultasDeControles++;
      return node;
    },
    transformResult: async ({ result }) => result,
  };
  const corrida = await correr(almacen, { db: entorno.db.withPlugin(contar) });
  return { ...corrida, consultasDeControles };
}

describe("la comprobación previa del almacén con una foto guardada (T1-393)", () => {
  it("REQ-BIE-005: con el worker apuntando a otro bucket, la corrida no marca ninguna foto, termina con error y deja el motivo en el log", async () => {
    const guardada = await cargarUna("real", "guardada");
    const pendientes = [await cargarUna("cortada", "cortada"), await cargarUna("caida", "perdida")];
    const { almacen } = await otroBucket();
    const { error, log } = await correr(almacen);
    expect(error).toBeInstanceOf(AlmacenSinComprobar);
    expect(error).toMatchObject({ motivo: "archivo-ausente", fotoId: guardada.id });
    expect(await estados(pendientes)).toEqual(["pendiente", "pendiente"]);
    expect(await auditadas()).toEqual([]);
    expect(log.error).toHaveLength(1);
    expect(log.error[0]?.[0]).toMatchObject({ motivo: "archivo-ausente", fotoId: guardada.id });
  });

  it("REQ-BIE-005: con un bucket que tiene las fotos sin COMPLIANCE, la corrida no marca ninguna y termina con error", async () => {
    const guardada = await cargarUna("real", "guardada");
    const cortada = await cargarUna("cortada", "cortada");
    const { almacen, directo } = await otroBucket();
    let version = "";
    for (const foto of [guardada, cortada]) {
      const escrita = await escribirDirecto(directo, foto.clave, foto.contenido, { sha256: foto.huella });
      if (foto === guardada) version = escrita;
    }
    // La copia tiene otra versión: se iguala la que figura en el almacén para llegar al control de la retención.
    const conLaMismaVersion: AlmacenS3 = {
      ...almacen,
      async consultar(clave) {
        const consultado = await almacen.consultar(clave);
        return consultado?.version === version
          ? { ...consultado, version: await versionGuardada(guardada.id) }
          : consultado;
      },
    };
    expect((await correr(almacen)).error).toMatchObject({ motivo: "otra-version" });
    const { error, log } = await correr(conLaMismaVersion);
    expect(error).toBeInstanceOf(AlmacenSinComprobar);
    expect(error).toMatchObject({ motivo: "sin-retencion-compliance" });
    expect(log.error[0]?.[0]).toMatchObject({ motivo: "sin-retencion-compliance", retencion: { modo: null } });
    expect(await estados([cortada])).toEqual(["pendiente"]);
    expect(await auditadas()).toEqual([]);
  });

  it("REQ-BIE-005: con más días de retención que los que tenía la foto guardada, la comprobación pasa igual (T1-400); a la pendiente sí se le exigen", async () => {
    await cargarUna("real", "guardada");
    const perdida = await cargarUna("caida", "perdida");
    const cortada = await cargarUna("cortada", "cortada");
    const { almacen: conMasDias } = await otroBucket("30");
    const { resultado, error } = await correr({
      ...elReal().almacen,
      retencionMinimaDesde: (desde) => conMasDias.retencionMinimaDesde(desde),
    });
    expect(error).toBeNull();
    expect(new Set(resultado?.fallidas)).toEqual(new Set([perdida.id, cortada.id]));
    const { rows } = await entorno.base.pool.query<{ motivo: string }>(
      "select despues->>'motivo' as motivo from auditoria.registro where actor = $1",
      [ACTOR_DE_LA_CONCILIACION_DE_FOTOS],
    );
    expect(rows.map((r) => r.motivo).sort()).toEqual(["archivo-ausente", "sin-retencion-compliance"]);
  });

  it("REQ-BIE-005: un almacén que no responde la comprobación termina la corrida con error; el error que guarda pg-boss no lleva el mensaje del almacén", async () => {
    await cargarUna("real", "guardada");
    const perdida = await cargarUna("caida", "perdida");
    const { error, log } = await correr({
      ...elReal().almacen,
      consultar: async () => {
        throw Object.assign(new Error("Access Denied a la cuenta interna"), { name: "AccessDenied" });
      },
    });
    expect(error).toMatchObject({ name: "AlmacenSinComprobar", motivo: "error-del-almacen", codigo: "AccessDenied" });
    const guardadoPorPgBoss = Object.fromEntries(
      Object.getOwnPropertyNames(error).map((k) => [k, (error as Record<string, unknown>)[k]]),
    );
    expect(JSON.stringify(guardadoPorPgBoss)).not.toContain("cuenta interna");
    // T1-557: al log va el código, no el mensaje.
    expect(log.error[0]?.[0]).toMatchObject({
      codigo: "AccessDenied",
      error: { codigo: "AccessDenied", estado: null, pedido: null },
    });
    expect(JSON.stringify(log)).not.toContain("cuenta interna");
    expect(await estados([perdida])).toEqual(["pendiente"]);
  });

  it("REQ-BIE-005: comprueba con la foto guardada más reciente, no con una vieja que sigue en el almacén del worker", async () => {
    const vieja = await cargarUna("real", "vieja");
    entorno.reloj.avanzar(HORA / 2);
    const reciente = await cargarUna("real", "reciente");
    entorno.reloj.avanzar(-HORA / 2);
    const perdida = await cargarUna("caida", "perdida");
    const consultadas: string[] = [];
    const { error } = await correr({
      ...elReal().almacen,
      async consultar(clave) {
        consultadas.push(clave);
        return clave === vieja.clave ? elReal().almacen.consultar(clave) : null;
      },
    });
    expect(error).toMatchObject({ motivo: "archivo-ausente", fotoId: reciente.id });
    expect(consultadas).toEqual([reciente.clave]);
    expect(await estados([perdida])).toEqual(["pendiente"]);
  });

  it("REQ-BIE-005: la tarea programada propaga el error de la comprobación, para que pg-boss marque el trabajo failed", async () => {
    await cargarUna("real", "guardada");
    const { almacen } = await otroBucket();
    await expect(
      crearTareaDeConciliarFotos({ almacen, reloj: DESPUES }).manejar({
        trabajoId: "t1-393",
        db: entorno.db as never,
        senal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(AlmacenSinComprobar);
  });
});

describe("el almacén cambió de bucket y ya se guardó otra foto (T1-400)", () => {
  /** Un minuto después, para que el orden de los últimos intentos sea el de las cargas. */
  const despues = () => entorno.reloj.avanzar(60_000);

  it("REQ-BIE-005: la última guardada está en el bucket nuevo y la anterior a la ausente no: no se marca ninguna ausente, la que está se guarda y la corrida termina con error", async () => {
    const anterior = await cargarUna("real", "anterior");
    despues();
    // Dos que sí se subieron, al bucket de siempre: desde el nuevo parecen perdidas.
    const subidas = [await cargarUna("cortada", "subida-1"), await cargarUna("cortada", "subida-2", URQUIZA)];
    despues();
    destino = (await otroBucket()).almacen;
    const posterior = await cargarUna("real", "posterior");
    const sana = await cargarUna("cortada", "sana");
    const consultadas: string[] = [];
    const { error, log } = await correr({
      ...destino,
      async consultar(clave) {
        consultadas.push(clave);
        return destino.consultar(clave);
      },
    });
    expect(error).toBeInstanceOf(AlmacenSinComprobar);
    expect(error).toMatchObject({ motivo: "archivo-ausente", fotoId: anterior.id });
    expect(await estados([...subidas, sana])).toEqual(["pendiente", "pendiente", "guardada"]);
    expect(await auditadas()).toEqual(["guardar-fotos"]);
    expect(log.error[0]?.[0]).toMatchObject({ motivo: "archivo-ausente", fotoId: anterior.id });
    // La anterior es la más cercana de las dos: se consulta una sola vez.
    expect(consultadas.filter((c) => c === posterior.clave)).toHaveLength(1);
    expect(consultadas.filter((c) => c === anterior.clave)).toHaveLength(1);
    // Siguen en su bucket.
    for (const { clave } of subidas) expect(await elReal().almacen.consultar(clave)).not.toBeNull();
  });

  it("REQ-BIE-005: sin ninguna guardada anterior a la ausente, comprueba con la más cercana posterior", async () => {
    const subida = await cargarUna("cortada", "subida");
    despues();
    const enseguida = await cargarUna("real", "enseguida");
    despues();
    destino = (await otroBucket()).almacen;
    await cargarUna("real", "ultima");
    expect((await correr(destino)).error).toMatchObject({ name: "AlmacenSinComprobar", fotoId: enseguida.id });
    expect(await estados([subida])).toEqual(["pendiente"]);
  });

  it("REQ-BIE-005: una pendiente que está en el bucket nuevo se guarda, aunque la guardada anterior a ella esté en el otro; la corrida termina con error por esa guardada", async () => {
    const anterior = await cargarUna("real", "anterior");
    despues();
    destino = (await otroBucket()).almacen;
    const sana = await cargarUna("cortada", "sana");
    despues();
    await cargarUna("real", "ultima");
    const { error } = await correr(destino);
    expect(error).toMatchObject({
      name: "AlmacenSinComprobar",
      fotoId: anterior.id,
      resultado: { guardadas: [sana.id], fallidas: [], pendientes: [] },
    });
    expect(await estados([sana])).toEqual(["guardada"]);
  });

  it("REQ-BIE-005: busca las guardadas más cercanas de todas las ausentes en una sola consulta SQL", async () => {
    await cargarUna("real", "anterior");
    despues();
    const perdidas = await cargar("caida", "perdida-1", "perdida-2", "perdida-3");
    despues();
    await cargarUna("real", "ultima");
    const { resultado, error, consultasDeControles } = await correrContando(elReal().almacen);
    expect(error).toBeNull();
    expect(new Set(resultado?.fallidas)).toEqual(new Set(perdidas.map((f) => f.id)));
    expect(consultasDeControles).toBe(1);
  });
});

describe("la guardada más cercana a una pendiente se perdió (T1-400)", () => {
  const despues = () => entorno.reloj.avanzar(60_000);

  /** El archivo de una guardada desaparece del almacén: una marca de borrado encima. */
  const perder = ({ clave }: { clave: string }) => marcarBorrado(elReal().directo, clave);

  /** Una guardada que se va a perder, lo que `cargarTrabadas` deja cerca de ella y, después, otra guardada que sigue. */
  async function conElControlPerdido<T>(cargarTrabadas: () => Promise<T>) {
    const control = await cargarUna("real", "control");
    despues();
    const trabadas = await cargarTrabadas();
    despues();
    const ultima = await cargarUna("real", "ultima");
    despues();
    await perder(control);
    return { control, trabadas, ultima };
  }

  it("REQ-BIE-005: la ausente sigue pendiente y sin auditoría, la trabada que está se guarda, las de otra línea se concilian y la corrida termina con error", async () => {
    const { control, trabadas } = await conElControlPerdido(async () => ({
      ausente: await cargarUna("caida", "ausente"),
      presente: await cargarUna("cortada", "presente"),
    }));
    const sana = await cargarUna("cortada", "sana", URQUIZA);
    const perdida = await cargarUna("caida", "perdida", URQUIZA);
    const { error, log } = await correr(elReal().almacen);
    expect(await estados([trabadas.ausente, trabadas.presente, sana, perdida])).toEqual([
      "pendiente",
      "guardada",
      "guardada",
      "fallida",
    ]);
    expect((await auditadas()).sort()).toEqual(["guardar-fotos", "guardar-fotos", "marcar-foto-fallida"]);
    expect(error).toBeInstanceOf(AlmacenSinComprobar);
    expect(error).toMatchObject({
      motivo: "archivo-ausente",
      fotoId: control.id,
      resultado: { fallidas: [perdida.id], pendientes: [trabadas.ausente.id] },
    });
    expect((error as Error).message).not.toContain("no marcó ninguna foto");
    // La evidencia perdida tiene su propio renglón; el otro dice a qué pendientes traba.
    expect(log.error).toHaveLength(2);
    expect(log.error[0]).toEqual([
      { motivo: "archivo-ausente", fotoId: control.id, clave: control.clave, evidenciaPerdida: true },
      expect.stringMatching(/pérdida de evidencia/),
    ]);
    expect(log.error[1]).toEqual([
      {
        control: "cercano",
        motivo: "archivo-ausente",
        fotoId: control.id,
        clave: control.clave,
        pendientes: expect.arrayContaining([trabadas.ausente.id, trabadas.presente.id]),
      },
      expect.stringMatching(/las demás se concilian/),
    ]);
  });

  it("REQ-BIE-005: una trabada que está sin retención, con otro contenido, con otro tipo o sin huella no se marca: sigue pendiente y su hallazgo va al log", async () => {
    const { trabadas } = await conElControlPerdido(async () => [
      await cargarUna("caida", "sin-retencion"),
      await cargarUna("caida", "otro-contenido"),
      await cargarUna("caida", "otro-tipo"),
      await cargarUna("caida", "sin-huella"),
    ]);
    const [sinRetencion, conOtroContenido, conOtroTipo, sinHuella] = trabadas;
    if (!sinRetencion || !conOtroContenido || !conOtroTipo || !sinHuella) throw new Error("faltan fotos");
    const { directo, almacen } = elReal();
    await escribirDirecto(directo, sinRetencion.clave, sinRetencion.contenido, { sha256: sinRetencion.huella });
    const otro = contenido("otro");
    await almacen.subir({ clave: conOtroContenido.clave, contenido: otro, tipo: "image/jpeg" });
    await escribirDirecto(directo, conOtroTipo.clave, conOtroTipo.contenido, {
      tipo: "image/png",
      sha256: conOtroTipo.huella,
      bloqueo: { modo: "COMPLIANCE", hasta: new Date(Date.now() + 48 * HORA) },
    });
    await escribirDirecto(directo, sinHuella.clave, sinHuella.contenido, {});
    const { error, log } = await correr(almacen);
    expect(error).toBeInstanceOf(AlmacenSinComprobar);
    expect(await estados(trabadas)).toEqual(trabadas.map(() => "pendiente"));
    expect(await auditadas()).toEqual([]);
    const hallazgos = log.error.map(([objeto]) => objeto as Record<string, unknown>).filter((o) => o.trabada);
    expect(new Set(hallazgos.map((o) => `${o.fotoId} ${o.motivo}`))).toEqual(
      new Set([
        `${sinRetencion.id} sin-retencion-compliance`,
        `${conOtroContenido.id} otra-huella`,
        `${conOtroTipo.id} otro-tipo`,
        `${sinHuella.id} archivo-sin-huella`,
      ]),
    );
  });

  it("REQ-BIE-005: las trabadas sin archivo cuentan para el máximo por línea: con ellas la línea lo supera y no se marca ninguna", async () => {
    const { control, trabadas } = await conElControlPerdido(() => cargar("caida", "trabada-1", "trabada-2"));
    const letras = Array.from({ length: MAXIMO_DE_FOTOS_POR_PEDIDO - 1 }, (_, i) => `perdida-${i}`);
    const perdidas = await cargar("caida", ...letras);
    const { error, log } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(FallaSistemicaDelAlmacen);
    expect(error).toMatchObject({ ausentes: MAXIMO_DE_FOTOS_POR_PEDIDO + 1, loteEntero: true });
    expect(new Set(await estados([...trabadas, ...perdidas]))).toEqual(new Set(["pendiente"]));
    expect(await auditadas()).toEqual([]);
    // La evidencia perdida va al log aunque la línea haya superado el tope.
    expect(log.error.map(([objeto]) => objeto)).toContainEqual(
      expect.objectContaining({ evidenciaPerdida: true, fotoId: control.id }),
    );
  });

  it("REQ-BIE-005: si la que se perdió es la guardada más reciente, no se marca ni se guarda ninguna, y el log lo distingue", async () => {
    await cargarUna("real", "vieja");
    despues();
    const pendientes = [await cargarUna("caida", "ausente"), await cargarUna("cortada", "sana", URQUIZA)];
    despues();
    const ultima = await cargarUna("real", "ultima");
    await perder(ultima);
    const { error, log } = await correr(elReal().almacen);
    expect(error).toMatchObject({ name: "AlmacenSinComprobar", motivo: "archivo-ausente", fotoId: ultima.id });
    expect(await estados(pendientes)).toEqual(["pendiente", "pendiente"]);
    expect(await auditadas()).toEqual([]);
    expect(log.error).toEqual([
      [
        expect.objectContaining({ control: "mas-reciente", evidenciaPerdida: true, fotoId: ultima.id }),
        expect.stringMatching(/pérdida de evidencia/),
      ],
    ]);
  });

  it("REQ-BIE-005: un error del almacén por la guardada cercana traba a su pendiente, sin darla por evidencia perdida", async () => {
    const { control, trabadas } = await conElControlPerdido(() => cargarUna("caida", "ausente"));
    const { error, log } = await correr({
      ...elReal().almacen,
      async consultar(clave) {
        if (clave === control.clave) throw Object.assign(new Error("reservado"), { name: "AccessDenied" });
        return elReal().almacen.consultar(clave);
      },
    });
    expect(error).toMatchObject({ motivo: "error-del-almacen", codigo: "AccessDenied", fotoId: control.id });
    expect((error as Error).message).not.toContain("reservado");
    expect(await estados([trabadas])).toEqual(["pendiente"]);
    expect(log.error).toHaveLength(1);
    expect(log.error[0]?.[0]).not.toHaveProperty("evidenciaPerdida");
  });
});

describe("sin ninguna foto guardada con la que comprobar (T1-393)", () => {
  it("REQ-BIE-005: no marca fallida ninguna, las deja pendiente, termina sin error y avisa en el log cuántas pendientes hay", async () => {
    const perdidas = await cargar("caida", "perdida-1", "perdida-2");
    const { almacen } = await otroBucket();
    const { resultado, log } = await correr(almacen);
    expect(resultado).toEqual({
      guardadas: [],
      fallidas: [],
      pendientes: expect.arrayContaining(perdidas.map((f) => f.id)),
    });
    expect(await estados(perdidas)).toEqual(["pendiente", "pendiente"]);
    expect(await auditadas()).toEqual([]);
    expect(log.error).toEqual([]);
    expect(log.warn).toHaveLength(1);
    expect(log.warn[0]?.[0]).toEqual({ pendientes: 2 });
    expect(log.warn[0]?.[1]).toMatch(/ninguna foto guardada/);
  });

  it("REQ-BIE-005: una pendiente que sí está en el almacén y pasa los controles queda guardada, y con ella la corrida siguiente ya comprueba y cierra la perdida", async () => {
    const perdida = await cargarUna("caida", "perdida");
    const cortada = await cargarUna("cortada", "cortada");
    const primera = await correr(elReal().almacen);
    expect(primera.resultado).toEqual({ guardadas: [cortada.id], fallidas: [], pendientes: [perdida.id] });
    const segunda = await correr(elReal().almacen);
    expect(segunda.resultado).toEqual({ guardadas: [], fallidas: [perdida.id], pendientes: [] });
    expect(segunda.log.warn).toEqual([]);
  });

  it("REQ-BIE-005: sin fotos pendientes no avisa nada", async () => {
    const { resultado, log } = await correr(elReal().almacen);
    expect(resultado).toEqual({ guardadas: [], fallidas: [], pendientes: [] });
    expect(log).toEqual({ warn: [], error: [] });
  });
});

describe("el tope de falla sistémica (T1-393)", () => {
  it("REQ-BIE-005: con la comprobación previa en verde y la mayoría de las fotos ausentes, no se marca ninguna, ni la que está, y la corrida termina con error", async () => {
    const guardada = await cargarUna("real", "guardada");
    const perdidas = await perdidasDesdeElMinimo();
    const cortada = await cargarUna("cortada", "cortada");
    expect(await elReal().almacen.consultar(guardada.clave)).not.toBeNull();
    const { error, log } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(FallaSistemicaDelAlmacen);
    expect(error).toMatchObject({ ausentes: perdidas.length, sinRetencion: 0, respondidas: perdidas.length + 1 });
    expect(new Set(await estados([...perdidas, cortada]))).toEqual(new Set(["pendiente"]));
    expect(await auditadas()).toEqual([]);
    expect(log.error).toHaveLength(1);
    expect(log.error[0]?.[0]).toMatchObject({ ausentes: perdidas.length, respondidas: perdidas.length + 1 });
  });

  it("REQ-BIE-005: las que están sin retención COMPLIANCE cuentan para el tope igual que las ausentes", async () => {
    await cargarUna("real", "guardada");
    const perdidas = await perdidasDesdeElMinimo();
    const [sinRetencion] = perdidas;
    if (!sinRetencion) throw new Error("faltan fotos");
    await escribirDirecto(elReal().directo, sinRetencion.clave, sinRetencion.contenido, {
      sha256: sinRetencion.huella,
    });
    const { error } = await correr(elReal().almacen);
    expect(error).toMatchObject({
      name: "FallaSistemicaDelAlmacen",
      ausentes: perdidas.length - 1,
      sinRetencion: 1,
      respondidas: perdidas.length,
    });
    expect(new Set(await estados(perdidas))).toEqual(new Set(["pendiente"]));
  });

  it("REQ-BIE-005: la línea que supera su tope no marca ninguna y las sanas de otra línea y de otra empresa quedan guardadas; la corrida termina con error", async () => {
    await cargarUna("real", "guardada");
    const perdidas = await perdidasDesdeElMinimo();
    const sanaDeLaMismaLinea = await cargarUna("cortada", "sana-belgrano");
    const sanas = [
      await cargarUna("cortada", "sana-urquiza", URQUIZA),
      await cargarUna("cortada", "sana-otra-empresa", BELGRANO_DE_OTRA_EMPRESA),
    ];
    const { error, log } = await correr(elReal().almacen);
    expect(await estados(sanas)).toEqual(["guardada", "guardada"]);
    expect(new Set(await estados([...perdidas, sanaDeLaMismaLinea]))).toEqual(new Set(["pendiente"]));
    expect(await auditadas()).toEqual(["guardar-fotos", "guardar-fotos"]);
    expect(error).toBeInstanceOf(FallaSistemicaDelAlmacen);
    const cuentas = (error as FallaSistemicaDelAlmacen).lineas;
    expect(cuentas).toHaveLength(3);
    const deBelgrano = { empresaId: "concesionaria", linea: "belgrano", ausentes: perdidas.length, sinRetencion: 0 };
    expect(cuentas).toEqual(
      expect.arrayContaining([
        { ...deBelgrano, respondidas: perdidas.length + 1, sinRespuesta: 0, superaElTope: true, superaElMaximo: true },
        ...[URQUIZA, BELGRANO_DE_OTRA_EMPRESA].map(({ empresaId, linea }) => ({
          empresaId,
          linea,
          ausentes: 0,
          sinRetencion: 0,
          respondidas: 1,
          sinRespuesta: 0,
          superaElTope: false,
          superaElMaximo: false,
        })),
      ]),
    );
    expect(new Set((error as FallaSistemicaDelAlmacen).resultado.guardadas)).toEqual(new Set(sanas.map((f) => f.id)));
    expect((error as FallaSistemicaDelAlmacen).resultado.pendientes).toHaveLength(perdidas.length + 1);
    expect(log.error).toHaveLength(1);
    expect(log.error[0]?.[0]).toMatchObject(deBelgrano);
  });

  it("REQ-BIE-005: si una línea supera su tope y el lote entero no, la foto perdida de otra línea queda fallida y la corrida termina con error", async () => {
    await cargarUna("real", "guardada");
    const perdidas = await perdidasDesdeElMinimo();
    const perdidaDeUrquiza = await cargarUna("caida", "perdida-urquiza", URQUIZA);
    const sanas = [];
    // Tantas sanas como perdidas en todo el lote: justo la mitad no es la mayoría.
    for (let i = 0; i <= perdidas.length; i++) sanas.push(await cargarUna("cortada", `sana-${i}`, URQUIZA));
    const { error } = await correr(elReal().almacen);
    expect(error).toMatchObject({ name: "FallaSistemicaDelAlmacen", loteEntero: false });
    expect(await estados([perdidaDeUrquiza])).toEqual(["fallida"]);
    expect(new Set(await estados(sanas))).toEqual(new Set(["guardada"]));
    expect(new Set(await estados(perdidas))).toEqual(new Set(["pendiente"]));
  });

  it("REQ-BIE-005: con las perdidas repartidas entre líneas que no superan su tope y el lote entero por encima, ninguna queda fallida, las sanas se guardan y la corrida termina con error", async () => {
    await cargarUna("real", "guardada");
    const letras = Array.from({ length: MINIMO_DE_SOSPECHOSAS_PARA_LA_FALLA_SISTEMICA }, (_, i) => `perdida-${i}`);
    const perdidas = [
      ...(await cargarEn(BELGRANO, "caida", ...letras.slice(0, 4))),
      ...(await cargarEn(URQUIZA, "caida", ...letras.slice(4, 8))),
      ...(await cargarEn(BELGRANO_DE_OTRA_EMPRESA, "caida", ...letras.slice(8))),
    ];
    // Dos de las perdidas están, pero sin retención COMPLIANCE, y una de esas con otro contenido: tampoco se marcan.
    const [sinRetencion, conOtraHuella] = perdidas;
    if (!sinRetencion || !conOtraHuella) throw new Error("faltan fotos");
    const otro = contenido("otro");
    await escribirDirecto(elReal().directo, conOtraHuella.clave, otro, { sha256: huella(otro) });
    await escribirDirecto(elReal().directo, sinRetencion.clave, sinRetencion.contenido, {
      sha256: sinRetencion.huella,
    });
    const sanas = [await cargarUna("cortada", "sana-belgrano"), await cargarUna("cortada", "sana-urquiza", URQUIZA)];
    const { error, log } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(FallaSistemicaDelAlmacen);
    expect(error).toMatchObject({
      loteEntero: true,
      ausentes: perdidas.length - 2,
      sinRetencion: 2,
      respondidas: perdidas.length + sanas.length,
    });
    expect((error as FallaSistemicaDelAlmacen).lineas.map((l) => l.superaElTope)).toEqual([false, false, false]);
    expect(new Set(await estados(perdidas))).toEqual(new Set(["pendiente"]));
    expect(await estados(sanas)).toEqual(["guardada", "guardada"]);
    expect(await auditadas()).toEqual(["guardar-fotos", "guardar-fotos"]);
    expect(log.error).toHaveLength(1);
    expect(log.error[0]?.[0]).toMatchObject({ ausentes: perdidas.length - 2, sinRetencion: 2 });
    // No cambiaron durante la corrida: no va el aviso de una foto que cambió.
    expect(log.warn).toEqual([]);
  });

  it("REQ-BIE-005: con tres líneas que pierden diez fotos cada una, ninguna queda fallida, las sanas se guardan y la corrida termina con error", async () => {
    await cargarUna("real", "guardada");
    const lugares = [BELGRANO, URQUIZA, BELGRANO_DE_OTRA_EMPRESA];
    const perdidas = [];
    const sanas = [];
    for (const [i, lugar] of lugares.entries()) {
      const letras = Array.from({ length: MAXIMO_DE_FOTOS_POR_PEDIDO }, (_, n) => `perdida-${i}-${n}`);
      perdidas.push(...(await cargarEn(lugar, "caida", ...letras)));
      sanas.push(await cargarUna("cortada", `sana-${i}`, lugar));
    }
    const { error } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(FallaSistemicaDelAlmacen);
    expect(error).toMatchObject({ loteEntero: true, ausentes: 30, respondidas: 33 });
    expect((error as FallaSistemicaDelAlmacen).lineas.map((l) => l.superaElTope)).toEqual([false, false, false]);
    expect(await estados(perdidas)).toEqual(perdidas.map(() => "pendiente"));
    expect(await estados(sanas)).toEqual(["guardada", "guardada", "guardada"]);
  });

  it("REQ-BIE-005: una línea con más perdidas que las de un pedido, aunque no sean la mayoría, no marca ninguna, guarda las sanas y la corrida termina con error", async () => {
    await cargarUna("real", "guardada");
    const letras = Array.from({ length: 12 }, (_, i) => `perdida-${i}`);
    const perdidas = [
      ...(await cargar("caida", ...letras.slice(0, MAXIMO_DE_FOTOS_POR_PEDIDO))),
      ...(await cargar("caida", ...letras.slice(MAXIMO_DE_FOTOS_POR_PEDIDO))),
    ];
    const perdidaDeUrquiza = await cargarUna("caida", "perdida-urquiza", URQUIZA);
    // 100 respondidas en la línea: las 12 perdidas y 88 sanas, que carga otro usuario por el límite de cargas por hora.
    const sanas: { id: string }[] = [];
    for (let i = 0; i < 88; i++)
      sanas.push(await cargarUna("cortada", `sana-${i}`, { ...BELGRANO, usuario: "colega" }));
    const { error, log } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(FallaSistemicaDelAlmacen);
    expect(error).toMatchObject({ loteEntero: false, ausentes: 13, respondidas: 101 });
    expect((error as FallaSistemicaDelAlmacen).resultado.fallidas).toEqual([perdidaDeUrquiza.id]);
    expect((error as FallaSistemicaDelAlmacen).resultado.guardadas).toHaveLength(sanas.length);
    expect((error as FallaSistemicaDelAlmacen).resultado.pendientes).toHaveLength(perdidas.length);
    expect((error as Error).message).toContain("Superó el tope: belgrano de concesionaria");
    expect((error as FallaSistemicaDelAlmacen).lineas).toContainEqual({
      empresaId: "concesionaria",
      linea: "belgrano",
      ausentes: 12,
      sinRetencion: 0,
      respondidas: 100,
      sinRespuesta: 0,
      superaElTope: false,
      superaElMaximo: true,
    });
    expect(new Set(await estados(perdidas))).toEqual(new Set(["pendiente"]));
    expect(new Set(await estados(sanas))).toEqual(new Set(["guardada"]));
    // Otra línea, con una sola perdida, la cierra.
    expect(await estados([perdidaDeUrquiza])).toEqual(["fallida"]);
    expect(log.error).toHaveLength(1);
  });

  it("REQ-BIE-005: el error del tope lleva también los errores no transitorios de las fotos de las otras líneas, sin el mensaje original", async () => {
    await cargarUna("real", "guardada");
    await perdidasDesdeElMinimo();
    const sana = await cargarUna("cortada", "sana-urquiza", URQUIZA);
    await entorno.base.pool.query(`
      create function public.escritura_rota() returns trigger language plpgsql as
        $$ begin raise exception 'dato reservado de la fila' using errcode = 'internal_error'; end $$;
      create trigger escritura_rota before update on bienes.fotos_de_observacion
        for each row execute function public.escritura_rota()`);
    const { error, log } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(FallaSistemicaDelAlmacen);
    expect(error).toMatchObject({ total: 1, errors: [{ fotoId: sana.id, code: "XX000" }] });
    expect((error as Error).message).toContain("1 foto(s) con un error no transitorio");
    expect((error as FallaSistemicaDelAlmacen).errors[0].message).not.toContain("dato reservado");
    expect(log.error).toHaveLength(2);
    expect(await estados([sana])).toEqual(["pendiente"]);
  });

  it("REQ-BIE-005: una foto perdida entre varias sanas queda fallida y las sanas, guardadas", async () => {
    await cargarUna("real", "guardada");
    // Una por pedido: la subida se corta en la primera foto y las que siguen en el mismo pedido no llegan.
    const sanas = [
      await cargarUna("cortada", "sana-1"),
      await cargarUna("cortada", "sana-2"),
      await cargarUna("cortada", "sana-3"),
    ];
    const perdida = await cargarUna("caida", "perdida");
    const { resultado, log } = await correr(elReal().almacen);
    expect(resultado?.fallidas).toEqual([perdida.id]);
    expect(new Set(resultado?.guardadas)).toEqual(new Set(sanas.map((f) => f.id)));
    expect(await estados([perdida, ...sanas])).toEqual(["fallida", "guardada", "guardada", "guardada"]);
    expect(log).toEqual({ warn: [], error: [] });
  });

  it("REQ-BIE-005: una sola foto perdida, sin otras pendientes, queda fallida", async () => {
    await cargarUna("real", "guardada");
    const perdida = await cargarUna("caida", "perdida");
    expect((await correr(elReal().almacen)).resultado?.fallidas).toEqual([perdida.id]);
  });

  it("REQ-BIE-005: una foto que estaba al mirar el lote y no está al escribir no se marca: queda pendiente y va al log", async () => {
    await cargarUna("real", "guardada");
    const cortada = await cargarUna("cortada", "cortada");
    let veces = 0;
    const { resultado, log } = await correr({
      ...elReal().almacen,
      async consultar(clave) {
        if (clave === cortada.clave && ++veces === 2) await marcarBorrado(elReal().directo, clave);
        return elReal().almacen.consultar(clave);
      },
    });
    expect(resultado).toEqual({ guardadas: [], fallidas: [], pendientes: [cortada.id] });
    expect(await estados([cortada])).toEqual(["pendiente"]);
    expect(log.warn[0]?.[0]).toMatchObject({ fotoId: cortada.id, motivo: "archivo-ausente" });
  });

  it("REQ-BIE-005: una corrida abortada mientras mira el lote no marca ninguna", async () => {
    await cargarUna("real", "guardada");
    const fotos = await cargar("caida", "perdida-1", "perdida-2");
    const control = new AbortController();
    const { resultado } = await correr(
      {
        ...elReal().almacen,
        async consultar(clave) {
          if (fotos.some((f) => f.clave === clave)) control.abort();
          return elReal().almacen.consultar(clave);
        },
      },
      { senal: control.signal },
    );
    expect(resultado).toEqual({ guardadas: [], fallidas: [], pendientes: [] });
    expect(await estados(fotos)).toEqual(["pendiente", "pendiente"]);
  });
});

async function versionGuardada(id: string) {
  const fila = await entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select("archivo_version")
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return String(fila.archivo_version);
}
