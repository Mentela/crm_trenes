// App de pruebas de las rutas que escriben en la red (T1-379): armada como `apps/api` (identidad, problem+json,
// OpenAPI) y conectada con el rol `crm_app`, el de producción (ADR 0011), a una base efímera recién migrada.
import path from "node:path";
import { crearDb, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { type ConsultaAuditable, crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, relojFijo } from "@crm/nucleo";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { expect } from "vitest";
import { crearPluginDeRedFerroviaria, type DependenciasDeRedFerroviaria } from "./index.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
export const HOY = "2026-06-15";

const usuario = (
  id: string,
  roles: Usuario["roles"],
  alcance: Partial<Usuario["alcance"]> = {},
  empresa = "concesionaria",
): Usuario => ({
  id,
  nombre: id,
  empresa,
  roles,
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION, ...alcance },
});

export const USUARIOS = {
  concesionario: usuario("u-concesionario", ["concesionario"]),
  /** Otros dos con el mismo rol y alcance: los que confirman lo que registró el primero (T1-421). */
  otroConcesionario: usuario("u-otro", ["concesionario"]),
  tercerConcesionario: usuario("u-tercero", ["concesionario"]),
  /** El primero, con el id escrito de otra manera: no es otra persona. */
  concesionarioEnMayusculas: usuario(" U-Concesionario ", ["concesionario"]),
  soloBelgrano: usuario("u-belgrano", ["concesionario"], { lineas: ["belgrano"] }),
  /** Concesionario con alcance sobre un solo ramal de Urquiza. */
  soloU2: usuario("u-u2", ["concesionario"], { lineas: ["urquiza"], ramales: ["u2"] }),
  /** Con el rol y el alcance, pero de otra empresa. */
  otraEmpresa: usuario("u-otra", ["concesionario"], { empresas: SIN_RESTRICCION }, "operador-x"),
  subcontratista: usuario("u-sub", ["subcontratista"]),
  /** El subcontratista que mantiene el ramal u2, de su propia empresa y con el alcance que da la red (ADR 0009 §4). */
  subcontratistaDeU2: usuario("u-sub-u2", ["subcontratista"], { ramales: ["u2"] }, "via-litoral"),
  operador: usuario("u-operador", ["operador"]),
  operadorDeUrquiza: usuario("u-operador-urquiza", ["operador"], { lineas: ["urquiza"] }),
  cnrt: usuario("u-cnrt", ["cnrt"], { empresas: SIN_RESTRICCION }, "cnrt"),
  sinRol: usuario("u-sin-rol", []),
} as const;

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

/** Las rutas que piden la numeración de los km leídos (T1-560), y de qué fila sale el ramal si el pedido no lo dice. */
const CON_NUMERACION: Record<string, readonly [tabla: string, columna: string, dato: string] | null> = {
  "/red/carga-inicial/segmentos-de-capa": null,
  "/red/carga-inicial/responsables": null,
  "/red/cambios/responsables": null,
  "/red/cambios/ejes": null,
  "/red/carga-inicial/particiones-de-segmentos-de-clase": ["red_ferroviaria.segmentos_de_capa", "id", "versionId"],
  "/red/correcciones/segmentos-de-capa": ["red_ferroviaria.segmentos_de_capa", "id", "versionId"],
  "/red/correcciones/progresivas": ["red_ferroviaria.tramos", "tramo_id", "tramoId"],
  "/red/correcciones/km-de-estaciones": ["red.estaciones", "id", "estacionId"],
  "/red/correcciones/datos-de-estaciones": ["red.estaciones", "id", "estacionId"],
  "/red/correcciones/datos-de-pasos-a-nivel": ["red_ferroviaria.pasos_a_nivel", "id", "pasoANivelId"],
  "/red/correcciones/datos-de-obras-de-arte": ["red_ferroviaria.obras_de_arte", "id", "obraDeArteId"],
};

/** El RTV que decide la velocidad y la carga por eje, si el pedido no dice otro (T2-01). */
export const RTV = { nombre: "Ing. Norma Reservada", cargo: "Responsable Técnica de Vía" };

export type Entorno = Awaited<ReturnType<typeof crearEntorno>>;

