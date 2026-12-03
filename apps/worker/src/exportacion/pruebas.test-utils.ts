// Entorno de los tests de la exportación completa (ADR 0006: PostgreSQL y S3 reales, sin mocks): una base efímera con
// todas las migraciones del monorepo (con `crm_app` y `crm_exportacion`), un MinIO de prueba con el bucket preparado y
// ayudantes para armar pedidos en cada estado, descargar y abrir el paquete.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import {
  type AlmacenDeExportaciones,
  type ConfiguracionArchivos,
  configuracionDeExportacionesDesdeEntorno,
  configuracionDesdeEntorno,
  crearAlmacenDeExportaciones,
  crearClienteS3,
} from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { publicar, type TablasDeEventos } from "@crm/eventos";
import { EVENTOS_DE_EXPORTACION } from "@crm/exportacion/contratos";
import { type BaseDelPedido, marcarEnCurso, marcarFallido, marcarListo, marcarVencido } from "@crm/exportacion/worker";
import { relojFijo } from "@crm/nucleo";
import pino from "pino";
import { RAIZ_DEL_MONOREPO } from "../worker.ts";

const ejecutar = promisify(execFile);

export const EMPRESA = "concesionaria";
export const ANA = "u-ana";
export const BETO = "u-beto";

export type EntornoDeExportacion = {
  base: BaseDePrueba;
  s3: S3DePrueba;
  almacen: AlmacenDeExportaciones;
  /** La configuración del bucket de prueba, para leer lo que quedó en él. */
  config: ConfiguracionArchivos;
  /** Carpeta donde el trabajo crea las carpetas temporales de cada intento. */
  temporales: string;
  cerrar(): Promise<void>;
};

export async function prepararEntornoDeExportacion(): Promise<EntornoDeExportacion> {
  const [base, s3] = await Promise.all([crearBaseDePrueba(), levantarS3DePrueba()]);
  await base.migrar(RAIZ_DEL_MONOREPO);
  const config = configuracionDesdeEntorno({
    ARCHIVOS_S3_ENDPOINT: s3.endpoint,
    ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
    ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
    ARCHIVOS_S3_BUCKET: `crm-exportacion-${randomUUID().slice(0, 8)}`,
    ARCHIVOS_RETENCION_DIAS: "1",
  });
  const almacen = crearAlmacenDeExportaciones(
    config,
    configuracionDeExportacionesDesdeEntorno({ ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS: "7" }),
  );
  await almacen.prepararBucket();
  const temporales = await mkdtemp(path.join(tmpdir(), "crm-t1-126-"));
  return {
    base,
    s3,
    almacen,
    config,
    temporales,
    async cerrar() {
      await rm(temporales, { recursive: true, force: true });
      await Promise.all([base.cerrar(), s3.detener()]);
    },
  };
}

/** Las carpetas que quedaron en `temporales` (cada intento crea una y la borra al terminar). */
export const carpetasTemporales = async (entorno: EntornoDeExportacion) => readdir(entorno.temporales);

const comoPedido = (base: BaseDePrueba) => base.db as unknown as BaseDelPedido;

type OpcionesDePedido = { incluyeReservados?: boolean; aprobadoPor?: string; publicarEvento?: boolean };

/** Un pedido de Ana, aprobado por Beto (o por quien se pida), con el evento en el outbox si se pide. */
export async function pedidoAprobado(base: BaseDePrueba, opciones: OpcionesDePedido = {}): Promise<string> {
  const id = await pedidoPendiente(base, opciones.incluyeReservados ?? true);
  const aprobadoPor = opciones.aprobadoPor ?? BETO;
  await base.db.transaction().execute(async (trx) => {
    if (aprobadoPor === ANA) {
      // Cuatro ojos lo impide la base (ADR 0016): solo saltando los triggers aparece un pedido así.
      await sql`set local session_replication_role = replica`.execute(trx);
    }
    await sql`update exportacion.pedidos
                 set estado = 'aprobado', resuelto_por = ${aprobadoPor}, resuelto_por_empresa = ${EMPRESA},
                     resuelto_en = now()
               where id = ${id}`.execute(trx);
    if (opciones.publicarEvento) {
      await publicar(trx as unknown as Kysely<TablasDeEventos>, {
        tipo: EVENTOS_DE_EXPORTACION.pedidoAprobado.tipo,
        version: EVENTOS_DE_EXPORTACION.pedidoAprobado.version,
        datos: { pedidoId: id },
      });
    }
  });
  return id;
}

export async function pedidoPendiente(base: BaseDePrueba, incluyeReservados = true): Promise<string> {
  const id = randomUUID();
  await sql`insert into exportacion.pedidos (id, empresa_id, pedido_por, incluye_reservados, motivo)
            values (${id}, ${EMPRESA}, ${ANA}, ${incluyeReservados}, 'Entrega del final de la concesión')`.execute(
    base.db,
  );
  return id;
}

