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
//   motivo ni los datos de quien lo pidió. Tampoco su `huella` ni el `huellaAnterior` del registro que lo sigue en
//   la cadena: son SHA-256 sin sal sobre un contenido que sale casi entero, y un motivo previsible se confirmaría
//   probando valores (revisión de la PR #214, decidido por delegación de Lorenzo el 2026-12-02, sin ADR). No
//   alcanza (pendiente de decisión humana, revisión sobre 87c50d0): el registro siguiente sale con su `huella`, que
//   es SHA-256(huella del depurado + su contenido), así que un motivo previsible todavía se confirma calculando
//   huella(N) y huella(N+1) y comparándola con la publicada. Cerrarlo pide no devolver huellas posteriores a un
//   depurado o un compromiso con clave (ADR). Ojo:
//   `comprobarRegistro` no sirve para que una autoridad verifique la cadena: devuelve el registro completo (con
//   motivo, solicitante y huella), no audita y dice si una huella candidata coincide. Es de uso interno y no se
//   expone a una autoridad; una verificación para terceros (solo el estado, auditada y con tope) es otra tarea.
//
// Solo lee, con el SELECT que `crm_app` ya tiene sobre `auditoria.registro` (0003-dueno-propio.sql). No se audita
// acá: lo audita la exportación que lo usa.
import { type Kysely, sql } from "@crm/db";
import { ErrorDeDominio, prohibido } from "@crm/nucleo";

/** Topes de un pedido de historial: registros por página y recursos por pedido. */
export const LIMITES_DEL_HISTORIAL = { registros: 1000, recursos: 1000 } as const;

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
};

export type RegistroDelHistorial = {
  secuencia: number;
  registradoEn: Date;
  actor: string;
  accion: string;
  recurso: string;
  antes: unknown;
  despues: unknown;
  /** La huella del registro anterior de la cadena; no sale si ese registro se depuraría (Ley 25.326, art. 4 y 5). */
  huellaAnterior?: string;
  /** La huella de la cadena; no sale si `depurado` (Ley 25.326, art. 4 y 5: confirmaría el motivo quitado). */
  huella?: string;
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

/** Valida el pedido sin tocar la base y devuelve los recursos que la empresa y los ramales pedidos pueden ver. */
function recursosVisibles(modulo: string, pedido: PedidoDeHistorial): string[] {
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
  const visibles = new Set<string>();
  for (const recurso of recursos) {
    if (!textoConValor(recurso?.id) || typeof recurso.empresa !== "string" || typeof recurso.ramal !== "string") {
      throw invalido("recursos", "cada recurso lleva id, empresa y ramal");
    }
    if (recurso.empresa !== pedido.empresa) continue;
    if (ramales !== undefined && !ramales.includes(recurso.ramal)) continue;
    visibles.add(`${modulo}.${pedido.tipo}/${recurso.id}`);
  }
  return [...visibles];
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
  huella_anterior: string;
  huella: string;
  /**
   * `antes` y `despues` de los registros con `secuencia - 1` (uno solo si nadie se salteó los triggers), o null si
   * es el primero de la cadena.
   */
  antes_previos: unknown[] | null;
  despues_previos: unknown[] | null;
};

/** Si un `antes` o `despues` de otra autoridad pierde algo al depurarse. */
const seDepura = (antes: unknown, despues: unknown, autoridad: string | null) =>
  depurar(antes, autoridad) !== null || depurar(despues, autoridad) !== null;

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
  // Ley 25.326, art. 4 y 5: la huella de un registro depurado no sale, ni como huella ni como enlace del siguiente.
  // Si hubiera más de un anterior con esa secuencia (alguien se salteó los triggers), basta con que uno se depure.
  const previos = fila.antes_previos ?? [];
  const algunPrevioSeDepura = previos.some((antes, i) => seDepura(antes, fila.despues_previos?.[i], autoridad));
  if (!algunPrevioSeDepura) registro.huellaAnterior = fila.huella_anterior;
  const antes = depurar(fila.antes, autoridad);
  const despues = depurar(fila.despues, autoridad);
  if (!antes && !despues) return { ...registro, huella: fila.huella };
  return { ...registro, ...(antes ? { antes } : {}), ...(despues ? { despues } : {}), depurado: true };
}

/**
 * Devuelve la lectura del historial atada a `modulo` (el nombre con el que audita, el de su esquema). Se arma una
 * vez en la composición del módulo: `const historialDeRecursos = historialDelModulo("sucesos")`.
 */
export function historialDelModulo(modulo: string): HistorialDeRecursos {
  if (!NOMBRE.test(modulo)) throw new Error(`nombre de módulo inválido para el historial: ${JSON.stringify(modulo)}`);
  return async function historialDeRecursos<E>(db: Kysely<E>, pedido: PedidoDeHistorial) {
    const recursos = recursosVisibles(modulo, pedido);
    if (recursos.length === 0) return { registros: [], siguiente: null };
    const limite = pedido.limite ?? LIMITES_DEL_HISTORIAL.registros;
    // Uno más que el tope: dice si hay otra página sin cargar todo el historial en memoria.
    const { rows } = await sql<Fila>`
      select r.secuencia, r.registrado_en, r.actor, r.accion, r.recurso, r.antes, r.despues, r.huella_anterior,
             r.huella, previo.antes_previos, previo.despues_previos
        from (select secuencia, registrado_en, actor, accion, recurso, antes, despues, huella_anterior, huella
                from auditoria.registro
               where recurso = any(${recursos}::text[])
                 and secuencia > ${pedido.despuesDe ?? 0}::bigint
               order by secuencia
               limit ${limite + 1}) as r
        -- El anterior de la cadena (el trigger exige secuencias consecutivas): solo para saber si se depura. Se
        -- agregan todos los de esa secuencia, sin limit 1: si alguien se salteó los triggers y la repitió, no
        -- importa cuál tome la base.
        left join lateral (select jsonb_agg(p.antes order by p.registrado_en) as antes_previos,
                                  jsonb_agg(p.despues order by p.registrado_en) as despues_previos
                             from auditoria.registro as p
                            where p.secuencia = r.secuencia - 1) as previo on true
       order by r.secuencia`.execute(db);
    const autoridad = pedido.autoridad === undefined ? null : pedido.autoridad.trim();
    const registros = rows.slice(0, limite).map((fila) => registroDe(fila, autoridad));
    const ultimo = registros.at(-1);
    return { registros, siguiente: rows.length > limite && ultimo ? ultimo.secuencia : null };
  };
}
