// Historial de auditoría de un conjunto de recursos de un módulo (REQ-PLA-003; técnico 9.1.4 y 9.2.5; contrato
// 7.2.9.1). Lo usa, por ejemplo, la exportación del expediente de un suceso para una autoridad (REQ-SUC-017; técnico
// 8.4.2; contrato 7.6.4.2), que tiene que incluir su historial sin que el módulo lea `auditoria.registro` (CLAUDE.md:
// nunca tablas de otro esquema; lo verifica `pnpm limites`).
//
// - El recurso se arma como `<modulo>.<tipo>/<id>` con el módulo al que se ató la función: un módulo no lee por acá
//   el historial de otro (CLAUDE.md: un módulo no lee datos de otro).
// - Contrato 7.2.10.2 (cada empresa ve lo suyo): el registro no guarda empresa ni ramal, así que el módulo declara
//   los de cada recurso (los que leyó de su tabla al pasar su `exigir`) y acá se descarta todo recurso de otra
//   empresa o de un ramal fuera de los pedidos, antes de leer.
// - Ley 25.326, art. 4 y 5 (finalidad y consentimiento): de un registro de un pedido de otra autoridad no sale el
//   motivo ni los datos de quien lo pidió.
// - Ninguna huella sale (ni `huella` ni `huellaAnterior`, de ningún registro, depurado o no): son SHA-256 sin sal
//   sobre un contenido que sale casi entero y cada una encadena la anterior, así que con la de cualquier registro
//   posterior a uno depurado (N+1, N+2, en esta página o en otra) un motivo previsible se confirmaría probando
//   valores. Ocultar huellas sueltas no alcanza (revisión de la PR #214 sobre 54081e4, decidido por delegación de
//   Lorenzo el 2026-12-02, sin ADR: es el formato de salida, no el registro). La integridad de la cadena se acredita
//   aparte, con la verificación para terceros (solo el estado, T1-212). Ojo: `comprobarRegistro` no sirve para eso:
//   SÍ expone el contenido (con motivo, solicitante y huella), no audita y dice si una huella candidata coincide; es
//   de uso interno y no se expone a una autoridad.
//
// Solo lee, con el SELECT que `crm_app` ya tiene sobre `auditoria.registro` (0003-dueno-propio.sql). No se audita
// acá: lo audita la exportación que lo usa.
import { type Kysely, sql } from "@crm/db";
import { ErrorDeDominio, prohibido } from "@crm/nucleo";

/**
 * Topes de un pedido de historial: registros por página, recursos por pedido y acciones por filtro. Las acciones son
 * las pocas que un módulo encadena para comprobarlas después (por ejemplo `cargar-acta` y `comunicar-huella`), no
 * un catálogo: 50 deja margen de sobra y acota el arreglo que viaja a la consulta. `accion` es el largo máximo de
 * una acción (la más larga que se audita hoy ronda los 45 caracteres).
 */
export const LIMITES_DEL_HISTORIAL = { registros: 1000, recursos: 1000, acciones: 50, accion: 100 } as const;

/**
 * Campos de un registro de un pedido de una autoridad (un `antes` o `despues` con `autoridad`) que no salen para
 * otra autoridad: el motivo del pedido y los datos de quien lo pidió (Ley 25.326, art. 4 y 5).
 */
export const CAMPOS_DEL_PEDIDO_DE_AUTORIDAD = ["motivo", "solicitante"] as const;

/** Un recurso del módulo con la empresa y el ramal que el módulo leyó de su tabla (después de su `exigir`). */
export type RecursoDelHistorial = { id: string; empresa: string; ramal: string };

export type PedidoDeHistorial = {
  /** El módulo que pide: tiene que ser el mismo al que se ató la función (`historialDelModulo`). */
  modulo: string;
  /** La entidad, sin prefijo de módulo: `suceso`, `documento`. */
  tipo: string;
  recursos: readonly RecursoDelHistorial[];
  /** La empresa que ve el historial: los recursos de otra empresa no salen. */
  empresa: string;
  /** Los ramales que ve; sin ellos, todos los de la empresa. */
  ramales?: readonly string[];
  /** La autoridad para la que se exporta: sus propios pedidos salen completos. */
  autoridad?: string;
  /** Registros por página, de 1 a `LIMITES_DEL_HISTORIAL.registros` (el valor por defecto). */
  limite?: number;
  /** Secuencia desde la que sigue (exclusiva): el `siguiente` de la página anterior. */
  despuesDe?: number;
  /**
   * Solo los registros con una de estas acciones (de 1 a `LIMITES_DEL_HISTORIAL.acciones`, con el formato de las que
   * se auditan: `cargar-acta`). Es para quien solo necesita sus registros encadenados y no tiene por qué leer los
   * demás: el filtro va en la consulta, así la página, el `limite` y el `siguiente` cuentan solo los que pasan. Sin
   * la lista, todas. No reemplaza el alcance: se aplica además del módulo, el tipo, la empresa y los ramales, y la
   * depuración para otras autoridades no cambia. Una lista vacía es un error, no «todas».
   */
  acciones?: readonly string[];
};

