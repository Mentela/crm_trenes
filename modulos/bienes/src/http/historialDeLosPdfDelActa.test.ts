// La verificación del inventario inicial mira el historial de la clave de cada PDF, no solo su huella (T1-356;
// REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0017): el PDF de un acta ya asentada, o la constancia de una comunicación, que
// se borró y se volvió a subir con los mismos bytes no coincide, deja una alerta y su historial en la auditoría. Contra
// PostgreSQL real y el MinIO de `@crm/archivos/pruebas` (ADR 0006), con la app y su log.
import type { AlmacenS3 } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CUERPOS_DEL_404, conTodoEn404 } from "../almacenQueNoEsta.test-utils.ts";
import { verificarInventarioInicial } from "../aplicacion/inventarioInicial.ts";
import {
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  pdfGuardado,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { conLaColumnaReescrita } from "../filaReescrita.test-utils.ts";
import { escribirDirecto, marcarBorrado } from "../s3Directo.test-utils.ts";
import { transaccionesAbiertas } from "../transaccionesAbiertas.test-utils.ts";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
const delReal = () => real as NonNullable<typeof real>;

/** Si está, `versionesDe` falla así: un almacén caído después de leer los PDF. */
let caida: Error | undefined;
/** Lo mismo, por clave: con qué falla `leer` o `versionesDe` de un solo PDF. */
const fallaAlLeer = new Map<string, Error>();
const fallaAlListar = new Map<string, Error>();
/** Las claves en las que el almacén tiene un archivo sano, pero con otra huella que la registrada. */
const conOtraHuella = new Set<string>();
/** Si está, lee y lista este almacén en lugar del de prueba. */
let otroAlmacen: AlmacenS3 | undefined;
/** Se corre una vez, en la primera lectura de esa clave: lo que pasa mientras la verificación lee el almacén. */
const alLeer = new Map<string, () => Promise<void>>();

const almacen = (): AlmacenS3 => ({
  ...delReal().almacen,
  async leer(referencia) {
    const hacer = alLeer.get(referencia.clave);
    alLeer.delete(referencia.clave);
    await hacer?.();
    const falla = fallaAlLeer.get(referencia.clave);
    if (falla) throw falla;
    const leido = await (otroAlmacen ?? delReal().almacen).leer(referencia);
    return conOtraHuella.has(referencia.clave) ? { ...leido, huella: "0".repeat(64) } : leido;
  },
  async versionesDe(clave, opciones) {
    const falla = caida ?? fallaAlListar.get(clave);
    if (falla) throw falla;
    return (otroAlmacen ?? delReal().almacen).versionesDe(clave, opciones);
  },
});

/** El error que sale si el almacén falla con ese PDF: nombra su clave y no lleva el mensaje del original (T1-557). */
const errorDelAlmacenCon = ({ archivo }: { archivo: Archivo }) => ({
  name: "ErrorDelAlmacen",
  message: "El almacén falló: Error",
  clave: archivo.clave,
  codigo: "Error",
});

type Registro = { level: number; msg?: string; [campo: string]: unknown };
/** Lo que escribió el log de la app (pino): 50 es `error`. */
let log: Registro[] = [];
const alertas = () => log.filter((r) => r.level === 50);

const entornoConLog = () =>
  prepararEntorno("2027-03-12T12:00:00-03:00", {
    almacen: almacen(),
    logger: { level: "warn", stream: { write: (linea: string) => void log.push(JSON.parse(linea)) } },
  });

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await entornoConLog();
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

beforeEach(() => {
  log = [];
  caida = undefined;
  otroAlmacen = undefined;
  fallaAlLeer.clear();
  fallaAlListar.clear();
  conOtraHuella.clear();
  alLeer.clear();
});

const INVENTARIOS_INICIALES = "/bienes/inventarios-iniciales";

async function pedir(usuario: Usuario, url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

async function crear(url: string, cuerpo: object, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const pdf = (texto: string) => new Uint8Array(Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`));
const comoPdf = (texto: string) => ({
  tipo: "application/pdf",
  contenido: Buffer.from(pdf(texto)).toString("base64"),
});

type Archivo = { clave: string; version: string; huella: string };
type Comprobacion = { comprobado: string; contra: string; coincide: boolean; sinVerificar?: boolean; detalle: string };
type Verificacion = { integro: boolean; comprobaciones: Comprobacion[] };

/** Congela el inventario inicial de la línea y carga su acta con el PDF de `texto`. */
async function conActa(linea: string, ramal: string, texto: string): Promise<{ id: string; archivo: Archivo }> {
  const bien = await crear("/bienes/inventario", {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: `Estación del km 20 de ${linea}`,
    ramal,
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
    { linea, motivo: `Cierre del informe inicial de ${linea} (contrato 6.1)` },
    USUARIOS.reservado,
  );
  const { id } = await congelarPorHttp(entorno, {
    linea,
    fechaDelActa: "2027-03-10",
    referenciaDelActa: `Acta de TdP ${linea} N.º 1`,
  });
  const acta = await crear(`${INVENTARIOS_INICIALES}/${id}/acta`, {
    archivo: comoPdf(texto),
    constancias: [
      {
        parte: "concesionario",
        representante: "Juan Gómez",
        documento: "DNI 20111222",
        cargo: "Apoderado",
        fecha: "2027-03-10",
      },
      { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
      { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
    ],
  });
  return { id, archivo: await pdfGuardado(entorno.dbAdmin, acta.id) };
}

async function comunicar(id: string, texto: string): Promise<{ id: string; archivo: Archivo }> {
  const comunicada = await crear(`${INVENTARIOS_INICIALES}/${id}/comunicaciones`, {
    medio: "carta_documento",
    destinatarios: ["cnrt"],
    fechaDeEnvio: "2027-03-12",
    constanciaDeEnvio: comoPdf(texto),
  });
  return { id: comunicada.id, archivo: await pdfGuardado(entorno.dbAdmin, comunicada.id) };
}

/** Las claves de los PDF del inventario según la base, y todas las versiones que tienen, en la fila y en el almacén. */
async function identificadoresDelAlmacen(id: string): Promise<string[]> {
  const { rows } = await sql<{ clave: string; version: string }>`
    select archivo_clave as clave, archivo_version as version
      from bienes.actas_de_inventario_inicial where inventario_id = ${id}
    union all
    select constancia_clave, constancia_version
      from bienes.comunicaciones_de_la_huella where inventario_id = ${id}`.execute(entorno.dbAdmin);
  const enElAlmacen = await Promise.all(
    // Pasado el tope no se listan: quedan la clave y la versión de la fila.
    rows.map(({ clave }) =>
      delReal()
        .almacen.versionesDe(clave)
        .catch(() => []),
    ),
  );
  return [...rows.flatMap((r) => [r.clave, r.version]), ...enElAlmacen.flat().map((v) => v.version)].filter(
    (dato) => dato.trim() !== "",
  );
}

/** La respuesta la lee cualquier rol con lectura, la CNRT incluida: no nombra ni la clave ni un `VersionId`. */
async function sinIdentificadoresDelAlmacen(id: string, cuerpo: string): Promise<void> {
  const identificadores = await identificadoresDelAlmacen(id);
  expect(identificadores.length).toBeGreaterThan(0);
  for (const identificador of identificadores) expect(cuerpo).not.toContain(identificador);
  expect(cuerpo).not.toContain(delReal().directo.bucket);
}

async function verificar(id: string): Promise<Verificacion> {
  const respuesta = await pedir(USUARIOS.cnrt, `${INVENTARIOS_INICIALES}/${id}/verificacion`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  await sinIdentificadoresDelAlmacen(id, respuesta.body);
  return respuesta.json();
}

/** Las comprobaciones contra el almacén que no coinciden, y ninguna otra: el resto del inventario sigue sano. */
function soloDelAlmacen(verificacion: Verificacion): Comprobacion[] {
  const problemas = verificacion.comprobaciones.filter((c) => !c.coincide);
  expect(problemas.filter((c) => c.contra !== "almacen")).toEqual([]);
  return problemas;
}

/** El último registro `verificar` del inventario en la auditoría. */
async function ultimaAuditoria(id: string): Promise<{ integro: boolean; historiales?: Record<string, unknown>[] }> {
  const { rows } = await sql<{ despues: { integro: boolean; historiales?: Record<string, unknown>[] } }>`
    select despues from auditoria.registro
     where accion = 'verificar' and recurso = ${`bienes.inventario-inicial/${id}`}
     order by secuencia desc limit 1`.execute(entorno.dbAdmin);
  return rows[0]?.despues as { integro: boolean };
}

/** Lo que haría quien tiene credenciales del bucket: borra el PDF y lo vuelve a subir, con su metadato. */
async function borrarYVolverASubir(archivo: Archivo, texto: string): Promise<string> {
  await marcarBorrado(delReal().directo, archivo.clave);
  return escribirDirecto(delReal().directo, archivo.clave, pdf(texto), {
    tipo: "application/pdf",
    sha256: archivo.huella,
  });
}

describe("la verificación del inventario mira el historial de la clave de cada PDF (T1-356)", () => {
  let belgrano: { id: string; archivo: Archivo };
  let urquiza: { id: string; archivo: Archivo };

  beforeAll(async () => {
    belgrano = await conActa("belgrano", "c3", "Acta de TdP Belgrano, firmada");
    urquiza = await conActa("urquiza", "u1", "Acta de TdP Urquiza, firmada");
  });

  it("REQ-BIE-006: un acta y una comunicación sanas (una sola versión, la registrada) coinciden, sin alerta ni historial en la auditoría", async () => {
    await comunicar(belgrano.id, "Carta documento sana");
    const verificacion = await verificar(belgrano.id);
    expect(verificacion.integro).toBe(true);
    expect(verificacion.comprobaciones.filter((c) => c.contra === "almacen")).toHaveLength(2);
    expect(alertas()).toEqual([]);
    const auditada = await ultimaAuditoria(belgrano.id);
    expect(auditada.integro).toBe(true);
    expect(auditada).not.toHaveProperty("historiales");
  });

  it("REQ-BIE-006: un almacén caído al leer el historial sigue siendo un error del almacén: ni manipulación ni registro de la verificación", async () => {
    const antes = await ultimaAuditoria(belgrano.id);
    caida = new Error("connect ECONNREFUSED 127.0.0.1:9000");
    const respuesta = await pedir(USUARIOS.cnrt, `${INVENTARIOS_INICIALES}/${belgrano.id}/verificacion`);
    expect(respuesta.statusCode).toBe(500);
    expect(alertas().filter((r) => "motivo" in r)).toEqual([]);
    expect(await ultimaAuditoria(belgrano.id)).toEqual(antes);
  });

  it("REQ-BIE-006: con un almacén que no sabe listar versiones, la verificación da 503: no da por bueno un PDF sin mirar su historial", async () => {
    const { versionesDe: _, ...sinHistorial } = almacen();
    await expect(
      verificarInventarioInicial({ ...entorno.dependencias, almacen: sinHistorial }, USUARIOS.colega, belgrano.id),
    ).rejects.toMatchObject({ codigo: "almacen-sin-historial", estado: 503 });
  });

  it("REQ-BIE-006: la constancia de una comunicación asentada, borrada y vuelta a subir con los mismos bytes, no coincide; queda la alerta y el historial en la auditoría", async () => {
    const texto = "Carta documento que se va a tapar";
    const { id, archivo } = await comunicar(belgrano.id, texto);
    const nueva = await borrarYVolverASubir(archivo, texto);

    const verificacion = await verificar(belgrano.id);
    expect(verificacion.integro).toBe(false);
    const [problema, ...otros] = soloDelAlmacen(verificacion);
    expect(otros).toEqual([]);
    expect(problema).toMatchObject({ comprobado: "constancia-de-envio" });
    // El documento y el motivo; la clave, la versión vigente y la registrada van en la alerta y en la auditoría (abajo).
    for (const dato of [id, "se borró y se volvió a subir"]) expect(problema?.detalle).toContain(dato);

    expect(alertas()).toHaveLength(1);
    expect(alertas()[0]).toMatchObject({
      inventarioId: belgrano.id,
      comprobado: "constancia-de-envio",
      documentoId: id,
      clave: archivo.clave,
      motivo: "re-subida-despues-de-un-borrado",
      versionRegistrada: archivo.version,
      versionVigente: nueva,
      otrasEntradas: 2,
    });
    expect(JSON.stringify(alertas())).not.toMatch(/Gómez|DNI|cnrt|Carta documento/);

    const { integro, historiales } = await ultimaAuditoria(belgrano.id);
    expect(integro).toBe(false);
    expect(historiales).toHaveLength(1);
    expect(historiales?.[0]).toMatchObject({
      documentoId: id,
      clave: archivo.clave,
      motivo: "re-subida-despues-de-un-borrado",
      registrada: { version: archivo.version, modificado: expect.stringMatching(/^\d{4}-/) },
      versionVigente: nueva,
      otrasEntradas: 2,
    });
    expect(historiales?.[0]?.historial).toEqual(
      expect.arrayContaining([
        { version: nueva, marcaDeBorrado: false, modificado: expect.stringMatching(/^\d{4}-/) },
        { version: expect.any(String), marcaDeBorrado: true, modificado: expect.stringMatching(/^\d{4}-/) },
      ]),
    );
    // La respuesta dice el motivo; el historial completo queda en la auditoría.
    expect(verificacion).not.toHaveProperty("historiales");
  });

  it("REQ-BIE-006: el PDF de un acta asentada, borrado y vuelto a subir con los mismos bytes, no coincide aunque la huella sea la misma", async () => {
    const nueva = await borrarYVolverASubir(urquiza.archivo, "Acta de TdP Urquiza, firmada");
    const verificacion = await verificar(urquiza.id);
    expect(verificacion.integro).toBe(false);
    expect(soloDelAlmacen(verificacion)).toEqual([
      expect.objectContaining({
        comprobado: "pdf-del-acta",
        detalle: expect.stringMatching(/^PDF del acta aii_.*se borró y se volvió a subir/),
      }),
    ]);
    expect(alertas()).toHaveLength(1);
    expect(alertas()[0]).toMatchObject({
      comprobado: "pdf-del-acta",
      clave: urquiza.archivo.clave,
      motivo: "re-subida-despues-de-un-borrado",
    });
    const { historiales } = await ultimaAuditoria(urquiza.id);
    expect(historiales).toHaveLength(1);
    expect(historiales?.[0]).toMatchObject({
      clave: urquiza.archivo.clave,
      registrada: { version: urquiza.archivo.version },
      versionVigente: nueva,
    });
  });

  it("REQ-BIE-006: una marca de borrado encima de la constancia, u otra versión encima sin marca, tampoco coinciden, cada una con su motivo", async () => {
    const borrada = await comunicar(urquiza.id, "Constancia borrada");
    await marcarBorrado(delReal().directo, borrada.archivo.clave);
    const pisada = await comunicar(urquiza.id, "Constancia pisada");
    const encima = await escribirDirecto(delReal().directo, pisada.archivo.clave, pdf("otra cosa"), {
      tipo: "application/pdf",
    });
    const detalles = soloDelAlmacen(await verificar(urquiza.id)).map((c) => c.detalle);
    expect(detalles).toContainEqual(expect.stringMatching(new RegExp(`${borrada.id}.*marca de borrado`)));
    expect(detalles).toContainEqual(expect.stringMatching(new RegExp(`${pisada.id}.*otras versiones`)));
    const { historiales } = await ultimaAuditoria(urquiza.id);
    expect(historiales).toContainEqual(
      expect.objectContaining({ documentoId: borrada.id, clave: borrada.archivo.clave }),
    );
    expect(historiales).toContainEqual(
      expect.objectContaining({ documentoId: pisada.id, clave: pisada.archivo.clave, versionVigente: encima }),
    );
    const porDocumento = Object.fromEntries(alertas().map((r) => [r.documentoId, r.motivo]));
    expect(porDocumento).toMatchObject({
      [borrada.id]: "borrada-con-retencion",
      [pisada.id]: "otras-versiones-en-la-clave",
    });
  });

  it("REQ-BIE-006: una constancia con más de 100 versiones y marcas no coincide y alerta por el código del tope, sin historial truncado", async () => {
    const { id, archivo } = await comunicar(urquiza.id, "Constancia escrita mil veces");
    for (let n = 0; n < 100; n += 1) {
      await escribirDirecto(delReal().directo, archivo.clave, pdf(`versión ${n}`), { tipo: "application/pdf" });
    }
    const problemas = soloDelAlmacen(await verificar(urquiza.id));
    expect(problemas).toContainEqual(
      expect.objectContaining({
        comprobado: "constancia-de-envio",
        detalle: expect.stringMatching(new RegExp(`${id}.*más de 100 versiones`)),
      }),
    );
    // El detalle no nombra el bucket.
    expect(JSON.stringify(problemas)).not.toContain(delReal().directo.bucket);
    expect(alertas().find((r) => r.documentoId === id)).toMatchObject({ motivo: "demasiadas-versiones" });
    const auditado = (await ultimaAuditoria(urquiza.id)).historiales?.find((h) => h.documentoId === id);
    expect(auditado).toMatchObject({ motivo: "demasiadas-versiones", clave: archivo.clave });
    expect(auditado).not.toHaveProperty("historial");
  });
});

/** Como rechaza S3 un pedido: con el nombre del error y el estado HTTP en `$metadata`. */
const errorDeS3 = (name: string, httpStatusCode: number) =>
  Object.assign(new Error(`${name} de prueba`), { name, $metadata: { httpStatusCode } });

type Auditada = {
  integro?: boolean;
  historiales?: Record<string, unknown>[];
  sinVerificar?: Record<string, unknown>[];
  alterados?: Record<string, unknown>[];
  archivos?: Record<string, unknown>[];
  comprobaciones?: Comprobacion[];
};

/** Lo que auditaron las verificaciones del inventario con esa acción, de la más vieja a la más nueva. */
async function auditadas(id: string, accion: "verificar" | "verificar-incompleta"): Promise<Auditada[]> {
  const { rows } = await sql<{ despues: Auditada }>`
    select despues from auditoria.registro
     where accion = ${accion} and recurso = ${`bienes.inventario-inicial/${id}`}
     order by secuencia`.execute(entorno.dbAdmin);
  return rows.map((r) => r.despues);
}

/** Mientras corre `hacer`, la base rechaza los registros de auditoría de esa acción. */
async function sinPoderAuditar(accion: string, hacer: () => Promise<void>): Promise<void> {
  await sql`create function public.rechazar_de_prueba() returns trigger language plpgsql as
    $$ begin if new.accion = tg_argv[0] then raise exception 'auditoría caída'; end if; return new; end $$`.execute(
    entorno.dbAdmin,
  );
  await sql`create trigger rechazar_de_prueba before insert on auditoria.registro
    for each row execute function public.rechazar_de_prueba(${sql.lit(accion)})`.execute(entorno.dbAdmin);
  try {
    await hacer();
  } finally {
    await sql`drop trigger rechazar_de_prueba on auditoria.registro`.execute(entorno.dbAdmin);
    await sql`drop function public.rechazar_de_prueba()`.execute(entorno.dbAdmin);
  }
}

describe("la verificación que no termina o que no puede ver el historial (T1-356)", () => {
  let inventario: { id: string; archivo: Archivo };
  let otra: { id: string; archivo: Archivo };
  const url = () => `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`;
  let manipulada: Promise<string> | undefined;
  /** El PDF del acta borrado y vuelto a subir. Lo pide cada test que lo necesita; pasa una sola vez. */
  const manipularElActa = () => {
    manipulada ??= borrarYVolverASubir(inventario.archivo, "Acta de TdP Urquiza, sana");
    return manipulada;
  };

  beforeAll(async () => {
    // Base propia: el inventario inicial es uno por línea y los de arriba ya están manipulados.
    await entorno.cerrar();
    entorno = await entornoConLog();
    inventario = await conActa("urquiza", "u1", "Acta de TdP Urquiza, sana");
    await comunicar(inventario.id, "Constancia sana");
    otra = await comunicar(inventario.id, "Constancia que no se puede leer");
  });

  it("REQ-BIE-006: sin s3:ListBucketVersions (AccessDenied 403) la verificación responde «no se pudo verificar», nunca íntegro, con alerta y auditoría", async () => {
    caida = errorDeS3("AccessDenied", 403);
    const verificacion = await verificar(inventario.id);
    expect(verificacion.integro).toBe(false);
    const problemas = soloDelAlmacen(verificacion);
    expect(problemas).toHaveLength(3);
    for (const problema of problemas) {
      expect(problema).toMatchObject({ coincide: false, sinVerificar: true });
      expect(problema.detalle).toMatch(/no se pudo verificar/);
      expect(problema.detalle).toMatch(/permiso/);
      // No afirma una manipulación que no vio.
      expect(problema.detalle).not.toMatch(/se borró|se escribió más de una vez/);
    }
    expect(alertas()).toHaveLength(3);
    expect(alertas()[0]).toMatchObject({
      inventarioId: inventario.id,
      comprobado: "pdf-del-acta",
      documentoId: expect.stringMatching(/^aii_/),
      clave: inventario.archivo.clave,
      motivo: "sin-permiso",
    });
    const auditada = (await auditadas(inventario.id, "verificar")).at(-1);
    expect(auditada).toMatchObject({ integro: false });
    expect(auditada).not.toHaveProperty("historiales");
    expect(auditada?.sinVerificar).toHaveLength(3);
    expect(auditada?.sinVerificar).toContainEqual({
      comprobado: "constancia-de-envio",
      documentoId: otra.id,
      clave: otra.archivo.clave,
      version: otra.archivo.version,
      motivo: "sin-permiso",
    });
  });

  it("REQ-BIE-006: un PDF que ya no coincide por su huella no se tapa con «no se pudo verificar» si además falta el permiso", async () => {
    caida = errorDeS3("AccessDenied", 403);
    fallaAlLeer.set(
      otra.archivo.clave,
      new ErrorDeDominio({ codigo: "huella-no-coincide", titulo: "El archivo no coincide con su huella", estado: 500 }),
    );
    const problema = soloDelAlmacen(await verificar(inventario.id)).find((c) => c.detalle.includes(otra.id));
    expect(problema?.coincide).toBe(false);
    expect(problema).not.toHaveProperty("sinVerificar");
    expect(problema?.detalle).toMatch(/no coincide con su huella/);
    expect(problema?.detalle).toMatch(/no se pudo verificar/);
  });

  it.each([
    ["una firma inválida (403)", "SignatureDoesNotMatch", 403],
    ["una credencial desconocida (403)", "InvalidAccessKeyId", 403],
    ["un almacén que no responde (503)", "SlowDown", 503],
  ])("REQ-BIE-006: %s no se disfraza de falta de permiso: sigue siendo un error", async (_, nombre, estado) => {
    caida = errorDeS3(nombre, estado);
    const antes = await auditadas(inventario.id, "verificar");
    expect((await pedir(USUARIOS.cnrt, url())).statusCode).toBe(500);
    expect(alertas().filter((r) => "motivo" in r)).toEqual([]);
    expect(await auditadas(inventario.id, "verificar")).toEqual(antes);
    expect(await auditadas(inventario.id, "verificar-incompleta")).toEqual([]);
  });

  it("REQ-BIE-006: la manipulación de un PDF queda en la auditoría aunque después falle la lectura de otro, y el error sigue siendo el del otro", async () => {
    // El manipulado es el PDF del acta, que se lee antes que las constancias.
    await manipularElActa();
    const verificadas = await auditadas(inventario.id, "verificar");
    const falla = new Error("connect ECONNREFUSED 127.0.0.1:9000");
    fallaAlLeer.set(otra.archivo.clave, falla);

    await expect(
      verificarInventarioInicial(entorno.dependencias, USUARIOS.colega, inventario.id),
    ).rejects.toMatchObject(errorDelAlmacenCon(otra));

    const incompletas = await auditadas(inventario.id, "verificar-incompleta");
    expect(incompletas).toHaveLength(1);
    expect(incompletas[0]?.historiales).toEqual([
      expect.objectContaining({
        comprobado: "pdf-del-acta",
        clave: inventario.archivo.clave,
        motivo: "re-subida-despues-de-un-borrado",
        otrasEntradas: 2,
        historial: expect.arrayContaining([expect.objectContaining({ marcaDeBorrado: true })]),
      }),
    ]);
    // No terminó: no afirma un resultado, y no hay un `verificar`.
    expect(incompletas[0]).not.toHaveProperty("integro");
    expect(await auditadas(inventario.id, "verificar")).toEqual(verificadas);

    // Por la ruta, lo mismo: 500 y la alerta.
    expect((await pedir(USUARIOS.cnrt, url())).statusCode).toBe(500);
    expect(alertas().find((r) => r.clave === inventario.archivo.clave)).toMatchObject({
      motivo: "re-subida-despues-de-un-borrado",
    });
  });

  it("REQ-BIE-006: una verificación que termina audita la manipulación una sola vez, en su registro `verificar`", async () => {
    await manipularElActa();
    const verificadas = (await auditadas(inventario.id, "verificar")).length;
    const incompletas = (await auditadas(inventario.id, "verificar-incompleta")).length;
    await verificar(inventario.id);
    const despues = await auditadas(inventario.id, "verificar");
    expect(despues).toHaveLength(verificadas + 1);
    expect(despues.at(-1)?.historiales).toHaveLength(1);
    expect(await auditadas(inventario.id, "verificar-incompleta")).toHaveLength(incompletas);
  });

  it("REQ-BIE-006: si la auditoría de la manipulación también falla, el error que sale es el de la lectura y el otro queda en el log", async () => {
    await manipularElActa();
    const falla = new Error("connect ECONNREFUSED 127.0.0.1:9000");
    fallaAlLeer.set(otra.archivo.clave, falla);
    const errores: string[] = [];
    await sinPoderAuditar("verificar-incompleta", async () => {
      await expect(
        verificarInventarioInicial(entorno.dependencias, USUARIOS.colega, inventario.id, {
          error: (_objeto, mensaje) => void errores.push(mensaje ?? ""),
        }),
      ).rejects.toMatchObject(errorDelAlmacenCon(otra));
    });
    expect(errores).toContainEqual(expect.stringMatching(/no se pudo auditar/i));
  });

  it("REQ-BIE-006: si falla el registro `verificar`, la manipulación queda igual en la auditoría", async () => {
    await manipularElActa();
    const incompletas = (await auditadas(inventario.id, "verificar-incompleta")).length;
    await sinPoderAuditar("verificar", async () => {
      expect((await pedir(USUARIOS.cnrt, url())).statusCode).toBe(500);
    });
    expect(await auditadas(inventario.id, "verificar-incompleta")).toHaveLength(incompletas + 1);
  });

  it("REQ-BIE-006: lo que no se pudo verificar por falta de permiso queda en la auditoría aunque después falle la lectura de otro PDF", async () => {
    // Sin permiso no se ve la re-subida de los tests de arriba: lo único visto es que el historial del acta no se deja ver.
    const falla = new Error("connect ECONNREFUSED 127.0.0.1:9000");
    fallaAlListar.set(inventario.archivo.clave, errorDeS3("AccessDenied", 403));
    fallaAlLeer.set(otra.archivo.clave, falla);
    const antes = (await auditadas(inventario.id, "verificar-incompleta")).length;
    await expect(
      verificarInventarioInicial(entorno.dependencias, USUARIOS.colega, inventario.id),
    ).rejects.toMatchObject(errorDelAlmacenCon(otra));
    const despues = await auditadas(inventario.id, "verificar-incompleta");
    expect(despues).toHaveLength(antes + 1);
    expect(despues.at(-1)).toEqual({
      inventarioId: inventario.id,
      sinVerificar: [
        {
          comprobado: "pdf-del-acta",
          documentoId: expect.stringMatching(/^aii_/),
          clave: inventario.archivo.clave,
          version: inventario.archivo.version,
          motivo: "sin-permiso",
        },
      ],
    });
  });
});

describe("la alteración del contenido de un PDF cuando la verificación no termina (T1-356)", () => {
  let inventario: { id: string; archivo: Archivo };
  let constancia: { id: string; archivo: Archivo };
  const sinConexion = new Error("connect ECONNREFUSED 127.0.0.1:9000");
  const huellaNoCoincide = () =>
    new ErrorDeDominio({ codigo: "huella-no-coincide", titulo: "El archivo no coincide con su huella", estado: 500 });
  const noEsta = () => new ErrorDeDominio({ codigo: "no-encontrado", titulo: "Archivo no encontrado", estado: 404 });
  const incompletas = () => auditadas(inventario.id, "verificar-incompleta");
  const delActa = (motivo: string) => ({
    comprobado: "pdf-del-acta",
    documentoId: expect.stringMatching(/^aii_/),
    clave: inventario.archivo.clave,
    version: inventario.archivo.version,
    motivo,
  });

  /** Verifica con el log de la prueba: tiene que salir el del almacén con `pdf`; devuelve las alertas con motivo. */
  async function verificarConError(pdf: { archivo: Archivo }): Promise<Record<string, unknown>[]> {
    const vistas: Record<string, unknown>[] = [];
    await expect(
      verificarInventarioInicial(entorno.dependencias, USUARIOS.colega, inventario.id, {
        error: (objeto) => void vistas.push(objeto as Record<string, unknown>),
      }),
    ).rejects.toMatchObject(errorDelAlmacenCon(pdf));
    return vistas.filter((v) => "motivo" in v);
  }

  /** Los detalles que no coinciden contra el almacén y nombran ese documento. */
  const soloDelAlmacenDe = (verificacion: Verificacion, documentoId: string) =>
    verificacion.comprobaciones
      .filter((c) => c.contra === "almacen" && !c.coincide && c.detalle.includes(documentoId))
      .map((c) => c.detalle);

  /** Los errores de `@crm/archivos` que nombran la clave en su mensaje. */
  const errorConLaClave = (codigo: string, estado: number) =>
    new ErrorDeDominio({
      codigo,
      titulo: "Título del error",
      estado,
      detalle: `Algo pasó con ${inventario.archivo.clave} (versión ${inventario.archivo.version})`,
    });
  const falla = (codigo: string, estado: number) => () =>
    void fallaAlLeer.set(inventario.archivo.clave, errorConLaClave(codigo, estado));

  beforeAll(async () => {
    // Base propia: los historiales de este inventario son sanos, así que lo único alterado es el contenido.
    await entorno.cerrar();
    entorno = await entornoConLog();
    inventario = await conActa("urquiza", "u1", "Acta de TdP Urquiza, con otra huella");
    constancia = await comunicar(inventario.id, "Constancia que viene después");
  });

  it("REQ-BIE-006: la huella del acta que no coincide se alerta y se audita aunque después no se pueda leer una constancia", async () => {
    fallaAlLeer.set(inventario.archivo.clave, huellaNoCoincide());
    fallaAlLeer.set(constancia.archivo.clave, sinConexion);
    const verificadas = await auditadas(inventario.id, "verificar");
    const antes = (await incompletas()).length;

    const vistas = await verificarConError(constancia);
    expect(vistas).toHaveLength(1);
    expect(vistas[0]).toMatchObject({
      inventarioId: inventario.id,
      comprobado: "pdf-del-acta",
      clave: inventario.archivo.clave,
      motivo: "huella-no-coincide",
      versionRegistrada: inventario.archivo.version,
    });

    const despues = await incompletas();
    expect(despues).toHaveLength(antes + 1);
    // La constancia que no se pudo leer no figura: una falla de lectura no es una alteración.
    expect(despues.at(-1)).toEqual({ inventarioId: inventario.id, alterados: [delActa("huella-no-coincide")] });
    expect(await auditadas(inventario.id, "verificar")).toEqual(verificadas);
  });

  it("REQ-BIE-006: el contenido que no coincide se alerta y se audita aunque falle el historial del mismo PDF", async () => {
    fallaAlLeer.set(inventario.archivo.clave, huellaNoCoincide());
    fallaAlListar.set(inventario.archivo.clave, sinConexion);
    const antes = (await incompletas()).length;
    expect(await verificarConError(inventario)).toEqual([expect.objectContaining({ motivo: "huella-no-coincide" })]);
    const despues = await incompletas();
    expect(despues).toHaveLength(antes + 1);
    expect(despues.at(-1)?.alterados).toEqual([delActa("huella-no-coincide")]);
  });

  it("REQ-BIE-006: un PDF que el almacén «no encuentra» y cuyo historial tampoco se puede leer es una falla del almacén, no una alteración", async () => {
    // `leer` da el mismo 404 si falta el bucket: solo el historial dice si lo que falta es la versión.
    fallaAlLeer.set(inventario.archivo.clave, noEsta());
    fallaAlListar.set(inventario.archivo.clave, sinConexion);
    const antes = await incompletas();
    expect(await verificarConError(inventario)).toEqual([]);
    expect(await incompletas()).toEqual(antes);
  });

  it("REQ-BIE-006: un PDF que el almacén «no encuentra», con el historial respondido, se audita aunque después falle otra lectura", async () => {
    fallaAlLeer.set(inventario.archivo.clave, noEsta());
    fallaAlLeer.set(constancia.archivo.clave, sinConexion);
    expect(await verificarConError(constancia)).toEqual([expect.objectContaining({ motivo: "no-encontrado" })]);
    expect((await incompletas()).at(-1)?.alterados).toEqual([delActa("no-encontrado")]);
  });

  it("REQ-BIE-006: una constancia con la versión en blanco en la base no frena la verificación: no coincide, alerta y queda en la auditoría", async () => {
    // A una fila ya cargada solo se llega como dueño de la base y con los triggers apagados, que rechazan el cambio. El
    // `check` de la migración 0009 no lo frena: pide que no sea la cadena vacía, y un espacio no lo es.
    const enBlanco = async (version: string) => {
      const cliente = await entorno.base.pool.connect();
      try {
        await cliente.query("set session_replication_role = replica");
        const { rowCount } = await cliente.query(
          "update bienes.comunicaciones_de_la_huella set constancia_version = $1 where constancia_clave = $2",
          [version, constancia.archivo.clave],
        );
        expect(rowCount).toBe(1);
      } finally {
        await cliente.query("reset session_replication_role");
        cliente.release();
      }
    };
    await enBlanco(" ");
    try {
      const verificacion = await verificar(inventario.id);
      expect(verificacion.integro).toBe(false);
      expect(soloDelAlmacenDe(verificacion, constancia.id)).toEqual([
        `Constancia de la comunicación ${constancia.id}: la versión que guarda la fila está en blanco; ` +
          "el almacén no tiene la versión registrada",
      ]);
      expect((await auditadas(inventario.id, "verificar")).at(-1)?.archivos).toContainEqual({
        comprobado: "constancia-de-envio",
        documentoId: constancia.id,
        clave: constancia.archivo.clave,
        version: " ",
        motivos: ["version-invalida", "no-esta-la-version-registrada"],
      });
      expect(alertas()).toContainEqual(expect.objectContaining({ motivo: "version-invalida" }));
      expect((await auditadas(inventario.id, "verificar")).at(-1)).toMatchObject({ integro: false });
    } finally {
      await enBlanco(constancia.archivo.version);
    }
  });

  it("REQ-BIE-006: si la verificación termina, el contenido alterado se alerta una vez y se audita solo en `verificar`, en sus comprobaciones", async () => {
    fallaAlLeer.set(inventario.archivo.clave, huellaNoCoincide());
    const antes = await incompletas();
    const problemas = soloDelAlmacen(await verificar(inventario.id));
    expect(problemas).toHaveLength(1);
    expect(alertas()).toEqual([expect.objectContaining({ motivo: "huella-no-coincide" })]);
    const auditada = (await auditadas(inventario.id, "verificar")).at(-1);
    expect(auditada).toMatchObject({ integro: false, comprobaciones: expect.arrayContaining(problemas) });
    expect(auditada).not.toHaveProperty("alterados");
    expect(await incompletas()).toEqual(antes);
  });

  it.each<[motivo: string, preparar: () => void, detalle: RegExp]>([
    ["huella-no-coincide", falla("huella-no-coincide", 500), /no coincide con su huella/],
    ["clave-invalida", falla("clave-invalida", 400), /la clave que guarda la fila no es válida/],
    ["clave-de-otro-almacen", falla("clave-de-otro-almacen", 400), /la clave que guarda la fila es de otro almacén/],
    ["version-invalida", falla("version-invalida", 400), /la versión que guarda la fila está en blanco/],
    ["no-encontrado", falla("no-encontrado", 404), /el almacén no encuentra el PDF registrado/],
    ["archivo-sin-huella", falla("archivo-sin-huella", 500), /puede haberse escrito por fuera del almacén/],
    ["otro-archivo", () => void conOtraHuella.add(inventario.archivo.clave), /el almacén tiene otro archivo/],
    [
      "sin-permiso",
      () => void fallaAlListar.set(inventario.archivo.clave, errorDeS3("AccessDenied", 403)),
      /no se pudo verificar su historial/,
    ],
  ])(
    "REQ-BIE-006: con «%s» la respuesta dice el motivo sin la clave ni la versión, que quedan completas en la auditoría y en el log",
    async (motivo, preparar, detalle) => {
      preparar();
      // `verificar` comprueba que el cuerpo no nombre ninguna clave ni versión.
      const [problema, ...otros] = soloDelAlmacen(await verificar(inventario.id));
      expect(otros).toEqual([]);
      expect(problema?.detalle).toMatch(detalle);
      expect(problema?.detalle).toMatch(/^PDF del acta aii_/);
      expect(alertas()).toEqual([
        expect.objectContaining({
          motivo,
          clave: inventario.archivo.clave,
          versionRegistrada: inventario.archivo.version,
        }),
      ]);
      const auditada = (await auditadas(inventario.id, "verificar")).at(-1);
      const { motivo: _, ...elPdf } = delActa(motivo);
      expect(auditada?.archivos).toEqual([
        { ...elPdf, motivos: [motivo] },
        {
          comprobado: "constancia-de-envio",
          documentoId: constancia.id,
          clave: constancia.archivo.clave,
          version: constancia.archivo.version,
          motivos: [],
        },
      ]);
    },
  );

  it("REQ-BIE-006: un error de lectura que nombra la clave (uno que la verificación no reconoce) sale sin ella, y la clave queda en el log", async () => {
    falla("error-nuevo-del-almacen", 500)();
    const respuesta = await pedir(USUARIOS.cnrt, `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`);
    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.json()).toMatchObject({ codigo: "error-nuevo-del-almacen" });
    await sinIdentificadoresDelAlmacen(inventario.id, respuesta.body);
    expect(alertas()).toContainEqual(
      expect.objectContaining({
        inventarioId: inventario.id,
        comprobado: "pdf-del-acta",
        clave: inventario.archivo.clave,
        versionRegistrada: inventario.archivo.version,
        codigo: "error-nuevo-del-almacen",
      }),
    );
  });
});

/** Corre `hacer` con esas columnas de la comunicación reescritas como dueño de la base, y la deja como estaba. */
async function conLaFilaReescrita(
  id: string,
  { clave, version, huella }: Partial<Archivo>,
  hacer: () => Promise<void>,
): Promise<void> {
  const antes = await pdfGuardado(entorno.dbAdmin, id);
  const cliente = await entorno.base.pool.connect();
  const escribir = (a: Archivo) =>
    cliente.query(
      `update bienes.comunicaciones_de_la_huella
          set constancia_clave = $2, constancia_version = $3, constancia_huella = $4 where id = $1`,
      [id, a.clave, a.version, a.huella],
    );
  try {
    await cliente.query("set session_replication_role = replica");
    await escribir({
      clave: clave ?? antes.clave,
      version: version ?? antes.version,
      huella: huella ?? antes.huella,
    });
    await hacer();
  } finally {
    await escribir(antes);
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

describe("un PDF que no se puede leer no corta la verificación, y lo que la esquivaba (T1-372)", () => {
  let inventario: { id: string; archivo: Archivo };
  let primera: { id: string; archivo: Archivo };
  let segunda: { id: string; archivo: Archivo };

  const delAlmacen = (verificacion: Verificacion) =>
    verificacion.comprobaciones
      .filter((c) => c.contra === "almacen")
      .map(({ coincide, sinVerificar }) => ({ coincide, sinVerificar }));
  const SANA = { coincide: true, sinVerificar: undefined };
  const SIN_VERIFICAR = { coincide: false, sinVerificar: true };
  const ALTERADA = { coincide: false, sinVerificar: undefined };
  const ubicacion = ({ clave, version }: Archivo) => ({ clave, version });
  const auditada = async () => (await auditadas(inventario.id, "verificar")).at(-1);

  beforeAll(async () => {
    await entorno.cerrar();
    entorno = await entornoConLog();
    inventario = await conActa("urquiza", "u1", "Acta de TdP Urquiza, legible");
    primera = await comunicar(inventario.id, "Primera constancia");
    // Se leen por hora de registro: con el reloj quieto, el orden entre las dos lo decidiría el id, que es al azar.
    entorno.reloj.avanzar(60_000);
    segunda = await comunicar(inventario.id, "Segunda constancia");
  });

  // El tope de verificaciones por usuario e inventario (T1-294) no es lo que se prueba: cada test tiene su hora.
  beforeEach(() => entorno.reloj.avanzar(3_600_000));

  it.each([
    ["leer el acta", () => fallaAlLeer, "sin-permiso-de-lectura", "AccessDenied", 403],
    [
      "pedir la retención de una versión del acta",
      () => fallaAlListar,
      "historial-no-disponible",
      "NoSuchVersion",
      404,
    ],
  ] as const)(
    "REQ-BIE-006: si el almacén rechaza %s y nada más, las constancias se verifican igual y el acta queda sin verificar, nunca íntegro",
    async (_, donde, motivo, nombre, estado) => {
      donde().set(inventario.archivo.clave, errorDeS3(nombre, estado));
      const verificacion = await verificar(inventario.id);
      expect(verificacion.integro).toBe(false);
      expect(delAlmacen(verificacion)).toEqual([SIN_VERIFICAR, SANA, SANA]);
      expect(alertas()).toEqual([expect.objectContaining({ comprobado: "pdf-del-acta", motivo })]);
      expect(await auditada()).toMatchObject({
        integro: false,
        sinVerificar: [{ comprobado: "pdf-del-acta", clave: inventario.archivo.clave, motivo }],
      });
      expect(await auditada()).not.toHaveProperty("historiales");
    },
  );

  it("REQ-BIE-006: un PDF que el almacén no encuentra no corta la lectura de los demás", async () => {
    fallaAlLeer.set(inventario.archivo.clave, errorDeS3("NoSuchKey", 404));
    const verificacion = await verificar(inventario.id);
    expect(verificacion.integro).toBe(false);
    expect(delAlmacen(verificacion)).toEqual([{ coincide: false, sinVerificar: undefined }, SANA, SANA]);
    expect(soloDelAlmacen(verificacion)[0]?.detalle).toMatch(/no encuentra el PDF registrado/);
  });

  it.each([
    ["la conexión", new Error("connect ECONNREFUSED 127.0.0.1:9000")],
    ["un 503 con los reintentos agotados", errorDeS3("SlowDown", 503)],
    ["el bucket que falta", errorDeS3("NoSuchBucket", 404)],
  ])(
    "REQ-BIE-006: una falla de todo el almacén (%s) corta la verificación: ni íntegro ni alteración",
    async (_, error) => {
      fallaAlLeer.set(inventario.archivo.clave, error);
      const antes = await auditadas(inventario.id, "verificar");
      const respuesta = await pedir(USUARIOS.cnrt, `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`);
      expect(respuesta.statusCode).toBe(500);
      expect(alertas().filter((r) => "motivo" in r)).toEqual([]);
      expect(await auditadas(inventario.id, "verificar")).toEqual(antes);
      expect(await auditadas(inventario.id, "verificar-incompleta")).toEqual([]);
    },
  );

  /** Verifica, tiene que dar un error, y no deja alertas ni registros nuevos. */
  async function cortaSinRegistrar() {
    const registros = async () => [
      await auditadas(inventario.id, "verificar"),
      await auditadas(inventario.id, "verificar-incompleta"),
    ];
    const antes = await registros();
    const respuesta = await pedir(USUARIOS.cnrt, `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`);
    expect(respuesta.statusCode).toBe(500);
    expect(alertas().filter((r) => "motivo" in r)).toEqual([]);
    expect(await registros()).toEqual(antes);
  }

  it.each(CUERPOS_DEL_404)(
    "REQ-BIE-006: un almacén que contesta 404 a todo (%s) corta la verificación: ni una alteración, ni alerta, ni registro",
    async (...respuesta) => {
      await conTodoEn404(respuesta, async (sinNada) => {
        otroAlmacen = sinNada;
        await cortaSinRegistrar();
      });
    },
  );

  it.each(["NotFound", "NoSuchKey"])(
    "REQ-BIE-006: un 404 del listado (%s) corta la verificación aunque el PDF se lea bien",
    async (nombre) => {
      fallaAlListar.set(inventario.archivo.clave, errorDeS3(nombre, 404));
      await cortaSinRegistrar();
    },
  );

  it("REQ-BIE-006: un 404 del acta sin permiso para listar no se confirma como alteración: queda sin verificar", async () => {
    fallaAlLeer.set(inventario.archivo.clave, errorDeS3("NoSuchKey", 404));
    fallaAlListar.set(inventario.archivo.clave, errorDeS3("AccessDenied", 403));
    const verificacion = await verificar(inventario.id);
    expect(verificacion.integro).toBe(false);
    expect(delAlmacen(verificacion)).toEqual([SIN_VERIFICAR, SANA, SANA]);
    expect(alertas()).toEqual([expect.objectContaining({ comprobado: "pdf-del-acta", motivo: "sin-permiso" })]);
  });

  it("REQ-BIE-006: dos constancias con la misma clave y versión se comparan cada una con la huella de su fila", async () => {
    const { clave, version } = primera.archivo;
    await conLaFilaReescrita(segunda.id, { clave, version }, async () => {
      const verificacion = await verificar(inventario.id);
      expect(verificacion.integro).toBe(false);
      expect(delAlmacen(verificacion)).toEqual([SANA, SANA, { coincide: false, sinVerificar: undefined }]);
      const motivos = (await auditada())?.archivos?.map((a) => [a.documentoId, a.motivos]);
      expect(motivos?.slice(1)).toEqual([
        [primera.id, []],
        [segunda.id, ["otro-archivo"]],
      ]);
    });
  });

  it("REQ-BIE-006: una clave de más de 128 KiB en la fila no evita que la alteración quede auditada, termine o no la verificación", async () => {
    const clave = "x".repeat(140 * 1024);
    const recortada = expect.stringMatching(/^x{300}… \(recortado: tiene 143360 caracteres\)$/);
    await conLaFilaReescrita(primera.id, { clave }, async () => {
      const verificacion = await verificar(inventario.id);
      expect(verificacion.integro).toBe(false);
      expect((await auditada())?.archivos).toContainEqual(
        expect.objectContaining({ documentoId: primera.id, clave: recortada, motivos: ["clave-invalida"] }),
      );

      fallaAlLeer.set(segunda.archivo.clave, new Error("connect ECONNREFUSED 127.0.0.1:9000"));
      const respuesta = await pedir(USUARIOS.cnrt, `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`);
      expect(respuesta.statusCode).toBe(500);
      expect((await auditadas(inventario.id, "verificar-incompleta")).at(-1)?.alterados).toEqual([
        expect.objectContaining({ documentoId: primera.id, clave: recortada, motivo: "clave-invalida" }),
      ]);
    });
  });

  it("REQ-BIE-006: un archivo que no subió el sistema (sin su huella en el almacén) no coincide y se audita como una posible escritura por fuera", async () => {
    const clave = `${segunda.archivo.clave.slice(0, -4)}-por-fuera.pdf`;
    const version = await escribirDirecto(delReal().directo, clave, pdf("Segunda constancia"), {
      tipo: "application/pdf",
    });
    await conLaFilaReescrita(segunda.id, { clave, version }, async () => {
      const verificacion = await verificar(inventario.id);
      expect(verificacion.integro).toBe(false);
      expect(delAlmacen(verificacion)).toEqual([SANA, SANA, { coincide: false, sinVerificar: undefined }]);
      const registro = await auditada();
      expect(registro?.archivos?.at(-1)).toMatchObject({ clave, version, motivos: ["archivo-sin-huella"] });
      expect(JSON.stringify(registro)).toContain("puede haberse escrito por fuera del almacén");
      expect(alertas()).toEqual([expect.objectContaining({ motivo: "archivo-sin-huella", documentoId: segunda.id })]);
    });
  });

  it.each([
    ["una versión de 140 KiB", { version: "v".repeat(140 * 1024) }, "version-imposible"],
    ["la versión «..»", { version: ".." }, "version-imposible"],
    [
      "una clave válida que el almacén no acepta por su largo",
      { clave: `bienes/x/${"v".repeat(300)}.pdf` },
      "clave-rechazada",
    ],
  ])(
    "REQ-BIE-006: %s en la fila de una constancia es un problema de ese PDF: no coincide, alerta, se audita, y el otro PDF alterado se ve igual",
    async (_, fila, motivo) => {
      conOtraHuella.add(segunda.archivo.clave);
      await conLaFilaReescrita(primera.id, fila, async () => {
        const verificacion = await verificar(inventario.id);
        expect(verificacion.integro).toBe(false);
        expect(delAlmacen(verificacion).slice(0, 3)).toEqual([SANA, ALTERADA, ALTERADA]);
        expect(alertas()).toContainEqual(expect.objectContaining({ documentoId: primera.id, motivo }));
        expect(alertas()).toContainEqual(expect.objectContaining({ documentoId: segunda.id, motivo: "otro-archivo" }));
        const motivos = Object.fromEntries(
          ((await auditada())?.archivos ?? []).map((a) => [a.documentoId, a.motivos as string[]]),
        );
        expect(motivos[primera.id]).toContain(motivo);
        expect(motivos[segunda.id]).toEqual(["otro-archivo"]);
      });
    },
  );

  it("REQ-BIE-006: un acta en almacenamiento en frío (403 InvalidObjectState) queda sin verificar, con su motivo, y no como una alteración, y la constancia alterada se ve igual", async () => {
    fallaAlLeer.set(inventario.archivo.clave, errorDeS3("InvalidObjectState", 403));
    conOtraHuella.add(segunda.archivo.clave);
    const verificacion = await verificar(inventario.id);
    expect(verificacion.integro).toBe(false);
    expect(delAlmacen(verificacion)).toEqual([SIN_VERIFICAR, SANA, ALTERADA]);
    expect(soloDelAlmacen(verificacion)[0]?.detalle).toMatch(/no se pudo verificar, .*almacenamiento en frío/);
    expect(alertas()).toEqual([
      expect.objectContaining({ comprobado: "pdf-del-acta", motivo: "archivo-en-frio", codigo: "InvalidObjectState" }),
      expect.objectContaining({ documentoId: segunda.id, motivo: "otro-archivo" }),
    ]);
    const registro = await auditada();
    expect(registro).toMatchObject({
      integro: false,
      sinVerificar: [{ comprobado: "pdf-del-acta", motivo: "archivo-en-frio" }],
    });
    expect(registro?.archivos?.map((a) => a.motivos)).toEqual([["archivo-en-frio"], [], ["otro-archivo"]]);
  });

  it("REQ-BIE-006: un 403 de la firma al leer (SignatureDoesNotMatch) corta la verificación, aunque el listado responda: ni sin verificar, ni registro", async () => {
    fallaAlLeer.set(inventario.archivo.clave, errorDeS3("SignatureDoesNotMatch", 403));
    const antes = await auditadas(inventario.id, "verificar");
    const respuesta = await pedir(USUARIOS.cnrt, `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`);
    expect(respuesta.statusCode).toBe(500);
    expect(alertas().filter((r) => "motivo" in r)).toEqual([]);
    expect(await auditadas(inventario.id, "verificar")).toEqual(antes);
  });

  it("REQ-BIE-006: un 400 de todo el almacén corta la verificación aunque su código sea el de una clave o una versión rechazada", async () => {
    fallaAlLeer.set(inventario.archivo.clave, errorDeS3("XMinioInvalidResourceName", 400));
    caida = errorDeS3("ExpiredToken", 400);
    const antes = await auditadas(inventario.id, "verificar-incompleta");
    const respuesta = await pedir(USUARIOS.cnrt, `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`);
    expect(respuesta.statusCode).toBe(500);
    expect(alertas().filter((r) => "motivo" in r)).toEqual([]);
    expect(await auditadas(inventario.id, "verificar-incompleta")).toEqual(antes);
  });

  it("REQ-BIE-006: un valor que solo admite la base, en cualquiera de las filas, no coincide y no da un error", async () => {
    const { rows } = await sql<{ id: string; contenido: string; constancias: string }>`
      select a.id, i.contenido::text, a.constancias::text
        from bienes.actas_de_inventario_inicial a join bienes.inventarios_iniciales i on i.id = a.inventario_id
       where i.id = ${inventario.id}`.execute(entorno.dbAdmin);
    const { id: acta = "", contenido = "", constancias = "" } = rows[0] ?? {};
    // Un número que `jsonb` guarda y que en JavaScript es infinito.
    const conUnInfinito = (json: string) => json.replace("{", '{"de_mas": 1e400, ');
    const inventarios = ["bienes.inventarios_iniciales", inventario.id] as const;
    const actas = ["bienes.actas_de_inventario_inicial", acta] as const;
    const comunicaciones = ["bienes.comunicaciones_de_la_huella", primera.id] as const;
    const SECUENCIA = ["auditoria_secuencia", "9223372036854775807"] as const;
    for (const [[tabla, id], columna, valor] of [
      [inventarios, "empresa_id", " "],
      [inventarios, "congelado_en", "infinity"],
      [inventarios, "fecha_del_acta", "infinity"],
      [inventarios, "contenido", conUnInfinito(contenido)],
      [inventarios, ...SECUENCIA],
      [actas, "constancias", conUnInfinito(constancias)],
      [actas, "cargada_en", "infinity"],
      [actas, ...SECUENCIA],
      [comunicaciones, "registrada_en", "infinity"],
      [comunicaciones, ...SECUENCIA],
    ] as const) {
      await conLaColumnaReescrita(entorno, { tabla, id, columna, valor }, async () => {
        expect((await verificar(inventario.id)).integro, `${tabla}.${columna}`).toBe(false);
      });
    }
  });

  it("REQ-BIE-006: el registro de una verificación no íntegra que entra entero dice lo mismo que la respuesta, con los PDF y lo que no se pudo ver, y nada más", async () => {
    conOtraHuella.add(primera.archivo.clave);
    fallaAlListar.set(segunda.archivo.clave, errorDeS3("AccessDenied", 403));
    const verificacion = await verificar(inventario.id);
    const { archivos, sinVerificar, ...resto } = (await auditada()) ?? {};
    expect(resto).toEqual(verificacion);
    const deLaSegunda = { comprobado: "constancia-de-envio", documentoId: segunda.id, ...ubicacion(segunda.archivo) };
    expect(archivos?.slice(0, 3).map((a) => a.motivos)).toEqual([[], ["otro-archivo"], ["sin-permiso"]]);
    expect(archivos?.[2]).toEqual({ ...deLaSegunda, motivos: ["sin-permiso"] });
    expect(sinVerificar).toEqual([{ ...deLaSegunda, motivo: "sin-permiso" }]);
  });

  it("REQ-BIE-006: una constancia que se carga mientras se verifica se lee sin una transacción abierta, y el inventario da íntegro con ella", async () => {
    let abiertas: string[] | undefined;
    alLeer.set(inventario.archivo.clave, async () => {
      const nueva = await comunicar(inventario.id, "Constancia cargada mientras se verifica");
      alLeer.set(nueva.archivo.clave, async () => {
        abiertas = await transaccionesAbiertas(entorno);
      });
    });
    const verificacion = await verificar(inventario.id);
    expect(verificacion.integro).toBe(true);
    expect(delAlmacen(verificacion)).toEqual([SANA, SANA, SANA, SANA]);
    expect(abiertas).toEqual([]);
  });

  it("REQ-BIE-006: si en cada vuelta se carga otra constancia, la última queda sin verificar en la respuesta, en la auditoría y en la alerta, y no como sana", async () => {
    const cargadas: { id: string; archivo: Archivo }[] = [];
    const cargarOtra = async () => {
      const nueva = await comunicar(inventario.id, `Constancia de la vuelta ${cargadas.length + 1}`);
      cargadas.push(nueva);
      alLeer.set(nueva.archivo.clave, cargarOtra);
    };
    alLeer.set(inventario.archivo.clave, cargarOtra);
    const verificacion = await verificar(inventario.id);
    const sinLeer = cargadas.at(-1) as { id: string; archivo: Archivo };
    // Una por vuelta: se leyeron todas menos la última.
    expect(cargadas).toHaveLength(5);
    expect(verificacion.integro).toBe(false);
    expect(soloDelAlmacen(verificacion)).toEqual([
      {
        comprobado: "constancia-de-envio",
        contra: "almacen",
        coincide: false,
        sinVerificar: true,
        detalle: `Constancia de la comunicación ${sinLeer.id}: no se pudo verificar, no se leyó del almacén`,
      },
    ]);
    const { clave, version } = sinLeer.archivo;
    expect(alertas()).toEqual([
      expect.objectContaining({ inventarioId: inventario.id, documentoId: sinLeer.id, clave, motivo: "no-leido" }),
    ]);
    const registro = await auditada();
    const enElRegistro = { comprobado: "constancia-de-envio", documentoId: sinLeer.id, clave, version };
    expect(registro?.sinVerificar).toEqual([{ ...enElRegistro, motivo: "no-leido" }]);
    expect(registro?.archivos?.filter((a) => (a.motivos as string[]).length > 0)).toEqual([
      { ...enElRegistro, motivos: ["no-leido"] },
    ]);
  });

  it("REQ-BIE-006: con las 31 filas reescritas y todos los PDF manipulados responde 200, no íntegro, y el registro dice de cada uno por qué", async () => {
    const pruebas = async () =>
      (
        await sql<{ id: string; clave: string }>`
          select id, archivo_clave as clave from bienes.actas_de_inventario_inicial where inventario_id = ${inventario.id}
          union all
          select id, constancia_clave from bienes.comunicaciones_de_la_huella where inventario_id = ${inventario.id}`.execute(
          entorno.dbAdmin,
        )
      ).rows;
    for (let hay = (await pruebas()).length; hay < 31; hay += 1) await comunicar(inventario.id, `Constancia ${hay}`);
    const todas = await pruebas();
    await Promise.all(
      todas.map(async ({ clave }) => {
        await marcarBorrado(delReal().directo, clave);
        for (let n = 0; n < 18; n += 1) {
          await escribirDirecto(delReal().directo, clave, pdf(`otra ${n}`), { tipo: "application/pdf" });
        }
      }),
    );
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      // Cada fila, con otra versión y apuntando a un registro que no es el suyo.
      await cliente.query(
        `update bienes.actas_de_inventario_inicial
            set archivo_version = repeat('v', 400), archivo_huella = repeat('0', 64), constancias = '[1, 2, 3]',
                auditoria_secuencia = 1
          where inventario_id = $1`,
        [inventario.id],
      );
      await cliente.query(
        `update bienes.comunicaciones_de_la_huella
            set constancia_version = repeat('v', 400), constancia_huella = repeat('0', 64), medio = 'nota_con_cargo',
                destinatarios = '{bcyl}', fecha_de_envio = '2027-01-01', auditoria_secuencia = 1
          where inventario_id = $1`,
        [inventario.id],
      );
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    const verificacion = await verificar(inventario.id);
    expect(verificacion.integro).toBe(false);
    const registro = await auditada();
    expect(registro?.integro).toBe(false);
    expect(registro?.archivos?.map((a) => a.documentoId).sort()).toEqual(todas.map((p) => p.id).sort());
    for (const { motivos } of registro?.archivos ?? []) expect(motivos).toContain("re-subida-despues-de-un-borrado");
    expect(registro).toHaveProperty("recortado");
    // Lo que no es de un solo PDF no se resume: los registros que se quedaron sin su fila.
    const sinSuFila = verificacion.comprobaciones.filter((c) => c.detalle.includes("no tiene su fila"));
    expect(sinSuFila).toHaveLength(31);
    expect(registro?.comprobaciones).toEqual(expect.arrayContaining(sinSuFila));
  });
});
