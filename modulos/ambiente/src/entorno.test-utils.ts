// Entorno de los tests de integración del módulo (ADR 0006: PostgreSQL + PostGIS y S3 reales, sin mocks): base
// efímera con los esquemas red, auditoría, eventos y ambiente migrados; red sembrada con las funciones de escritura de
// `@crm/red`; MinIO con bloqueo de objetos para las fotos; y la app de Fastify con identidad, OpenAPI y el plugin del
// módulo, como la arma `apps/api`.
import { createHash, createHmac } from "node:crypto";
import path from "node:path";
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { crearDb, descubrirFuentes, type Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba, type FuenteDePrueba } from "@crm/db/pruebas";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, type Reloj } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal, registrarEje, registrarPuntoFijo } from "@crm/red";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { DependenciasDeLineaDeBase } from "./aplicacion/index.ts";
import type { TablasDeAmbiente } from "./db/esquema.ts";
import type { Concesion } from "./dominio/lineaDeBase.ts";
import { crearPluginDeAmbiente } from "./http/index.ts";

/** TdP a las 0 h del 1 de marzo de 2027 (hora argentina); la concesión termina 50 años después. */
export const CONCESION: Concesion = {
  tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"),
  finDeConcesion: "2077-02-28",
};

/** Desde cuándo rige la red sembrada. */
const VIGENTE_DESDE = "2020-01-01";

const usuario = (id: string, empresa: string, roles: Usuario["roles"], alcance: Usuario["alcance"]): Usuario => ({
  id,
  nombre: id,
  empresa,
  roles,
  alcance,
});

const todo = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;

