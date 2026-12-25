// Entorno de los tests de integración del pedido de exportación (ADR 0006: PostgreSQL real, sin mocks de la base): base
// efímera con los esquemas auditoría, eventos y exportación migrados como `crm_migrador`, y la app de Fastify con OpenAPI,
// el plugin de identidad y el del módulo, como la arma `apps/api`: con la credencial de la aplicación (crm_app, ADR 0011;
// T1-235). Los usuarios con el rol `administracion` (T1-86) se
// arman con los ayudantes de prueba de `@crm/identidad` (emisor de tokens y verificador), sin pasar por el verificador
// de `apps/api` (T1-103).
import path from "node:path";
import { crearDb, descubrirFuentes, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario, type Verificador } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, type Reloj, relojFijo } from "@crm/nucleo";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { AlmacenDeExportaciones, DependenciasDeDescarga, TrabajosDeExportacion } from "./aplicacion/index.ts";
import type { TablasDeExportacion } from "./db/esquema.ts";
import { crearPluginDeExportacion } from "./http/index.ts";

const todo = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;
const deSuEmpresa = (empresa: string): Usuario["alcance"] => ({
  empresas: [empresa],
  lineas: SIN_RESTRICCION,
  ramales: SIN_RESTRICCION,
});

const usuario = (id: string, empresa: string, roles: Usuario["roles"], alcance: Usuario["alcance"]): Usuario => ({
  id,
  nombre: id,
  empresa,
  roles,
  alcance,
});

export const EMPRESA = "concesionaria";
export const OTRA_EMPRESA = "otra-concesionaria";

export const USUARIOS = {
  /** Quien pide: concesionario con el rol `administracion`. */
  ana: usuario("u-ana", EMPRESA, ["concesionario", "administracion"], deSuEmpresa(EMPRESA)),
  /** Otra persona con el rol `administracion` de la misma empresa: aprueba o rechaza. */
  beto: usuario("u-beto", EMPRESA, ["concesionario", "administracion"], deSuEmpresa(EMPRESA)),
  /** Una tercera, para las dos aprobaciones en paralelo. */
  carla: usuario("u-carla", EMPRESA, ["concesionario", "administracion"], deSuEmpresa(EMPRESA)),
  /** Con el rol y alcance sin restricción de empresas, pero de otra empresa (otra concesión que comparte la API). */
  otraEmpresa: usuario("u-otra", OTRA_EMPRESA, ["concesionario", "administracion"], todo),
  /** Concesionario sin el rol `administracion`: lee y escribe en los módulos, pero no exporta. */
  concesionario: usuario("u-concesionario", EMPRESA, ["concesionario"], deSuEmpresa(EMPRESA)),
  /** Solo el rol reservado: no da acceso por sí solo (T1-86). */
  soloAdministracion: usuario("u-solo-admin", EMPRESA, ["administracion"], deSuEmpresa(EMPRESA)),
  operador: usuario("u-operador", "operador-ejemplo", ["operador"], deSuEmpresa("operador-ejemplo")),
  subcontratista: usuario("u-sub", "via-norte", ["subcontratista"], {
    empresas: ["via-norte", EMPRESA],
    lineas: ["belgrano"],
    ramales: ["c3"],
  }),
  cnrt: usuario("u-cnrt", "cnrt", ["cnrt"], todo),
} as const;

/** Una llamada al almacén de exportaciones, tal como la registró el almacén falso. */
export type LlamadaAlAlmacen =
  | { metodo: "existe"; clave: string; version: string }
  | { metodo: "urlFirmada"; clave: string; version: string; segundos: number };

/**
 * Almacén de exportaciones falso (el puerto del módulo; el real es el de T1-125 con T1-164, que conecta T1-61):
 * registra cada llamada, tiene los archivos que se le cargan y, con `fallar`, lanza como un error de red o de permiso.
 */
export type AlmacenFalso = AlmacenDeExportaciones & {
  llamadas: LlamadaAlAlmacen[];
  archivos: Set<string>;
  fallar: Error | null;
  guardar(clave: string, version: string): void;
  borrar(clave: string, version: string): void;
  reiniciar(): void;
};

export function crearAlmacenFalso(): AlmacenFalso {
  const nombre = (clave: string, version: string) => `${clave}@${version}`;
  const almacen: AlmacenFalso = {
    llamadas: [],
    archivos: new Set(),
    fallar: null,
    guardar: (clave, version) => void almacen.archivos.add(nombre(clave, version)),
    borrar: (clave, version) => void almacen.archivos.delete(nombre(clave, version)),
    reiniciar() {
      almacen.llamadas.length = 0;
      almacen.archivos.clear();
      almacen.fallar = null;
    },
    async existe(clave, version) {
      almacen.llamadas.push({ metodo: "existe", clave, version });
      if (almacen.fallar) throw almacen.fallar;
      return almacen.archivos.has(nombre(clave, version));
    },
    async urlFirmada(clave, version, segundos) {
      almacen.llamadas.push({ metodo: "urlFirmada", clave, version, segundos });
      return `https://almacen.prueba/${encodeURIComponent(clave)}?version=${encodeURIComponent(version)}&vence=${segundos}`;
    },
  };
  return almacen;
}

