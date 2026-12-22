// La verificación del inventario inicial mira el historial de la clave de cada PDF, no solo su huella (T1-356;
// REQ-BIE-006; contrato 5.4.2 y 34.3; ADR 0017): el PDF de un acta ya asentada, o la constancia de una comunicación, que
// se borró y se volvió a subir con los mismos bytes no coincide, deja una alerta y su historial en la auditoría. Contra
// PostgreSQL real y el MinIO de `@crm/archivos/pruebas` (ADR 0006), con la app y su log.
import type { AlmacenS3 } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { verificarInventarioInicial } from "../aplicacion/inventarioInicial.ts";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { escribirDirecto, marcarBorrado } from "../s3Directo.test-utils.ts";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
const delReal = () => real as NonNullable<typeof real>;

/** Si está, `versionesDe` falla así: un almacén caído después de leer los PDF. */
let caida: Error | undefined;

const almacen = (): AlmacenS3 => ({
  ...delReal().almacen,
  async versionesDe(clave, opciones) {
    if (caida) throw caida;
    return delReal().almacen.versionesDe(clave, opciones);
  },
});

type Registro = { level: number; msg?: string; [campo: string]: unknown };
/** Lo que escribió el log de la app (pino): 50 es `error`. */
let log: Registro[] = [];
const alertas = () => log.filter((r) => r.level === 50);

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", {
    almacen: almacen(),
    logger: { level: "warn", stream: { write: (linea: string) => void log.push(JSON.parse(linea)) } },
  });
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

beforeEach(() => {
  log = [];
  caida = undefined;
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
type Comprobacion = { comprobado: string; contra: string; coincide: boolean; detalle: string };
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
  const { id } = await crear(INVENTARIOS_INICIALES, {
    linea,
    fechaDelActa: "2027-03-10",
    referenciaDelActa: `Acta de TdP ${linea} N.º 1`,
  });
  const { archivo } = await crear(`${INVENTARIOS_INICIALES}/${id}/acta`, {
    archivo: comoPdf(texto),
    constancias: [
      { parte: "concesionario", representante: "Juan Gómez, DNI 20111222", cargo: "Apoderado", fecha: "2027-03-10" },
      { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
      { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
    ],
  });
  return { id, archivo };
}

async function comunicar(id: string, texto: string): Promise<{ id: string; archivo: Archivo }> {
  const comunicada = await crear(`${INVENTARIOS_INICIALES}/${id}/comunicaciones`, {
    medio: "carta_documento",
    destinatarios: ["cnrt"],
    fechaDeEnvio: "2027-03-12",
    constanciaDeEnvio: comoPdf(texto),
  });
  return { id: comunicada.id, archivo: comunicada.constanciaDeEnvio };
}

async function verificar(id: string): Promise<Verificacion> {
  const respuesta = await pedir(USUARIOS.cnrt, `${INVENTARIOS_INICIALES}/${id}/verificacion`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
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
    // El motivo, la versión vigente y la registrada.
    for (const dato of [archivo.clave, "se borró y se volvió a subir", nueva, archivo.version]) {
      expect(problema?.detalle).toContain(dato);
    }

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
      expect.objectContaining({ comprobado: "pdf-del-acta", detalle: expect.stringContaining(nueva) }),
    ]);
    expect(alertas()).toHaveLength(1);
    expect(alertas()[0]).toMatchObject({
      comprobado: "pdf-del-acta",
      clave: urquiza.archivo.clave,
      motivo: "re-subida-despues-de-un-borrado",
    });
    expect((await ultimaAuditoria(urquiza.id)).historiales).toHaveLength(1);
  });

  it("REQ-BIE-006: una marca de borrado encima de la constancia, u otra versión encima sin marca, tampoco coinciden, cada una con su motivo", async () => {
    const borrada = await comunicar(urquiza.id, "Constancia borrada");
    await marcarBorrado(delReal().directo, borrada.archivo.clave);
    const pisada = await comunicar(urquiza.id, "Constancia pisada");
    const encima = await escribirDirecto(delReal().directo, pisada.archivo.clave, pdf("otra cosa"), {
      tipo: "application/pdf",
    });
    const detalles = soloDelAlmacen(await verificar(urquiza.id)).map((c) => c.detalle);
    expect(detalles).toContainEqual(expect.stringMatching(new RegExp(`${borrada.archivo.clave}.*marca de borrado`)));
    expect(detalles).toContainEqual(expect.stringMatching(new RegExp(`${pisada.archivo.clave}.*${encima}`)));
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
        detalle: expect.stringMatching(new RegExp(`${archivo.clave}.*más de 100 versiones`)),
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