export async function crearEntorno(dependencias: Partial<DependenciasDeRedFerroviaria> = {}) {
  const base: BaseDePrueba = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  const emisor = await crearEmisorDePrueba();
  /** Todo lo que escribió el log, desde el nivel más bajo. */
  const log: string[] = [];
  /** Las consultas que hay que auditar, como las de la CNRT. */
  const consultasAuditadas: ConsultaAuditable[] = [];
  const stream = { write: (linea: string) => void log.push(linea) };
  const app: FastifyInstance = Fastify({ logger: { level: "trace", stream } });
  app.setErrorHandler((error, request, reply) => {
    const p = aProblema(normalizar(error), { instance: request.url.split("?")[0] ?? request.url });
    reply.status(p.status).type("application/problem+json").send(p);
  });
  await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "pruebas", version: "0" } } });
  await app.register(identidad, {
    verificar: crearVerificador({ emisor: emisor.emisor, audiencia: emisor.audiencia, claves: emisor.claves }),
    auditarConsulta: async (consulta) => void consultasAuditadas.push(consulta),
  });
  await app.register(
    crearPluginDeRedFerroviaria({
      db: crearDb(base.poolApp),
      tomaDePosesion: "2027-03-01",
      reloj: relojFijo(`${HOY}T15:00:00Z`),
      ...dependencias,
    }),
  );
  await app.ready();

  /**
   * El pedido de quien acaba de leer los km a la fecha en que los pide: con `vigenteDesde`, ese día; si no, hoy o, si la
   * versión del segmento ya terminó, su último día. Lee por la ruta y manda la numeración que vino, si en el ramal se corrió
   * un tramo. El que ya dice una queda como está, y con `numeracion: undefined` va sin ella.
   */
  async function conNumeracion(url: string, payload: object): Promise<object> {
    const p = payload as Record<string, unknown>;
    if (!(url in CON_NUMERACION) || "numeracion" in p) return payload;
    if (!["km", "kmDesde", "kmHasta", "kmInicial", "limitesDePatio"].some((c) => p[c] !== undefined)) return payload;
    const fila = CON_NUMERACION[url];
    let { ramal } = p;
    if (fila) {
      const [tabla, columna, dato] = fila;
      const consulta = `select ramal from ${tabla} where ${columna}::text = $1 limit 1`;
      ramal = (await base.pool.query<{ ramal: string }>(consulta, [p[dato]])).rows[0]?.ramal;
    }
    // Las progresivas nuevas de un tramo rigen desde su `vigenteDesde`, pero los km que se leen son los de hoy.
    let dia: unknown = url === "/red/correcciones/progresivas" ? HOY : (p.vigenteDesde ?? p.enFecha ?? HOY);
    // Un responsable o un eje sin `vigenteDesde` rige desde la fecha de su acto.
    if (/\/(responsables|ejes)$/.test(url)) dia = p.vigenteDesde ?? p.actoFecha;
    if (p.vigenteDesde === undefined && fila?.[0] === "red_ferroviaria.segmentos_de_capa") {
      const { rows } = await base.pool.query<{ dia: string }>(
        `select (case when vigente_desde > $2::date then vigente_desde
                      else least($2::date, vigente_hasta - 1) end)::text as dia from ${fila[0]} where id::text = $1`,
        [p.versionId, HOY],
      );
      dia = rows[0]?.dia ?? HOY;
    }
    const leer = `/red/segmentos-de-capa?ramal=${ramal}&fecha=${dia}`;
    const authorization = `Bearer ${await emisor.tokenDe(USUARIOS.concesionario)}`;
    const leido = await app.inject({ method: "GET", url: leer, headers: { authorization } });
    const numeracion = leido.statusCode === 200 ? leido.json().numeracion : "0";
    return numeracion === "0" ? payload : { ...p, numeracion };
  }

  /**
   * El pedido con el RTV que lo decide, si carga o corrige la velocidad o la carga por eje. El que ya dice uno queda como
   * está, y con `rtv: undefined` va sin él.
   */
  async function conRtv(url: string, payload: object): Promise<object> {
    const p = payload as Record<string, unknown>;
    if ("rtv" in p) return payload;
    const esDelRtv = "capa in ('velocidad', 'carga-por-eje')";
    let decide = false;
    if (url === "/red/carga-inicial/segmentos-de-capa") decide = p.capa === "velocidad" || p.capa === "carga-por-eje";
    if (url === "/red/correcciones/segmentos-de-capa") {
      const consulta = `select 1 from red_ferroviaria.segmentos_de_capa where id::text = $1 and ${esDelRtv}`;
      decide = (await base.pool.query(consulta, [p.versionId])).rows.length > 0;
    }
    if (url === "/red/correcciones/inicio-de-importaciones") {
      const consulta = `select 1 from red_ferroviaria.segmentos_de_capa s
          join red_ferroviaria.filas_del_anexo_iii f on f.id = s.fila_del_anexo_iii_id
         where f.importacion_id::text = $1 and s.vigente_desde::text = $2 and s.reemplazada_por is null and s.${esDelRtv} limit 1`;
      decide = (await base.pool.query(consulta, [p.importacionId, p.inicioAnterior])).rows.length > 0;
    }
    return decide ? { ...p, rtv: RTV } : payload;
  }

  const pedir = async (method: "GET" | "POST" | "DELETE", quien: Usuario | null, url: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: quien ? { authorization: `Bearer ${await emisor.tokenDe(quien)}` } : {},
      ...(payload === undefined ? {} : { payload: await conRtv(url, await conNumeracion(url, payload)) }),
    });

  return {
    base,
    app,
    log,
    consultasAuditadas,
    pedir,
    async leer(url: string, quien: Usuario = USUARIOS.concesionario) {
      const r = await pedir("GET", quien, url);
      expect(r.statusCode, r.body).toBe(200);
      return r.json();
    },
    async escribir(url: string, payload: object, quien: Usuario = USUARIOS.concesionario) {
      const r = await pedir("POST", quien, url, payload);
      expect(r.statusCode, r.body).toBe(201);
      return r.json();
    },
    async rechazar(estado: number, url: string, payload: object, quien: Usuario | null = USUARIOS.concesionario) {
      const r = await pedir("POST", quien, url, payload);
      expect(r.statusCode, r.body).toBe(estado);
      expect(r.headers["content-type"]).toContain("application/problem+json");
      return r.json();
    },
    /** Cuántos eventos hay en el outbox y cuántos registros en la auditoría. */
    async asentados() {
      const { rows } = await sql<{ eventos: number; auditorias: number }>`
        select (select count(*)::int from eventos.outbox) as eventos,
               (select count(*)::int from auditoria.registro) as auditorias`.execute(base.db);
      return rows[0] as { eventos: number; auditorias: number };
    },
    async ultimoEvento() {
      const { rows } = await sql<{ tipo: string; datos: Record<string, unknown> }>`
        select tipo, datos from eventos.outbox order by seq desc limit 1`.execute(base.db);
      return rows[0];
    },
    async auditoriaDe(recurso: string) {
      const { rows } = await sql<{ actor: string; accion: string; antes: unknown; despues: unknown }>`
        select actor, accion, antes, despues from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
        base.db,
      );
      return rows;
    },
    async cerrar() {
      await app.close();
      await base.cerrar();
    },
  };
}

const planilla = (columnas: string, filas: string[]) => [columnas, ...filas, ""].join("\n");
export const importacion = (linea: string, archivo: string, contenido: string) => ({
  linea,
  archivo,
  contenido,
  vigenteDesde: "2026-01-01",
});

export const RAMALES_DE_URQUIZA = importacion(
  "urquiza",
  "urquiza-ramales.csv",
  planilla("pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion", [
    "21;1;UC;Concordia – Garupá;231,000;582,400;351,400;;;en operación",
    "21;2;UC;Garupá – Posadas;582,400;598,199;15,799;;;sin operación",
    "22;1;U2;Concordia – Salto Grande;3,350;22,028;18,678;;;en operación",
  ]),
);
export const RAMALES_DE_BELGRANO = importacion(
  "belgrano",
  "belgrano-ramales.csv",
  planilla("pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion", [
    "22;1;C;Güemes – Perico;970,000;1000,000;30,000;;;en operación",
  ]),
);
export const ANEXO_2_DE_URQUIZA = importacion(
  "urquiza",
  "urquiza-anexo2.csv",
  planilla("pagina;fila;nombre;ramal;latitud;longitud", [
    `55;1;CONCORDIA;UC;31°23'30" S;58°01'12" O`,
    `55;2;FEDERRAL;UC;30°57'00" S;58°47'00" O`,
  ]),
);
export const PASOS_DE_URQUIZA = importacion(
  "urquiza",
  "urquiza-pan.csv",
  planilla("pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3", [
    "40;1;UC;240,500;Ruta Nacional 14;Entre Ríos;Vehicular;Público;;;;",
    "40;2;UC;241,500;;Entre Ríos;Vehicular;Público;;;;",
  ]),
);
export const OBRAS_DE_URQUIZA = importacion(
  "urquiza",
  "urquiza-oda.csv",
  planilla(
    "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
    ["30;1;UC;250,300;Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;"],
  ),
);
export const estacion = (nombre: string, km: number, ramal = "uc", mas: object = {}) => ({
  tipo: "estacion",
  nombre,
  ramal,
  km,
  fuente: "PBCP Urquiza anexo 1, p. 27",
  vigenteDesde: "2026-01-01",
  ...mas,
});
