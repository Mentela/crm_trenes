// Cómo se guardan las versiones de un segmento de las capas de la vía cuando se corrige, se parte (T1-444 y T1-468) o se
// corre con su tramo (T1-507; REQ-RED-008 a REQ-RED-011 y REQ-RED-033): la versión que deja de valer se marca con el cambio
// que la reemplazó y su lugar lo ocupa una copia. Se llama con el candado de las capas del ramal tomado.
import { sql, type Transaction } from "@crm/db";
import type { Conexion, SegmentoDeCapaDeLaRed } from "../contratos.ts";
import type { VersionNueva } from "../dominio/correccionDeCapas.ts";
import { normalizarKm } from "../dominio/km.ts";
import type { ParticionDeSegmento } from "../dominio/particionDeSegmento.ts";
import { cambioInvalido, type FechaCivil, validarCambio } from "../dominio/vigencia.ts";
import { insertarCambio, respaldosDeLaCopia } from "./capas.ts";
import type { TablasDeEscritura } from "./escrituraDelUsuario.ts";

type Trx = Transaction<TablasDeEscritura>;

/** Un segmento como sale por HTTP: sin el autor del cambio, que es un dato personal y queda en la auditoría. */
export type SegmentoPublico = Omit<SegmentoDeCapaDeLaRed, "cambio"> & {
  cambio: Omit<SegmentoDeCapaDeLaRed["cambio"], "autor">;
};

export function segmentoSinAutor({ cambio, ...segmento }: SegmentoDeCapaDeLaRed): SegmentoPublico {
  const { autor: _autor, ...publico } = cambio;
  return { ...segmento, cambio: publico };
}

/** El motivo, el acto y el día en que se registra lo que se guarda. */
export type RespaldoDeLaEscritura = { motivo: string; acto?: string; actoFecha?: FechaCivil; hoy: FechaCivil };

/** Marca las versiones con el cambio que las reemplazó. */
export async function marcarReemplazadas(trx: Conexion, ids: readonly string[], cambioId: string): Promise<void> {
  if (ids.length === 0) return;
  await sql`
    update red_ferroviaria.segmentos_de_capa set reemplazada_por = ${cambioId}::bigint
     where id in (${sql.join(ids.map((id) => sql`${id}::bigint`))})`.execute(trx);
}

/**
 * Registra un cambio por cada día desde el que vale lo que se va a agregar, con su vigencia (REQ-RED-033), y marca con el
 * primero las versiones reemplazadas. Devuelve el cambio de cada día.
 */
export async function reemplazar(
  trx: Trx,
  actor: string,
  pedido: RespaldoDeLaEscritura & {
    recurso: string;
    tipo: string;
    exigirActo: boolean;
    dias: readonly FechaCivil[];
    reemplazadas: readonly string[];
  },
): Promise<Map<FechaCivil, string>> {
  const { hoy, acto, actoFecha, motivo: fundamento, exigirActo, reemplazadas } = pedido;
  const cambios = new Map<FechaCivil, string>();
  for (const vigenteDesde of new Set(pedido.dias)) {
    const cambio = validarCambio({ vigenteDesde, acto, actoFecha, fundamento }, { autor: actor, hoy, exigirActo });
    cambios.set(vigenteDesde, await insertarCambio(trx, pedido.recurso, pedido.tipo, cambio));
  }
  await marcarReemplazadas(trx, reemplazadas, [...cambios.values()][0] as string);
  return cambios;
}

/**
 * Agrega una versión copiada de otra: conserva la fila del anexo y, si no se corrigió, también su cambio. Si se corrigió,
 * los datos que no se tocaron conservan el acto o el fundamento que los respaldaba. Queda en el mismo segmento, salvo que
 * se diga otro: `null` empieza uno nuevo. Devuelve su id.
 */
export async function copiarVersion(
  trx: Trx,
  n: VersionNueva,
  cambioDelDia: string | undefined,
  segmentoId?: string | null,
): Promise<string> {
  const cambioId = n.corregida ? (cambioDelDia as string) : null;
  const { campos, vigenteDesde } = n;
  const respaldos =
    cambioId === null ? sql`respaldos` : respaldosDeLaCopia(n.versionId, { campos, cambioId, vigenteDesde });
  const copia = sql<{ id: string }>`
    insert into red_ferroviaria.segmentos_de_capa (segmento_id, linea, ramal, capa, via, km_desde, km_hasta, valor,
           fila_del_anexo_iii_id, fila_de_activos_lineales_id, cambio_id, vigente_desde, vigente_hasta,
           respaldos)
    select ${segmentoId === undefined ? sql`segmento_id` : sql`${segmentoId}::bigint`}, linea, ramal, capa, ${n.via}, ${normalizarKm(n.kmDesde).toFixed(3)}::numeric,
           ${normalizarKm(n.kmHasta).toFixed(3)}::numeric, ${JSON.stringify(n.valor)}::jsonb, fila_del_anexo_iii_id,
           fila_de_activos_lineales_id, coalesce(${cambioId}::bigint, cambio_id), ${n.vigenteDesde}::date,
           ${n.vigenteHasta}::date, ${respaldos}
      from red_ferroviaria.segmentos_de_capa where id = ${n.versionId}::bigint
    returning id::text as id`;
  try {
    const { rows } = await copia.execute(trx);
    return (rows[0] as { id: string }).id;
  } catch (error) {
    // La base cuida lo mismo comparando con la versión que se reemplaza.
    if ((error as { constraint?: unknown }).constraint !== "clase_exigida_sin_acto") throw error;
    throw cambioInvalido([{ campo: "acto", mensaje: "La clase exigida no cambia sin un acto de la AC" }]);
  }
}

/** El tipo de cambio que mira la base: solo con él dos partes cubren a la vez una versión reemplazada (migración 0023). */
export const PARTICION_DE_SEGMENTO = "particion-de-segmento";

/** Guarda una partición ya decidida (`src/dominio/particionDeSegmento.ts`). Devuelve el id del segmento nuevo. */
export async function guardarParticion(
  trx: Trx,
  actor: string,
  segmentoId: string,
  { reemplazadas, primera, segunda }: ParticionDeSegmento,
  { motivo, hoy }: Pick<RespaldoDeLaEscritura, "motivo" | "hoy">,
): Promise<string> {
  const cambios = await reemplazar(trx, actor, {
    motivo,
    hoy,
    recurso: `segmento/${segmentoId}`,
    tipo: PARTICION_DE_SEGMENTO,
    exigirActo: false,
    dias: primera.map((v) => v.vigenteDesde),
    reemplazadas,
  });
  for (const v of primera) await copiarVersion(trx, v, cambios.get(v.vigenteDesde));
  let segmentoNuevoId: string | null = null;
  for (const v of segunda) {
    const id = await copiarVersion(trx, v, cambios.get(v.vigenteDesde), segmentoNuevoId);
    segmentoNuevoId ??= id;
  }
  return segmentoNuevoId as string;
}
