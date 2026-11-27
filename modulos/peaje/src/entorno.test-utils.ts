// Entorno de los tests de integración del módulo (ADR 0006: PostgreSQL real, sin mocks): base efímera con los esquemas
// red, auditoría, eventos y peaje migrados; líneas y ramales sembrados con `@crm/red`; y la app de Fastify con
// identidad, OpenAPI y el plugin del módulo, como la arma `apps/api`.
import path from "node:path";
import { crearDb, descubrirFuentes, type Kysely, migrar } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { DependenciasDePeaje } from "./aplicacion/index.ts";
import type { TablasDePeaje } from "./db/esquema.ts";
import { crearPluginDePeaje } from "./http/index.ts";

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
  /** Concesionario de otra empresa: ve y escribe solo lo de su empresa, en cualquier línea. */
  otraEmpresa: usuario("u-otra", "otra-concesionaria", ["concesionario"], {
    empresas: ["otra-concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /** Un operador con acceso abierto que tiene la línea Belgrano de la concesionaria en su alcance. */
  operador: usuario("u-operador", "operador-ejemplo", ["operador"], {
    empresas: ["concesionaria", "operador-ejemplo"],
    lineas: ["belgrano"],
    ramales: SIN_RESTRICCION,
  }),
  /** Subcontratista de la concesionaria con toda la línea Belgrano en su alcance. */
  subcontratista: usuario("u-subcontratista", "via-norte", ["subcontratista"], {
    empresas: ["concesionaria", "via-norte"],
    lineas: ["belgrano"],
    ramales: SIN_RESTRICCION,
  }),
  /** Un usuario de la concesionaria que solo ve la línea Urquiza. */
  soloUrquiza: usuario("u-urquiza", "concesionaria", ["concesionario"], {
    empresas: ["concesionaria"],
    lineas: ["urquiza"],
    ramales: SIN_RESTRICCION,
  }),
  cnrt: usuario("u-cnrt", "cnrt", ["cnrt"], todo),
} as const;

export type Entorno = {
  base: BaseDePrueba;
  db: Kysely<TablasDePeaje>;
  dependencias: DependenciasDePeaje;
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
  const fuentes = (await descubrirFuentes(raiz)).filter((f) =>
    ["red", "auditoria", "eventos", "peaje"].includes(f.esquema),
  );
  await migrar(base.pool, fuentes);
  const db = crearDb<TablasDePeaje>(base.pool);

  await db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
    await darDeAltaRamal(trx, { id: "c14", linea: "belgrano", nombre: "Ramal C-14" });
    await darDeAltaRamal(trx, { id: "u1", linea: "urquiza", nombre: "Ramal U-1" });
  });

  const emisor = await crearEmisorDePrueba();
  const dependencias: DependenciasDePeaje = { db };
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
  await app.register(crearPluginDePeaje(dependencias));
  await app.ready();

  return {
    base,
    db,
    dependencias,
    app,
    token: (u) => emisor.tokenDe(u),
    async cerrar() {
      await app.close();
      await base.cerrar();
    },
  };
}