/** El puerto de los trabajos con la cola vacía: ningún pedido tiene trabajo. */
export const SIN_TRABAJOS_EN_LA_COLA: TrabajosDeExportacion = { estadosDelPedido: async () => [] };

/** Reloj de los tests que se puede fijar en cualquier instante (el de `@crm/nucleo` solo avanza). */
export type RelojDePrueba = Reloj & { fijar(instante: Date | string): void; avanzar(ms: number): void };

export function crearRelojDePrueba(inicio: Date | string = new Date()): RelojDePrueba {
  let actual = relojFijo(inicio);
  return {
    ahora: () => actual.ahora(),
    avanzar: (ms) => actual.avanzar(ms),
    fijar(instante) {
      actual = relojFijo(instante);
    },
  };
}

/**
 * El instante base de los tests que mezclan un reloj fijo con el `now()` de la base (T1-272): la fecha real de
 * PostgreSQL más un día, leída una sola vez en `beforeAll`. Con un literal, los tests fallan solos cuando la fecha real
 * lo pasa: `aprobarPedido` escribe `resuelto_en = now()` y `marcarEnCurso` con el reloj fijo quedaría antes
 * (23514, `orden_en_curso_tras_resolucion`, 0005; T1-184). El día de margen cubre los microsegundos que un `Date`
 * trunca y la diferencia entre el reloj del proceso y el de la base.
 */
export async function instanteBaseDePrueba(db: Kysely<TablasDeExportacion>): Promise<Date> {
  const { rows } = await sql<{ base: Date }>`
    select date_trunc('milliseconds', now() + interval '1 day') as base`.execute(db);
  const base = rows[0]?.base;
  if (!(base instanceof Date)) throw new Error("La base no devolvió el instante de los tests");
  return base;
}

export type Entorno = {
  base: BaseDePrueba;
  /** Conexión de la aplicación (crm_app): la del plugin y los casos de uso, como en `apps/api/src/arranque.ts`. */
  db: Kysely<TablasDeExportacion>;
  /**
   * Conexión de la dueña de la base (el administrador de DATABASE_URL), aparte de la de la aplicación: para sembrar lo
   * que la aplicación no escribe e inspeccionar lo que no puede leer (`eventos.outbox`; ADR 0003 y 0011) o
   * preparar lo que no puede hacer (el trigger de la falla inyectada en la auditoría). Nunca se le pasa al plugin ni a los casos de uso: un privilegio que le falte a crm_app quedaría oculto.
   */
  dbDuena: Kysely<TablasDeExportacion>;
  dependencias: DependenciasDeDescarga;
  almacen: AlmacenFalso;
  reloj: RelojDePrueba;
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
 * Dos concesiones que comparten la API: el verificador de cada una acepta el rol `administracion` solo en los usuarios
 * de su empresa (T1-86). Se prueba primero el de la concesionaria y, si lo rechaza, el de la otra.
 */
function verificadorDeDosConcesiones(opciones: Omit<Parameters<typeof crearVerificador>[0], "empresaConcesionaria">) {
  const deLaConcesionaria = crearVerificador({ ...opciones, empresaConcesionaria: EMPRESA });
  const deLaOtra = crearVerificador({ ...opciones, empresaConcesionaria: OTRA_EMPRESA });
  const verificar: Verificador = async (token) => {
    try {
      return await deLaConcesionaria(token);
    } catch (error) {
      try {
        return await deLaOtra(token);
      } catch {
        throw error;
      }
    }
  };
  return verificar;
}

export async function prepararEntorno(): Promise<Entorno> {
  const base = await crearBaseDePrueba();
  const raiz = path.resolve(import.meta.dirname, "../../..");
  const fuentes = (await descubrirFuentes(raiz)).filter((f) =>
    ["auditoria", "eventos", "exportacion"].includes(f.esquema),
  );
  await base.migrar(fuentes);
  // La API atiende como crm_app (ADR 0011): el plugin y los casos de uso usan esa conexión, así un privilegio que le
  // falte (en `exportacion`, `auditoria` o `eventos`) hace fallar los tests de rutas (T1-235).
  const db = crearDb<TablasDeExportacion>(base.poolApp);
  const dbDuena = crearDb<TablasDeExportacion>(base.pool);
  const almacen = crearAlmacenFalso();
  const reloj = crearRelojDePrueba();
  const dependencias: DependenciasDeDescarga = { db, almacen, reloj };

  const emisor = await crearEmisorDePrueba();
  const app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    const problema = aProblema(normalizar(error), { instance: request.url.split("?")[0] ?? request.url });
    reply.status(problema.status).type("application/problem+json").send(problema);
  });
  await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "pruebas", version: "0" } } });
  await app.register(identidad, {
    verificar: verificadorDeDosConcesiones({
      emisor: emisor.emisor,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
    }),
    auditarConsulta: async () => {},
  });
  await app.register(crearPluginDeExportacion(dependencias));
  await app.ready();

  return {
    base,
    db,
    dbDuena,
    dependencias,
    almacen,
    reloj,
    app,
    token: (u) => emisor.tokenDe(u),
    async cerrar() {
      await app.close();
      await base.cerrar();
    },
  };
}
