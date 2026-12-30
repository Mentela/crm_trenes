// Exportación completa de punta a punta (REQ-PLA-011; técnico 9.2.6; ADR 0015 y 0016; T1-61): la API en el proceso
// del test y el worker levantado como proceso aparte (`apps/worker/src/principal.ts`, sin importarlo), contra la misma
// base efímera y un MinIO de prueba (ADR 0006: PostgreSQL y S3 reales, sin mocks). Pedido, aprobación por otra
// persona, evento por el outbox, trabajo del worker, pedido listo, descarga por la URL firmada solo para quien lo
// pidió, el manifiesto con la cabeza verificada y sin el secreto de los webhooks, y la cadena alterada que deja el
// pedido fallido.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { promisify } from "node:util";
import { crearAlmacenDeExportaciones } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { RAIZ_DEL_MONOREPO } from "./arranque.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { baseMigrada, identidadDePrueba, marcarBase } from "./pruebas.test-utils.ts";

const ejecutar = promisify(execFile);

const EMPRESA = "concesionaria";
const PEDIDOS = "/exportacion/pedidos";
const ESPERA_DEL_TRABAJO_MS = 120_000;

const administrador = (id: string): Usuario => ({
  id,
  nombre: id,
  empresa: EMPRESA,
  roles: ["concesionario", "administracion"],
  alcance: { empresas: [EMPRESA], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});
const ANA = administrador("u-ana");
const BETO = administrador("u-beto");

let base: BaseDePrueba;
let s3: S3DePrueba;
let app: FastifyInstance;
let worker: ChildProcess | undefined;
const salidaDelWorker = { stdout: "", stderr: "" };
let tokenDe: (usuario: Usuario) => Promise<string>;
let temporales: string;
/** El entorno completo con el que se lanzó el worker (heredado más el propio): la premisa del primer test. */
let entornoDelWorker: Record<string, string | undefined> = {};

/** Levanta el worker como lo hace `pnpm --filter @crm/worker start`, en otro proceso, y espera a que arranque. */
async function levantarWorker(entorno: Record<string, string>): Promise<ChildProcess> {
  // Ninguna credencial del proceso del test se cuela en el worker: solo las que recibe `entorno`.
  const {
    DATABASE_URL: _,
    DATABASE_URL_MIGRACION: __,
    DATABASE_URL_EXPORTACION: ___,
    DATABASE_URL_WORKER: ____,
    ...heredado
  } = process.env;
  entornoDelWorker = { ...heredado, ...entorno };
  const proceso = spawn(process.execPath, ["--import", "tsx", "src/principal.ts"], {
    cwd: path.join(RAIZ_DEL_MONOREPO, "apps", "worker"),
    env: entornoDelWorker,
    stdio: ["ignore", "pipe", "pipe"],
  });
  proceso.stdout?.on("data", (parte: Buffer) => (salidaDelWorker.stdout += parte.toString("utf8")));
  proceso.stderr?.on("data", (parte: Buffer) => (salidaDelWorker.stderr += parte.toString("utf8")));
  const limite = Date.now() + 90_000;
  while (!salidaDelWorker.stdout.includes("worker iniciado")) {
    if (proceso.exitCode !== null)
      throw new Error(`el worker salió con ${proceso.exitCode}: ${salidaDelWorker.stderr}`);
    if (Date.now() > limite) throw new Error(`el worker no arrancó a tiempo: ${salidaDelWorker.stdout}`);
    await esperar(200);
  }
  return proceso;
}

beforeAll(async () => {
  [base, s3] = await Promise.all([baseMigrada(), levantarS3DePrueba()]);
  // El worker corre en modo producción, y ahí la base lleva la marca que crea el despliegue (T1-385, T1-430).
  await marcarBase(base);
  temporales = await mkdtemp(path.join(tmpdir(), "crm-t1-61-"));
  const entornoDelAlmacen = {
    ARCHIVOS_S3_ENDPOINT: s3.endpoint,
    ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
    ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
    ARCHIVOS_S3_BUCKET: `crm-t1-61-${randomUUID().slice(0, 8)}`,
    ARCHIVOS_RETENCION_DIAS: "1",
    ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "7",
  };
  const configuracion = leerConfiguracionDeLosModulos(entornoDelAlmacen);
  // Paso del despliegue (no del arranque): el bucket con su regla de vencimiento de exportaciones/.
  await crearAlmacenDeExportaciones(configuracion.archivos, configuracion.exportaciones).prepararBucket();

  const { verificar, emisor } = await identidadDePrueba({ empresaConcesionaria: EMPRESA });
  tokenDe = (usuario) => emisor.tokenDe(usuario);
  // La API atiende con la credencial de la aplicación (`crm_app`, ADR 0011), como en producción: si le faltara un
  // permiso que el caso de uso necesita (p. ej. publicar la aprobación en `eventos.outbox`, T1-227), falla con 42501.
  // `base.pool` (administrador) queda para preparar datos ajenos a la API e inspeccionar el resultado.
  app = crearApp({
    db: base.dbApp,
    verificar,
    modulos: componerModulos({ pool: base.poolApp, configuracion }),
  });
  await app.ready();

  // El worker corre como en producción (ADR 0018, B + ii; T1-249): atiende como `crm_worker` con DATABASE_URL_WORKER,
  // lee la base con `crm_exportacion` (ADR 0015) y, con NODE_ENV=production, no migra (pg-boss con `migrate: false`
  // sobre el esquema que instaló el migrador, T1-248) y no cae en DATABASE_URL, que no recibe. Ninguna variable lleva
  // la credencial dueña de la base efímera ni la del migrador (lo comprueba el primer test). Las de la concesión son
  // obligatorias en producción (`apps/worker/src/configuracionDeLosModulos.ts`).
  worker = await levantarWorker({
    ...entornoDelAlmacen,
    NODE_ENV: "production",
    LOG_LEVEL: "info",
    CONCESION_EMPRESA: EMPRESA,
    CONCESION_FIRMA_DEL_CONTRATO: "2026-11-01",
    CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
    CONCESION_FIN: "2037-02-28",
    DATABASE_URL_WORKER: base.urlWorker,
    DATABASE_URL_EXPORTACION: base.urlExportacion,
    WORKER_DESPACHO_MS: "100",
    WORKER_SONDEO_S: "0.5",
    TMPDIR: temporales,
    // El worker las exige en producción desde T1-427 (ADR 0024): el nombre de la máquina y la carpeta con el id de su
    // disco, en el mismo disco que TMPDIR y fuera de ella.
    WORKER_MAQUINA: "worker-de-punta-a-punta",
    WORKER_CARPETA_DEL_DISCO: `${temporales}-disco`,
  });
}, 240_000);

afterAll(async () => {
  if (worker && worker.exitCode === null && worker.signalCode === null) {
    const salida = once(worker, "exit");
    worker.kill("SIGTERM");
    await salida;
  }
  await app?.close();
  await Promise.all([base?.cerrar(), s3?.detener()]);
  if (temporales) {
    for (const carpeta of [temporales, `${temporales}-disco`]) await rm(carpeta, { recursive: true, force: true });
  }
}, 60_000);

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await tokenDe(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

/** Ana pide la exportación completa con los datos reservados y Beto la aprueba: el evento queda en el outbox. */
async function pedidoAprobadoPorOtro(): Promise<string> {
  const pedido = await pedir(ANA, "POST", PEDIDOS, {
    incluyeReservados: true,
    motivo: "Fin de la concesión: entrega a la CNRT",
  });
  expect(pedido.statusCode, pedido.body).toBe(201);
  const id: string = pedido.json().id;
  const aprobacion = await pedir(BETO, "POST", `${PEDIDOS}/${id}/aprobar`);
  expect(aprobacion.statusCode, aprobacion.body).toBe(200);
  return id;
}

type PedidoLeido = {
  estado: string;
  motivoDeFalla?: string;
  manifiesto?: {
    cabeza: { secuencia: number; huella: string };
    esquemas: { esquema: string; excluidos: { credenciales: string[] } }[];
    paquete: { sha256: string; bytes: number };
  };
} & Record<string, unknown>;

/** Lee el pedido como Ana hasta que sale de `aprobado` y `en-curso`. */
async function esperarFinDelTrabajo(id: string): Promise<PedidoLeido> {
  const limite = Date.now() + ESPERA_DEL_TRABAJO_MS;
  for (;;) {
    const respuesta = await pedir(ANA, "GET", `${PEDIDOS}/${id}`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const pedido = respuesta.json() as PedidoLeido;
    if (!["aprobado", "en-curso"].includes(pedido.estado)) return pedido;
    if (Date.now() > limite) {
      throw new Error(`el pedido sigue ${pedido.estado}; worker: ${salidaDelWorker.stdout.slice(-2000)}`);
    }
    await esperar(500);
  }
}

/** Una suscripción a webhooks con su secreto HMAC (ADR 0003): nunca sale en la exportación. */
async function suscripcionConSecreto(): Promise<string> {
  const secreto = `secreto-hmac-${randomUUID()}`;
  // Preparación con el administrador: las suscripciones no se dan de alta por la API y crm_app no escribe en ellas.
  await base.pool.query(
    "insert into eventos.suscripciones (id, nombre, url, secreto, tipos) values ($1, 'CNRT', $2, $3, $4)",
    [randomUUID(), "https://cnrt.example/webhook", secreto, ["sucesos.*"]],
  );
  return secreto;
}

async function abrirTar(bytes: Uint8Array): Promise<string> {
  const carpeta = await mkdtemp(path.join(temporales, "paquete-"));
  const tar = path.join(carpeta, "paquete.tar");
  await writeFile(tar, bytes);
  const destino = path.join(carpeta, "contenido");
  await mkdir(destino);
  await ejecutar("tar", ["-xf", tar, "-C", destino]);
  return destino;
}

async function archivosDe(carpeta: string): Promise<string[]> {
  const entradas = await readdir(carpeta, { recursive: true, withFileTypes: true });
  return entradas.filter((e) => e.isFile()).map((e) => path.relative(carpeta, path.join(e.parentPath, e.name)));
}

const auditoriaDe = async (id: string) =>
  (
    await base.pool.query<{ accion: string; actor: string }>(
      "select accion, actor from auditoria.registro where recurso = $1 order by secuencia",
      [`exportacion.pedido/${id}`],
    )
  ).rows;

describe("exportación completa de punta a punta: API y worker en procesos separados (T1-61)", () => {
  it("REQ-PLA-011: el worker se levanta como en producción, como crm_worker y sin la credencial dueña ni la del migrador", async () => {
    expect(entornoDelWorker.NODE_ENV).toBe("production");
    expect(entornoDelWorker.DATABASE_URL_WORKER).toBe(base.urlWorker);
    expect(entornoDelWorker.DATABASE_URL).toBeUndefined();
    expect(entornoDelWorker.DATABASE_URL_MIGRACION).toBeUndefined();
    const conCredencialAjena = Object.entries(entornoDelWorker)
      .filter(([, valor]) => valor?.includes(base.url) || valor?.includes(base.urlMigrador))
      .map(([variable]) => variable);
    expect(conCredencialAjena).toEqual([]);
    // Y, por si otra variable heredada apuntara a otra base con el mismo dueño: las únicas credenciales de PostgreSQL
    // que recibe el worker son las suyas (crm_worker y crm_exportacion).
    const rolesRecibidos = Object.values(entornoDelWorker)
      .filter((valor): valor is string => /^postgres(ql)?:\/\//.test(valor ?? ""))
      .map((valor) => decodeURIComponent(new URL(valor).username));
    expect(new Set(rolesRecibidos)).toEqual(new Set(["crm_worker", "crm_exportacion"]));

    const { rows } = await base.pool.query<{ conexiones: number }>(
      `select count(*)::int as conexiones from pg_stat_activity
        where datname = current_database() and backend_type = 'client backend' and usename = 'crm_worker'`,
    );
    expect(rows[0]?.conexiones).toBeGreaterThanOrEqual(1);
  });

  it("REQ-PLA-011: pedido, aprobación por otra persona, trabajo del worker, descarga solo para quien pidió y manifiesto con la cabeza verificada y sin el secreto", async () => {
    const secreto = await suscripcionConSecreto();
    const id = await pedidoAprobadoPorOtro();

    const pedido = await esperarFinDelTrabajo(id);
    expect(pedido.estado, JSON.stringify(pedido)).toBe("listo");
    const manifiesto = pedido.manifiesto;
    if (!manifiesto) throw new Error("el pedido listo no trae el manifiesto para quien lo pidió");

    // La cabeza del manifiesto es un registro real de la cadena, con su huella.
    const { rows: cabeza } = await base.pool.query<{ huella: string }>(
      "select huella from auditoria.registro where secuencia = $1",
      [manifiesto.cabeza.secuencia],
    );
    expect(cabeza).toEqual([{ huella: manifiesto.cabeza.huella }]);
    const deEventos = manifiesto.esquemas.find((e) => e.esquema === "eventos");
    expect(deEventos?.excluidos.credenciales).toContain("suscripciones.secreto");

    // Quien aprobó no descarga (404, como si no existiera); quien pidió recibe la URL firmada.
    const deBeto = await pedir(BETO, "GET", `${PEDIDOS}/${id}/descarga`);
    expect(deBeto.statusCode, deBeto.body).toBe(404);
    const descarga = await pedir(ANA, "GET", `${PEDIDOS}/${id}/descarga`);
    expect(descarga.statusCode, descarga.body).toBe(200);
    const { url } = descarga.json() as { url: string; venceEn: string };
    expect(url).toContain("exportaciones/pedidos/");

    const respuesta = await fetch(url);
    expect(respuesta.status).toBe(200);
    const bytes = new Uint8Array(await respuesta.arrayBuffer());
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(manifiesto.paquete.sha256);
    expect(bytes.length).toBe(manifiesto.paquete.bytes);

    const carpeta = await abrirTar(bytes);
    const archivos = await archivosDe(carpeta);
    expect(archivos).toContain("manifiesto.json");
    expect(archivos).toContain("auditoria/registro.csv");
    const delPaquete = JSON.parse(await readFile(path.join(carpeta, "manifiesto.json"), "utf8"));
    expect(delPaquete.cabeza).toEqual(manifiesto.cabeza);
    expect(await readFile(path.join(carpeta, "auditoria/registro.csv"), "utf8")).toContain(manifiesto.cabeza.huella);
    for (const archivo of archivos) {
      expect(await readFile(path.join(carpeta, archivo), "utf8"), archivo).not.toContain(secreto);
    }

    // Pedido, aprobación, trabajo y descarga quedan en la cadena del pedido.
    const acciones = (await auditoriaDe(id)).map((r) => r.accion);
    expect(acciones[0]).toBe("pedir");
    expect(acciones).toContain("aprobar");
    expect(acciones.at(-1)).toBe("descargar");
  }, 180_000);

  it("REQ-PLA-011: con la cadena de auditoría alterada, el trabajo del worker deja el pedido fallido y no hay descarga", async () => {
    // Alguien con permisos de dueño altera un registro saltando los triggers: la verificación del worker lo detecta.
    const { rows } = await base.pool.query<{ secuencia: string; accion: string }>(
      "select secuencia, accion from auditoria.registro order by secuencia limit 1",
    );
    const primero = rows[0];
    if (!primero) throw new Error("sin registros de auditoría");
    const alterar = async (accion: string) => {
      const cliente = await base.pool.connect();
      try {
        await cliente.query("begin");
        await cliente.query("set local session_replication_role = replica");
        await cliente.query("update auditoria.registro set accion = $1 where secuencia = $2", [
          accion,
          primero.secuencia,
        ]);
        await cliente.query("commit");
      } catch (error) {
        await cliente.query("rollback");
        throw error;
      } finally {
        cliente.release();
      }
    };

    await alterar("alterada");
    try {
      const id = await pedidoAprobadoPorOtro();
      const pedido = await esperarFinDelTrabajo(id);
      expect(pedido.estado, JSON.stringify(pedido)).toBe("fallido");
      expect(pedido.manifiesto).toBeUndefined();
      const { rows: fila } = await base.pool.query<{ motivo_de_falla: string; clave: string | null }>(
        "select motivo_de_falla, clave from exportacion.pedidos where id = $1",
        [id],
      );
      expect(fila[0]?.motivo_de_falla).toMatch(/^la cadena de auditoría no verifica: registro 1, /);
      expect(fila[0]?.clave).toBeNull();

      const descarga = await pedir(ANA, "GET", `${PEDIDOS}/${id}/descarga`);
      expect(descarga.statusCode, descarga.body).toBe(409);
    } finally {
      await alterar(primero.accion);
    }
  }, 180_000);
});
