// Entorno de los tests de integración del módulo (ADR 0006: PostgreSQL real, sin mocks): base efímera con los
// esquemas de auditoría, eventos y stc migrados como crm_migrador, y la app de Fastify con identidad, OpenAPI y el
// plugin del módulo, como la arma `apps/api`: con la credencial de la aplicación (crm_app, ADR 0011; T1-237).
import path from "node:path";
import { crearDb, descubrirFuentes, type Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio } from "@crm/nucleo";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { DependenciasDeStc } from "./aplicacion/index.ts";
import type { TablasDeStc } from "./db/esquema.ts";
import { crearPluginDeStc } from "./http/index.ts";

/** La concesión termina 50 años después de la TdP de marzo de 2027. */
export const FIN_DE_CONCESION = "2077-02-28";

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
  /** Del concesionario, pero solo con la línea Belgrano a cargo. */
  deBelgrano: usuario("u-belgrano", "concesionaria", ["concesionario"], {
    empresas: ["concesionaria"],
    lineas: ["belgrano"],
    ramales: SIN_RESTRICCION,
  }),
  /** Subcontratista del ramal c3 de Belgrano: el sistema conectado es de la línea entera y no lo ve. */
  subcontratista: usuario("u-subcontratista", "via-norte", ["subcontratista"], {
    empresas: ["via-norte"],
    lineas: ["belgrano"],
    ramales: ["c3"],
  }),
  /**
   * Un concesionario de otra empresa, con toda la red a la vista pero solo sus propios registros: prueba el aislamiento
   * entre empresas con un rol que sí puede configurar el sistema conectado (separación de funciones, T1-93).
   */
  otraEmpresa: usuario("u-otra", "otra-concesionaria", ["concesionario"], {
    empresas: ["otra-concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /** Operador con acceso abierto: escribe en otros módulos, pero no configura el sistema conectado. */
  operador: usuario("u-operador", "operador-ejemplo", ["operador"], {
    empresas: ["operador-ejemplo"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  cnrt: usuario("u-cnrt", "cnrt", ["cnrt"], todo),
} as const;

export type Entorno = {
  base: BaseDePrueba;
  /** Conexión de la aplicación (crm_app): la del plugin y los casos de uso, como en `apps/api/src/arranque.ts`. */
  db: Kysely<TablasDeStc>;
  /**
   * Conexión de la dueña de la base (el administrador de DATABASE_URL), aparte de la de la aplicación: para sembrar lo
   * que la aplicación no escribe e inspeccionar lo que no puede leer (`eventos.outbox`; ADR 0003 y 0011). Nunca se le
   * pasa al plugin ni a los casos de uso: un privilegio que le falte a crm_app quedaría oculto.
   */
  dbDuena: Kysely<TablasDeStc>;
  dependencias: DependenciasDeStc;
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

export async function prepararEntorno(): Promise<Entorno> {
  const base = await crearBaseDePrueba();
  const raiz = path.resolve(import.meta.dirname, "../../..");
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["auditoria", "eventos", "stc"].includes(f.esquema));
  await base.migrar(fuentes);
  const db = crearDb<TablasDeStc>(base.poolApp);
  const dbDuena = crearDb<TablasDeStc>(base.pool);

  const emisor = await crearEmisorDePrueba();
  const dependencias: DependenciasDeStc = { db, concesion: { finDeConcesion: FIN_DE_CONCESION } };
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
  await app.register(crearPluginDeStc(dependencias));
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
    },
  };
}