export type RegistroDelHistorial = {
  secuencia: number;
  registradoEn: Date;
  actor: string;
  accion: string;
  recurso: string;
  antes: unknown;
  despues: unknown;
  // Sin `huella` ni `huellaAnterior` (Ley 25.326, art. 4 y 5): encadenadas, cualquiera confirmaría un motivo quitado.
  /** Se le quitó lo de un pedido de otra autoridad. */
  depurado?: true;
};

export type PaginaDelHistorial = {
  registros: RegistroDelHistorial[];
  /** El `despuesDe` de la página que sigue, o `null` si no hay más. */
  siguiente: number | null;
};

export type HistorialDeRecursos = <E>(db: Kysely<E>, pedido: PedidoDeHistorial) => Promise<PaginaDelHistorial>;

const NOMBRE = /^[a-z][a-z0-9-]*$/;

/** El prefijo de los recursos propios de la auditoría (`auditoria.ancla/<n>`, `auditoria.cadena`). */
const MODULO_DE_LA_AUDITORIA = "auditoria";

const invalido = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "historial-invalido",
    titulo: "El pedido de historial de auditoría no es válido",
    detalle: `${campo} ${mensaje}`,
    errores: [{ campo, mensaje }],
  });

const textoConValor = (valor: unknown): valor is string => typeof valor === "string" && valor.trim() !== "";

const esObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

/** Valida el filtro de acciones: una lista de 1 a `LIMITES_DEL_HISTORIAL.acciones` nombres (`cargar-acta`). */
function accionesPedidas(acciones: unknown): string[] | null {
  if (acciones === undefined) return null;
  const { acciones: tope, accion: largo } = LIMITES_DEL_HISTORIAL;
  // Pedir nada y recibir todo sería el error más caro: una lista vacía se rechaza.
  if (!Array.isArray(acciones) || acciones.length < 1 || acciones.length > tope) {
    throw invalido("acciones", `tiene que ser una lista de 1 a ${tope} acciones`);
  }
  for (const accion of acciones) {
    // Con otro formato que el de las que se auditan no hay registro que la tenga: un 422 y no una página vacía.
    if (typeof accion !== "string" || accion.length > largo || !NOMBRE.test(accion)) {
      throw invalido("acciones", `cada acción es un nombre en minúsculas con guiones (cargar-acta), de hasta ${largo}`);
    }
  }
  return [...new Set<string>(acciones)];
}

/**
 * Valida el pedido sin tocar la base y devuelve los recursos que la empresa y los ramales pedidos pueden ver y las
 * acciones pedidas (`null`: todas).
 */
function recursosVisibles(
  modulo: string,
  pedido: PedidoDeHistorial,
): { recursos: string[]; acciones: string[] | null } {
  // Contrato 7.2.10.2 y CLAUDE.md: un módulo no lee datos de otro. Un error del catálogo, sin leer nada.
  if (pedido.modulo !== modulo) {
    throw prohibido(`el historial de ${modulo} no lee recursos del módulo ${String(pedido.modulo)}`);
  }
  if (typeof pedido.tipo !== "string" || !NOMBRE.test(pedido.tipo)) {
    throw prohibido(`el tipo ${JSON.stringify(pedido.tipo)} no es una entidad de ${modulo} (sin prefijo de módulo)`);
  }
  if (!textoConValor(pedido.empresa)) throw invalido("empresa", "es obligatoria");
  const { limite, despuesDe, autoridad, ramales, recursos } = pedido;
  if (limite !== undefined && (!Number.isInteger(limite) || limite < 1 || limite > LIMITES_DEL_HISTORIAL.registros)) {
    throw invalido("limite", `tiene que ser un entero de 1 a ${LIMITES_DEL_HISTORIAL.registros}`);
  }
  if (despuesDe !== undefined && (!Number.isSafeInteger(despuesDe) || despuesDe < 0)) {
    throw invalido("despuesDe", "tiene que ser una secuencia (entero no negativo)");
  }
  if (autoridad !== undefined && !textoConValor(autoridad)) throw invalido("autoridad", "no puede estar vacía");
  if (!Array.isArray(recursos) || recursos.length > LIMITES_DEL_HISTORIAL.recursos) {
    throw invalido("recursos", `tiene que ser una lista de hasta ${LIMITES_DEL_HISTORIAL.recursos} recursos`);
  }
  if (ramales !== undefined && !Array.isArray(ramales)) throw invalido("ramales", "tiene que ser una lista");
  const acciones = accionesPedidas(pedido.acciones);
  const visibles = new Set<string>();
  for (const recurso of recursos) {
    if (!textoConValor(recurso?.id) || typeof recurso.empresa !== "string" || typeof recurso.ramal !== "string") {
      throw invalido("recursos", "cada recurso lleva id, empresa y ramal");
    }
    if (recurso.empresa !== pedido.empresa) continue;
    if (ramales !== undefined && !ramales.includes(recurso.ramal)) continue;
    visibles.add(`${modulo}.${pedido.tipo}/${recurso.id}`);
  }
  return { recursos: [...visibles], acciones };
}

