// La verificación de la constatación de un reclamo mira el historial de la clave de cada PDF, no solo su huella (T1-372;
// REQ-BIE-007; contrato 9.6.7 y 34.3; ADR 0017): el acta funda el escudo del concesionario, así que un PDF borrado y
// vuelto a subir con los mismos bytes no coincide, alerta y deja su historial en la auditoría. Contra PostgreSQL real,
// atendido con crm_app, y el MinIO de `@crm/archivos/pruebas` (ADR 0006), con la app y su log.
import { randomUUID } from "node:crypto";
import type { AlmacenS3 } from "@crm/archivos";
import { auditar, LIMITES_DE_AUDITORIA } from "@crm/auditoria";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CUERPOS_DEL_404, conTodoEn404 } from "../almacenQueNoEsta.test-utils.ts";
import { verificarConstatacion } from "../aplicacion/index.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  type Entorno,
  levantarAlmacenDePrueba,
  pdfGuardado,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { conLaColumnaReescrita } from "../filaReescrita.test-utils.ts";
import { escribirDirecto, marcarBorrado } from "../s3Directo.test-utils.ts";
import { transaccionesAbiertas } from "../transaccionesAbiertas.test-utils.ts";

const RECLAMOS = "/bienes/reclamos";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let bien: string;
const delReal = () => real as NonNullable<typeof real>;

/** Con qué falla el almacén al leer o al listar esa clave; `*`, cualquiera. */
const fallaAlLeer = new Map<string, Error>();
const fallaAlListar = new Map<string, Error>();
/** Si está, lee y lista este almacén en lugar del de prueba. */
let otroAlmacen: AlmacenS3 | undefined;
/** Se corre una vez, en la primera lectura de esa clave. */
const alLeer = new Map<string, () => Promise<void>>();

const almacen = (): AlmacenS3 => ({
  ...delReal().almacen,
  async leer(referencia) {
    const hacer = alLeer.get(referencia.clave);
    alLeer.delete(referencia.clave);
    await hacer?.();
    const falla = fallaAlLeer.get(referencia.clave);
    if (falla) throw falla;
    return (otroAlmacen ?? delReal().almacen).leer(referencia);
  },
  async versionesDe(clave, opciones) {
    const falla = fallaAlListar.get(clave) ?? fallaAlListar.get("*");
    if (falla) throw falla;
    return (otroAlmacen ?? delReal().almacen).versionesDe(clave, opciones);
  },
});

type Registro = { level: number; [campo: string]: unknown };
let log: Registro[] = [];
/** Las alertas de la verificación, sin el error de la ruta. */
const alertas = () => log.filter((r) => r.level === 50 && "motivo" in r);

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", {
    almacen: almacen(),
    logger: { level: "warn", stream: { write: (linea: string) => void log.push(JSON.parse(linea)) } },
  });
  const cargado = await crear("/bienes/inventario", {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: "c3",
    km: 20,
    estado: "regular",
  });
  bien = cargado.id;
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

beforeEach(() => {
  log = [];
  otroAlmacen = undefined;
  fallaAlLeer.clear();
  fallaAlListar.clear();
  alLeer.clear();
});

const pedir = async (usuario: Usuario, url: string, cuerpo?: object) =>
  entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo ? { payload: cuerpo } : {}),
  });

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
type Documento = { id: string; texto: string; archivo: Archivo };
type Constatado = { id: string; acta: Documento; constancia: Documento };
type Comprobacion = { comprobado: string; contra: string; coincide: boolean; sinVerificar?: boolean; detalle: string };

let numero = 0;
const INSPECTORA = "Ana Pérez";

async function comunicar(reclamoId: string): Promise<Documento> {
  const texto = `Nota con cargo N.º ${++numero}`;
  const { id } = await crear(`${RECLAMOS}/${reclamoId}/constatacion/comunicaciones`, {
    medio: "nota_con_cargo",
    destinatarios: ["cnrt"],
    fechaDeEnvio: "2027-03-12",
    constanciaDeEnvio: comoPdf(texto),
  });
  return { id, texto, archivo: await pdfGuardado(entorno.dbAdmin, id) };
}

/** Un reclamo con su acta de constatación y una comunicación. */
async function constatado(): Promise<Constatado> {
  const { id } = await crear(RECLAMOS, {
    bienId: bien,
    fecha: "2027-03-12",
    referencia: "Nota CNRT GI 12/2027",
    descripcion: "Durmientes en mal estado en el andén",
  });
  const texto = `Acta de constatación N.º ${++numero}`;
  const { constatacion } = await crear(`${RECLAMOS}/${id}/constatacion`, {
    estadoConstatado: "regular",
    constatadaPor: { nombre: INSPECTORA, cargo: "Inspectora de la CNRT" },
    fechaDeConstatacion: "2027-03-12",
    archivo: comoPdf(texto),
  });
  const acta = { id: constatacion.id, texto, archivo: await pdfGuardado(entorno.dbAdmin, constatacion.id) };
  return { id, acta, constancia: await comunicar(id) };
}

const verificacionDe = ({ id }: Constatado) => pedir(USUARIOS.cnrt, `${RECLAMOS}/${id}/verificacion`);

/** Ni la respuesta ni las alertas dicen dónde está guardado un PDF, ni nombran a nadie (Ley 25.326, art. 9). */
async function sinDatosDelAlmacen({ acta, constancia }: Constatado, texto: string) {
  expect(texto).not.toContain(delReal().directo.bucket);
  expect(texto).not.toContain(INSPECTORA);
  for (const { clave, version } of [acta.archivo, constancia.archivo]) {
    const versiones = await delReal()
      .almacen.versionesDe(clave)
      .catch(() => []);
    for (const dato of [clave, version, ...versiones.map((v) => v.version)]) expect(texto).not.toContain(dato);
  }
}

async function verificar(reclamo: Constatado): Promise<{ integro: boolean; comprobaciones: Comprobacion[] }> {
  const respuesta = await verificacionDe(reclamo);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  await sinDatosDelAlmacen(reclamo, respuesta.body);
  await sinDatosDelAlmacen(reclamo, JSON.stringify(alertas()));
  return respuesta.json();
}

