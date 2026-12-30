// Quién decidió cada cambio de velocidad máxima o de carga por eje (T2-01; REQ-RED-010; técnico 25.3.7.9 y 26.5.2). Una fila
// por cambio, en la transacción que lo registra. El nombre y el cargo son datos de una persona (Ley 25.326): se leen solo con
// `decisionesDeLasVersiones`, para el concesionario; el puerto da el id de la decisión.
import { sql } from "@crm/db";
import { nuevoId } from "@crm/nucleo";
import type { Conexion } from "../contratos.ts";
import { DATO_QUE_DECIDE_EL_RTV, type Rtv } from "../dominio/rtv.ts";

export type DecisionDelRtv = Rtv & { decisionId: string };

/** Guarda quién decidió cada uno de esos cambios. */
export async function guardarDecisionDelRtv(
  trx: Conexion,
  cambioIds: Iterable<string>,
  { linea, ramal, rtv }: { linea: string; ramal: string | null; rtv?: Rtv },
): Promise<void> {
  if (rtv === undefined) return;
  for (const cambioId of cambioIds) {
    await sql`
      insert into red_ferroviaria.decisiones_del_rtv (id, cambio_id, linea, ramal, nombre, cargo)
      values (${nuevoId("rtv")}, ${cambioId}::bigint, ${linea}, ${ramal}, ${rtv.nombre}, ${rtv.cargo})`.execute(trx);
  }
}

/**
 * La decisión que respalda el valor de cada versión de un segmento, por su `versionId`. Es la del cambio que puso el valor:
 * correr después un km o el inicio no se lo atribuye a otro. Una versión que no está no la tiene: se cargó antes de T2-01, o
 * viene del anexo III.
 */
export async function decisionesDeLasVersiones(
  conexion: Conexion,
  versionIds: readonly string[],
): Promise<Map<string, DecisionDelRtv>> {
  if (versionIds.length === 0) return new Map();
  const { rows } = await sql<{ versionId: string } & DecisionDelRtv>`
    select s.id::text as "versionId", d.id as "decisionId", d.nombre, d.cargo
      from red_ferroviaria.segmentos_de_capa s
      join red_ferroviaria.decisiones_del_rtv d
        on d.cambio_id = coalesce(
             (s.respaldos ->> ('valor/' || case s.capa
                when 'velocidad' then ${DATO_QUE_DECIDE_EL_RTV.velocidad}::text
                when 'carga-por-eje' then ${DATO_QUE_DECIDE_EL_RTV["carga-por-eje"]}::text end))::bigint,
             s.cambio_id)
     where s.id in (${sql.join(versionIds.map((id) => sql`${id}::bigint`))})`.execute(conexion);
  return new Map(rows.map(({ versionId, ...decision }) => [versionId, decision]));
}