export const USUARIOS = {
  concesionario: usuario("u-concesionario", "concesionaria", ["concesionario"], todo),
  /** Subcontratista del ramal c3 de Belgrano: solo ve y escribe lo suyo en ese ramal. */
  subcontratista: usuario("u-subcontratista", "via-norte", ["subcontratista"], {
    empresas: ["via-norte"],
    lineas: ["belgrano"],
    ramales: ["c3"],
  }),
  /** Otra empresa, con toda la red a la vista pero solo sus propios registros. */
  otraEmpresa: usuario("u-otra", "operador-ejemplo", ["operador"], {
    empresas: ["operador-ejemplo"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  cnrt: usuario("u-cnrt", "cnrt", ["cnrt"], todo),
} as const;

export type Entorno = {
  base: BaseDePrueba;
  /** Conexión de la aplicación (crm_app): la del plugin y los casos de uso, como en `apps/api` (ADR 0011). */
  db: Kysely<TablasDeAmbiente>;
  /**
   * Conexión de la dueña de la base. La aplicación nunca la usa: siembra lo que la aplicación no escribe (la red) e
   * inspecciona lo que no puede leer (el outbox, donde crm_app solo inserta) o, para no depender de lo que la
   * aplicación lee, la auditoría.
   */
  dbDuena: Kysely<TablasDeAmbiente>;
  dependencias: DependenciasDeLineaDeBase;
  app: FastifyInstance;
  token(usuario: Usuario): Promise<string>;
  /** Todas las versiones que hay en el almacén, con su clave: lo que quedó de verdad, lo nombre alguien o no (T1-665). */
  clavesEnElAlmacen(): Promise<string[]>;
  cerrar(): Promise<void>;
};

/** Eje recto de unos 11 km hacia el norte, calibrado con dos puntos fijos (km 0 y km 11). */
async function sembrarRamal(db: Kysely<TablasDeAmbiente>, ramal: { id: string; linea: string; lon: number }) {
  const sur: [number, number] = [ramal.lon, -26.8];
  const norte: [number, number] = [ramal.lon, -26.7];
  await db.transaction().execute(async (trx) => {
    await darDeAltaRamal(trx, { id: ramal.id, linea: ramal.linea, nombre: `Ramal ${ramal.id}` });
    await registrarEje(trx, { ramal: ramal.id, vertices: [sur, norte], vigenteDesde: VIGENTE_DESDE });
    for (const [km, [lon, lat]] of [
      [0, sur],
      [11, norte],
    ] as const) {
      await registrarPuntoFijo(trx, {
        ramal: ramal.id,
        km,
        ubicacion: { wgs84: { lon, lat } },
        vigenteDesde: VIGENTE_DESDE,
      });
    }
  });
}

/** Normaliza los 4xx de Fastify como `apps/api/src/app.ts`: problem+json con los errores de validación. */
function normalizar(error: unknown): unknown {
  if (error instanceof ErrorDeDominio) return error;
  const e = error as Partial<FastifyError>;
  const estado = typeof e.statusCode === "number" ? e.statusCode : 0;
  if (estado < 400 || estado > 499) return error;
  return new ErrorDeDominio({
    codigo: e.validation ? "validacion" : `http-${estado}`,
    titulo: "Solicitud rechazada",
    estado,
    ...(e.validation
      ? { errores: e.validation.map((v) => ({ campo: v.instancePath, mensaje: v.message ?? "valor inválido" })) }
      : {}),
  });
}

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const firmarCon = (clave: string | Buffer, texto: string) => createHmac("sha256", clave).update(texto).digest();

/**
 * ListObjectVersions del bucket, firmado a mano (AWS Signature V4): el puerto del almacén no lista, y el SDK de S3 no es
 * una dependencia del módulo. Falla si no entra en una página, para no contar de menos.
 */
async function clavesDelBucket(s3: { endpoint: string; accessKeyId: string; secretAccessKey: string; bucket: string }) {
  const url = new URL(`/${s3.bucket}?versions=`, s3.endpoint);
  const hora = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const dia = hora.slice(0, 8);
  const ambito = `${dia}/us-east-1/s3/aws4_request`;
  const vacio = sha256("");
  const encabezados = `host:${url.host}\nx-amz-content-sha256:${vacio}\nx-amz-date:${hora}\n`;
  const firmados = "host;x-amz-content-sha256;x-amz-date";
  const pedido = sha256(["GET", url.pathname, "versions=", encabezados, firmados, vacio].join("\n"));
  const clave = [dia, "us-east-1", "s3", "aws4_request"].reduce<string | Buffer>(
    firmarCon,
    `AWS4${s3.secretAccessKey}`,
  );
  const firma = firmarCon(clave, ["AWS4-HMAC-SHA256", hora, ambito, pedido].join("\n")).toString("hex");
  const respuesta = await fetch(url, {
    headers: {
      "x-amz-date": hora,
      "x-amz-content-sha256": vacio,
      authorization: `AWS4-HMAC-SHA256 Credential=${s3.accessKeyId}/${ambito}, SignedHeaders=${firmados}, Signature=${firma}`,
    },
  });
  const xml = await respuesta.text();
  if (!respuesta.ok || !xml.includes("<IsTruncated>false</IsTruncated>")) {
    throw new Error(`No se pudo listar entero el bucket de prueba (${respuesta.status})`);
  }
  return [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map(([, k]) => k ?? "").sort();
}

/** Las migraciones del entorno; con `ambienteHasta`, las de ambiente solo hasta esa versión (T1-498). */
export async function fuentesDelEntorno(ambienteHasta?: string): Promise<FuenteDePrueba[]> {
  const raiz = path.resolve(import.meta.dirname, "../../..");
  return (await descubrirFuentes(raiz))
    .filter((f) => ["red", "auditoria", "eventos", "ambiente"].includes(f.esquema))
    .map((f) => (f.esquema === "ambiente" && ambienteHasta ? { ...f, hasta: ambienteHasta } : f));
}

/**
 * `reloj`: hora fija para las reglas que miran la fecha de hoy (el acto de la AC no puede ser futuro). `ambienteHasta`:
 * migra ambiente solo hasta esa versión; el resto, después, con `fuentesDelEntorno()`. `bucket`: uno propio, para contar
 * lo que queda en el almacén sin lo de los demás tests.
 */
export async function prepararEntorno(
  opciones: { reloj?: Reloj; ambienteHasta?: string; bucket?: string } = {},
): Promise<Entorno> {
  const s3 = await levantarS3DePrueba();
  const bucket = opciones.bucket ?? "crm-pruebas-ambiente";
  const almacen = crearAlmacen(
    configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: s3.endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
      ARCHIVOS_S3_BUCKET: bucket,
      ARCHIVOS_RETENCION_DIAS: "1",
    }),
  );
  await almacen.prepararBucket();

  const base = await crearBaseDePrueba();
  // Migra como crm_migrador, igual que en producción: crm_app tiene solo lo que le otorgan las migraciones.
  await base.migrar(await fuentesDelEntorno(opciones.ambienteHasta));
  // ADR 0011: la API atiende como crm_app (`apps/api/src/arranque.ts`). El plugin y los casos de uso usan esa
  // credencial, así un privilegio que falte en `ambiente`, `red`, `auditoria` o `eventos` falla acá y no en producción.
  const db = crearDb<TablasDeAmbiente>(base.poolApp);
  // La red la escribe su módulo, no la aplicación (crm_app solo la lee): se siembra con la dueña de la base.
  const dbDuena = crearDb<TablasDeAmbiente>(base.pool);

  await dbDuena.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
  });
  await sembrarRamal(dbDuena, { id: "c3", linea: "belgrano", lon: -65.2 });
  await sembrarRamal(dbDuena, { id: "c14", linea: "belgrano", lon: -64.9 });
  await sembrarRamal(dbDuena, { id: "u1", linea: "urquiza", lon: -58.5 });
  // Un ramal sin eje: se ubica por km, pero no tiene coordenadas POSGAR 07.
  await dbDuena
    .transaction()
    .execute((trx) => darDeAltaRamal(trx, { id: "c99", linea: "belgrano", nombre: "Ramal sin eje" }));

  const emisor = await crearEmisorDePrueba();
  const dependencias: DependenciasDeLineaDeBase = {
    db,
    almacen,
    concesion: CONCESION,
    ...(opciones.reloj ? { reloj: opciones.reloj } : {}),
  };
  const app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    const problema = aProblema(normalizar(error), { instance: request.url.split("?")[0] ?? request.url });
    reply.status(problema.status).type("application/problem+json").send(problema);
  });
  await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "pruebas", version: "0" } } });
  await app.register(identidad, {
    verificar: crearVerificador({ emisor: emisor.emisor, audiencia: emisor.audiencia, claves: emisor.claves }),
    auditarConsulta: async () => {},
  });
  await app.register(crearPluginDeAmbiente(dependencias));
  await app.ready();

  return {
    base,
    db,
    dbDuena,
    dependencias,
    app,
    token: (u) => emisor.tokenDe(u),
    clavesEnElAlmacen: () => clavesDelBucket({ ...s3, bucket }),
    async cerrar() {
      await app.close();
      await base.cerrar();
      await s3.detener();
    },
  };
}