type Auditada = {
  integro?: boolean;
  archivos?: Record<string, unknown>[];
  historiales?: Record<string, unknown>[];
  sinVerificar?: Record<string, unknown>[];
  alterados?: Record<string, unknown>[];
  comprobaciones?: Comprobacion[];
};

const TERMINADA = "verificar-constatacion";
const INCOMPLETA = "verificar-constatacion-incompleta";
async function auditadas({ id }: Constatado, accion: typeof TERMINADA | typeof INCOMPLETA): Promise<Auditada[]> {
  const { rows } = await sql<{ despues: Auditada }>`
    select despues from auditoria.registro
     where accion = ${accion} and recurso = ${`bienes.reclamo/${id}`} order by secuencia`.execute(entorno.dbAdmin);
  return rows.map((r) => r.despues);
}

const delAlmacen = ({ comprobaciones }: { comprobaciones: Comprobacion[] }) =>
  comprobaciones.filter((c) => c.contra === "almacen");
const resumen = (verificacion: { comprobaciones: Comprobacion[] }) =>
  delAlmacen(verificacion).map((c) => (c.coincide ? "coincide" : c.sinVerificar ? "sin verificar" : "no coincide"));

/** Lo que haría quien tiene credenciales del bucket: borra el PDF y lo vuelve a subir, con su metadato. */
async function borrarYVolverASubir({ archivo, texto }: Documento): Promise<string> {
  await marcarBorrado(delReal().directo, archivo.clave);
  return escribirDirecto(delReal().directo, archivo.clave, pdf(texto), {
    tipo: "application/pdf",
    sha256: archivo.huella,
  });
}

/** Como rechaza S3 un pedido: con el nombre del error y el estado HTTP en `$metadata`. */
const errorDeS3 = (name: string, httpStatusCode: number) =>
  Object.assign(new Error(`${name} de prueba`), { name, $metadata: { httpStatusCode } });
const SIN_CONEXION = new Error("connect ECONNREFUSED 127.0.0.1:9000");

