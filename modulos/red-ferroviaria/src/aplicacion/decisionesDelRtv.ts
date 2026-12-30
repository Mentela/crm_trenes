// Quién decidió cada cambio de velocidad máxima o de carga por eje (T2-01; REQ-RED-010; técnico 25.3.7.9 y 26.5.2). Una fila
// por cambio, en la transacción que lo registra, y otra por cada pedazo donde una corrección hizo regir un valor que ya
// estaba. El nombre y el cargo son datos de una persona (Ley 25.326): quién los ve lo decide `quienVeAlRtv.ts`; el puerto da
// el id de la decisión.
import { sql } from "@crm/db";
import { nuevoId } from "@crm/nucleo";
import type { Conexion, SegmentoDeCapaDeLaRed } from "../contratos.ts";
import { type AlcanceDeDecision, dondeNoRegia, type PedazoDecidido, porDecision } from "../dominio/alcancesDelRtv.ts";
import type { VersionNueva } from "../dominio/correccionDeCapas.ts";
import { normalizarKm } from "../dominio/km.ts";
import type { Numeraciones } from "../dominio/numeraciones.ts";
import { DATO_QUE_DECIDE_EL_RTV, laDecideElRtv, type Rtv } from "../dominio/rtv.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";

/** El RTV que decide y la empresa de quien carga su decisión, que sale del usuario y no del pedido. */
export type DecisionACargar = Rtv & { empresa: string };
/** `empresa` es la de quien la cargó; el fundamento es el del cambio. */
export type DecisionDelRtv = DecisionACargar & { decisionId: string; fundamento: string | null };

/** Guarda quién decidió cada uno de esos cambios. */
export async function guardarDecisionDelRtv(
  trx: Conexion,
  cambioIds: Iterable<string>,
  { linea, ramal, rtv }: { linea: string; ramal: string | null; rtv?: DecisionACargar },
): Promise<void> {
  if (rtv === undefined) return;
  for (const cambioId of cambioIds) {
    await sql`
      insert into red_ferroviaria.decisiones_del_rtv (id, cambio_id, linea, ramal, nombre, cargo, empresa)
      values (${nuevoId("rtv")}, ${cambioId}::bigint, ${linea}, ${ramal}, ${rtv.nombre}, ${rtv.cargo}, ${rtv.empresa})`.execute(
      trx,
    );
  }
}

const enNumeric = (km: number) => sql`${normalizarKm(km).toFixed(3)}::numeric`;

/**
 * Guarda en qué km, vía y días una corrección que no cambió el valor lo hizo regir donde no regía. Si lo cambió, el valor
 * entero es de esa corrección y no hace falta.
 */
export async function guardarAlcanceDeLaDecision(
  trx: Conexion,
  cambioId: string,
  n: Numeraciones,
  { era, nueva }: { era: SegmentoDeCapaDeLaRed; nueva: VersionNueva },
): Promise<void> {
  const { capa, linea, ramal } = era;
  if (!laDecideElRtv(capa) || nueva.campos.includes(`valor/${DATO_QUE_DECIDE_EL_RTV[capa]}`)) return;
  for (const a of dondeNoRegia(n, nueva, era)) {
    await sql`
      insert into red_ferroviaria.alcances_de_decisiones_del_rtv
             (cambio_id, linea, ramal, capa, via, km_desde, km_hasta, vigente_desde, vigente_hasta)
      values (${cambioId}::bigint, ${linea}, ${ramal}, ${capa}, ${a.via}, ${enNumeric(a.kmDesde)},
              ${enNumeric(a.kmHasta)}, ${a.vigenteDesde}::date, ${a.vigenteHasta}::date)`.execute(trx);
  }
}

/** El cambio que puso el valor que decide el RTV en la versión `s`. */
const CAMBIO_DEL_VALOR = sql`coalesce(
  (s.respaldos ->> ('valor/' || case s.capa
     when 'velocidad' then ${DATO_QUE_DECIDE_EL_RTV.velocidad}::text
     when 'carga-por-eje' then ${DATO_QUE_DECIDE_EL_RTV["carga-por-eje"]}::text end))::bigint,
  s.cambio_id)`;
const DECISION = sql`d.id as "decisionId", d.nombre, d.cargo, d.empresa, c.fundamento`;
const enLista = (ids: readonly string[]) => sql.join(ids.map((id) => sql`${id}::bigint`));

