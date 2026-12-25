// La conciliación de los PDF del acta no marca ninguna intención si el almacén del worker no es el de los PDF (T1-400;
// REQ-BIE-006; contrato 5.4.2; ADR 0002 y 0017), contra PostgreSQL y MinIO reales (ADR 0006). Cada test con su base: lo
// que se prueba depende de qué PDF asentados hay.
import { randomUUID } from "node:crypto";
import { type Almacen, type AlmacenS3, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { KyselyPlugin } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAXIMO_DE_PERDIDAS_POR_LINEA } from "../dominio/fallaSistemica.ts";
import {
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { marcarBorrado } from "../s3Directo.test-utils.ts";
import { ConfiguracionInvalida, crearTareaDeConciliarPdfsDelActa } from "../worker.ts";
import {
  cargarActaDelInventarioInicial,
  type PedidoDeActa,
  type PedidoDeComunicacion,
  registrarComunicacionDeLaHuella,
} from "./actaDelInventario.ts";
import { AlmacenSinComprobar, FallaSistemicaDelAlmacen } from "./comprobacionDelAlmacen.ts";
import { ConciliacionConErrores } from "./conciliacionDeFotos.ts";
import {
  ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA,
  conciliarPdfsDelActa,
  type DependenciasDeLaConciliacionDePdfs,
} from "./conciliacionDePdfsDelActa.ts";

const INICIO = "2027-03-12T12:00:00-03:00";
const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
const MIB = 1024 * 1024;
const DESPUES = relojFijo(new Date(new Date(INICIO).getTime() + 2 * HORA));

type Modo = "real" | "caida" | "cortada";
type Linea = "belgrano" | "urquiza";
type Intencion = { id: string; clave: string };

let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let entorno: Entorno;
/** Cómo responde la subida: `real`; `caida`, sin llegar al almacén; `cortada`, llega pero la respuesta no vuelve. */
let subida: Modo = "real";
/** El almacén al que sube la API: el real o, con la configuración equivocada, el de otro bucket. */
let destino: AlmacenS3;
let inventarios: Partial<Record<Linea, string>>;
/** Las líneas cuya acta ya está asentada. */
let conActa: Set<Linea>;
const elReal = () => real as NonNullable<typeof real>;
const otroBucket = () => elReal().enOtroBucket(`crm-otro-${randomUUID()}`);

const almacenDeLaApi: Almacen = {
  prepararBucket: () => destino.prepararBucket(),
  async subir(entrada) {
    if (subida === "caida") throw new Error("El S3 no responde");
    const guardado = await destino.subir(entrada);
    if (subida === "cortada") throw new Error("Se cortó la conexión");
    return guardado;
  },
  leer: (referencia) => destino.leer(referencia),
  urlFirmada: (referencia) => destino.urlFirmada(referencia),
};

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
});
beforeEach(async () => {
  subida = "real";
  destino = elReal().almacen;
  inventarios = {};
  conActa = new Set();
  entorno = await prepararEntorno(INICIO, { almacen: almacenDeLaApi, tamanoMaximoDeArchivo: 60 * MIB });
});
afterEach(async () => {
  await entorno?.cerrar();
});
afterAll(async () => {
  await real?.detener();
});

async function crear(url: string, cuerpo: object, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    payload: cuerpo,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json<{ id: string }>();
}