/** Reescribe una fila como dueño de la base y con los triggers apagados. */
async function reescribir(consulta: string, valores: string[]) {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("set session_replication_role = replica");
    await cliente.query(consulta, valores);
  } finally {
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

/** Reescribe el PDF del acta en la fila. */
async function reescribirElActa({ acta }: Constatado, archivo: Partial<Archivo>) {
  const { clave, version } = { ...acta.archivo, ...archivo };
  await reescribir(
    "update bienes.constataciones_de_reclamo set archivo_clave = $2, archivo_version = $3 where id = $1",
    [acta.id, clave, version],
  );
}

describe("la verificación de la constatación mira el historial de la clave de cada PDF (T1-372)", () => {
  it("REQ-BIE-007: una constatación sana (una sola versión de cada PDF, la registrada) coincide, sin alerta ni historial en la auditoría", async () => {
    const reclamo = await constatado();
    const verificacion = await verificar(reclamo);
    expect(verificacion.integro).toBe(true);
    expect(resumen(verificacion)).toEqual(["coincide", "coincide"]);
    expect(log).toEqual([]);
    const [auditada] = await auditadas(reclamo, TERMINADA);
    expect(auditada?.integro).toBe(true);
    for (const campo of ["historiales", "sinVerificar", "alterados"]) expect(auditada).not.toHaveProperty(campo);
  });

  it.each([
    ["el PDF del acta", "acta", "acta-de-constatacion"],
    ["una constancia de envío", "constancia", "constancia-de-envio"],
  ] as const)(
    "REQ-BIE-007: %s, borrado y vuelto a subir con los mismos bytes, no coincide: alerta y deja su historial en la auditoría",
    async (_, cual, comprobado) => {
      const reclamo = await constatado();
      const documento = reclamo[cual];
      const nueva = await borrarYVolverASubir(documento);
      const verificacion = await verificar(reclamo);
      expect(verificacion.integro).toBe(false);
      const problemas = verificacion.comprobaciones.filter((c) => !c.coincide);
      expect(problemas).toEqual([
        {
          comprobado,
          contra: "almacen",
          coincide: false,
          detalle: expect.stringMatching(new RegExp(`${documento.id}: se borró y se volvió a subir`)),
        },
      ]);
      expect(alertas()).toHaveLength(1);
      expect(alertas()[0]).toMatchObject({
        reclamoId: reclamo.id,
        comprobado,
        documentoId: documento.id,
        motivo: "re-subida-despues-de-un-borrado",
        otrasEntradas: 2,
      });
      const [auditada] = await auditadas(reclamo, TERMINADA);
      expect(auditada?.integro).toBe(false);
      expect(auditada?.historiales).toEqual([
        {
          comprobado,
          documentoId: documento.id,
          clave: documento.archivo.clave,
          motivo: "re-subida-despues-de-un-borrado",
          registrada: { version: documento.archivo.version, modificado: expect.stringMatching(/^\d{4}-/) },
          versionVigente: nueva,
          otrasEntradas: 2,
          historial: expect.arrayContaining([
            { version: nueva, marcaDeBorrado: false, modificado: expect.stringMatching(/^\d{4}-/) },
            { version: expect.any(String), marcaDeBorrado: true, modificado: expect.stringMatching(/^\d{4}-/) },
          ]),
        },
      ]);
    },
  );

  it("REQ-BIE-007: una marca de borrado encima del acta, u otra versión encima de la constancia, tampoco coinciden, cada una con su motivo", async () => {
    const reclamo = await constatado();
    await marcarBorrado(delReal().directo, reclamo.acta.archivo.clave);
    await escribirDirecto(delReal().directo, reclamo.constancia.archivo.clave, pdf("otra cosa"), {
      tipo: "application/pdf",
    });
    expect(resumen(await verificar(reclamo))).toEqual(["no coincide", "no coincide"]);
    expect(alertas().map((a) => a.motivo)).toEqual(["borrada-con-retencion", "otras-versiones-en-la-clave"]);
  });

  it("REQ-BIE-007: un acta con más de 100 versiones y marcas no coincide y alerta por el tope, sin historial y sin reintentar", async () => {
    const reclamo = await constatado();
    const { clave } = reclamo.acta.archivo;
    for (let n = 0; n < 100; n += 1) {
      await escribirDirecto(delReal().directo, clave, pdf(`versión ${n}`), { tipo: "application/pdf" });
    }
    let pedidos = 0;
    const contado = {
      ...almacen(),
      versionesDe: (...pedido: Parameters<AlmacenS3["versionesDe"]>) => {
        if (pedido[0] === clave) pedidos += 1;
        return delReal().almacen.versionesDe(...pedido);
      },
    };
    await verificarConstatacion({ ...entorno.dependencias, almacen: contado }, USUARIOS.colega, reclamo.id);
    // No se reintenta.
    expect(pedidos).toBe(1);
    const verificacion = await verificar(reclamo);
    expect(resumen(verificacion)).toEqual(["no coincide", "coincide"]);
    expect(delAlmacen(verificacion)[0]?.detalle).toMatch(/más de 100 versiones/);
    expect(alertas()).toEqual([expect.objectContaining({ motivo: "demasiadas-versiones", otrasEntradas: null })]);
    const historial = (await auditadas(reclamo, TERMINADA)).at(-1)?.historiales?.[0];
    expect(historial).toMatchObject({ motivo: "demasiadas-versiones", clave });
    expect(historial).not.toHaveProperty("historial");
  });

  it("REQ-BIE-007: un acta con la versión en blanco en la fila no coincide y no da un error", async () => {
    const reclamo = await constatado();
    await reescribirElActa(reclamo, { version: " " });
    const verificacion = await verificacionDe(reclamo);
    expect(verificacion.statusCode, verificacion.body).toBe(200);
    expect(verificacion.json().integro).toBe(false);
    expect(delAlmacen(verificacion.json())[0]).toMatchObject({
      coincide: false,
      detalle:
        `Acta de constatación ${reclamo.acta.id}: la versión que guarda la fila está en blanco; ` +
        "el almacén no tiene la versión registrada",
    });
    expect(alertas().map((a) => a.motivo)).toEqual(["version-invalida", "no-esta-la-version-registrada"]);
  });

  it("REQ-BIE-007: un acta que no subió el sistema (sin su huella en el almacén) no coincide y se audita como una posible escritura por fuera", async () => {
    const reclamo = await constatado();
    const clave = `${reclamo.acta.archivo.clave.slice(0, -4)}-por-fuera.pdf`;
    const version = await escribirDirecto(delReal().directo, clave, pdf(reclamo.acta.texto), {
      tipo: "application/pdf",
    });
    await reescribirElActa(reclamo, { clave, version });
    const verificacion = await verificar(reclamo);
    expect(verificacion.integro).toBe(false);
    expect(resumen(verificacion)).toEqual(["no coincide", "coincide"]);
    expect(alertas()).toEqual([
      expect.objectContaining({ motivo: "archivo-sin-huella", documentoId: reclamo.acta.id }),
    ]);
    expect((await auditadas(reclamo, TERMINADA))[0]?.archivos?.[0]).toMatchObject({
      clave,
      version,
      problema: expect.stringContaining("puede haberse escrito por fuera del almacén"),
    });
  });

  it("REQ-BIE-007: una clave de más de 128 KiB en la fila no evita que la alteración del acta quede auditada", async () => {
    const reclamo = await constatado();
    await reescribirElActa(reclamo, { clave: "x".repeat(140 * 1024) });
    expect((await verificar(reclamo)).integro).toBe(false);
    expect((await auditadas(reclamo, TERMINADA))[0]?.archivos?.[0]).toMatchObject({
      documentoId: reclamo.acta.id,
      clave: expect.stringMatching(/^x{300}… \(recortado: tiene 143360 caracteres\)$/),
    });
  });
});

describe("la verificación de la constatación que no puede ver todo o no termina (T1-372)", () => {
  it("REQ-BIE-007: sin s3:ListBucketVersions responde «no se pudo verificar», nunca íntegro ni como una manipulación", async () => {
    const reclamo = await constatado();
    fallaAlListar.set("*", errorDeS3("AccessDenied", 403));
    const verificacion = await verificar(reclamo);
    expect(verificacion.integro).toBe(false);
    expect(resumen(verificacion)).toEqual(["sin verificar", "sin verificar"]);
    for (const { detalle } of delAlmacen(verificacion)) expect(detalle).toMatch(/no se pudo verificar/);
    expect(alertas().map((a) => a.motivo)).toEqual(["sin-permiso", "sin-permiso"]);
    const [auditada] = await auditadas(reclamo, TERMINADA);
    expect(auditada).not.toHaveProperty("historiales");
    expect(auditada?.sinVerificar).toEqual(
      [reclamo.acta, reclamo.constancia].map(({ id, archivo: { clave, version } }) =>
        expect.objectContaining({ documentoId: id, clave, version, motivo: "sin-permiso" }),
      ),
    );
  });

  it.each([
    ["rechaza leer solo el acta (403)", errorDeS3("AccessDenied", 403), "sin verificar", "sin-permiso-de-lectura"],
    ["no encuentra solo el acta (404)", errorDeS3("NoSuchKey", 404), "no coincide", "no-encontrado"],
  ])(
    "REQ-BIE-007: si el almacén %s, la constancia se verifica igual y no da íntegro",
    async (_, error, acta, motivo) => {
      const reclamo = await constatado();
      fallaAlLeer.set(reclamo.acta.archivo.clave, error);
      const verificacion = await verificar(reclamo);
      expect(verificacion.integro).toBe(false);
      expect(resumen(verificacion)).toEqual([acta, "coincide"]);
      expect(alertas()).toEqual([expect.objectContaining({ documentoId: reclamo.acta.id, motivo })]);
    },
  );

  it.each([
    ["sin conexión al leer", "leer", SIN_CONEXION],
    ["sin conexión al listar", "listar", SIN_CONEXION],
    ["con un 503 al leer", "leer", errorDeS3("SlowDown", 503)],
    ["con la credencial rechazada al listar", "listar", errorDeS3("InvalidAccessKeyId", 403)],
    ["sin el bucket", "leer", errorDeS3("NoSuchBucket", 404)],
  ])(
    "REQ-BIE-007: %s, la verificación da un error: ni íntegro, ni manipulación, ni registro",
    async (_, donde, error) => {
      const reclamo = await constatado();
      (donde === "leer" ? fallaAlLeer : fallaAlListar).set(reclamo.acta.archivo.clave, error);
      expect((await verificacionDe(reclamo)).statusCode).toBe(500);
      expect(alertas()).toEqual([]);
      expect(await auditadas(reclamo, TERMINADA)).toEqual([]);
      expect(await auditadas(reclamo, INCOMPLETA)).toEqual([]);
    },
  );

  it.each(CUERPOS_DEL_404)(
    "REQ-BIE-007: un almacén que contesta 404 a todo (%s) corta la verificación: ni una alteración, ni alerta, ni registro",
    async (...respuesta) => {
      const reclamo = await constatado();
      await conTodoEn404(respuesta, async (sinNada) => {
        otroAlmacen = sinNada;
        expect((await verificacionDe(reclamo)).statusCode).toBe(500);
      });
      expect(alertas()).toEqual([]);
      expect(await auditadas(reclamo, TERMINADA)).toEqual([]);
      expect(await auditadas(reclamo, INCOMPLETA)).toEqual([]);
    },
  );

  it.each(["NotFound", "NoSuchKey"])(
    "REQ-BIE-007: un 404 del listado (%s) corta la verificación aunque el PDF se lea bien",
    async (nombre) => {
      const reclamo = await constatado();
      fallaAlListar.set(reclamo.acta.archivo.clave, errorDeS3(nombre, 404));
      expect((await verificacionDe(reclamo)).statusCode).toBe(500);
      expect(alertas()).toEqual([]);
      expect(await auditadas(reclamo, TERMINADA)).toEqual([]);
      expect(await auditadas(reclamo, INCOMPLETA)).toEqual([]);
    },
  );

  it.each([
    ["bien, la deja sin verificar", undefined, "sin verificar", ["historial-no-disponible"]],
    [
      "con un 404, no coincide",
      errorDeS3("NoSuchVersion", 404),
      "no coincide",
      ["no-encontrado", "historial-no-disponible"],
    ],
  ])(
    "REQ-BIE-007: una versión del acta que se listó y falta al pedir su retención (404 NoSuchVersion), si se lee %s, y la constancia se verifica igual",
    async (_, alLeerla, acta, motivos) => {
      const reclamo = await constatado();
      if (alLeerla) fallaAlLeer.set(reclamo.acta.archivo.clave, alLeerla);
      fallaAlListar.set(reclamo.acta.archivo.clave, errorDeS3("NoSuchVersion", 404));
      const verificacion = await verificar(reclamo);
      expect(verificacion.integro).toBe(false);
      expect(resumen(verificacion)).toEqual([acta, "coincide"]);
      expect(alertas().map((a) => [a.documentoId, a.motivo])).toEqual(motivos.map((m) => [reclamo.acta.id, m]));
    },
  );

  it("REQ-BIE-007: un 404 del acta sin permiso para listar no se confirma como alteración: queda sin verificar", async () => {
    const reclamo = await constatado();
    fallaAlLeer.set(reclamo.acta.archivo.clave, errorDeS3("NoSuchKey", 404));
    fallaAlListar.set("*", errorDeS3("AccessDenied", 403));
    const verificacion = await verificar(reclamo);
    expect(verificacion.integro).toBe(false);
    expect(resumen(verificacion)).toEqual(["sin verificar", "sin verificar"]);
    expect(delAlmacen(verificacion)[0]?.detalle).toMatch(/no encuentra el PDF registrado; no se pudo verificar/);
    expect(alertas().map((a) => a.motivo)).toEqual(["sin-permiso", "sin-permiso"]);
    expect((await auditadas(reclamo, TERMINADA))[0]).not.toHaveProperty("alterados");
  });

  it("REQ-BIE-007: con un almacén que no sabe listar versiones da 503: no da por bueno un PDF sin mirar su historial", async () => {
    const reclamo = await constatado();
    const { versionesDe: _, ...sinHistorial } = almacen();
    await expect(
      verificarConstatacion({ ...entorno.dependencias, almacen: sinHistorial }, USUARIOS.colega, reclamo.id),
    ).rejects.toMatchObject({ codigo: "almacen-sin-historial", estado: 503 });
  });

  it("REQ-BIE-007: lo ya visto, por el historial o por el contenido, se alerta y se audita aunque falle otra lectura, y el error es el de la lectura", async () => {
    const porHistorial = await constatado();
    await borrarYVolverASubir(porHistorial.acta);
    fallaAlLeer.set(porHistorial.constancia.archivo.clave, SIN_CONEXION);
    expect((await verificacionDe(porHistorial)).statusCode).toBe(500);
    expect(alertas()).toEqual([expect.objectContaining({ motivo: "re-subida-despues-de-un-borrado" })]);
    expect(await auditadas(porHistorial, TERMINADA)).toEqual([]);
    expect(await auditadas(porHistorial, INCOMPLETA)).toEqual([
      {
        reclamoId: porHistorial.id,
        historiales: [expect.objectContaining({ documentoId: porHistorial.acta.id, otrasEntradas: 2 })],
      },
    ]);

    const porContenido = await constatado();
    const clave = "exportaciones/bienes/acta.pdf";
    await reescribirElActa(porContenido, { clave });
    fallaAlLeer.set(porContenido.constancia.archivo.clave, SIN_CONEXION);
    expect((await verificacionDe(porContenido)).statusCode).toBe(500);
    expect(await auditadas(porContenido, INCOMPLETA)).toEqual([
      {
        reclamoId: porContenido.id,
        alterados: [
          {
            comprobado: "acta-de-constatacion",
            documentoId: porContenido.acta.id,
            clave,
            version: porContenido.acta.archivo.version,
            motivo: "clave-de-otro-almacen",
          },
        ],
      },
    ]);
    await sinDatosDelAlmacen(porContenido, JSON.stringify(alertas()));
  });

  it("REQ-BIE-007: si tampoco se puede auditar lo visto, sale el error de la lectura y el otro queda en el log, sin la clave", async () => {
    const reclamo = await constatado();
    await borrarYVolverASubir(reclamo.acta);
    fallaAlLeer.set(reclamo.constancia.archivo.clave, SIN_CONEXION);
    const avisos: Record<string, unknown>[] = [];
    await entorno.base.pool.query(`create function public.rechazar_de_prueba() returns trigger language plpgsql as
      $$ begin raise exception 'auditoría caída: %', new.despues; end $$;
      create trigger rechazar_de_prueba before insert on auditoria.registro
        for each row execute function public.rechazar_de_prueba()`);
    try {
      await expect(
        verificarConstatacion(entorno.dependencias, USUARIOS.colega, reclamo.id, {
          error: (objeto, mensaje) => void avisos.push({ ...objeto, mensaje }),
        }),
      ).rejects.toMatchObject({ name: "ErrorDelAlmacen", clave: reclamo.constancia.archivo.clave });
    } finally {
      await entorno.base.pool.query(`drop trigger rechazar_de_prueba on auditoria.registro;
        drop function public.rechazar_de_prueba()`);
    }
    const [aviso, ...otros] = avisos.filter((a) => String(a.mensaje).startsWith("No se pudo auditar lo visto"));
    expect(otros).toEqual([]);
    expect(aviso).toMatchObject({ reclamoId: reclamo.id });
    await sinDatosDelAlmacen(reclamo, JSON.stringify(avisos));
  });

  it("REQ-BIE-007: una constancia que se carga mientras se verifica se lee sin una transacción abierta, y la constatación da íntegra con ella", async () => {
    const reclamo = await constatado();
    let abiertas: string[] | undefined;
    alLeer.set(reclamo.acta.archivo.clave, async () => {
      const { archivo } = await comunicar(reclamo.id);
      alLeer.set(archivo.clave, async () => {
        abiertas = await transaccionesAbiertas(entorno);
      });
    });
    const verificacion = await verificar(reclamo);
    expect(verificacion.integro).toBe(true);
    expect(resumen(verificacion)).toEqual(["coincide", "coincide", "coincide"]);
    expect(abiertas).toEqual([]);
  });

  it("REQ-BIE-007: si en cada vuelta se carga otra constancia, la última queda sin verificar en la respuesta, en la auditoría y en la alerta", async () => {
    const reclamo = await constatado();
    const cargadas: Documento[] = [];
    const cargarOtra = async () => {
      const nueva = await comunicar(reclamo.id);
      cargadas.push(nueva);
      alLeer.set(nueva.archivo.clave, cargarOtra);
    };
    alLeer.set(reclamo.acta.archivo.clave, cargarOtra);
    const verificacion = await verificar(reclamo);
    const sinLeer = cargadas.at(-1) as Documento;
    // Una por vuelta: se leyeron todas menos la última.
    expect(cargadas).toHaveLength(5);
    expect(verificacion.integro).toBe(false);
    expect(verificacion.comprobaciones.filter((c) => !c.coincide)).toEqual([
      {
        comprobado: "constancia-de-envio",
        contra: "almacen",
        coincide: false,
        sinVerificar: true,
        detalle: `Constancia de la comunicación ${sinLeer.id}: no se pudo verificar, no se leyó del almacén`,
      },
    ]);
    expect(alertas()).toEqual([
      expect.objectContaining({ reclamoId: reclamo.id, documentoId: sinLeer.id, motivo: "no-leido" }),
    ]);
    const [auditada] = await auditadas(reclamo, TERMINADA);
    const { clave, version } = sinLeer.archivo;
    const enElRegistro = { comprobado: "constancia-de-envio", documentoId: sinLeer.id, clave, version };
    expect(auditada?.sinVerificar).toEqual([{ ...enElRegistro, motivo: "no-leido" }]);
    expect(auditada?.archivos?.filter((a) => a.problema !== null)).toEqual([
      { ...enElRegistro, problema: "no se pudo verificar, no se leyó del almacén" },
    ]);
  });
});

describe("una fila reescrita no corta la verificación de la constatación (T1-372)", () => {
  /** Un reclamo con su constancia borrada y vuelta a subir: lo que tiene que verse igual en cada caso. */
  let reclamo: Constatado;
  const EN_LA_CONSTANCIA = "re-subida-despues-de-un-borrado";
  const enElActa = (columna: string, valor: string) => ({
    tabla: "bienes.constataciones_de_reclamo",
    id: reclamo.acta.id,
    columna,
    valor,
  });
  const ultima = async () => (await auditadas(reclamo, TERMINADA)).at(-1);

  beforeAll(async () => {
    reclamo = await constatado();
    await borrarYVolverASubir(reclamo.constancia);
  });

  it.each([
    ["una versión de 140 KiB", "archivo_version", "v".repeat(140 * 1024), "version-imposible"],
    ["la versión «..»", "archivo_version", "..", "version-imposible"],
    ["la versión «a/../b»", "archivo_version", "a/../b", "version-imposible"],
    [
      "una clave válida que el almacén no acepta por su largo",
      "archivo_clave",
      `bienes/x/${"v".repeat(300)}.pdf`,
      "clave-rechazada",
    ],
  ])(
    "REQ-BIE-007: %s en la fila del acta es un problema de ese PDF: no coincide, alerta, se audita, y el otro PDF manipulado se ve igual",
    async (_, columna, valor, motivo) => {
      await conLaColumnaReescrita(entorno, enElActa(columna, valor), async () => {
        const verificacion = await verificar(reclamo);
        expect(verificacion.integro).toBe(false);
        expect(resumen(verificacion)).toEqual(["no coincide", "no coincide"]);
        expect(JSON.stringify([verificacion, alertas()])).not.toContain("v".repeat(20));
        const motivos = (id: string) => alertas().flatMap((a) => (a.documentoId === id ? [a.motivo] : []));
        expect(motivos(reclamo.acta.id)).toContain(motivo);
        expect(motivos(reclamo.constancia.id)).toEqual([EN_LA_CONSTANCIA]);
        const auditada = await ultima();
        expect(auditada?.archivos?.[0]).toMatchObject({
          documentoId: reclamo.acta.id,
          problema: expect.stringContaining("que guarda la fila"),
        });
        expect(auditada?.historiales?.map((h) => h.documentoId)).toContain(reclamo.constancia.id);
      });
    },
  );

  it("REQ-BIE-007: la versión de una marca de borrado en la fila del acta, que el almacén no deja leer (405), tampoco corta", async () => {
    const otro = await constatado();
    await marcarBorrado(delReal().directo, otro.acta.archivo.clave);
    const marca = (await delReal().almacen.versionesDe(otro.acta.archivo.clave)).find((v) => v.marcaDeBorrado);
    await reescribirElActa(otro, { version: marca?.version });
    expect(resumen(await verificar(otro))).toEqual(["no coincide", "coincide"]);
    expect(alertas().map((a) => a.motivo)).toEqual(["version-de-una-marca-de-borrado", "borrada-con-retencion"]);
  });

  it("REQ-BIE-007: una clave que el almacén no acepta ni para listarla (400) no coincide, con los dos motivos, y se sigue con los demás", async () => {
    const { id, archivo } = reclamo.acta;
    fallaAlLeer.set(archivo.clave, errorDeS3("KeyTooLongError", 400));
    fallaAlListar.set(archivo.clave, errorDeS3("KeyTooLongError", 400));
    expect(resumen(await verificar(reclamo))).toEqual(["no coincide", "no coincide"]);
    expect(alertas().map((a) => [a.documentoId, a.motivo])).toEqual([
      [id, "clave-rechazada"],
      [id, "historial-rechazado"],
      [reclamo.constancia.id, EN_LA_CONSTANCIA],
    ]);
  });

  it("REQ-BIE-007: un 400 que no dice qué no acepta el almacén deja ese PDF sin verificar, con su código en la alerta, y no como una alteración", async () => {
    fallaAlLeer.set(reclamo.acta.archivo.clave, errorDeS3("InvalidRequest", 400));
    expect(resumen(await verificar(reclamo))).toEqual(["sin verificar", "no coincide"]);
    expect(alertas()).toEqual([
      expect.objectContaining({ documentoId: reclamo.acta.id, motivo: "pedido-rechazado", codigo: "InvalidRequest" }),
      expect.objectContaining({ documentoId: reclamo.constancia.id, motivo: EN_LA_CONSTANCIA }),
    ]);
    expect((await ultima())?.sinVerificar).toEqual([
      expect.objectContaining({ documentoId: reclamo.acta.id, motivo: "pedido-rechazado" }),
    ]);
  });

  it("REQ-BIE-007: un acta en almacenamiento en frío (403 InvalidObjectState) queda sin verificar, con su motivo, y no como una alteración, y la constancia manipulada se ve igual", async () => {
    fallaAlLeer.set(reclamo.acta.archivo.clave, errorDeS3("InvalidObjectState", 403));
    const verificacion = await verificar(reclamo);
    expect(verificacion.integro).toBe(false);
    expect(resumen(verificacion)).toEqual(["sin verificar", "no coincide"]);
    expect(delAlmacen(verificacion)[0]?.detalle).toMatch(/no se pudo verificar, .*almacenamiento en frío/);
    expect(alertas()).toEqual([
      expect.objectContaining({
        documentoId: reclamo.acta.id,
        motivo: "archivo-en-frio",
        codigo: "InvalidObjectState",
      }),
      expect.objectContaining({ documentoId: reclamo.constancia.id, motivo: EN_LA_CONSTANCIA }),
    ]);
    const auditada = await ultima();
    expect(auditada?.sinVerificar).toEqual([
      expect.objectContaining({ documentoId: reclamo.acta.id, motivo: "archivo-en-frio" }),
    ]);
    expect(auditada?.historiales?.map((h) => h.documentoId)).toEqual([reclamo.constancia.id]);
  });

  it.each([
    ["una firma que no coincide", "SignatureDoesNotMatch"],
    ["una clave de acceso que no existe", "InvalidAccessKeyId"],
    ["una credencial vencida", "ExpiredToken"],
    ["el reloj corrido", "RequestTimeTooSkewed"],
    ["un código que no se conoce", "OtroRechazo"],
  ])(
    "REQ-BIE-007: un 403 al leer por %s corta la verificación, aunque el listado responda: ni sin verificar, ni registro",
    async (_, codigo) => {
      const antes = [await auditadas(reclamo, TERMINADA), await auditadas(reclamo, INCOMPLETA)];
      fallaAlLeer.set(reclamo.acta.archivo.clave, errorDeS3(codigo, 403));
      expect((await verificacionDe(reclamo)).statusCode).toBe(500);
      expect(alertas()).toEqual([]);
      expect([await auditadas(reclamo, TERMINADA), await auditadas(reclamo, INCOMPLETA)]).toEqual(antes);
    },
  );

  it("REQ-BIE-007: un 403 InvalidObjectState que también da el listado corta la verificación: ni sin verificar, ni registro", async () => {
    const antes = [await auditadas(reclamo, TERMINADA), await auditadas(reclamo, INCOMPLETA)];
    fallaAlLeer.set(reclamo.acta.archivo.clave, errorDeS3("InvalidObjectState", 403));
    fallaAlListar.set("*", errorDeS3("InvalidObjectState", 403));
    expect((await verificacionDe(reclamo)).statusCode).toBe(500);
    expect(alertas()).toEqual([]);
    expect([await auditadas(reclamo, TERMINADA), await auditadas(reclamo, INCOMPLETA)]).toEqual(antes);
  });

  it.each([
    ["una credencial vencida", errorDeS3("ExpiredToken", 400), errorDeS3("ExpiredToken", 400)],
    ["otra región", errorDeS3("AuthorizationHeaderMalformed", 400), errorDeS3("AuthorizationHeaderMalformed", 400)],
    ["un rechazo que también da el listado", errorDeS3("XMinioInvalidResourceName", 400), errorDeS3("BadRequest", 400)],
    [
      "un 400 con los reintentos agotados",
      Object.assign(new Error("RequestTimeout de prueba"), {
        name: "RequestTimeout",
        $metadata: { httpStatusCode: 400, attempts: 3 },
      }),
      undefined,
    ],
  ])(
    "REQ-BIE-007: un 400 de todo el almacén (%s) corta la verificación: ni íntegro, ni alteración, ni registro",
    async (_, alLeerlo, alListarlo) => {
      const antes = [await auditadas(reclamo, TERMINADA), await auditadas(reclamo, INCOMPLETA)];
      fallaAlLeer.set(reclamo.acta.archivo.clave, alLeerlo);
      if (alListarlo) fallaAlListar.set("*", alListarlo);
      expect((await verificacionDe(reclamo)).statusCode).toBe(500);
      expect(alertas()).toEqual([]);
      expect([await auditadas(reclamo, TERMINADA), await auditadas(reclamo, INCOMPLETA)]).toEqual(antes);
    },
  );

  it("REQ-BIE-007: un instante o una secuencia que solo admite la base, en cualquiera de las filas, no coincide y no da un error", async () => {
    const sano = await constatado();
    const { constatacion } = await crear(`${RECLAMOS}/${sano.id}/constatacion/confirmacion`, {}, USUARIOS.colega);
    const filas = [
      ["bienes.constataciones_de_reclamo", sano.acta.id, "cargada_en"],
      ["bienes.confirmaciones_de_constatacion", constatacion.confirmacion.id, "confirmada_en"],
      ["bienes.comunicaciones_de_constatacion", sano.constancia.id, "registrada_en"],
    ] as const;
    expect((await verificar(sano)).integro).toBe(true);
    for (const [tabla, id, instante] of filas) {
      for (const [columna, valor] of [
        [instante, "infinity"],
        ["auditoria_secuencia", "9223372036854775807"],
      ] as const) {
        await conLaColumnaReescrita(entorno, { tabla, id, columna, valor }, async () => {
          const { integro, comprobaciones } = await verificar(sano);
          expect(integro, `${tabla}.${columna}`).toBe(false);
          expect(comprobaciones.filter((c) => !c.coincide)).toHaveLength(1);
        });
      }
    }
    // Las del reclamo no están en el registro encadenado: no se comparan, y tampoco dan un error.
    for (const [columna, valor] of [
      ["registrado_en", "infinity"],
      ["fecha", "5874897-12-31"],
    ] as const) {
      const fila = { tabla: "bienes.reclamos_de_la_ac", id: sano.id, columna, valor };
      await conLaColumnaReescrita(entorno, fila, async () => void (await verificar(sano)));
    }
  });

  it("REQ-BIE-007: lo que se vio en el PDF que nombraba la fila del acta queda en el registro aunque la fila vuelva a su valor antes de terminar", async () => {
    const sano = await constatado();
    const { constancia } = reclamo;
    // La fila apunta a la constancia manipulada de otro reclamo y vuelve a su acta mientras se lee la constancia propia.
    await reescribirElActa(sano, constancia.archivo);
    alLeer.set(sano.constancia.archivo.clave, () => reescribirElActa(sano, {}));
    const verificacion = await verificar(sano);
    // Como la del inventario: la respuesta es la de la última foto, que está sana.
    expect(verificacion.integro).toBe(true);
    expect(alertas().map((a) => a.motivo)).toEqual(["otro-archivo", EN_LA_CONSTANCIA]);
    const [auditada] = await auditadas(sano, TERMINADA);
    const { clave, version } = constancia.archivo;
    expect(auditada).toMatchObject({
      integro: true,
      historiales: [{ documentoId: sano.acta.id, clave, motivo: EN_LA_CONSTANCIA }],
      alterados: [{ documentoId: sano.acta.id, clave, version, motivo: "otro-archivo" }],
    });
  });
});

describe("el registro de la verificación entra en la auditoría con muchas comunicaciones (T1-372)", () => {
  /** El acta y `cuantas` constancias. */
  async function conComunicaciones(cuantas: number): Promise<Constatado & { documentos: Documento[] }> {
    const reclamo = await constatado();
    const documentos = [reclamo.acta, reclamo.constancia];
    while (documentos.length <= cuantas) documentos.push(await comunicar(reclamo.id));
    return { ...reclamo, documentos };
  }

  /** De a pocos a la vez: son miles de escrituras. */
  async function enTandas<T>(cosas: readonly T[], hacer: (cosa: T) => Promise<unknown>): Promise<void> {
    for (let n = 0; n < cosas.length; n += 8) await Promise.all(cosas.slice(n, n + 8).map(hacer));
  }

  /** Borra cada PDF y lo vuelve a subir `veces` veces: `veces` + 1 entradas además de la registrada. */
  const manipular = (documentos: readonly Documento[], veces: number) =>
    enTandas(documentos, async (documento) => {
      await borrarYVolverASubir(documento);
      for (let n = 1; n < veces; n += 1) {
        await escribirDirecto(delReal().directo, documento.archivo.clave, pdf(`otra ${n}`), {
          tipo: "application/pdf",
        });
      }
    });

  const bytesDe = (registro: unknown) => Buffer.byteLength(JSON.stringify(registro));
  type Recortado = { entradasDelHistorial?: { habia: number; guardadas: number } };
  const recortadoDe = (registro?: Auditada) => (registro as { recortado?: Recortado } | undefined)?.recortado;

  it("REQ-BIE-007: con 60 comunicaciones y 30 entradas de más en cada PDF responde 200, no íntegro, y el registro dice cuántas entradas había y cuántas se guardaron", async () => {
    const reclamo = await conComunicaciones(60);
    await manipular(reclamo.documentos, 29);
    const verificacion = await verificar(reclamo);
    expect(verificacion.integro).toBe(false);
    expect(resumen(verificacion)).toEqual(reclamo.documentos.map(() => "no coincide"));

    const registros = await auditadas(reclamo, TERMINADA);
    expect(registros).toHaveLength(1);
    expect(await auditadas(reclamo, INCOMPLETA)).toEqual([]);
    const [auditada] = registros;
    expect(bytesDe(auditada)).toBeLessThanOrEqual(LIMITES_DE_AUDITORIA.bytes);
    // Ningún documento ni motivo se recorta, y de cada uno queda la primera marca de borrado.
    expect(auditada?.comprobaciones).toEqual(verificacion.comprobaciones);
    const historiales = auditada?.historiales ?? [];
    expect(historiales.map((h) => h.documentoId).sort()).toEqual(reclamo.documentos.map((d) => d.id).sort());
    let guardadas = 0;
    for (const { motivo, otrasEntradas, historial } of historiales) {
      expect([motivo, otrasEntradas]).toEqual(["re-subida-despues-de-un-borrado", 30]);
      expect(historial).toContainEqual(expect.objectContaining({ marcaDeBorrado: true }));
      guardadas += (historial as unknown[]).length;
    }
    expect(recortadoDe(auditada)).toEqual({ entradasDelHistorial: { habia: 61 * 30, guardadas } });
    expect(guardadas).toBeLessThan(61 * 30);
  }, 240_000);

  /** Suma comunicaciones sanas por SQL, cada una con su registro encadenado; comparten el PDF de la que ya está. */
  async function sumarPorSql({ constancia }: Constatado, cuantas: number): Promise<void> {
    await entorno.dbAdmin.transaction().execute(async (trx) => {
      const { rows } = await sql<{ actor: string; accion: string; recurso: string; despues: Record<string, unknown> }>`
        select r.actor, r.accion, r.recurso, r.despues from auditoria.registro r
          join bienes.comunicaciones_de_constatacion m on m.auditoria_secuencia = r.secuencia
         where m.id = ${constancia.id}`.execute(trx);
      const [registrada] = rows;
      if (!registrada) throw new Error("La comunicación no tiene su registro");
      for (let n = 0; n < cuantas; n += 1) {
        const comunicacionId = `ccc_${randomUUID()}`;
        const despues = { ...registrada.despues, comunicacionId };
        const { secuencia, huella } = await auditar<TablasDeBienes>(trx, { ...registrada, despues });
        await sql`
          insert into bienes.comunicaciones_de_constatacion
          select (jsonb_populate_record(m, jsonb_build_object(
                   'id', ${comunicacionId}::text, 'auditoria_secuencia', ${secuencia}::bigint,
                   'auditoria_huella', ${huella}::text))).*
            from bienes.comunicaciones_de_constatacion m where m.id = ${constancia.id}`.execute(trx);
      }
    });
  }

  it("REQ-BIE-007: un reclamo sano con más comunicaciones que las que entran enteras responde 200, íntegro, y el registro resumido dice que todas coinciden y qué se resumió", async () => {
    const reclamo = await constatado();
    await sumarPorSql(reclamo, 174);
    const verificacion = await verificar(reclamo);
    expect(verificacion.integro).toBe(true);
    expect(resumen(verificacion)).toEqual(Array.from({ length: 176 }, () => "coincide"));
    expect(alertas()).toEqual([]);
    const [auditada] = await auditadas(reclamo, TERMINADA);
    expect(auditada).toMatchObject({ reclamoId: reclamo.id, integro: true, comprobaciones: [] });
    expect(bytesDe(auditada)).toBeLessThanOrEqual(LIMITES_DE_AUDITORIA.bytes);
    expect(new Set(auditada?.archivos?.map((a) => a.documentoId)).size).toBe(176);
    for (const archivo of auditada?.archivos ?? []) {
      expect(archivo.motivos).toEqual([]);
      expect(archivo).not.toHaveProperty("contraElRegistro");
    }
    expect(recortadoDe(auditada)).toEqual({
      comprobaciones: { habia: 176 * 2, guardadas: 0 },
      resumen: expect.stringMatching(/motivos vacío y sin contraElRegistro, coincide/),
    });
  }, 60_000);

  it("REQ-BIE-007: con 165 comunicaciones, casi todas las que entran sin manipulación, también entra con todos los PDF manipulados o sin poder verse, termine o no", async () => {
    const reclamo = await conComunicaciones(165);
    expect((await verificar(reclamo)).integro).toBe(true);
    const ids = reclamo.documentos.map((d) => d.id).sort();
    const losDe = (registro?: Auditada) => (registro?.archivos ?? []).map((a) => a.documentoId).sort();

    fallaAlListar.set("*", errorDeS3("AccessDenied", 403));
    expect(resumen(await verificar(reclamo))).toEqual(ids.map(() => "sin verificar"));
    const sinPermiso = (await auditadas(reclamo, TERMINADA)).at(-1);
    expect(losDe(sinPermiso)).toEqual(ids);
    for (const { motivos } of sinPermiso?.archivos ?? []) expect(motivos).toEqual(["sin-permiso"]);
    fallaAlListar.clear();

    await manipular(reclamo.documentos, 1);
    // Además, una fila que no es la que se registró.
    const { id: reescrita } = reclamo.constancia;
    await reescribir("update bienes.comunicaciones_de_constatacion set medio = 'correo_electronico' where id = $1", [
      reescrita,
    ]);
    const verificacion = await verificar(reclamo);
    expect(verificacion.integro).toBe(false);
    expect(resumen(verificacion)).toEqual(ids.map(() => "no coincide"));
    const manipulada = (await auditadas(reclamo, TERMINADA)).at(-1);
    expect(manipulada).toMatchObject({ reclamoId: reclamo.id, integro: false });
    expect(bytesDe(manipulada)).toBeLessThanOrEqual(LIMITES_DE_AUDITORIA.bytes);
    expect(losDe(manipulada)).toEqual(ids);
    for (const archivo of manipulada?.archivos ?? []) {
      expect(archivo).toMatchObject({
        clave: expect.stringMatching(/^bienes\/.*\.pdf$/),
        motivos: ["re-subida-despues-de-un-borrado"],
        historial: { otrasEntradas: 2, entradas: [expect.anything(), expect.anything()] },
      });
    }
    const malRegistrados = manipulada?.archivos?.filter((a) => "contraElRegistro" in a);
    expect(malRegistrados).toEqual([
      expect.objectContaining({ documentoId: reescrita, contraElRegistro: expect.stringMatching(/: medio$/) }),
    ]);
    // Entraron todas las entradas; lo que se resumió, las comprobaciones, queda dicho.
    expect(recortadoDe(manipulada)).toEqual({
      comprobaciones: { habia: 166 * 2, guardadas: 0 },
      resumen: expect.any(String),
    });

    // Si después falla una lectura, lo ya visto también entra.
    fallaAlLeer.set(reclamo.documentos.at(-1)?.archivo.clave ?? "", SIN_CONEXION);
    expect((await verificacionDe(reclamo)).statusCode).toBe(500);
    const [incompleta, ...otras] = await auditadas(reclamo, INCOMPLETA);
    expect(otras).toEqual([]);
    expect(incompleta).toMatchObject({ reclamoId: reclamo.id });
    expect(incompleta).not.toHaveProperty("integro");
  }, 240_000);
});