/**
 * Los pedazos de cada versión a una fecha, con la decisión que hizo regir ahí su valor, por su `versionId`. Es la del cambio
 * que puso el valor o, en los km, la vía o los días que una corrección le agregó después, la de esa corrección. `null` si no
 * tiene: se cargó antes de T2-01, o viene del anexo III.
 */
export async function decisionesDeLosSegmentos(
  conexion: Conexion,
  segmentos: readonly SegmentoDeCapaDeLaRed[],
  fecha: FechaCivil,
  numeraciones: () => Promise<Numeraciones>,
): Promise<Map<string, PedazoDecidido<DecisionDelRtv | null>[]>> {
  if (segmentos.length === 0) return new Map();
  const ids = segmentos.map((s) => s.versionId);
  const { rows: delValor } = await sql<{ versionId: string } & DecisionDelRtv>`
    select s.id::text as "versionId", ${DECISION}
      from red_ferroviaria.segmentos_de_capa s
      join red_ferroviaria.decisiones_del_rtv d on d.cambio_id = ${CAMBIO_DEL_VALOR}
      join red_ferroviaria.cambios c on c.id = d.cambio_id
     where s.id in (${enLista(ids)})`.execute(conexion);
  // Por ramal y no por segmento: al correr un tramo un segmento se puede partir, y la decisión sigue a la vía.
  const { rows: agregados } = await sql<{ versionId: string } & AlcanceDeDecision & DecisionDelRtv>`
    select s.id::text as "versionId", a.via, a.km_desde::float8 as "kmDesde", a.km_hasta::float8 as "kmHasta",
           a.vigente_desde::text as "vigenteDesde", a.vigente_hasta::text as "vigenteHasta", ${DECISION}
      from red_ferroviaria.segmentos_de_capa s
      join red_ferroviaria.alcances_de_decisiones_del_rtv a
        on a.ramal = s.ramal and a.capa = s.capa and a.cambio_id > ${CAMBIO_DEL_VALOR}
       and daterange(a.vigente_desde, a.vigente_hasta) @> ${fecha}::date
      join red_ferroviaria.decisiones_del_rtv d on d.cambio_id = a.cambio_id
      join red_ferroviaria.cambios c on c.id = d.cambio_id
     where s.id in (${enLista(ids)})
     order by a.cambio_id, a.id`.execute(conexion);
  const n = agregados.length === 0 ? [] : await numeraciones();
  return new Map(
    segmentos.map((s) => {
      const suya = delValor.find((d) => d.versionId === s.versionId);
      const alcances = agregados
        .filter((a) => a.versionId === s.versionId)
        .map(({ via, kmDesde, kmHasta, vigenteDesde, vigenteHasta, versionId: _v, ...decision }) => ({
          ...{ via, kmDesde, kmHasta, vigenteDesde, vigenteHasta },
          decision,
        }));
      return [s.versionId, porDecision<DecisionDelRtv | null>(n, s, suya ? sinVersion(suya) : null, alcances, fecha)];
    }),
  );
}

const sinVersion = ({ versionId: _v, ...decision }: { versionId: string } & DecisionDelRtv): DecisionDelRtv => decision;

/** De cada versión, la decisión del RTV de su cambio (`campo` vacío) y de los que respaldan cada uno de sus datos. */
export async function decisionesDeLosRespaldos(
  conexion: Conexion,
  versionIds: readonly string[],
): Promise<{ versionId: string; campo: string; decision: DecisionDelRtv }[]> {
  if (versionIds.length === 0) return [];
  const { rows } = await sql<{ versionId: string; campo: string } & DecisionDelRtv>`
    select s.id::text as "versionId", x.campo, ${DECISION}
      from red_ferroviaria.segmentos_de_capa s
      cross join lateral (
        select '' as campo, s.cambio_id as cambio_id
        union all
        select key, value::bigint from jsonb_each_text(s.respaldos)
      ) x
      join red_ferroviaria.decisiones_del_rtv d on d.cambio_id = x.cambio_id
      join red_ferroviaria.cambios c on c.id = d.cambio_id
     where s.id in (${enLista(versionIds)})`.execute(conexion);
  return rows.map(({ versionId, campo, ...decision }) => ({ versionId, campo, decision }));
}