/**
 * Si el historial le quitaría algo a este registro para alguna autoridad (Ley 25.326, art. 4 y 5): un `antes` o un
 * `despues` de un pedido de una autoridad con `motivo` o `solicitante`.
 */
export function seDepuraParaAlgunaAutoridad(antes: unknown, despues: unknown): boolean {
  return depurar(antes, null) !== null || depurar(despues, null) !== null;
}

/** Quita de un `antes` o `despues` de un pedido de otra autoridad su motivo y los datos de quien lo pidió. */
function depurar(valor: unknown, autoridad: string | null): Record<string, unknown> | null {
  if (!esObjeto(valor) || typeof valor.autoridad !== "string") return null;
  if (autoridad !== null && valor.autoridad.trim() === autoridad) return null;
  const quitar = new Set<string>(CAMPOS_DEL_PEDIDO_DE_AUTORIDAD);
  if (!Object.keys(valor).some((campo) => quitar.has(campo))) return null;
  return Object.fromEntries(Object.entries(valor).filter(([campo]) => !quitar.has(campo)));
}

type Fila = {
  secuencia: string;
  registrado_en: Date;
  actor: string;
  accion: string;
  recurso: string;
  antes: unknown;
  despues: unknown;
};

function registroDe(fila: Fila, autoridad: string | null): RegistroDelHistorial {
  const registro: RegistroDelHistorial = {
    secuencia: Number(fila.secuencia),
    registradoEn: fila.registrado_en,
    actor: fila.actor,
    accion: fila.accion,
    recurso: fila.recurso,
    antes: fila.antes,
    despues: fila.despues,
  };
  const antes = depurar(fila.antes, autoridad);
  const despues = depurar(fila.despues, autoridad);
  if (!antes && !despues) return registro;
  return { ...registro, ...(antes ? { antes } : {}), ...(despues ? { despues } : {}), depurado: true };
}

/**
 * Devuelve la lectura del historial atada a `modulo` (el nombre con el que audita, el de su esquema). Se arma una
 * vez en la composición del módulo: `const historialDeRecursos = historialDelModulo("sucesos")`.
 */
export function historialDelModulo(modulo: string): HistorialDeRecursos {
  if (!NOMBRE.test(modulo)) throw new Error(`nombre de módulo inválido para el historial: ${JSON.stringify(modulo)}`);
  // ADR 0020, punto 3: los registros propios de la auditoría (el registro de ancla, con su sal; la verificación para
  // terceros) no son recursos de un módulo y no salen por un historial (Ley 25.326, art. 4 y 5; técnico 9.1.4).
  if (modulo === MODULO_DE_LA_AUDITORIA) {
    throw new Error(`${MODULO_DE_LA_AUDITORIA} no es un módulo con historial: sus registros no salen por acá`);
  }
  return async function historialDeRecursos<E>(db: Kysely<E>, pedido: PedidoDeHistorial) {
    const { recursos, acciones } = recursosVisibles(modulo, pedido);
    if (recursos.length === 0) return { registros: [], siguiente: null };
    const limite = pedido.limite ?? LIMITES_DEL_HISTORIAL.registros;
    // Uno más que el tope: dice si hay otra página sin cargar todo el historial en memoria. Sin huellas y sin leer
    // otros registros de la cadena: solo los de los recursos pedidos, que ya se filtraron por empresa y ramal, y, si
    // se pidieron acciones, solo los que tienen una (en la consulta: la página cuenta solo los que pasan).
    const { rows } = await sql<Fila>`
      select secuencia, registrado_en, actor, accion, recurso, antes, despues
        from auditoria.registro
       where recurso = any(${recursos}::text[])
         and secuencia > ${pedido.despuesDe ?? 0}::bigint
         ${acciones === null ? sql`` : sql`and accion = any(${acciones}::text[])`}
       order by secuencia
       limit ${limite + 1}`.execute(db);
    const autoridad = pedido.autoridad === undefined ? null : pedido.autoridad.trim();
    const registros = rows.slice(0, limite).map((fila) => registroDe(fila, autoridad));
    const ultimo = registros.at(-1);
    return { registros, siguiente: rows.length > limite && ultimo ? ultimo.secuencia : null };
  };
}
