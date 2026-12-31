// Entorno de los tests de integración del módulo (ADR 0006: PostgreSQL y S3 reales, sin mocks): base efímera con los
// esquemas de auditoría, eventos y tráfico migrados; MinIO con bloqueo de objetos para las constancias; un reloj fijo;
// y la app de Fastify con identidad, OpenAPI y el plugin del módulo, como la arma `apps/api`.
import path from "node:path";
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { crearDb, descubrirFuentes, type Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, relojFijo } from "@crm/nucleo";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { DependenciasDeTrafico } from "./aplicacion/index.ts";
import type { TablasDeTrafico } from "./db/esquema.ts";
import { sinLaHoraDeLaBase } from "./db/horaDeLaBase.test-utils.ts";
import { crearPluginDeTrafico } from "./http/index.ts";

const usuario = (id: string, empresa: string, roles: Usuario["roles"], alcance: Usuario["alcance"]): Usuario => ({
  id,
  nombre: id,
  empresa,
  roles,
  alcance,
});

const todo = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;

export const USUARIOS = {
  concesionario: usuario("u-concesionario", "concesionaria", ["concesionario"], {
    empresas: ["concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /** De la concesionaria, pero solo con Belgrano a cargo. */
  deBelgrano: usuario("u-belgrano", "concesionaria", ["concesionario"], {
    empresas: ["concesionaria"],
    lineas: ["belgrano"],
    ramales: SIN_RESTRICCION,
  }),
  /** Subcontratista del ramal c3 de Belgrano: la decisión es de la línea entera, así que no la ve. */
  subcontratista: usuario("u-subcontratista", "via-norte", ["subcontratista"], {
    empresas: ["via-norte", "concesionaria"],
    lineas: ["belgrano"],
    ramales: ["c3"],
  }),
  /** Otra empresa, con todas las líneas a la vista pero solo sus propios registros. */
  otraEmpresa: usuario("u-otra", "operador-ejemplo", ["operador"], {
    empresas: ["operador-ejemplo"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  cnrt: usuario("u-cnrt", "cnrt", ["cnrt"], todo),
} as const;

/**
 * Un concesionario de una empresa propia de cada test: la decisión es una por línea y empresa, así que cada test que
 * registra decisiones usa su empresa y no choca con los demás.
 */
export const concesionarioDe = (empresa: string, lineas: Usuario["alcance"]["lineas"] = SIN_RESTRICCION): Usuario =>
  usuario(`u-${empresa}`, empresa, ["concesionario"], { empresas: [empresa], lineas, ramales: SIN_RESTRICCION });

/** «Hoy» de los tests: 15 de enero de 2027, en plena transición de una firma del 2 de noviembre de 2026. */
export const AHORA = new Date("2027-01-15T10:00:00-03:00");

export type Entorno = {
  base: BaseDePrueba;
  /** Conexión de la aplicación (crm_app): la del plugin y los casos de uso, como en `apps/api`. */
  db: Kysely<TablasDeTrafico>;
  /**
   * Conexión de la dueña de la base, solo para inspeccionar: el outbox (crm_app solo inserta en `eventos.outbox`) y,
   * para no depender de lo que la aplicación lee, la auditoría. La aplicación nunca la usa.
   */
  dbDuena: Kysely<TablasDeTrafico>;
  dependencias: DependenciasDeTrafico;
  app: FastifyInstance;
  token(usuario: Usuario): Promise<string>;
  cerrar(): Promise<void>;
};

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

/**
 * Con `tomaDePosesion`, el plugin monta también sus rutas (T2-87) y las de las circulaciones (T2-05); sin él queda como
 * lo arma hoy `apps/api`. Con `reloj`, otra hora que `AHORA`.
 */
export async function prepararEntorno(
  opciones: Pick<DependenciasDeTrafico, "tomaDePosesion" | "reloj" | "consultasDeRed"> = {},
): Promise<Entorno> {
  const s3 = await levantarS3DePrueba();
  const almacen = crearAlmacen(
    configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: s3.endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
      ARCHIVOS_S3_BUCKET: "crm-pruebas-trafico",
      ARCHIVOS_RETENCION_DIAS: "1",
    }),
  );
  await almacen.prepararBucket();

  const base = await crearBaseDePrueba();
  const raiz = path.resolve(import.meta.dirname, "../../..");
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["auditoria", "eventos", "trafico"].includes(f.esquema));
  // Migra como crm_migrador, igual que en producción: crm_app tiene solo lo que le otorgan las migraciones.
  await base.migrar(fuentes);
  await sinLaHoraDeLaBase(base.pool);
  // ADR 0011: la API atiende como crm_app (`apps/api/src/arranque.ts`). El plugin y los casos de uso usan esa
  // credencial, así un privilegio que falte en `trafico`, `auditoria` o `eventos` falla acá y no en producción.
  const db = crearDb<TablasDeTrafico>(base.poolApp);
  // La dueña de la base solo inspecciona (el outbox, que crm_app no lee, y la auditoría): nunca la usa la aplicación.
  const dbDuena = crearDb<TablasDeTrafico>(base.pool);

  const emisor = await crearEmisorDePrueba();
  const dependencias: DependenciasDeTrafico = { db, almacen, reloj: relojFijo(AHORA), ...opciones };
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
  await app.register(crearPluginDeTrafico(dependencias));
  await app.ready();

  return {
    base,
    db,
    dbDuena,
    dependencias,
    app,
    token: (u) => emisor.tokenDe(u),
    async cerrar() {
      await app.close();
      await base.cerrar();
      await s3.detener();
    },
  };
}
