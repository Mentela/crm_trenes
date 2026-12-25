// Piezas que comparten los casos de uso del plan de respuesta: dependencias, fecha de hoy, conservación, filtro de
// alcance en SQL y errores comunes.
import { condicionDeAlcance, type Kysely, sql, type Transaction } from "@crm/db";
import { type Accion, type Alcance, exigir, filtroDeAlcance, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, esIdDe, prohibido, type Reloj, relojDelSistema } from "@crm/nucleo";
import { esFechaCivil, fechaCivilAR } from "@crm/plazos";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";

export type Db = Kysely<TablasDeSucesos>;
export type Trx = Transaction<TablasDeSucesos>;

/** Fechas de la concesión, de la configuración de la app. */
export type Concesion = {
  /** Toma de posesión: desde ahí rige el PRE del anexo 1 y corren las obligaciones anuales. */
  tomaDePosesion: Date;
  /** `AAAA-MM-DD`: fin de la concesión, para la conservación (contrato 24.3.3). */
  finDeConcesion: string;
  aniosDeConservacion?: number;
  /**
   * Empresa concesionaria (la `empresa` de su token). Es la obligada a tener PRE en cada línea (contrato 7.6.2): la
   * situación del plan que consulta la CNRT, que no tiene uno propio, es la suya salvo que pida otra empresa.
   */
  empresa?: string;
  /**
   * Empresas y líneas obligadas a tener PRE (contrato 7.6.2): la concesionaria en cada línea de la concesión. Sus
   * relojes de revisión y simulacro corren desde la TdP aunque no hayan cargado nada (contrato 7.6.2.3 y 7.6.2.4),
   * así que la tarea de alertas las mira siempre, además de las que ya tienen algún registro del plan.
   */
  obligadasAlPlan?: readonly { empresa: string; linea: string }[];
  /**
   * Fecha de remisión del registro semestral (REQ-SUC-014; el contrato no la fija: «Interpretación: validar con el
   * asesor»): días corridos desde el cierre del semestre (por omisión, 30) y días antes en que avisa (por omisión, 10).
   */
  registroSemestral?: { diasParaRemitir?: number; avisoDiasAntes?: number };
};

export type DependenciasDelPlan = {
  db: Db;
  concesion: Concesion;
  /** Hora actual (`relojDelSistema` si no se pasa): fija en los tests. */
  reloj?: Reloj;
  /** Días antes del vencimiento en que avisan los relojes anuales (por omisión, 30). */
  avisoDiasAntes?: number;
};

/** Una sola foto de la base para leer todo lo de un documento: nada de lo que se cargue mientras tanto entra a medias. */
export const enFoto = <T>(deps: { db: Db }, trabajo: (trx: Trx) => Promise<T>) =>
  deps.db.transaction().setIsolationLevel("repeatable read").setAccessMode("read only").execute(trabajo);

export const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

export const ahoraDe = (deps: DependenciasDelPlan) => (deps.reloj ?? relojDelSistema).ahora();

/** Hoy en Argentina, `AAAA-MM-DD`. */
export const hoyDe = (deps: DependenciasDelPlan) => fechaCivilAR(ahoraDe(deps));

export const conservarDe = (deps: DependenciasDelPlan) =>
  conservarHasta({
    finDeConcesion: deps.concesion.finDeConcesion,
    ...(deps.concesion.aniosDeConservacion === undefined
      ? {}
      : { aniosDeConservacion: deps.concesion.aniosDeConservacion }),
  });

/** Un registro de toda la línea (sin ramal): se autoriza con empresa y línea. */
export const deLaLinea = (tipo: string, fila: { id?: string; empresa_id: string; linea: string }) => ({
  tipo,
  ...(fila.id ? { id: fila.id } : {}),
  empresa: fila.empresa_id,
  linea: fila.linea,
});

/**
 * El alta toma la empresa del usuario autenticado, nunca la del cuerpo, y exige su alcance sobre la línea (y el
 * ramal, si el registro tiene uno).
 */
export function exigirAlta(usuario: Usuario, ubicacion: { linea: string; ramal?: string }) {
  exigir(usuario, "escribir", {
    tipo: ubicacion.ramal ? "Ramal" : "Línea",
    id: ubicacion.ramal ?? ubicacion.linea,
    empresa: usuario.empresa,
    ...ubicacion,
  });
  return usuario.empresa;
}

/**
 * Condición SQL del alcance del usuario (empresa, línea y, si la tabla lo tiene, ramal; contrato 7.2.10.2), para
 * filtrar un listado en la consulta y no después. Con un rol que no permite la acción, 403.
 */
