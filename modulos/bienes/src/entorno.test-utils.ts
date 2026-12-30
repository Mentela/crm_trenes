// Entorno de los tests de integración del módulo (ADR 0006: PostgreSQL real, sin mocks de la base): base efímera con
// los esquemas red, auditoría, eventos y bienes migrados como `crm_migrador`; líneas y ramales sembrados con
// `@crm/red`; la app de Fastify con identidad, OpenAPI y el plugin del módulo, como la arma `apps/api`. `ConsultasDeRed` es una implementación en memoria de la interfaz (ADR 0009 §2): el dueño
// prueba la suya contra la base.
import path from "node:path";
import { type Almacen, type AlmacenS3, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { auditar } from "@crm/auditoria";
import { crearDb, descubrirFuentes, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, nuevoId, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import {
  type ConsultasDeRed,
  FUERA_DE_LA_CONCESION,
  type SituacionDelTramo,
  type SituacionDeTramo,
  type TramoDeLaUbicacion,
  type UbicacionEnLaRed,
} from "@crm/red-ferroviaria/contratos";
import swagger from "@fastify/swagger";
import Fastify, {
  type FastifyBaseLogger,
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import { expect } from "vitest";
import {
  confirmarCongelamiento,
  type DependenciasDeBienes,
  type InventarioInicial,
  leerInventarioInicial,
  type PedidoDeCongelamiento,
  pedirCongelamiento,
} from "./aplicacion/index.ts";
import { contenidoDelInventario, guardarInventarioInicial } from "./aplicacion/inventarioInicial.ts";
import {
  asentarPedido,
  type PedidoDeCongelar,
  pedidoPorId,
  terminarPedido,
} from "./aplicacion/pedidoDeCongelamientoGuardado.ts";
import type { TablasDeBienes } from "./db/esquema.ts";
import { crearPluginDeBienes } from "./http/index.ts";
import type { S3Directo } from "./s3Directo.test-utils.ts";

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
  /** Otro usuario de la misma concesionaria. */
  colega: usuario("u-colega", "concesionaria", ["concesionario"], {
    empresas: ["concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /** Concesionario de otra empresa: ve y escribe solo lo de su empresa, en cualquier línea. */
  otraEmpresa: usuario("u-otra", "otra-concesionaria", ["concesionario"], {
    empresas: ["otra-concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /** Subcontratista de la concesionaria restringido al ramal C-3 de Belgrano. */
  subcontratistaC3: usuario("u-sub-c3", "concesionaria", ["subcontratista"], {
    empresas: ["concesionaria"],
    lineas: ["belgrano"],
    ramales: ["c3"],
  }),
  /** Un usuario de la concesionaria que solo ve la línea Urquiza. */
  soloUrquiza: usuario("u-urquiza", "concesionaria", ["concesionario"], {
    empresas: ["concesionaria"],
    lineas: ["urquiza"],
    ramales: SIN_RESTRICCION,
  }),
  cnrt: usuario("u-cnrt", "cnrt", ["cnrt"], todo),
  /** T1-88: concesionario con el rol `datos_reservados` (T1-86), que lee la identidad de los ocupantes. */
  reservado: usuario("u-reservado", "concesionaria", ["concesionario", "datos_reservados"], {
    empresas: ["concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /** Con el rol reservado pero solo sobre la línea Urquiza. */
  reservadoUrquiza: usuario("u-reservado-urquiza", "concesionaria", ["concesionario", "datos_reservados"], {
    empresas: ["concesionaria"],
    lineas: ["urquiza"],
    ramales: SIN_RESTRICCION,
  }),
  /** Solo el rol reservado: no da acceso por sí solo (T1-86). */
  soloReservado: usuario("u-solo-reservado", "concesionaria", ["datos_reservados"], {
    empresas: ["concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /**
   * T1-133: de la concesionaria, con el rol reservado y alcance también sobre otra empresa. El informe que cierra es
   * el de su empresa: no lee ni audita ocupantes de la otra.
   */
  reservadoDosEmpresas: usuario("u-reservado-dos", "concesionaria", ["concesionario", "datos_reservados"], {
    empresas: ["concesionaria", "otra-concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /**
   * T1-133: de otra empresa, con el rol reservado y alcance también sobre la concesionaria. Su token no pasa el
   * verificador de `apps/api` (T1-86: los roles reservados son de la concesionaria); el caso de uso igual cierra solo
   * el informe de su empresa.
   */
  reservadoOtraEmpresa: usuario("u-reservado-otra", "otra-concesionaria", ["concesionario", "datos_reservados"], {
    empresas: ["otra-concesionaria", "concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /** T1-133: un contratista de otra empresa con alcance de escritura sobre los bienes de la concesionaria. */
  contratista: usuario("u-contratista", "contratista-sa", ["subcontratista"], {
    empresas: ["concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /** Operador de pasajeros con alcance sobre lo de la concesionaria (otra empresa, rol operador). */
  operador: usuario("u-operador", "operador-pasajeros", ["operador"], {
    empresas: ["concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /**
   * T1-175: un usuario de la concesionaria con el rol operador (acceso abierto), que escribe sobre sus bienes como el
   * concesionario y el subcontratista: también carga reclamos de la AC.
   */
  operadorDeLaConcesionaria: usuario("u-operador-propio", "concesionaria", ["operador"], {
    empresas: ["concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
} as const;

/**
 * Un tramo del anexo I en la red de mentira: `[kmDesde, kmHasta)` de un ramal. Con `situacion`, la respuesta del puerto
 * la trae (REQ-RED-005; `null` si el tramo no tiene una registrada); sin la clave, no viene (como antes de T1-06).
 */
export type TramoDePrueba = {
  tramoId: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  situacion?: SituacionDeTramo | null;
};

/** Tramos concesionados de la red de mentira: el C-3 hasta el km 100, el C-14 entero y el U-1 hasta el km 50. */
export const TRAMOS: readonly TramoDePrueba[] = [
  { tramoId: "trm_c3", linea: "belgrano", ramal: "c3", kmDesde: 0, kmHasta: 100 },
  { tramoId: "trm_c14", linea: "belgrano", ramal: "c14", kmDesde: 0, kmHasta: 500 },
  { tramoId: "trm_u1", linea: "urquiza", ramal: "u1", kmDesde: 0, kmHasta: 50 },
];

/**
 * `ConsultasDeRed` en memoria: un km está dentro si cae en uno de los tramos; si no, «fuera de la concesión». Guarda
 * cada consulta para comprobar que el caso de uso pregunta con la fecha y dentro de su transacción.
 */
export function consultasDeRedEnMemoria(tramos: readonly TramoDePrueba[] = TRAMOS) {
  const consultas: { ramal: string; km: number; fecha: string; enTransaccion: boolean }[] = [];
  const implementacion: ConsultasDeRed = {
    async tramo(conexion, { ramal, km, fecha }) {
      consultas.push({
        ramal,
        km,
        fecha,
        enTransaccion: (conexion as { isTransaction?: boolean }).isTransaction === true,
      });
      const tramo = tramos.find((t) => t.ramal === ramal && km >= t.kmDesde && km < t.kmHasta);
      if (!tramo) return { ramal, km, fecha, dentro: false, situacion: FUERA_DE_LA_CONCESION } as UbicacionEnLaRed;
      const { situacion, ...datosDelTramo } = tramo;
      const encontrado: TramoDeLaUbicacion = {
        ...datosDelTramo,
        versionId: `${tramo.tramoId}_v1`,
        origen: { tipo: "anexo-i", linea: tramo.linea, pagina: 1, fila: 1 },
        vigenteDesde: "2027-01-01",
        vigenteHasta: null,
      };
      if (situacion === undefined) return { ramal, km, fecha, dentro: true, tramo: encontrado } as UbicacionEnLaRed;
      return {
        ramal,
        km,
        fecha,
        dentro: true,
        tramo: encontrado,
        situacion: situacion === null ? null : situacionDePrueba(tramo, situacion),
      } as UbicacionEnLaRed;
    },
    async jurisdiccion() {
      return null;
    },
  };
  return { implementacion, consultas };
}

function situacionDePrueba(tramo: TramoDePrueba, situacion: SituacionDeTramo): SituacionDelTramo {
  return {
    situacionId: `sit_${tramo.tramoId}`,
    tramoId: tramo.tramoId,
    linea: tramo.linea,
    ramal: tramo.ramal,
    situacion,
    causa: "Situación de prueba",
    habilitacion: null,
    vigenteDesde: "2027-01-01",
    vigenteHasta: null,
    cambio: {
      vigenteDesde: "2027-01-01",
      acto: "Acta de toma de posesión",
      actoFecha: "2027-01-01",
      fundamento: null,
      autor: "usuario:red",
      retroactivo: false,
    },
  };
}

export type Entorno = {
  base: BaseDePrueba;
  /** Conexión de la aplicación (crm_app): la del plugin y los casos de uso, como en `apps/api` (ADR 0011). */
  db: Kysely<TablasDeBienes>;
  /**
   * Conexión de la dueña de la base (el rol administrador de `DATABASE_URL`). La aplicación nunca la usa: siembra lo
   * que la aplicación no escribe (las líneas y los ramales de la red, que escribe su módulo y crm_app solo lee) e
   * inspecciona lo que no puede leer (el outbox, donde crm_app solo inserta) o, para no depender de lo que la
   * aplicación lee, la auditoría.
   */
  dbAdmin: Kysely<TablasDeBienes>;
  dependencias: DependenciasDeBienes;
  reloj: ReturnType<typeof relojFijo>;
  consultas: ReturnType<typeof consultasDeRedEnMemoria>["consultas"];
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
 * T1-135: un almacén con bloqueo de objetos sobre el MinIO real de `@crm/archivos/pruebas` (ADR 0006: nunca mocks),
 * con un bucket propio de la corrida. `detener` borra el contenedor y sus objetos. `directo`: el endpoint, las
 * credenciales y el bucket, para escribir en el S3 salteando `subir` (T1-206, `s3Directo.test-utils.ts`).
 */
export async function levantarAlmacenDePrueba(): Promise<{
  almacen: AlmacenS3;
  directo: S3Directo;
  /** Otro almacén, en otro bucket del mismo MinIO (T1-398): el que usa un proceso con `ARCHIVOS_S3_BUCKET` equivocado. */
  enOtroBucket(bucket: string): Promise<AlmacenS3>;
  detener(): Promise<void>;
}> {
  const s3 = await levantarS3DePrueba();
  const directo: S3Directo = {
    endpoint: s3.endpoint,
    accessKeyId: s3.accessKeyId,
    secretAccessKey: s3.secretAccessKey,
    bucket: "crm-pruebas-bienes",
  };
  const enOtroBucket = async (bucket: string) => {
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
    return almacen;
  };
  const almacen = await enOtroBucket(directo.bucket);
  return { almacen, directo, enOtroBucket, detener: () => s3.detener() };
}

/**
 * Cruza a dos personas que registran a la vez las mismas guardadas perdidas, dos o más (T1-536): cada una espera, antes de
 * insertar la segunda, a que la otra también vaya por la segunda o esté esperando una fila. Si cada una empieza por una
 * distinta, se traban entre sí siempre; si las dos empiezan por la misma, la segunda espera a la primera y no.
 */
export const cruzarRegistros = (
  pool: Entorno["base"]["pool"],
  tabla: "fotos_guardadas_perdidas" | "pdfs_asentados_perdidos",
) =>
  pool.query(`
    create schema cruce;
    create sequence cruce.del_concesionario;
    create sequence cruce.del_colega;
    create function cruce.esperar_al_otro() returns trigger language plpgsql security definer as $$
    declare
      van bigint;
      del_otro bigint;
    begin
      if new.registrada_por = 'usuario:u-concesionario' then van := nextval('cruce.del_concesionario');
      else van := nextval('cruce.del_colega');
      end if;
      if van < 2 then return new; end if;
      for i in 1..2000 loop
        if new.registrada_por = 'usuario:u-concesionario' then select last_value into del_otro from cruce.del_colega;
        else select last_value into del_otro from cruce.del_concesionario;
        end if;
        perform pg_stat_clear_snapshot();
        if del_otro >= 2 or exists (
          select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
           where not l.granted and a.datname = current_database()
        ) then return new; end if;
        perform pg_sleep(0.01);
      end loop;
      raise exception 'El otro pedido no llegó';
    end $$;
    create trigger cruce_esperar before insert on bienes.${tabla}
      for each row execute function cruce.esperar_al_otro()`);

/** Los esquemas del entorno; con `bienesHasta`, el de bienes solo hasta esa migración (T1-478). */
export async function fuentesDelEntorno(bienesHasta?: string) {
  const fuentes = await descubrirFuentes(path.resolve(import.meta.dirname, "../../.."));
  return fuentes
    .filter((f) => ["red", "auditoria", "eventos", "bienes"].includes(f.esquema))
    .map((f) => (f.esquema === "bienes" && bienesHasta ? { ...f, hasta: bienesHasta } : f));
}

/**
 * Lo que dicen los `textosGuardados` de un lado de un registro de auditoría (T1-499): cada campo con el texto que la tabla
 * reservada tiene bajo ese id. Sin `textosGuardados`, `{}`.
 */
export async function textosDelRegistro(db: Kysely<TablasDeBienes>, lado: unknown): Promise<Record<string, unknown>> {
  const guardados = (lado as { textosGuardados?: { campo: string; id: string }[] }).textosGuardados ?? [];
  const textos: Record<string, unknown> = {};
  for (const { campo, id } of guardados) {
    const { rows } = await sql<{ texto: string }>`
      select texto from bienes.textos_de_la_auditoria where id = ${id}`.execute(db);
    textos[campo] = rows[0]?.texto;
  }
  return textos;
}

/**
 * Dónde quedó en el almacén un PDF del acta, de la constatación o de una comunicación, leído de su fila: las respuestas no
 * dicen la clave ni la versión (T1-381). `id`: el del acta, la constatación o la comunicación.
 */
export async function pdfGuardado(
  db: Kysely<TablasDeBienes>,
  id: string,
): Promise<{ clave: string; version: string; huella: string; tamano: number }> {
  const { rows } = await sql<{ clave: string; version: string; huella: string; tamano: number }>`
    select archivo_clave as clave, archivo_version as version, archivo_huella as huella, archivo_tamano::int as tamano
      from bienes.actas_de_inventario_inicial where id = ${id}
    union all select archivo_clave, archivo_version, archivo_huella, archivo_tamano::int
      from bienes.constataciones_de_reclamo where id = ${id}
    union all select constancia_clave, constancia_version, constancia_huella, constancia_tamano::int
      from bienes.comunicaciones_de_la_huella where id = ${id}
    union all select constancia_clave, constancia_version, constancia_huella, constancia_tamano::int
      from bienes.comunicaciones_de_constatacion where id = ${id}`.execute(db);
  const [guardado] = rows;
  if (!guardado) throw new Error(`Ningún documento ${id} tiene un PDF guardado`);
  return guardado;
}

/** El id de una fila de la tabla reservada, para los registros que lo llevan en lugar del texto. */
export const idDeTexto = () => expect.stringMatching(/^tau_/);

/**
 * Un relevamiento guardado y auditado como antes de T1-499, con sus textos en claro, para una base migrada antes de la
 * 0021, que todavía no tiene dónde guardarlos aparte. Devuelve el id.
 */
export async function relevarComoAntes(
  db: Kysely<TablasDeBienes>,
  usuario: Usuario,
  bienId: string,
  datos: { estadoJuridico: string; responsable: string },
): Promise<string> {
  const id = nuevoId("rlv");
  const actor = `usuario:${usuario.id}`;
  await db.transaction().execute(async (trx) => {
    await sql`
      insert into bienes.relevamientos (id, bien_id, empresa_id, existencia, estado_fisico, estado_juridico, fecha,
        responsable, registrado_por, registrado_en, actualizado_por, actualizado_en)
      values (${id}, ${bienId}, ${usuario.empresa}, 'verificada', 'Bueno', ${datos.estadoJuridico}, '2027-03-05',
        ${datos.responsable}, ${actor}, now(), ${actor}, now())`.execute(trx);
    await auditar<TablasDeBienes>(trx, {
      actor,
      accion: "crear",
      recurso: `bienes.relevamiento/${id}`,
      despues: { id, bienId, empresaId: usuario.empresa, existencia: "verificada", ...datos, version: 1 },
    });
  });
  return id;
}

/** Otra persona, con la misma empresa, los mismos roles y el mismo alcance. */
const otraPersonaComo = (usuario: Usuario): Usuario => ({ ...usuario, id: `${usuario.id}-confirma` });

/**
 * Congela el inventario inicial de una línea con los casos de uso (T1-478): lo pide una persona y lo confirma otra, que
 * si no se dice es una con el mismo alcance.
 */
export async function congelarEntreDos(
  dependencias: DependenciasDeBienes,
  pide: Usuario,
  acta: PedidoDeCongelamiento,
  confirma: Usuario = otraPersonaComo(pide),
): Promise<InventarioInicial> {
  const { id } = await pedirCongelamiento(dependencias, pide, acta);
  const { inventarioId } = await confirmarCongelamiento(dependencias, confirma, id);
  return leerInventarioInicial(dependencias, pide, inventarioId as string);
}

/**
 * Lo mismo por HTTP. Pedir responde 201 con el pedido abierto y sin inventario; confirmar, 200 con el inventario, que
 * dice quién lo pidió y quién lo confirmó. Devuelve el inventario leído por quien lo pidió.
 */
export async function congelarPorHttp(
  entorno: Pick<Entorno, "app" | "token">,
  acta: Record<string, unknown>,
  pide: Usuario = USUARIOS.concesionario,
  confirma: Usuario = otraPersonaComo(pide),
) {
  const PEDIDOS = "/bienes/pedidos-de-congelamiento";
  const http = async (usuario: Usuario, method: "GET" | "POST", url: string, payload?: object) =>
    entorno.app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
      ...(payload ? { payload } : {}),
    });
  const pedido = await http(pide, "POST", PEDIDOS, acta);
  expect(pedido.statusCode, pedido.body).toBe(201);
  expect(pedido.json()).toMatchObject({ estado: "abierto", inventarioId: null, pedidoPor: `usuario:${pide.id}` });
  const { id, huella } = pedido.json();
  const confirmado = await http(confirma, "POST", `${PEDIDOS}/${id}/confirmacion`);
  expect(confirmado.statusCode, confirmado.body).toBe(200);
  const { inventarioId } = confirmado.json();
  const leido = await http(pide, "GET", `/bienes/inventarios-iniciales/${inventarioId}`);
  expect(leido.statusCode, leido.body).toBe(200);
  expect(leido.json()).toMatchObject({
    id: inventarioId,
    huella,
    pedidoId: id,
    pedidoPor: `usuario:${pide.id}`,
    congeladoPor: `usuario:${confirma.id}`,
  });
  return leido.json();
}

type ActaDeAntes = { linea: string; fechaDelActa: string; referenciaDelActa: string };

/**
 * Un pedido de congelar guardado, auditado y publicado como antes de T1-564, sin el valor al azar: vale también en una
 * base migrada antes de la 0025, que no tiene dónde guardarlo. Devuelve el id.
 */
export async function pedirComoAntes(
  { dependencias, reloj }: Pick<Entorno, "dependencias" | "reloj">,
  acta: ActaDeAntes,
  pide: Usuario = USUARIOS.concesionario,
): Promise<string> {
  const id = nuevoId("pci");
  const autor = `usuario:${pide.id}`;
  const ahora = reloj.ahora();
  await dependencias.db.transaction().execute(async (trx) => {
    const { contenido, huella } = await contenidoDelInventario(trx, pide.empresa, acta.linea, acta, null);
    await sql`
      insert into bienes.pedidos_de_congelamiento (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
        referencia_del_acta, huella, pedido_por, pedido_en)
      values (${id}, ${pide.empresa}, ${acta.linea}, ${contenido.informeConjuntoId}, ${acta.fechaDelActa},
        ${acta.referenciaDelActa}, ${huella}, ${autor}, ${ahora})`.execute(trx);
    await asentarPedido(trx, (await pedidoPorId(trx, id)) as PedidoDeCongelar, { autor, en: ahora.toISOString() });
  });
  return id;
}

/** El pedido de `pedirComoAntes`, confirmado por otra persona como antes de T1-564: el contenido no lleva el valor al azar. */
export async function congelarComoAntes(
  entorno: Pick<Entorno, "dependencias" | "reloj">,
  acta: ActaDeAntes,
  pide: Usuario = USUARIOS.concesionario,
  confirma: Usuario = otraPersonaComo(pide),
): Promise<InventarioInicial> {
  const { dependencias, reloj } = entorno;
  const id = await pedirComoAntes(entorno, acta, pide);
  const quien = { autor: `usuario:${confirma.id}`, ahora: reloj.ahora() };
  const inventarioId = await dependencias.db.transaction().execute(async (trx) => {
    const aCongelar = await contenidoDelInventario(trx, pide.empresa, acta.linea, acta, null);
    const guardado = await guardarInventarioInicial(trx, aCongelar, quien, { id, pedidoPor: `usuario:${pide.id}` });
    await terminarPedido(trx, id, { estado: "confirmado", inventarioId: guardado }, quien);
    return guardado;
  });
  return leerInventarioInicial(dependencias, pide, inventarioId);
}

/**
 * `inicio`: la hora del reloj fijo con que arranca el entorno (los tests lo avanzan para crear versiones). `tramos`: la
 * red de mentira, si el test necesita otra (por omisión, `TRAMOS`). `almacen` y `tamanoMaximoDeArchivo`: los del
 * módulo (T1-135); sin almacén, cargar fotos da 503. `maximoDeObservacionesPorBien`: el tope del módulo (T1-204).
 */
export async function prepararEntorno(
  inicio = "2027-03-01T12:00:00-03:00",
  opciones: {
    tramos?: readonly TramoDePrueba[];
    almacen?: Almacen;
    tamanoMaximoDeArchivo?: number;
    maximoDeObservacionesPorBien?: number;
    /** T1-273: el límite de cargas de fotos por usuario (sin él, el del dominio). */
    limiteDeCargasDeFotos?: DependenciasDeBienes["limiteDeCargasDeFotos"];
    /**
     * T1-432: la lectura del acta confirmada de la red. Por omisión, una red que todavía no confirmó ninguna; con
     * `null`, el módulo queda sin la lectura, y no congela (T1-458).
     */
    actaDeLaRed?: DependenciasDeBienes["actaDeLaRed"] | null;
    /** T1-478: migra `bienes` solo hasta esta versión; lo que falta, después, con `fuentesDelEntorno()`. */
    bienesHasta?: string;
    /** T1-356: el logger de la app (`request.log`), para mirar las alertas (sin él, no registra nada). */
    logger?: FastifyServerOptions["logger"];
    /** T1-557: recibe el error que llega al manejador de la app, que en `apps/api` lo escribe en el log. */
    alFallar?: (error: unknown, log: FastifyBaseLogger) => void;
  } = {},
): Promise<Entorno> {
  const base = await crearBaseDePrueba();
  await base.migrar(await fuentesDelEntorno(opciones.bienesHasta));
  const dbAdmin = crearDb<TablasDeBienes>(base.pool);
  await dbAdmin.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
    await darDeAltaRamal(trx, { id: "c14", linea: "belgrano", nombre: "Ramal C-14" });
    await darDeAltaRamal(trx, { id: "u1", linea: "urquiza", nombre: "Ramal U-1" });
  });
  // ADR 0011: la API atiende como crm_app (`apps/api/src/arranque.ts`). El plugin y los casos de uso usan esa
  // credencial, así un privilegio que falte en `bienes`, `red`, `auditoria` o `eventos` falla acá y no en producción.
  // La red y la inspección del outbox y la auditoría siguen con `dbAdmin` (la dueña).
  const db = crearDb<TablasDeBienes>(base.poolApp);

  const reloj = relojFijo(inicio);
  const red = consultasDeRedEnMemoria(opciones.tramos);
  const actaDeLaRed = opciones.actaDeLaRed === undefined ? async () => null : opciones.actaDeLaRed;
  const dependencias: DependenciasDeBienes = {
    db,
    consultasDeRed: red.implementacion,
    reloj,
    ...(opciones.almacen ? { almacen: opciones.almacen } : {}),
    ...(opciones.tamanoMaximoDeArchivo ? { tamanoMaximoDeArchivo: opciones.tamanoMaximoDeArchivo } : {}),
    ...(opciones.maximoDeObservacionesPorBien
      ? { maximoDeObservacionesPorBien: opciones.maximoDeObservacionesPorBien }
      : {}),
    ...(opciones.limiteDeCargasDeFotos ? { limiteDeCargasDeFotos: opciones.limiteDeCargasDeFotos } : {}),
    ...(actaDeLaRed ? { actaDeLaRed } : {}),
  };
  const emisor = await crearEmisorDePrueba();
  const app = Fastify(opciones.logger ? { logger: opciones.logger } : {});
  app.setErrorHandler((error, request, reply) => {
    opciones.alFallar?.(error, request.log);
    const problema = aProblema(normalizar(error), { instance: request.url.split("?")[0] ?? request.url });
    reply.status(problema.status).type("application/problem+json").send(problema);
  });
  await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "pruebas", version: "0" } } });
  await app.register(identidad, {
    // Como `apps/api` desde T1-103: los roles reservados solo se aceptan en usuarios de la concesionaria (T1-86).
    verificar: crearVerificador({
      emisor: emisor.emisor,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      empresaConcesionaria: "concesionaria",
    }),
    auditarConsulta: async () => {},
  });
  await app.register(crearPluginDeBienes(dependencias));
  await app.ready();

  return {
    base,
    db,
    dbAdmin,
    dependencias,
    reloj,
    consultas: red.consultas,
    app,
    token: (u) => emisor.tokenDe(u),
    async cerrar() {
      await app.close();
      await base.cerrar();
    },
  };
}