/** El inventario inicial congelado de la línea, del que cuelgan el acta y las comunicaciones (uno por línea y por test). */
async function inventarioDe(linea: Linea): Promise<string> {
  const congelado = inventarios[linea];
  if (congelado) return congelado;
  const bien = await crear("/bienes/inventario", {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: linea === "belgrano" ? "c3" : "u1",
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
  const informe = { linea, motivo: "Cierre del informe inicial (contrato 6.1)" };
  await crear("/bienes/informes-conjuntos", informe, USUARIOS.reservado);
  const inventario = await congelarPorHttp(entorno, {
    linea,
    fechaDelActa: "2027-03-10",
    referenciaDelActa: `Acta de TdP ${linea} N.º 1`,
  });
  inventarios[linea] = inventario.id;
  return inventario.id;
}

const pdf = (texto: string) => new Uint8Array(Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`));

const CONSTANCIAS = [
  { parte: "concesionario", representante: "Juan Gómez", cargo: "Apoderado", fecha: "2027-03-10" },
  { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
  { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
];

/**
 * Carga un PDF y devuelve la intención que dejó: el acta de la línea mientras no haya una asentada y, después, una
 * comunicación de la huella, que exige el acta.
 */
async function cargar(modo: Modo, contenido: string | Uint8Array, linea: Linea = "belgrano"): Promise<Intencion> {
  const inventarioId = await inventarioDe(linea);
  const deAntes = new Set((await intenciones()).map((i) => i.id));
  const archivo = { tipo: "application/pdf", contenido: typeof contenido === "string" ? pdf(contenido) : contenido };
  const { dependencias } = entorno;
  subida = modo;
  try {
    const intento = conActa.has(linea)
      ? registrarComunicacionDeLaHuella(dependencias, USUARIOS.concesionario, inventarioId, {
          medio: "carta_documento",
          destinatarios: ["cnrt"],
          fechaDeEnvio: "2027-03-12",
          constanciaDeEnvio: archivo,
        } as PedidoDeComunicacion)
      : cargarActaDelInventarioInicial(dependencias, USUARIOS.concesionario, inventarioId, {
          archivo,
          constancias: CONSTANCIAS,
        } as PedidoDeActa);
    if (modo === "real") {
      await intento;
      conActa.add(linea);
    } else await expect(intento).rejects.toMatchObject({ codigo: "archivo-no-subido" });
  } finally {
    subida = "real";
  }
  const [nueva] = (await intenciones()).filter((i) => !deAntes.has(i.id));
  if (!nueva) throw new Error("falta la intención");
  return { id: nueva.id, clave: nueva.archivo_clave };
}

async function cargarVarias(modo: Modo, cantidad: number, linea: Linea = "belgrano") {
  const hechas: Intencion[] = [];
  for (let n = 0; n < cantidad; n++) hechas.push(await cargar(modo, `${modo} ${linea} ${n}`, linea));
  return hechas;
}

const intenciones = () =>
  entorno.dbAdmin.selectFrom("bienes.intenciones_de_pdf_del_acta").select(["id", "archivo_clave", "estado"]).execute();

async function estados(de: Intencion[]): Promise<(string | undefined)[]> {
  const filas = await intenciones();
  return de.map(({ id }) => filas.find((f) => f.id === id)?.estado);
}

/** Lo que la conciliación escribió: las acciones de la auditoría y los datos de los eventos, en orden. */
async function escrito() {
  const auditoria = await entorno.base.pool.query<{ accion: string }>(
    "select accion from auditoria.registro where actor = $1 order by secuencia",
    [ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA],
  );
  const eventos = await entorno.base.pool.query<{ datos: Record<string, unknown> }>(
    "select datos from eventos.outbox where tipo = 'bienes.pdf-del-acta-conciliado' order by seq",
  );
  return { acciones: auditoria.rows.map((r) => r.accion), eventos: eventos.rows.map((r) => r.datos) };
}
const NADA = { acciones: [], eventos: [] };

async function correr(
  almacen: DependenciasDeLaConciliacionDePdfs["almacen"],
  opciones: Partial<DependenciasDeLaConciliacionDePdfs> = {},
) {
  const log = { warn: [] as unknown[][], error: [] as unknown[][] };
  const corrida = await conciliarPdfsDelActa({
    db: entorno.db,
    almacen,
    reloj: DESPUES,
    log: { warn: (...a: unknown[]) => log.warn.push(a), error: (...a: unknown[]) => log.error.push(a) },
    ...opciones,
  }).then(
    (resultado) => ({ resultado, error: null }),
    (error: unknown) => ({ resultado: null, error }),
  );
  return { ...corrida, log };
}

const tarea = (almacen: AlmacenS3, tamanoMaximoDeArchivo?: number) =>
  crearTareaDeConciliarPdfsDelActa({
    almacen,
    reloj: DESPUES,
    ...(tamanoMaximoDeArchivo === undefined ? {} : { tamanoMaximoDeArchivo }),
  }).manejar({ trabajoId: "t1-400", db: entorno.db as never, senal: new AbortController().signal });

describe("la comprobación previa del almacén con un PDF asentado (T1-400)", () => {
  it("REQ-BIE-006: con el worker apuntando a otro bucket, no marca ninguna intención, deja el motivo en el log y el trabajo termina con error", async () => {
    const asentada = await cargar("real", "asentada");
    const pendientes = [await cargar("cortada", "cortada"), await cargar("caida", "perdida")];
    const almacen = await otroBucket();
    const { error, log } = await correr(almacen);
    expect(error).toBeInstanceOf(AlmacenSinComprobar);
    expect(error).toMatchObject({ motivo: "archivo-ausente", intencionId: asentada.id });
    expect(log.error).toHaveLength(1);
    expect(log.error[0]?.[0]).toMatchObject({ motivo: "archivo-ausente", intencionId: asentada.id });
    await expect(tarea(almacen)).rejects.toBeInstanceOf(AlmacenSinComprobar);
    expect(await estados(pendientes)).toEqual(["pendiente", "pendiente"]);
    expect(await escrito()).toEqual(NADA);
  });

  it("REQ-BIE-006: la última asentada está en el bucket nuevo y la anterior a la ausente no: no marca ninguna ausente, la que está se resuelve y termina con error", async () => {
    const anterior = await cargar("real", "anterior");
    entorno.reloj.avanzar(MINUTO);
    // Dos que sí se subieron, al bucket de siempre: desde el nuevo parecen perdidas.
    const subidas = await cargarVarias("cortada", 2);
    entorno.reloj.avanzar(MINUTO);
    destino = await otroBucket();
    const posterior = await cargar("real", "posterior");
    const huerfana = await cargar("cortada", "huérfana del bucket nuevo");
    const consultadas: string[] = [];
    let consultasDeControles = 0;
    const contar: KyselyPlugin = {
      transformQuery({ node }) {
        if (JSON.stringify(node).includes("cross join lateral")) consultasDeControles++;
        return node;
      },
      transformResult: async ({ result }) => result,
    };
    const { error } = await correr(
      {
        ...destino,
        async consultar(clave) {
          consultadas.push(clave);
          return destino.consultar(clave);
        },
      },
      { db: entorno.db.withPlugin(contar) },
    );
    expect(error).toBeInstanceOf(AlmacenSinComprobar);
    expect(error).toMatchObject({ motivo: "archivo-ausente", intencionId: anterior.id });
    expect(await estados([...subidas, huerfana])).toEqual(["pendiente", "pendiente", "huerfana"]);
    expect((await escrito()).acciones).toEqual(["marcar-pdf-huerfano"]);
    // Una consulta SQL para las dos ausentes, y cada PDF de control se busca una sola vez en el almacén.
    expect(consultasDeControles).toBe(1);
    expect(consultadas.filter((c) => c === posterior.clave)).toHaveLength(1);
    expect(consultadas.filter((c) => c === anterior.clave)).toHaveLength(1);
    // Siguen en su bucket.
    for (const { clave } of subidas) expect(await elReal().almacen.consultar(clave)).not.toBeNull();
  });

  it("REQ-BIE-006: sin ninguna asentada anterior a la ausente, comprueba con la más cercana posterior", async () => {
    const subidaAntes = await cargar("cortada", "subida");
    entorno.reloj.avanzar(MINUTO);
    const enseguida = await cargar("real", "enseguida");
    entorno.reloj.avanzar(MINUTO);
    destino = await otroBucket();
    await cargar("real", "última");
    expect((await correr(destino)).error).toMatchObject({ name: "AlmacenSinComprobar", intencionId: enseguida.id });
    expect(await estados([subidaAntes])).toEqual(["pendiente"]);
  });

  it("REQ-BIE-006: con más días de retención que los que tenía el PDF asentado, la comprobación pasa igual; sin COMPLIANCE, no", async () => {
    const asentada = await cargar("real", "asentada");
    const perdida = await cargar("caida", "perdida");
    const conMasDias: AlmacenS3 = {
      ...elReal().almacen,
      retencionMinimaDesde: (desde) => new Date(desde.getTime() + 30 * DIA),
    };
    const sinCompliance = await correr({
      ...conMasDias,
      async consultar(clave) {
        const visto = await elReal().almacen.consultar(clave);
        return visto && clave === asentada.clave ? { ...visto, modoBloqueo: "GOVERNANCE" } : visto;
      },
    });
    expect(sinCompliance.error).toMatchObject({ name: "AlmacenSinComprobar", motivo: "sin-retencion-compliance" });
    expect(await estados([perdida])).toEqual(["pendiente"]);
    const { resultado, error } = await correr(conMasDias);
    expect(error).toBeNull();
    expect(resultado?.fallidas).toEqual([perdida.id]);
  });

  it("REQ-BIE-006: sin ningún PDF asentado no marca fallida ninguna, las deja pendiente, avisa cuántas hay en el log y termina sin error; la que está sí se resuelve", async () => {
    const perdidas = await cargarVarias("caida", 2);
    const { resultado, error, log } = await correr(await otroBucket());
    expect(error).toBeNull();
    expect(new Set(resultado?.pendientes)).toEqual(new Set(perdidas.map((i) => i.id)));
    expect(await estados(perdidas)).toEqual(["pendiente", "pendiente"]);
    expect(await escrito()).toEqual(NADA);
    expect(log.error).toEqual([]);
    expect(log.warn).toHaveLength(1);
    expect(log.warn[0]?.[0]).toEqual({ pendientes: 2 });
    expect(log.warn[0]?.[1]).toMatch(/ningún PDF asentado/);
    // Una que sí está en el almacén se decide por su contenido.
    const cortada = await cargar("cortada", "cortada");
    expect((await correr(elReal().almacen)).resultado).toMatchObject({ huerfanas: [cortada.id], fallidas: [] });
  });
});

describe("el asentado más cercano a una pendiente se perdió (T1-400)", () => {
  /** El archivo de un asentado desaparece del almacén: una marca de borrado encima. */
  const perder = ({ clave }: Intencion) => marcarBorrado(elReal().directo, clave);

  /** Una carga que llegó al almacén y asentó su documento, pero cuya intención quedó `pendiente`. */
  async function cargarSinAsentarLaIntencion(contenido: string): Promise<Intencion> {
    const intencion = await cargar("real", contenido);
    const { pool } = entorno.base;
    await pool.query("alter table bienes.intenciones_de_pdf_del_acta disable trigger user");
    await pool.query("update bienes.intenciones_de_pdf_del_acta set estado = 'pendiente' where id = $1", [
      intencion.id,
    ]);
    await pool.query("alter table bienes.intenciones_de_pdf_del_acta enable trigger user");
    return intencion;
  }

  /** Un asentado que se va a perder, lo que `cargarTrabadas` deja cerca de él y, después, otro asentado que sigue. */
  async function conElControlPerdido<T>(cargarTrabadas: () => Promise<T>) {
    const control = await cargar("real", "control");
    entorno.reloj.avanzar(MINUTO);
    const trabadas = await cargarTrabadas();
    entorno.reloj.avanzar(MINUTO);
    const ultima = await cargar("real", "última");
    entorno.reloj.avanzar(MINUTO);
    await perder(control);
    return { control, trabadas, ultima };
  }

  it("REQ-BIE-006: la ausente sigue pendiente y sin auditoría, la trabada que está bien se asienta, las de otra línea se concilian y la corrida termina con error", async () => {
    const { control, trabadas } = await conElControlPerdido(async () => ({
      ausente: await cargar("caida", "ausente"),
      presente: await cargarSinAsentarLaIntencion("presente"),
    }));
    const sana = await cargar("cortada", "de urquiza", "urquiza");
    const perdida = await cargar("caida", "perdida de urquiza", "urquiza");
    const { error, log } = await correr(elReal().almacen);
    expect(await estados([trabadas.ausente, trabadas.presente, sana, perdida])).toEqual([
      "pendiente",
      "asentada",
      "huerfana",
      "fallida",
    ]);
    const { acciones, eventos } = await escrito();
    expect(acciones.sort()).toEqual(["asentar-pdf", "marcar-pdf-fallido", "marcar-pdf-huerfano"]);
    expect(eventos.map((e) => e.intencionId)).not.toContain(trabadas.ausente.id);
    expect(error).toBeInstanceOf(AlmacenSinComprobar);
    expect(error).toMatchObject({
      motivo: "archivo-ausente",
      intencionId: control.id,
      resultado: { asentadas: [trabadas.presente.id], fallidas: [perdida.id], pendientes: [trabadas.ausente.id] },
    });
    expect((error as Error).message).not.toContain("no marcó ningún PDF");
    expect(log.error).toHaveLength(2);
    expect(log.error[0]).toEqual([
      { motivo: "archivo-ausente", intencionId: control.id, clave: control.clave, evidenciaPerdida: true },
      expect.stringMatching(/pérdida de evidencia/),
    ]);
    expect(log.error[1]).toEqual([
      {
        control: "cercano",
        motivo: "archivo-ausente",
        intencionId: control.id,
        clave: control.clave,
        pendientes: expect.arrayContaining([trabadas.ausente.id, trabadas.presente.id]),
      },
      expect.stringMatching(/las demás se concilian/),
    ]);
  });

  it("REQ-BIE-006: una trabada huérfana, con otro contenido o tapada con una marca de borrado no se marca: sigue pendiente, y la posible manipulación se alerta igual", async () => {
    const { trabadas } = await conElControlPerdido(async () => ({
      huerfana: await cargar("cortada", "huérfana"),
      conOtroContenido: await cargar("caida", "otro contenido"),
      tapada: await cargar("cortada", "tapada"),
    }));
    const { huerfana, conOtroContenido, tapada } = trabadas;
    await elReal().almacen.subir({
      clave: conOtroContenido.clave,
      contenido: pdf("cambiado!!!!!!"),
      tipo: "application/pdf",
    });
    await perder(tapada);
    const { error, log } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(AlmacenSinComprobar);
    expect(await estados([huerfana, conOtroContenido, tapada])).toEqual(["pendiente", "pendiente", "pendiente"]);
    expect(await escrito()).toEqual(NADA);
    const alertadas = log.error
      .filter(([, mensaje]) => String(mensaje).includes("posible manipulación"))
      .map(([objeto]) => (objeto as { intencionId: string }).intencionId);
    expect(new Set(alertadas)).toEqual(new Set([conOtroContenido.id, tapada.id]));
  });

  it("REQ-BIE-006: las trabadas sin archivo cuentan para el máximo por línea: con ellas la línea lo supera y no se marca ninguna", async () => {
    const { control, trabadas } = await conElControlPerdido(() => cargarVarias("caida", 2));
    const perdidas = await cargarVarias("caida", MAXIMO_DE_PERDIDAS_POR_LINEA - 1);
    const { error, log } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(FallaSistemicaDelAlmacen);
    expect(error).toMatchObject({ ausentes: MAXIMO_DE_PERDIDAS_POR_LINEA + 1 });
    expect(new Set(await estados([...trabadas, ...perdidas]))).toEqual(new Set(["pendiente"]));
    expect(await escrito()).toEqual(NADA);
    expect(log.error.map(([objeto]) => objeto)).toContainEqual(
      expect.objectContaining({ evidenciaPerdida: true, intencionId: control.id }),
    );
  });

  it("REQ-BIE-006: si el que se perdió es el asentado más reciente, no se marca ni se asienta ninguna, y el log lo distingue", async () => {
    await cargar("real", "viejo");
    entorno.reloj.avanzar(MINUTO);
    const pendientes = [
      await cargar("caida", "ausente"),
      await cargarSinAsentarLaIntencion("presente"),
      await cargar("cortada", "de urquiza", "urquiza"),
    ];
    entorno.reloj.avanzar(MINUTO);
    const ultima = await cargar("real", "última");
    await perder(ultima);
    const { error, log } = await correr(elReal().almacen);
    expect(error).toMatchObject({ name: "AlmacenSinComprobar", motivo: "archivo-ausente", intencionId: ultima.id });
    expect(await estados(pendientes)).toEqual(["pendiente", "pendiente", "pendiente"]);
    expect(await escrito()).toEqual(NADA);
    expect(log.error).toEqual([
      [
        expect.objectContaining({ control: "mas-reciente", evidenciaPerdida: true, intencionId: ultima.id }),
        expect.stringMatching(/pérdida de evidencia/),
      ],
    ]);
  });
});

describe("el tope de falla sistémica de los PDF del acta (T1-400)", () => {
  it("REQ-BIE-006: con la comprobación en verde, la línea con la mayoría ausente no marca ninguna, la otra se concilia y la corrida termina con error", async () => {
    await cargar("real", "asentada");
    const perdidas = await cargarVarias("caida", MAXIMO_DE_PERDIDAS_POR_LINEA + 1);
    const cortada = await cargar("cortada", "cortada");
    const deUrquiza = await cargar("cortada", "de urquiza", "urquiza");
    const perdidaDeUrquiza = await cargar("caida", "perdida de urquiza", "urquiza");
    const { error, log } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(FallaSistemicaDelAlmacen);
    expect(error).toMatchObject({ ausentes: 12, respondidas: 14, loteEntero: true });
    expect(new Set(await estados([...perdidas, cortada]))).toEqual(new Set(["pendiente"]));
    // El lote entero también superó el tope: la ausente de la otra línea tampoco se marca.
    expect(await estados([deUrquiza, perdidaDeUrquiza])).toEqual(["huerfana", "pendiente"]);
    expect((await escrito()).acciones).toEqual(["marcar-pdf-huerfano"]);
    expect(log.error[0]?.[0]).toMatchObject({ linea: "belgrano", ausentes: perdidas.length, superaElTope: true });
  });

  it("REQ-BIE-006: con más ausentes que el máximo por línea, aunque no sean la mayoría, no se marca ninguna de esas, las que están se resuelven y la corrida termina con error", async () => {
    await cargar("real", "asentada");
    const perdidas = await cargarVarias("caida", MAXIMO_DE_PERDIDAS_POR_LINEA + 1);
    const cortadas = await cargarVarias("cortada", perdidas.length);
    const { error } = await correr(elReal().almacen);
    expect(error).toMatchObject({ name: "FallaSistemicaDelAlmacen", loteEntero: false });
    expect(new Set(await estados(perdidas))).toEqual(new Set(["pendiente"]));
    expect(new Set(await estados(cortadas))).toEqual(new Set(["huerfana"]));
  });

  it("REQ-BIE-006: un PDF perdido entre varios que están queda fallida, con su auditoría y su evento", async () => {
    await cargar("real", "asentada");
    const cortadas = await cargarVarias("cortada", 3);
    const perdida = await cargar("caida", "perdida");
    const { resultado, error, log } = await correr(elReal().almacen);
    expect(error).toBeNull();
    expect(resultado?.fallidas).toEqual([perdida.id]);
    expect(await estados([perdida, ...cortadas])).toEqual(["fallida", "huerfana", "huerfana", "huerfana"]);
    const { acciones, eventos } = await escrito();
    expect(acciones.sort()).toEqual(["marcar-pdf-fallido", ...cortadas.map(() => "marcar-pdf-huerfano")]);
    expect(eventos).toHaveLength(4);
    expect(eventos).toContainEqual(
      expect.objectContaining({
        intencionId: perdida.id,
        inventarioId: inventarios.belgrano,
        empresaId: "concesionaria",
        linea: "belgrano",
        estadoAnterior: "pendiente",
        estado: "fallida",
      }),
    );
    expect(log).toEqual({ warn: [], error: [] });
  });
});

describe("los errores de una intención y el tope de tamaño (T1-400)", () => {
  it("REQ-BIE-006: si la base rechaza la escritura de una intención, las demás se concilian y la corrida termina con error, sin el mensaje de la base", async () => {
    await cargar("real", "asentada");
    const rechazada = await cargar("caida", "rechazada");
    entorno.reloj.avanzar(MINUTO);
    const otras = [await cargar("caida", "perdida"), await cargar("cortada", "cortada")];
    await entorno.base.pool.query(`
      create function public.escritura_rota() returns trigger language plpgsql as
        $$ begin raise exception 'dato reservado de la fila' using errcode = 'internal_error'; end $$;
      create trigger escritura_rota before update on bienes.intenciones_de_pdf_del_acta
        for each row when (old.id = '${rechazada.id}') execute function public.escritura_rota()`);
    const { error, log } = await correr(elReal().almacen);
    expect(error).toBeInstanceOf(ConciliacionConErrores);
    expect(error).toMatchObject({ total: 1, errors: [{ intencionId: rechazada.id, code: "XX000" }] });
    expect(JSON.stringify([(error as Error).message, (error as AggregateError).errors[0].message])).not.toContain(
      "dato reservado",
    );
    expect(log.error[0]?.[0]).toMatchObject({ intencionId: rechazada.id, codigo: "XX000" });
    expect(await estados([rechazada, ...otras])).toEqual(["pendiente", "fallida", "huerfana"]);
    expect((await escrito()).eventos.map((e) => e.intencionId)).not.toContain(rechazada.id);
  });

  it("REQ-BIE-006: un PDF de más de 50 MiB no queda huella-distinta si la tarea recibe un tope mayor", async () => {
    const grande = new Uint8Array(51 * MIB).fill(0x20);
    grande.set(pdf("acta escaneada"));
    const { endpoint, accessKeyId, secretAccessKey, bucket } = elReal().directo;
    // El mismo bucket, con el tope de la API en 60 MiB: con el de siempre, `subir` lo rechaza.
    destino = crearAlmacen(
      configuracionDesdeEntorno({
        ARCHIVOS_S3_ENDPOINT: endpoint,
        ARCHIVOS_S3_ACCESS_KEY_ID: accessKeyId,
        ARCHIVOS_S3_SECRET_ACCESS_KEY: secretAccessKey,
        ARCHIVOS_S3_BUCKET: bucket,
        ARCHIVOS_RETENCION_DIAS: "1",
        ARCHIVOS_TAMANO_MAXIMO_MB: "60",
      }),
    );
    const cortada = await cargar("cortada", grande);
    await tarea(destino, 60 * MIB);
    expect(await estados([cortada])).toEqual(["huerfana"]);
  });

  it("REQ-BIE-006: la tarea no se arma con un tope de tamaño que no es una cantidad de bytes, ni sin retencionMinimaDesde", () => {
    const { almacen } = elReal();
    for (const tamanoMaximoDeArchivo of [0, -1, 1.5, Number.NaN]) {
      expect(() => crearTareaDeConciliarPdfsDelActa({ almacen, tamanoMaximoDeArchivo })).toThrow(ConfiguracionInvalida);
    }
    const { retencionMinimaDesde: _, ...sinRetencion } = almacen;
    expect(() => crearTareaDeConciliarPdfsDelActa({ almacen: sinRetencion })).toThrow(ConfiguracionInvalida);
  });
});