export function condicionDe(usuario: Usuario, accion: Accion, alias: string, columnas: { ramal?: boolean } = {}) {
  const alcance = filtroDeAlcance(usuario, accion);
  if (!alcance) throw prohibido();
  return condicionDeAlcance(alcance, {
    empresa: "empresa_id",
    linea: "linea",
    ...(columnas.ramal ? { ramal: "ramal" } : {}),
  }).enAlias(alias);
}

/**
 * Si ve la línea entera con lo que cargó cualquier empresa. Lo que se remite a la CNRT lleva todos los sucesos de la línea
 * (técnico 8.4.1), así que solo lo emite y lo lee quien los puede ver todos (contrato 7.2.10.2).
 */
export const veTodasLasEmpresas = ({ empresas, ramales }: Alcance) =>
  empresas === SIN_RESTRICCION && ramales === SIN_RESTRICCION;

/** Límite de un listado: 50 por omisión, hasta 200. */
export const limiteDeListado = (limite: number | undefined) => Math.min(Math.max(Math.trunc(limite ?? 50), 1), 200);

/**
 * Cursor de un listado por fecha descendente y, a igual fecha, por id descendente (T1-155): la fecha y el id del
 * último de la página, opacos para quien los recibe. Lleva los valores y no solo el id para que la página siguiente
 * empiece en el mismo lugar aunque entre medio se cargue otro registro o se corrija la fecha de ese.
 */
export const cursorPorFecha = (fecha: string, id: string) => Buffer.from(`${fecha}|${id}`).toString("base64url");

/** El `siguiente` de un listado por fecha; 422 si no es el de una página anterior de registros con ese prefijo. */
export function leerCursorPorFecha(cursor: string, prefijo: string): { fecha: string; id: string } {
  const [fecha = "", id = "", ...resto] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  // La base no tiene año 0. Rearmarlo descarta lo que `Buffer` ignora al decodificar (un signo de más).
  const valido =
    resto.length === 0 &&
    esIdDe(prefijo, id) &&
    esFechaCivil(fecha) &&
    !fecha.startsWith("0000") &&
    cursorPorFecha(fecha, id) === cursor;
  if (!valido) {
    throw new ErrorDeDominio({
      codigo: "cursor-invalido",
      titulo: "Cursor inválido",
      estado: 422,
      errores: [{ campo: "despuesDe", mensaje: "Usá el `siguiente` de la página anterior" }],
    });
  }
  return { fecha, id };
}

/** `(fecha, id)` menor que el cursor: lo que sigue en un listado por fecha e id descendentes. */
export const despuesDelCursor = (alias: string, columna: string, cursor: { fecha: string; id: string }) =>
  sql<boolean>`(${sql.ref(`${alias}.${columna}`)}, ${sql.ref(`${alias}.id`)}) < (${cursor.fecha}::date, ${cursor.id})`;

export const versionCambiada = () =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "El recurso cambió o ya existe",
    estado: 409,
    detalle: "Otra persona lo cambió mientras lo editabas: volvé a cargarlo",
  });

/** Columna `date` leída como texto `AAAA-MM-DD`, sin pasar por la zona horaria del proceso. */
export const comoTexto = <C extends string>(alias: string, columna: C) =>
  sql<string>`${sql.ref(`${alias}.${columna}`)}::text`.as(columna);

export const comoTextoOpcional = <C extends string>(alias: string, columna: C) =>
  sql<string | null>`${sql.ref(`${alias}.${columna}`)}::text`.as(columna);

export const iso = (fecha: Date | string) => new Date(fecha).toISOString();

/** Campos cuyo valor nuevo difiere del anterior (comparados como JSON, para los arreglos y objetos). */
export const camposCambiados = <T extends Record<string, unknown>>(antes: T, despues: T): string[] =>
  Object.keys(despues).filter((campo) => JSON.stringify(antes[campo]) !== JSON.stringify(despues[campo]));

/** Un choque de unicidad de la base (23505) como 409, con el detalle que corresponde. */
export async function sinDuplicado<T>(trabajo: Promise<T>, detalle: string): Promise<T> {
  try {
    return await trabajo;
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new ErrorDeDominio({ codigo: "conflicto", titulo: "El recurso ya existe", estado: 409, detalle });
    }
    throw error;
  }
}

/** Lo pedido en una edición, sin los campos que no vinieron. */
export const definidos = <T extends Record<string, unknown>>(pedidos: T): Partial<T> =>
  Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined)) as Partial<T>;

/** Un texto sin espacios sueltos; vacío o ausente, null. */
export const textoONulo = (valor: string | null | undefined) => (typeof valor === "string" && valor.trim()) || null;