export async function pedidoRechazado(base: BaseDePrueba): Promise<string> {
  const id = await pedidoPendiente(base);
  await sql`update exportacion.pedidos
               set estado = 'rechazado', resuelto_por = ${BETO}, resuelto_por_empresa = ${EMPRESA}, resuelto_en = now(),
                   motivo_de_resolucion = 'No corresponde'
             where id = ${id}`.execute(base.db);
  return id;
}

export async function pedidoListo(base: BaseDePrueba, venceEl = new Date(Date.now() + 86_400_000)): Promise<string> {
  const id = await pedidoAprobado(base);
  await marcarEnCurso(comoPedido(base), id);
  await marcarListo(comoPedido(base), id, {
    clave: `exportaciones/pedidos/${id}/intento-1.tar`,
    version: "v-1",
    manifiesto: { prueba: true },
    venceEl,
  });
  return id;
}

export async function pedidoVencido(base: BaseDePrueba): Promise<string> {
  const venceEl = new Date(Date.now() + 60_000);
  const id = await pedidoListo(base, venceEl);
  await marcarVencido(comoPedido(base), id, { reloj: relojFijo(new Date(venceEl.getTime() + 1000)) });
  return id;
}

export async function pedidoFallido(base: BaseDePrueba): Promise<string> {
  const id = await pedidoAprobado(base);
  await marcarFallido(comoPedido(base), id, "falla anterior");
  return id;
}

export async function filaDelPedido(base: BaseDePrueba, id: string) {
  const { rows } = await sql<{
    estado: string;
    intentos: number;
    clave: string | null;
    version: string | null;
    vence_el: Date | null;
    manifiesto: Record<string, unknown> | null;
    motivo_de_falla: string | null;
  }>`select estado, intentos, clave, version, vence_el, manifiesto, motivo_de_falla
       from exportacion.pedidos where id = ${id}`.execute(base.db);
  const fila = rows[0];
  if (!fila) throw new Error(`no existe el pedido ${id}`);
  return fila;
}

export async function auditoriaDelPedido(base: BaseDePrueba, id: string) {
  const { rows } = await sql<{ accion: string; actor: string; despues: Record<string, unknown> }>`
    select accion, actor, despues from auditoria.registro
     where recurso = ${`exportacion.pedido/${id}`} order by secuencia`.execute(base.db);
  return rows;
}

/** Las claves que quedaron en el almacén para el pedido. */
export async function clavesDelPedido(entorno: EntornoDeExportacion, id: string): Promise<string[]> {
  const s3 = crearClienteS3(configDe(entorno));
  const { Contents } = await s3.send(
    new ListObjectsV2Command({ Bucket: configDe(entorno).bucket, Prefix: `exportaciones/pedidos/${id}/` }),
  );
  return (Contents ?? []).map((c) => c.Key ?? "");
}

const configDe = (entorno: EntornoDeExportacion) => entorno.config;

/** Descarga la versión exacta y la abre con el `tar` del sistema: devuelve la carpeta con el contenido. */
export async function abrirPaquete(entorno: EntornoDeExportacion, clave: string, version: string): Promise<string> {
  const s3 = crearClienteS3(configDe(entorno));
  const respuesta = await s3.send(
    new GetObjectCommand({ Bucket: configDe(entorno).bucket, Key: clave, VersionId: version }),
  );
  const bytes = await respuesta.Body?.transformToByteArray();
  if (!bytes) throw new Error("objeto vacío");
  const carpeta = await mkdtemp(path.join(tmpdir(), "crm-t1-126-paquete-"));
  const tar = path.join(carpeta, "paquete.tar");
  await writeFile(tar, bytes);
  const destino = path.join(carpeta, "contenido");
  await mkdir(destino);
  await ejecutar("tar", ["-xf", tar, "-C", destino]);
  return destino;
}

/** Todos los archivos de una carpeta, con su ruta relativa. */
export async function archivosDe(carpeta: string): Promise<string[]> {
  const entradas = await readdir(carpeta, { recursive: true, withFileTypes: true });
  return entradas
    .filter((e) => e.isFile())
    .map((e) => path.relative(carpeta, path.join(e.parentPath, e.name)))
    .sort();
}

export const leerTexto = (carpeta: string, ruta: string) => readFile(path.join(carpeta, ruta), "utf8");

/** CSV de RFC 4180 (comillas dobles, campos con saltos de línea), como lo escribe `exportarEsquemaCompleto`. */
export function leerCsv(texto: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = "";
  let entreComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (entreComillas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') entreComillas = false;
      else campo += c;
    } else if (c === '"') entreComillas = true;
    else if (c === ",") {
      fila.push(campo);
      campo = "";
    } else if (c === "\n") {
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = "";
    } else if (c !== "\r") campo += c;
  }
  if (campo !== "" || fila.length) {
    fila.push(campo);
    filas.push(fila);
  }
  return filas;
}

export type LineaDeLog = Record<string, unknown> & { msg?: string; level?: number };

/** Un log de pino que junta las líneas para mirarlas en el test. */
export function logDePrueba() {
  const lineas: LineaDeLog[] = [];
  const log = pino({ level: "debug" }, { write: (linea: string) => void lineas.push(JSON.parse(linea)) });
  return { log, lineas };
}
