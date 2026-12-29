// Entorno de los tests de integración de las rutas del módulo (ADR 0006: PostgreSQL real, sin mocks): base efímera con
// los esquemas de auditoría, eventos y sucesos migrados y la app de Fastify con identidad, OpenAPI y el plugin del
// módulo, como la arma `apps/api`. La hora la fija el test con `relojFijo`; la red ferroviaria es una implementación en
// memoria del puerto `ConsultasDeRed` (ADR 0009 §2). Con `conAlmacen`, el almacén de evidencias es un MinIO real
// levantado para la corrida (`levantarS3DePrueba` de @crm/archivos).
import path from "node:path";
import { type Almacen, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { crearDb, descubrirFuentes, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador, identidad, type OpcionesIdentidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, type Reloj } from "@crm/nucleo";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance, type LightMyRequestResponse } from "fastify";
import type { TablasDeSucesos } from "./db/esquema.ts";
import { crearPluginDeSucesos, type DependenciasDeSucesos } from "./http/index.ts";
import { crearRedEnMemoria, type RedEnMemoria, tramo } from "./redEnMemoria.test-utils.ts";

/** TdP a las 0 h del 1 de marzo de 2027 (hora argentina); la concesión termina 50 años después. */
export const CONCESION = { tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"), finDeConcesion: "2077-02-28" };

/**
 * La red del escenario (ADR 0009 §2, en memoria): Belgrano C3 del km 0 al 600 y C14 del 0 al 300, concesionados desde
 * la TdP. Más allá del km 600 de C3, o en otro ramal, la ubicación queda fuera de la concesión.
 */
export const RED_DEL_ESCENARIO = [tramo("c3", 0, 600), tramo("c14", 0, 300)];

export type Entorno = {
  base: BaseDePrueba<TablasDeSucesos>;
  db: Kysely<TablasDeSucesos>;
  dependencias: DependenciasDeSucesos;
  /** El puerto de red en memoria, con las consultas que recibió. */
  red: RedEnMemoria;
  /** El almacén de evidencias, si se pidió `conAlmacen`. */
  almacen: Almacen | undefined;
  /** El S3 de ese almacén, para armar otro cliente. */
  s3: S3DePrueba | undefined;
  app: FastifyInstance;
  token(usuario: Usuario): Promise<string>;
  pedir(
    usuario: Usuario,
    metodo: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    cuerpo?: unknown,
  ): Promise<LightMyRequestResponse>;
  eventos(tipo: string, clave: string, valor: string): Promise<Record<string, unknown>[]>;
  auditados(recurso: string): Promise<{ accion: string; actor: string }[]>;
  /** Lo que nombra `textosGuardados` en el `antes` o el `despues` de un registro auditado, leído de su tabla: campo → texto. */
  textosGuardados(auditado: unknown): Promise<Record<string, string>>;
  cerrar(): Promise<void>;
};

/** Concesionario de una empresa propia del escenario, con toda la red a la vista pero solo sus registros. */
export const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

/** Subcontratista de una empresa, restringido a la línea Belgrano y a los ramales que se le pasen. */
export const subcontratistaDe = (empresa: string, ramales: string[]): Usuario => ({
  id: `u-sub-${empresa}`,
  nombre: `sub ${empresa}`,
  empresa,
  roles: ["subcontratista"],
  alcance: { empresas: [empresa], lineas: ["belgrano"], ramales },
});

/** Usuario de una empresa operadora con acceso abierto (rol `operador`): su alcance es solo su propia empresa. */
export const operadorDe = (empresa: string): Usuario => ({
  id: `u-op-${empresa}`,
  nombre: `operador ${empresa}`,
  empresa,
  roles: ["operador"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

export const CNRT: Usuario = {
  id: "u-cnrt",
  nombre: "CNRT",
  empresa: "cnrt",
  roles: ["cnrt"],
  alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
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

export async function prepararEntorno(opciones: {
  reloj: Reloj;
  red?: RedEnMemoria;
  conAlmacen?: boolean;
  /** Otra concesión (por ejemplo, con la empresa concesionaria); por omisión, `CONCESION`. */
  concesion?: DependenciasDeSucesos["concesion"];
  /** La empresa del concesionario, la única cuyos usuarios pueden tener el rol `datos_reservados` (T1-86). */
  empresaConcesionaria?: string;
  /** Opciones del módulo para el escenario (T1-129: archivos y evidencias; T1-142: los topes de las lecturas). */
  opciones?: Pick<DependenciasDeSucesos, "tamanoMaximoDeArchivo" | "limitesDeEvidencias" | "limitesDeLectura">;
  /** Recibe cada consulta que la app audita (técnico 10.2); sin esto, no se guardan. */
  auditarConsulta?: OpcionesIdentidad["auditarConsulta"];
  /** Recibe cada línea del log de la app, desde `warn`, y los 500 como los escribe `apps/api`; sin esto, no hay log. */
  alEscribirElLog?: (linea: string) => void;
}): Promise<Entorno> {
  let s3: S3DePrueba | undefined;
  let almacen: Almacen | undefined;
  if (opciones.conAlmacen) {
    s3 = await levantarS3DePrueba();
    almacen = crearAlmacen(
      configuracionDesdeEntorno({
        ARCHIVOS_S3_ENDPOINT: s3.endpoint,
        ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
        ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
        ARCHIVOS_S3_BUCKET: "crm-pruebas-sucesos",
        ARCHIVOS_RETENCION_DIAS: "1",
      }),
    );
    await almacen.prepararBucket();
  }
  const base = await crearBaseDePrueba<TablasDeSucesos>();
  const raiz = path.resolve(import.meta.dirname, "../../..");
  const fuentes = (await descubrirFuentes(raiz)).filter((f) =>
    ["auditoria", "eventos", "informes", "sucesos"].includes(f.esquema),
  );
  await base.migrar(fuentes);
  // Con la credencial dueña, como los demás módulos: auditoría y eventos todavía no otorgan nada a crm_app (ADR 0011).
  // Que la aplicación no borre ni altere lo inalterable lo prueban `db/*.test.ts` como crm_app.
  const db = crearDb<TablasDeSucesos>(base.pool);

  const emisor = await crearEmisorDePrueba();
  const red = opciones.red ?? crearRedEnMemoria(RED_DEL_ESCENARIO);
  const dependencias: DependenciasDeSucesos = {
    db,
    concesion: opciones.concesion ?? CONCESION,
    reloj: opciones.reloj,
    consultasDeRed: red,
    ...(almacen ? { almacen } : {}),
    ...opciones.opciones,
  };
  const { alEscribirElLog } = opciones;
  const app = Fastify(alEscribirElLog ? { logger: { level: "warn", stream: { write: alEscribirElLog } } } : {});
  app.setErrorHandler((error, request, reply) => {
    const problema = aProblema(normalizar(error), { instance: request.url.split("?")[0] ?? request.url });
    // Un 500 en un test es un error del código: que se vea la causa, no solo el problem+json.
    if (alEscribirElLog && !(error instanceof ErrorDeDominio)) request.log.error({ err: error }, "error no controlado");
    else if (problema.status >= 500) console.error(error);
    reply.status(problema.status).type("application/problem+json").send(problema);
  });
  await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "pruebas", version: "0" } } });
  await app.register(identidad, {
    verificar: crearVerificador({
      emisor: emisor.emisor,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      ...(opciones.empresaConcesionaria ? { empresaConcesionaria: opciones.empresaConcesionaria } : {}),
    }),
    auditarConsulta: opciones.auditarConsulta ?? (async () => {}),
  });
  await app.register(crearPluginDeSucesos(dependencias));
  await app.ready();

  return {
    base,
    db,
    dependencias,
    red,
    almacen,
    s3,
    app,
    token: (u) => emisor.tokenDe(u),
    async pedir(usuario, metodo, url, cuerpo) {
      return app.inject({
        method: metodo,
        url,
        headers: { authorization: `Bearer ${await emisor.tokenDe(usuario)}` },
        ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
      });
    },
    async eventos(tipo, clave, valor) {
      const { rows } = await sql<{ datos: Record<string, unknown> }>`
        select datos from eventos.outbox where tipo = ${tipo} and datos->>${clave} = ${valor} order by seq`.execute(db);
      return rows.map((r) => r.datos);
    },
    async auditados(recurso) {
      const { rows } = await sql<{ accion: string; actor: string }>`
        select accion, actor from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(db);
      return rows;
    },
    async textosGuardados(auditado) {
      const guardados =
        (auditado as { textosGuardados?: { campo: string; id: string }[] } | null)?.textosGuardados ?? [];
      const textos: Record<string, string> = {};
      for (const { campo, id } of guardados) {
        const fila = await db
          .selectFrom("sucesos.textos_de_la_auditoria")
          .select(["campo", "texto"])
          .where("id", "=", id)
          .executeTakeFirstOrThrow();
        if (fila.campo !== campo) throw new Error(`La fila ${id} es de ${fila.campo} y la auditoría dice ${campo}`);
        textos[campo] = fila.texto;
      }
      return textos;
    },
    async cerrar() {
      await app.close();
      await base.cerrar();
      await s3?.detener();
    },
  };
}
