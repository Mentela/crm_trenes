// Alertas de los relojes de 24 h del suceso, que corre la tarea programada de `src/worker.ts` (T1-27): iniciar la
// restitución (técnico 8.3.1, REQ-SUC-004), procurar restablecer (contrato 7.6.4.1, REQ-SUC-005) e informar el hecho
// relevante (contrato 24.3.1, REQ-SUC-006). Cada reloj abierto avisa a la hora 18 («por vencer») y al vencer, una sola
// vez por reloj y estado (la tarea es idempotente): queda en `alertas_de_reloj_del_suceso`, auditado y publicado en el
// outbox (`sucesos.alerta-de-reloj`) para quien notifique. Sin datos personales: solo ids, ubicación y horas.
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId } from "@crm/nucleo";
import { type DatosAlertaDeReloj, EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { alertaDeRelojDe24Horas, HORAS_DE_AVISO_DE_24_HORAS, RELOJES_DE_24_HORAS } from "../dominio/relojes.ts";
import { ahoraDe, conservarDe, type DependenciasDelPlan, iso } from "./comun.ts";

/** Quién escribe las alertas en la auditoría. */
export const ACTOR_DE_LAS_ALERTAS_DE_RELOJES = "sistema:sucesos.relojes-del-suceso";

/** Evalúa los relojes de 24 h abiertos y deja las alertas que falten. Devuelve las nuevas. */
export async function avisarRelojesDelSuceso(deps: DependenciasDelPlan): Promise<DatosAlertaDeReloj[]> {
  const ahora = ahoraDe(deps);
  // Solo los que ya entraron en aviso: vencen dentro de las próximas 6 h o ya vencieron.
  const hasta = new Date(ahora.getTime() + HORAS_DE_AVISO_DE_24_HORAS * 3_600_000);
  const relojes = await deps.db
    .selectFrom("sucesos.relojes_del_suceso as r")
    .innerJoin("sucesos.sucesos as s", "s.id", "r.suceso_id")
    .select(["r.id", "r.suceso_id", "r.tipo", "r.vence", "s.numero", "s.empresa_id", "s.linea", "s.ramal", "s.km"])
    .where("r.tipo", "in", [...RELOJES_DE_24_HORAS])
    .where("r.cumplido_en", "is", null)
    .where("r.descartado_en", "is", null)
    .where("r.vence", "<=", hasta)
    .orderBy("r.vence")
    .orderBy("r.id")
    .execute();
  const nuevas: DatosAlertaDeReloj[] = [];
  for (const r of relojes) {
    const vence = new Date(r.vence);
    const estado = alertaDeRelojDe24Horas({ vence }, ahora);
    if (!estado) continue;
    // Si la tarea no corrió a la hora 18 y el reloj ya venció, sale solo la de vencido: el aviso tardío no sirve.
    const alerta: DatosAlertaDeReloj = {
      sucesoId: r.suceso_id,
      numero: r.numero,
      empresaId: r.empresa_id,
      linea: r.linea,
      ramal: r.ramal,
      km: Number(r.km),
      relojId: r.id,
      tipo: r.tipo as DatosAlertaDeReloj["tipo"],
      estado,
      vence: iso(vence),
    };
    const nueva = await enTransaccion(deps.db, async (trx) => {
      const id = nuevoId("arl");
      const insertada = await trx
        .insertInto("sucesos.alertas_de_reloj_del_suceso")
        .values({
          id,
          suceso_id: r.suceso_id,
          reloj_id: r.id,
          estado,
          avisado_en: ahora,
          conservar_hasta: conservarDe(deps),
        })
        .onConflict((oc) => oc.constraint("una_alerta_por_estado").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!insertada) return false;
      await auditar<TablasDeSucesos>(trx, {
        actor: ACTOR_DE_LAS_ALERTAS_DE_RELOJES,
        accion: "avisar",
        recurso: `sucesos.alerta-de-reloj/${id}`,
        despues: alerta,
      });
      await publicar(trx, { ...EVENTOS_DE_SUCESOS.alertaDeReloj, datos: alerta });
      return true;
    });
    if (nueva) nuevas.push(alerta);
  }
  return nuevas;
}
