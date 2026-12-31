// Entorno de los tests de integración del módulo (ADR 0006: PostgreSQL real, sin mocks): base efímera con los esquemas de
// auditoría, eventos y boletines migrados como crm_migrador; un reloj que el test fija; y la app de Fastify con identidad,
// OpenAPI y el plugin del módulo, como la arma `apps/api`: atiende como crm_app (ADR 0011).
import path from "node:path";
import { crearDb, descubrirFuentes, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { Evento } from "@crm/eventos";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, camposNoAdmitidos, ErrorDeDominio, nuevoId, type Reloj, textoNoAdmitido } from "@crm/nucleo";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { TablasDeBoletines } from "./db/esquema.ts";
import { crearPluginDeBoletines, type DependenciasDeBoletines } from "./http/index.ts";

const usuario = (id: string, empresa: string, roles: Usuario["roles"], alcance: Usuario["alcance"]): Usuario => ({
  id,
  nombre: `Nombre de ${id}`,
  empresa,
  roles,
  alcance,
});
const deLaEmpresa = (empresa: string, lineas: Usuario["alcance"]["lineas"] = SIN_RESTRICCION): Usuario["alcance"] => ({
  empresas: [empresa],
  lineas,
  ramales: SIN_RESTRICCION,
});

export const USUARIOS = {
  /** Quien designa: no está designado para nada. */
  jefatura: usuario("u-jefatura", "concesionaria", ["concesionario"], deLaEmpresa("concesionaria")),
  /** Los tests los designan como Operador de Control. */
  controlA: usuario("u-control-a", "concesionaria", ["concesionario"], deLaEmpresa("concesionaria")),
  controlB: usuario("u-control-b", "concesionaria", ["concesionario"], deLaEmpresa("concesionaria")),
  /** De la concesionaria, pero solo con Belgrano a cargo. */
  deBelgrano: usuario("u-belgrano", "concesionaria", ["concesionario"], deLaEmpresa("concesionaria", ["belgrano"])),
  /** De la concesionaria, pero solo con el ramal c3 de Belgrano a cargo. */
  delRamalC3: usuario("u-ramal-c3", "concesionaria", ["concesionario"], {
    empresas: ["concesionaria"],
    lineas: ["belgrano"],
    ramales: ["c3"],
  }),
  /** Subcontratista del ramal c3 de Belgrano, que ve lo suyo y lo de la concesionaria en ese ramal. */
  subcontratista: usuario("u-subcontratista", "via-norte", ["subcontratista"], {
    empresas: ["via-norte", "concesionaria"],
    lineas: ["belgrano"],
    ramales: ["c3"],
  }),
  operador: usuario("u-operador", "cargas-sur", ["operador"], deLaEmpresa("cargas-sur")),
  otroOperador: usuario("u-otro-operador", "cargas-norte", ["operador"], deLaEmpresa("cargas-norte")),
  /** Rol de concesionario en la empresa de un operador: no es de la concesionaria. */
  concesionarioAjeno: usuario("u-ajeno", "cargas-sur", ["concesionario"], deLaEmpresa("cargas-sur")),
  /** Los dos roles a la vez: no representa a la concesionaria (contrato 7.2.10.2). */
  mixto: usuario("u-mixto", "concesionaria", ["concesionario", "operador"], deLaEmpresa("concesionaria")),
  cnrt: usuario("u-cnrt", "cnrt", ["cnrt"], {
    empresas: SIN_RESTRICCION,
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
} as const;

/** 1 de marzo de 2027 a las 22:30 en la Argentina: en UTC ya es el 2. */
export const AHORA = "2027-03-01T22:30:00-03:00";

export type RelojDePrueba = Reloj & { fijar(instante: string): void };

export type Entorno = {
  base: BaseDePrueba;
  /** La conexión de la aplicación (crm_app): la del plugin y los casos de uso. */
  db: Kysely<TablasDeBoletines>;
  /** La dueña de la base, solo para inspeccionar lo que crm_app no lee. La aplicación nunca la usa. */
  dbDuena: Kysely<TablasDeBoletines>;
  app: FastifyInstance;
  reloj: RelojDePrueba;
  /** Cada línea que escribió el log de la app. */
  log: string[];
  pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown): Promise<Respuesta>;
  /** Todo lo que una escritura puede dejar. */
  guardado(): Promise<{ boletines: number; designaciones: number; registros: number; eventos: number }>;
  auditoria(recurso: string): Promise<{ accion: string; actor: string; antes: unknown; despues: unknown }[]>;
  eventos(tipo: string): Promise<{ datos: Record<string, unknown>; reservados: string[]; externo: boolean }[]>;
  /** Otra conexión tiene tomada la cabeza de la auditoría mientras corre `hacer`. */
  conLaAuditoriaOcupada<R>(hacer: () => Promise<R>): Promise<R>;
  /**
   * Corre `pedir` mientras otra conexión de la aplicación tiene hecho `tomar` sin confirmar. Cuando la base dice que alguien
   * espera a esa conexión (desde hace al menos `esperaMinimaMs`), corre `alEsperar`, confirma y devuelve lo que dio `pedir`.
   */
  mientrasOtraNoConfirma<R>(caso: {
    tomar: string;
    pedir: () => Promise<R>;
    esperaMinimaMs?: number;
    alEsperar?: () => void;
  }): Promise<R>;
  cerrar(): Promise<void>;
};
// biome-ignore lint/suspicious/noExplicitAny: el JSON de la respuesta lo afirma cada test.
export type Respuesta = { estado: number; cuerpo: any; texto: string; cabeceras: Record<string, unknown> };

function normalizar(error: unknown): unknown {
  if (error instanceof ErrorDeDominio) return error;
  const e = error as Partial<FastifyError>;
  const estado = typeof e.statusCode === "number" ? e.statusCode : 0;
  if (estado < 400 || estado > 499) return error;
  return new ErrorDeDominio({ codigo: e.validation ? "validacion" : `http-${estado}`, titulo: "Solicitud", estado });
}

export async function prepararEntorno(extra: Partial<DependenciasDeBoletines> = {}): Promise<Entorno> {
  const base = await crearBaseDePrueba();
  const raiz = path.resolve(import.meta.dirname, "../../..");
  await base.migrar(
    (await descubrirFuentes(raiz)).filter((f) => ["auditoria", "eventos", "boletines"].includes(f.esquema)),
  );
  const db = crearDb<TablasDeBoletines>(base.poolApp);
  const dbDuena = crearDb<TablasDeBoletines>(base.pool);
  let instante = new Date(AHORA);
  const reloj: RelojDePrueba = {
    ahora: () => new Date(instante),
    fijar: (nuevo) => {
      instante = new Date(nuevo);
    },
  };

  const emisor = await crearEmisorDePrueba();
  const log: string[] = [];
  const app = Fastify({ logger: { level: "trace", stream: { write: (linea: string) => void log.push(linea) } } });
  app.setErrorHandler((error, request, reply) => {
    const problema = aProblema(normalizar(error), { instance: request.url.split("?")[0] ?? request.url });
    // Como `ponerReintento` de `apps/api/src/app.ts`.
    if (error instanceof ErrorDeDominio && "reintentarEnSegundos" in error) {
      reply.header("retry-after", String(error.reintentarEnSegundos));
    }
    reply.status(problema.status).type("application/problem+json").send(problema);
  });
  await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "pruebas", version: "0" } } });
  await app.register(identidad, {
    verificar: crearVerificador({ emisor: emisor.emisor, audiencia: emisor.audiencia, claves: emisor.claves }),
    auditarConsulta: async () => {},
  });
  // El control de textos lo monta `apps/api` para todas las rutas (T1-520); acá lo representa la misma regla.
  app.addHook("preValidation", async ({ params, query, body, routeOptions: { schema } }) => {
    const errores = [
      ...camposNoAdmitidos(params, schema?.params),
      ...camposNoAdmitidos(query, schema?.querystring),
      ...camposNoAdmitidos(body, schema?.body),
    ];
    if (errores.length > 0) throw textoNoAdmitido(errores);
  });
  await app.register(crearPluginDeBoletines({ db, reloj, concesion: { empresa: "concesionaria" }, ...extra }));
  await app.ready();

  return {
    base,
    db,
    dbDuena,
    app,
    reloj,
    log,
    async pedir(quien, method, url, cuerpo) {
      const r = await app.inject({
        method,
        url,
        headers: {
          authorization: `Bearer ${await emisor.tokenDe(quien)}`,
          ...(cuerpo === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(cuerpo === undefined ? {} : { payload: JSON.stringify(cuerpo) }),
      });
      return { estado: r.statusCode, cuerpo: r.json(), texto: r.body, cabeceras: r.headers };
    },
    async guardado() {
      const { rows } = await sql<Awaited<ReturnType<Entorno["guardado"]>>>`
        select (select count(*)::int from boletines.boletines_de_novedades) as boletines,
               (select count(*)::int from boletines.designaciones) as designaciones,
               (select count(*)::int from auditoria.registro) as registros,
               (select count(*)::int from eventos.outbox) as eventos`.execute(dbDuena);
      return rows[0] as Awaited<ReturnType<Entorno["guardado"]>>;
    },
    async auditoria(recurso) {
      const { rows } = await sql<Awaited<ReturnType<Entorno["auditoria"]>>[number]>`
        select accion, actor, antes, despues from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
        dbDuena,
      );
      return rows;
    },
    async eventos(tipo) {
      const { rows } = await sql<Awaited<ReturnType<Entorno["eventos"]>>[number]>`
        select datos, reservados, externo from eventos.outbox where tipo = ${tipo} order by seq`.execute(dbDuena);
      return rows;
    },
    async conLaAuditoriaOcupada(hacer) {
      const otra = await base.pool.connect();
      try {
        await otra.query("begin");
        await otra.query("select secuencia from auditoria.tomar_cabeza()");
        return await hacer();
      } finally {
        await otra.query("rollback");
        otra.release();
      }
    },
    async mientrasOtraNoConfirma({ tomar, pedir, esperaMinimaMs = 0, alEsperar }) {
      const otra = await base.poolApp.connect();
      try {
        await otra.query("begin");
        await otra.query(tomar);
        const { rows } = await otra.query<{ pid: number }>("select pg_backend_pid() as pid");
        const pedido = pedir();
        // Si falla antes de que se la espere, el error lo da el `await` de abajo.
        pedido.catch(() => {});
        await esperarA(base, rows[0]?.pid ?? 0, esperaMinimaMs);
        alEsperar?.();
        await otra.query("commit");
        return await pedido;
      } finally {
        // Después de confirmar no hace nada.
        await otra.query("rollback");
        otra.release();
      }
    },
    async cerrar() {
      await app.close();
      await base.cerrar();
    },
  };
}

/** Espera a que otra conexión de esta base esté frenada por `pid` hace al menos `minimoMs`, mirando `pg_locks`. */
async function esperarA(base: BaseDePrueba, pid: number, minimoMs: number): Promise<void> {
  const limite = Date.now() + minimoMs + 5_000;
  while (Date.now() < limite) {
    const { rowCount } = await base.pool.query(
      `select 1 from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))
          and clock_timestamp() - waitstart >= make_interval(secs => $2)`,
      [pid, minimoMs / 1000],
    );
    if (rowCount) return;
    await new Promise((sigue) => setTimeout(sigue, 20));
  }
  throw new Error("Nadie esperó a la otra conexión");
}

/** Designa por la ruta, con la jefatura, desde el día de `AHORA`. Devuelve el id. */
export async function designar(
  entorno: Entorno,
  usuarioId: string,
  linea = "belgrano",
  funcion = "operador_de_control",
): Promise<string> {
  const r = await entorno.pedir(USUARIOS.jefatura, "POST", "/boletines/designaciones", {
    usuarioId,
    linea,
    funcion,
    vigenteDesde: "2027-03-01",
  });
  if (r.estado !== 201) throw new Error(r.texto);
  return r.cuerpo.id;
}

export const novedad = (cambios: Record<string, unknown> = {}) => ({
  tipo: "novedad",
  linea: "belgrano",
  ramal: "c3",
  km: 120.5,
  texto: "Trabajos de limpieza en la zona de vía",
  ...cambios,
});

/** Lo que un suceso puede traer de más, con lo que el boletín no puede copiar. */
export const PROHIBIDOS = ["Rosa Herida", "30111222", "Chocó contra el camión de Juan Pérez", "987654"];

/**
 * `sucesos.suceso-registrado` versión 1 como lo publica el módulo de sucesos (su SPEC.md), más campos que hoy no trae: un
 * lector tolerante los ignora y no los copia.
 */
export const eventoDeSuceso = (cambios: Record<string, unknown> = {}, evento: Partial<Evento> = {}): Evento => ({
  id: nuevoId("evt"),
  tipo: "sucesos.suceso-registrado",
  version: 1,
  ocurrido: new Date("2027-03-01T21:00:00-03:00"),
  reservados: [],
  datos: {
    sucesoId: nuevoId("suc"),
    numero: "BEL-2027-0001",
    empresaId: "concesionaria",
    linea: "belgrano",
    ramal: "c3",
    km: 87.125,
    fueraDeLaConcesion: false,
    estado: "registrado",
    clase: "accidente",
    categoria: "arrollamiento",
    subtipo: PROHIBIDOS[2],
    gravedad: "accidente_grave",
    registro: "accidentes",
    horaSuceso: "2027-03-01T20:40:00-03:00",
    horaConocimiento: "2027-03-01T20:45:00-03:00",
    conTerceros: true,
    victimas: { heridos: 987654, fallecidos: 0 },
    interrumpe: true,
    afectaViaPrincipal: true,
    marcas: { incendio: false, derrame: false, danoAmbiental: false },
    datosFaltantes: [],
    motivosDeHechoRelevante: [PROHIBIDOS[2]],
    descripcion: PROHIBIDOS[2],
    personas: [{ nombre: PROHIBIDOS[0], documento: PROHIBIDOS[1] }],
    ...cambios,
  },
  ...evento,
});
