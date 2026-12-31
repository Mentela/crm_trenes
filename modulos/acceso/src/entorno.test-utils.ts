// Entorno de los tests de integración del módulo (ADR 0006: PostgreSQL real, sin mocks): base efímera con los esquemas
// red, auditoría, eventos y acceso migrados como crm_migrador, líneas de la red sembradas, un reloj que el test fija y
// la app de Fastify con identidad, OpenAPI y el plugin del módulo, como la arma `apps/api`: atiende como crm_app (ADR
// 0011, T1-232).
import path from "node:path";
import { type Almacen, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { crearDb, descubrirFuentes, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, camposNoAdmitidos, ErrorDeDominio, type Reloj, textoNoAdmitido } from "@crm/nucleo";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { Concesion, DependenciasDeAcceso } from "./aplicacion/index.ts";
import type { TablasDeAcceso } from "./db/esquema.ts";
import { crearPluginDeAcceso } from "./http/index.ts";

/** TdP a las 0 h del 1 de marzo de 2027 (hora argentina); la concesión termina 50 años después. */
export const CONCESION: Concesion = {
  empresa: "concesionaria",
  tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"),
  finDeConcesion: "2077-02-28",
};

const usuario = (id: string, empresa: string, roles: Usuario["roles"], alcance: Usuario["alcance"]): Usuario => ({
  id,
  nombre: id,
  empresa,
  roles,
  alcance,
});

const todo = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;
const deLaEmpresa = (empresa: string, lineas: Usuario["alcance"]["lineas"] = SIN_RESTRICCION): Usuario["alcance"] => ({
  empresas: [empresa],
  lineas,
  ramales: SIN_RESTRICCION,
});

export const USUARIOS = {
  /** Dos usuarios del concesionario: la separación de funciones con la concesionaria como operador usa los dos. */
  concesionarioA: usuario("u-conc-a", "concesionaria", ["concesionario"], todo),
  concesionarioB: usuario("u-conc-b", "concesionaria", ["concesionario"], todo),
  /** El que además puede ver datos de personas (Ley 25.326): baja los archivos de las evidencias con un motivo. */
  concesionarioConReservados: usuario("u-conc-r", "concesionaria", ["concesionario", "datos_reservados"], todo),
  /** Operador de cargas que solo trabaja en Belgrano. */
  operadorNorte: usuario("u-op-norte", "cargas-norte", ["operador"], deLaEmpresa("cargas-norte", ["belgrano"])),
  /** Otro operador, en todas las líneas. */
  operadorSur: usuario("u-op-sur", "cargas-sur", ["operador"], deLaEmpresa("cargas-sur")),
  /** Un usuario con rol concesionario pero de la empresa de un operador: conflicto de interés. */
  concesionarioDelOperador: usuario("u-conc-op", "cargas-norte", ["concesionario"], todo),
  /** Subcontratista de un ramal: el acceso abierto no se asigna por ramal, no ve estos registros. */
  subcontratista: usuario("u-sub", "via-norte", ["subcontratista"], {
    empresas: ["via-norte", "concesionaria"],
    lineas: ["belgrano"],
    ramales: ["c3"],
  }),
  cnrt: usuario("u-cnrt", "cnrt", ["cnrt"], todo),
} as const;

/** Una versión de los criterios de asignación que cumple con el contrato 7.2.3.3: los cinco factores suman 100. */
export const criteriosDePrueba = () => ({
  factores: {
    seguridadOperacional: { peso: 30, medicion: "Restricciones de velocidad del tramo en el plan de carga" },
    eficiencia: { peso: 20, medicion: "Toneladas por tren sobre la capacidad de la ventana" },
    continuidad: { peso: 20, medicion: "Meses seguidos con circulación en el tramo" },
    minimoConflicto: { peso: 10, medicion: "Cruces que agrega la ventana pedida" },
    usoEfectivoHistorico: { peso: 20, medicion: "Ventanas usadas sobre las asignadas en 12 meses" },
  },
  cambios: "Primera versión",
});

/** Reloj de los tests: la hora la fija cada test. */
export type RelojDePrueba = Reloj & { fijar(instante: Date | string): void };

function relojDePrueba(inicio: string): RelojDePrueba {
  let actual = new Date(inicio);
  return {
    ahora: () => new Date(actual),
    fijar: (instante) => {
      actual = new Date(instante);
    },
  };
}

export type Entorno = {
  base: BaseDePrueba;
  /** Conexión de la aplicación (crm_app): la del plugin y los casos de uso, como en `apps/api/src/arranque.ts`. */
  db: Kysely<TablasDeAcceso>;
  /**
   * Conexión de la dueña de la base (el administrador de DATABASE_URL), aparte de la de la aplicación: para sembrar lo
   * que la aplicación no escribe (las líneas de la red) e inspeccionar lo que no puede leer (`eventos.outbox`; ADR 0003
   * y 0011). Nunca se le pasa al plugin ni a los casos de uso: un privilegio que le falte a crm_app quedaría oculto.
   */
  dbDuena: Kysely<TablasDeAcceso>;
  dependencias: DependenciasDeAcceso;
  reloj: RelojDePrueba;
  app: FastifyInstance;
  /** Cada línea que escribió el log de la app, en JSON. */
  log: string[];
  token(usuario: Usuario): Promise<string>;
  /** Con `bucket`, cada clave que se subió al almacén, en orden. */
  subidas: string[];
  cerrar(): Promise<void>;
};

export const TAMANO_MAXIMO_DE_ARCHIVO = 2_000_000;

/** El almacén real (MinIO), que además anota cada clave que quedó subida: el puerto no lista. */
async function almacenDePrueba(bucket: string, subidas: string[]) {
  const s3 = await levantarS3DePrueba();
  const real = crearAlmacen(
    configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: s3.endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
      ARCHIVOS_S3_BUCKET: bucket,
      ARCHIVOS_RETENCION_DIAS: "1",
    }),
  );
  await real.prepararBucket();
  const almacen: Almacen = {
    ...real,
    async subir(archivo) {
      const subido = await real.subir(archivo);
      subidas.push(archivo.clave);
      return subido;
    },
  };
  return { almacen, detener: () => s3.detener() };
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

