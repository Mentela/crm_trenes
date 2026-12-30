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
import { type Numeraciones, numeracionesConocidas } from "../dominio/numeraciones.ts";
import { DATO_QUE_DECIDE_EL_RTV, laDecideElRtv, type Rtv } from "../dominio/rtv.ts";
import { cambioSinFundamento } from "../dominio/textosEnLaAuditoria.ts";
import { type FechaCivil, rigeEn } from "../dominio/vigencia.ts";
import { tramosDelRamal, ultimoTramoDelRamal } from "./tramos.ts";
import type { SegmentoPublico } from "./versionesDeSegmento.ts";

/** El RTV que decide y la empresa de quien carga su decisión, que sale del usuario y no del pedido. */
export type DecisionACargar = Rtv & { empresa: string };
/**
 * `empresa` es la de quien la cargó; el fundamento es el del cambio. `escritura` es la misma en las que se registraron juntas:
 * una corrección que toca varias versiones guarda un cambio por cada una, y es una sola decisión.
 */
export type DecisionDelRtv = DecisionACargar & { decisionId: string; fundamento: string | null; escritura: string };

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
             (cambio_id, linea, ramal, capa, via, km_desde, km_hasta, vigente_desde, vigente_hasta, ultimo_tramo_id)
      values (${cambioId}::bigint, ${linea}, ${ramal}, ${capa}, ${a.via}, ${enNumeric(a.kmDesde)},
              ${enNumeric(a.kmHasta)}, ${a.vigenteDesde}::date, ${a.vigenteHasta}::date,
              ${ultimoTramoDelRamal(ramal)})`.execute(trx);
  }
}

/** El cambio que puso el valor que decide el RTV en la versión `s`. */
const CAMBIO_DEL_VALOR = sql`coalesce(
  (s.respaldos ->> ('valor/' || case s.capa
     when 'velocidad' then ${DATO_QUE_DECIDE_EL_RTV.velocidad}::text
     when 'carga-por-eje' then ${DATO_QUE_DECIDE_EL_RTV["carga-por-eje"]}::text end))::bigint,
  s.cambio_id)`;
const DECISION = sql`d.id as "decisionId", d.nombre, d.cargo, d.empresa, c.fundamento,
  c.recurso || ' ' || c.registrado_en::text as escritura`;
const enLista = (ids: readonly string[]) => sql.join(ids.map((id) => sql`${id}::bigint`));

/** Los pedazos de una versión un día en que rige, cada uno con la decisión que hizo regir ahí su valor. */
export type DecisionesDeLosSegmentos = {
  enElDia: (versionId: string, dia: FechaCivil) => PedazoDecidido<DecisionDelRtv | null>[];
  /** Los días en que cambia quién decidió el valor de alguna de esas versiones. */
  dias: FechaCivil[];
};

/**
 * Quién decidió el valor de cada versión, cada día. Es la decisión del cambio que puso el valor o, en los km, la vía o los
 * días que una corrección le agregó después, la de esa corrección. `null` si no tiene: se cargó antes de T2-01, o viene del
 * anexo III.
 */
export async function decisionesDeLosSegmentos(
  conexion: Conexion,
  segmentos: readonly SegmentoDeCapaDeLaRed[],
  n: Numeraciones,
): Promise<DecisionesDeLosSegmentos> {
  if (segmentos.length === 0) return { enElDia: () => [], dias: [] };
  const ids = segmentos.map((s) => s.versionId);
  const { rows: delValor } = await sql<{ versionId: string } & DecisionDelRtv>`
    select s.id::text as "versionId", ${DECISION}
      from red_ferroviaria.segmentos_de_capa s
      join red_ferroviaria.decisiones_del_rtv d on d.cambio_id = ${CAMBIO_DEL_VALOR}
      join red_ferroviaria.cambios c on c.id = d.cambio_id
     where s.id in (${enLista(ids)})`.execute(conexion);
  // Por ramal y no por segmento: al correr un tramo un segmento se puede partir, y la decisión sigue a la vía.
  const { rows: agregados } = await sql<
    { versionId: string; ultimoTramo: string } & AlcanceDeDecision & DecisionDelRtv
  >`
    select s.id::text as "versionId", a.via, a.km_desde::float8 as "kmDesde", a.km_hasta::float8 as "kmHasta",
           a.vigente_desde::text as "vigenteDesde", a.vigente_hasta::text as "vigenteHasta",
           a.ultimo_tramo_id::text as "ultimoTramo", ${DECISION}
      from red_ferroviaria.segmentos_de_capa s
      join red_ferroviaria.alcances_de_decisiones_del_rtv a
        on a.ramal = s.ramal and a.capa = s.capa and a.cambio_id > ${CAMBIO_DEL_VALOR}
      join red_ferroviaria.decisiones_del_rtv d on d.cambio_id = a.cambio_id
      join red_ferroviaria.cambios c on c.id = d.cambio_id
     where s.id in (${enLista(ids)})
     order by a.cambio_id, a.id`.execute(conexion);
  // Sus km van en las progresivas que se conocían al guardarlos: un corrimiento registrado después no los cambia.
  const tramos =
    agregados.length > 0 ? await tramosDelRamal(conexion, (segmentos[0] as SegmentoDeCapaDeLaRed).ramal) : [];
  const conocidas = new Map(
    [...new Set(agregados.map((a) => a.ultimoTramo))].map((id) => [id, numeracionesConocidas(tramos, id)]),
  );
  const deCada = new Map(
    segmentos.map((s) => {
      const suya = delValor.find((d) => d.versionId === s.versionId);
      const alcances = agregados
        .filter((a) => a.versionId === s.versionId)
        .map(({ via, kmDesde, kmHasta, vigenteDesde, vigenteHasta, versionId: _v, ultimoTramo, ...decision }) => ({
          ...{ via, kmDesde, kmHasta, vigenteDesde, vigenteHasta },
          conocida: conocidas.get(ultimoTramo) as Numeraciones,
          decision,
        }));
      return [s.versionId, { segmento: s, delValor: suya ? sinVersion(suya) : null, alcances }];
    }),
  );
  return {
    enElDia: (versionId, dia) => {
      const suyo = deCada.get(versionId);
      if (suyo === undefined || !rigeEn(suyo.segmento, dia)) return [];
      const alcances = suyo.alcances.filter((a) => rigeEn(a, dia));
      return porDecision<DecisionDelRtv | null>(n, suyo.segmento, suyo.delValor, alcances, dia);
    },
    dias: agregados.flatMap((a) => [a.vigenteDesde, a.vigenteHasta ?? []].flat()),
  };
}

const sinVersion = ({ versionId: _v, ...decision }: { versionId: string } & DecisionDelRtv): DecisionDelRtv => decision;

/**
 * Los segmentos con el fundamento de cada decisión del RTV tapado donde `ve` dice que no: es el mismo texto, en el cambio de
 * la versión y en `respaldos`. De cualquier capa: la corrección del inicio de una importación lo pone también en la clase y en
 * la intervención de esos km. Lo que no decidió un RTV, como lo importado del anexo III, no se tapa.
 */
export async function taparFundamentos<S extends Pick<SegmentoPublico, "versionId" | "cambio" | "respaldos">>(
  conexion: Conexion,
  segmentos: readonly S[],
  ve: (decision: DecisionDelRtv, segmento: S) => boolean,
): Promise<S[]> {
  const decisiones = await decisionesDeLosRespaldos(
    conexion,
    segmentos.map((s) => s.versionId),
  );
  return segmentos.map((s) => {
    const deEsta = decisiones.filter((d) => d.versionId === s.versionId);
    if (deEsta.length === 0) return s;
    const tapar = <T extends { fundamento: string | null }>(dato: T, campos: readonly string[]): T => {
      const decision = deEsta.find((d) => campos.includes(d.campo))?.decision;
      return decision === undefined || ve(decision, s) ? dato : cambioSinFundamento(dato);
    };
    const conRespaldos = deEsta.some((d) => d.conRespaldos);
    return {
      ...s,
      cambio: tapar(s.cambio, [""]),
      // Una versión sin respaldos propios los tiene todos en su cambio.
      respaldos: s.respaldos.map((r) => tapar(r, conRespaldos ? r.campos : [""])),
    };
  });
}

/** De cada versión, la decisión del RTV de su cambio (`campo` vacío) y de los que respaldan cada uno de sus datos. */
async function decisionesDeLosRespaldos(
  conexion: Conexion,
  versionIds: readonly string[],
): Promise<{ versionId: string; campo: string; conRespaldos: boolean; decision: DecisionDelRtv }[]> {
  if (versionIds.length === 0) return [];
  const { rows } = await sql<{ versionId: string; campo: string; conRespaldos: boolean } & DecisionDelRtv>`
    select s.id::text as "versionId", x.campo, s.respaldos is not null as "conRespaldos", ${DECISION}
      from red_ferroviaria.segmentos_de_capa s
      cross join lateral (
        select '' as campo, s.cambio_id as cambio_id
        union all
        select key, value::bigint from jsonb_each_text(s.respaldos)
      ) x
      join red_ferroviaria.decisiones_del_rtv d on d.cambio_id = x.cambio_id
      join red_ferroviaria.cambios c on c.id = d.cambio_id
     where s.id in (${enLista(versionIds)})`.execute(conexion);
  return rows.map(({ versionId, campo, conRespaldos, ...decision }) => ({ versionId, campo, conRespaldos, decision }));
}
