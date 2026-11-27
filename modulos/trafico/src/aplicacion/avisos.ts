// Avisos del reloj de la comunicación del sistema de tráfico (REQ-TRA-002): 30 y 7 días antes del día 120 de la
// transición y antes de la TdP, para cada línea sin una comunicación vigente a la AC (dominio/reloj.ts). Lo corre la
// tarea programada del worker (`src/worker.ts`) una vez por día; es idempotente: cada aviso (decisión, hito, umbral y
// vencimiento) se guarda una sola vez y solo entonces se audita y se publica
// `trafico.comunicacion-del-sistema-pendiente`. Si cambian las fechas de la transición, el hito nuevo vuelve a avisar.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId } from "@crm/nucleo";
import { type DatosComunicacionPendiente, EVENTOS_DE_TRAFICO } from "../contratos.ts";
import type { TablasDeTrafico } from "../db/esquema.ts";
import { type Comunicado, comunicacionVigente } from "../dominio/decision.ts";
import { avisosDebidos } from "../dominio/reloj.ts";
import type { Db } from "./comun.ts";

/** Quien emite los avisos: el worker, no una persona. */
export const ACTOR_DE_AVISOS = "sistema:trafico.avisos-de-comunicacion";

/**
 * Emite los avisos que correspondan en `ahora` y todavía no se emitieron, de todas las empresas (lo corre el sistema,
 * no un usuario); devuelve los que emitió.
 */
export async function avisarComunicacionesPendientes(db: Db, ahora: Date): Promise<DatosComunicacionPendiente[]> {
  const decisiones = await db
    .selectFrom("trafico.decisiones_de_sistema as d")
    .select([
      "d.id",
      "d.empresa_id",
      "d.linea",
      "d.decision",
      "d.sistema",
      sql<string>`d.firma_del_contrato::text`.as("firma_del_contrato"),
      sql<string>`d.toma_de_posesion::text`.as("toma_de_posesion"),
      sql<Comunicado[]>`coalesce((
        select json_agg(json_build_object('decision', c.decision, 'sistema', c.sistema)
                        order by c.comunicada_el, c.registrada_en, c.id)
          from trafico.comunicaciones_de_sistema c where c.decision_id = d.id), '[]'::json)`.as("comunicados"),
    ])
    .orderBy("d.id")
    .execute();

  const emitidos: DatosComunicacionPendiente[] = [];
  for (const fila of decisiones) {
    // Vigente es lo último que se le comunicó a la AC: los comunicados llegan en el orden en que se presentaron.
    if (comunicacionVigente(fila, fila.comunicados)) continue;
    const transicion = { firmaDelContrato: fila.firma_del_contrato, tomaDePosesion: fila.toma_de_posesion };
    for (const aviso of avisosDebidos(transicion, ahora)) {
      const datos = await enTransaccion(db, async (trx) => {
        const insertado = await trx
          .insertInto("trafico.avisos_de_comunicacion")
          .values({
            id: nuevoId("avt"),
            empresa_id: fila.empresa_id,
            linea: fila.linea,
            decision_id: fila.id,
            hito: aviso.hito,
            umbral_dias: aviso.umbralDias,
            vence_el: aviso.venceEl,
          })
          .onConflict((c) => c.constraint("un_aviso_por_umbral").doNothing())
          .returning("id")
          .executeTakeFirst();
        if (!insertado) return null;
        const datos: DatosComunicacionPendiente = {
          avisoId: insertado.id,
          decisionId: fila.id,
          empresaId: fila.empresa_id,
          linea: fila.linea,
          ...aviso,
        };
        await auditar<TablasDeTrafico>(trx, {
          actor: ACTOR_DE_AVISOS,
          accion: "crear",
          recurso: `trafico.aviso-de-comunicacion/${insertado.id}`,
          despues: datos,
        });
        await publicar(trx, { ...EVENTOS_DE_TRAFICO.comunicacionDelSistemaPendiente, datos });
        return datos;
      });
      if (datos) emitidos.push(datos);
    }
  }
  return emitidos;
}