/** `bucket`: levanta además el almacén de las evidencias, con uno propio de cada archivo de tests. */
export async function prepararEntorno({ bucket }: { bucket?: string } = {}): Promise<Entorno> {
  const subidas: string[] = [];
  const s3 = bucket ? await almacenDePrueba(bucket, subidas) : null;
  const base = await crearBaseDePrueba();
  const raiz = path.resolve(import.meta.dirname, "../../..");
  const fuentes = (await descubrirFuentes(raiz)).filter((f) =>
    ["red", "auditoria", "eventos", "acceso"].includes(f.esquema),
  );
  // Migra como crm_migrador; el plugin y los casos de uso atienden como crm_app, como `apps/api/src/arranque.ts`.
  await base.migrar(fuentes);
  const db = crearDb<TablasDeAcceso>(base.poolApp);
  const dbDuena = crearDb<TablasDeAcceso>(base.pool);
  // Las líneas de la red no las escribe la aplicación (crm_app solo las lee, `red/0003`): se siembran como la dueña.
  await sql`insert into red.lineas (codigo, nombre) values ('belgrano', 'Belgrano'), ('urquiza', 'Urquiza')`.execute(
    dbDuena,
  );

  const emisor = await crearEmisorDePrueba();
  // 10 de junio de 2026, en la etapa de transición (antes de la TdP).
  const reloj = relojDePrueba("2026-06-10T15:00:00-03:00");
  const dependencias: DependenciasDeAcceso = {
    db,
    concesion: CONCESION,
    reloj,
    ...(s3 ? { almacen: s3.almacen, tamanoMaximoDeArchivo: TAMANO_MAXIMO_DE_ARCHIVO } : {}),
  };
  const log: string[] = [];
  const app = Fastify({ logger: { level: "trace", stream: { write: (linea: string) => void log.push(linea) } } });
  app.setErrorHandler((error, request, reply) => {
    const problema = aProblema(normalizar(error), { instance: request.url.split("?")[0] ?? request.url });
    // Como `ponerReintento` de `apps/api/src/app.ts` (T1-642): lo que dice cuánto esperar sale con `Retry-After`.
    if (error instanceof ErrorDeDominio && "reintentarEnSegundos" in error) {
      reply.header("retry-after", String(error.reintentarEnSegundos));
    }
    reply.status(problema.status).type("application/problem+json").send(problema);
  });
  await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "pruebas", version: "0" } } });
  await app.register(identidad, {
    verificar: crearVerificador({
      emisor: emisor.emisor,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      // Sin ella ningún rol reservado vale (Ley 25.326).
      empresaConcesionaria: CONCESION.empresa,
    }),
    auditarConsulta: async () => {},
  });
  // El control de textos lo monta `apps/api` para todas las rutas (controlDeTextos.ts, T1-520) y el módulo no puede
  // importarlo. Esto lo representa con la misma regla de `@crm/nucleo`; el montaje real lo prueban los tests de la API.
  app.addHook("preValidation", async ({ params, query, body, routeOptions: { schema } }) => {
    const errores = [
      ...camposNoAdmitidos(params, schema?.params),
      ...camposNoAdmitidos(query, schema?.querystring),
      ...camposNoAdmitidos(body, schema?.body),
    ];
    if (errores.length > 0) throw textoNoAdmitido(errores);
  });
  await app.register(crearPluginDeAcceso(dependencias));
  await app.ready();

  return {
    base,
    db,
    dbDuena,
    dependencias,
    reloj,
    app,
    log,
    token: (u) => emisor.tokenDe(u),
    subidas,
    async cerrar() {
      await app.close();
      await base.cerrar();
      await s3?.detener();
    },
  };
}
