// Alertas de los relojes de 24 h del suceso, que corre la tarea programada de `src/worker.ts` (T1-27): iniciar la
// restitución (técnico 8.3.1, REQ-SUC-004), procurar restablecer (contrato 7.6.4.1, REQ-SUC-005) e informar el hecho
// relevante (contrato 24.3.1, REQ-SUC-006). Cada reloj abierto avisa a la hora 18 («por vencer») y al vencer, una sola
// vez por reloj y estado (la tarea es idempotente): queda en `alertas_de_reloj_del_suceso`, auditado y publicado en el
// outbox (`sucesos.alerta-de-reloj`) para quien notifique. Sin datos personales: solo ids, ubicación y horas.
//
// A escala (T1-171): la tarea corre cada 5 minutos y los relojes vencidos que nunca se cumplen se acumulan. La consulta
// deja afuera, en SQL, los que ya tienen la alerta del estado que les toca ahora (un vencido ya alertado no se vuelve a
// leer), lee en lotes con cursor por (vence, id) y escribe cada lote en sublotes chicos: un insert por sublote, y la
// auditoría y el outbox solo de las filas que el insert dejó, en la misma transacción. El sublote acota cuánto dura
// tomada la cabeza de la auditoría, que frena a todas las escrituras auditadas del CRM hasta el commit.
//
// Un vencido ya alertado sale del índice (T1-324): el sublote marca `alertado_vencido_en` en los relojes que tienen su
// alerta «vencido» (recién insertada o de otra corrida), y el índice por cursor de la migración 0024 deja afuera a los
// marcados. Así la consulta ni siquiera los visita y el costo de una corrida no crece con los vencidos acumulados. La
// edición del suceso que lleva el vencimiento al futuro, si el reloj todavía no avisó «por vencer», borra la marca
// (`sincronizarRelojes` en `sucesos.ts`): recibe esa alerta como antes y el sublote lo vuelve a marcar.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId } from "@crm/nucleo";
import { type DatosAlertaDeReloj, EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import {
  type AlertaDeReloj,
  alertaDeRelojDe24Horas,
  HORAS_DE_AVISO_DE_24_HORAS,
  RELOJES_DE_24_HORAS,
} from "../dominio/relojes.ts";
import { ahoraDe, conservarDe, type Db, type DependenciasDelPlan, iso } from "./comun.ts";

/** Quién escribe las alertas en la auditoría. */
export const ACTOR_DE_LAS_ALERTAS_DE_RELOJES = "sistema:sucesos.relojes-del-suceso";

/** Relojes que lee y escribe cada lote de la tarea. */
export const LOTE_DE_RELOJES = 500;

/**
 * Alertas que escribe cada transacción: insert, auditoría y evento juntos. Chico a propósito, porque `auditar` retiene
 * la cabeza global de la cadena (`auditoria.tomar_cabeza()`) hasta el commit.
 */
export const SUBLOTE_DE_ALERTAS = 20;

/** Un reloj de 24 h que todavía no tiene la alerta del estado que le toca ahora. */
export type RelojPorAvisar = {
  id: string;
  suceso_id: string;
  tipo: string;
  vence: Date;
  numero: string;
  empresa_id: string;
  linea: string;
  ramal: string;
  km: string | number;
  estado: AlertaDeReloj;
};

/** Cursor de la lectura por lotes: el último reloj leído en el orden (vence, id). */
export type CursorDeRelojes = { vence: Date; id: string };

/**
 * Los relojes de 24 h abiertos que ya entraron en aviso (vencen dentro de las próximas 6 h o ya vencieron) y no tienen
 * la alerta del estado que les toca ahora, en orden (vence, id) y desde el cursor. El estado es el de
 * `alertaDeRelojDe24Horas`: «vencido» pasado el vencimiento y «por vencer» desde la hora 18 hasta el vencimiento. Un
 * reloj que vence sin haber avisado a la hora 18 queda solo con la de vencido: el aviso tardío no sirve (técnico
 * 8.3.1; contrato 7.6.4.1 y 24.3.1).
 */
export async function relojesPorAvisar(
  db: Db,
  ahora: Date,
  opciones: { despuesDe?: CursorDeRelojes; limite: number },
): Promise<RelojPorAvisar[]> {
  const filas = await consultaDeRelojesPorAvisar(db, ahora, opciones).execute();
  return filas.map((f) => ({ ...f, vence: new Date(f.vence) }));
}

/**
 * La consulta de `relojesPorAvisar`, sin ejecutar (para medir su plan). Los relojes con `alertado_vencido_en` ya tienen
 * la de vencido, la última que pueden recibir: quedan fuera del `where` y del índice `relojes_de_24_horas_por_avisar`
 * (0024, T1-324). El `not exists` sigue cubriendo la alerta «por vencer» y la de vencido de otra corrida a la vez.
 */
export function consultaDeRelojesPorAvisar(
  db: Db,
  ahora: Date,
  opciones: { despuesDe?: CursorDeRelojes; limite: number },
) {
  const hasta = new Date(ahora.getTime() + HORAS_DE_AVISO_DE_24_HORAS * 3_600_000);
  // Igual que `alertaDeRelojDe24Horas`: vencido si el vencimiento ya pasó (estrictamente).
  const estado = sql<AlertaDeReloj>`case when r.vence < ${ahora} then 'vencido' else 'por_vencer' end`;
  const { despuesDe } = opciones;
  return db
    .selectFrom("sucesos.relojes_del_suceso as r")
    .innerJoin("sucesos.sucesos as s", "s.id", "r.suceso_id")
    .select(["r.id", "r.suceso_id", "r.tipo", "r.vence", "s.numero", "s.empresa_id", "s.linea", "s.ramal", "s.km"])
    .select(estado.as("estado"))
    .where("r.tipo", "in", [...RELOJES_DE_24_HORAS])
    .where("r.cumplido_en", "is", null)
    .where("r.descartado_en", "is", null)
    .where("r.alertado_vencido_en", "is", null)
    .where("r.vence", "<=", hasta)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("sucesos.alertas_de_reloj_del_suceso as a")
            .select(sql.lit(1).as("uno"))
            .whereRef("a.reloj_id", "=", "r.id")
            .where(sql<boolean>`a.estado = ${estado}`),
        ),
      ),
    )
    .$if(despuesDe !== undefined, (q) =>
      q.where(sql<boolean>`(r.vence, r.id) > (${despuesDe?.vence ?? null}, ${despuesDe?.id ?? null})`),
    )
    .orderBy("r.vence")
    .orderBy("r.id")
    .limit(opciones.limite);
}

/** Evalúa los relojes de 24 h abiertos y deja las alertas que falten, lote por lote. Devuelve las nuevas. */
export async function avisarRelojesDelSuceso(
  deps: DependenciasDelPlan,
  opciones: { lote?: number; sublote?: number } = {},
): Promise<DatosAlertaDeReloj[]> {
  const ahora = ahoraDe(deps);
  const limite = opciones.lote ?? LOTE_DE_RELOJES;
  const sublote = Math.max(1, opciones.sublote ?? SUBLOTE_DE_ALERTAS);
  const nuevas: DatosAlertaDeReloj[] = [];
  let despuesDe: CursorDeRelojes | undefined;
  for (;;) {
    const lote = await relojesPorAvisar(deps.db, ahora, { ...(despuesDe ? { despuesDe } : {}), limite });
    if (lote.length === 0) break;
    for (let i = 0; i < lote.length; i += sublote) {
      nuevas.push(...(await avisarSublote(deps, ahora, lote.slice(i, i + sublote))));
    }
    if (lote.length < limite) break;
    const ultimo = lote[lote.length - 1] as RelojPorAvisar;
    despuesDe = { vence: ultimo.vence, id: ultimo.id };
  }
  return nuevas;
}

/**
 * Un sublote en una transacción corta: un solo insert de sus alertas, que deja afuera las que otra corrida escribió
 * mientras tanto (`una_alerta_por_estado`), la marca de los relojes que ya tienen su alerta de vencido, y la auditoría
 * y el evento solo de las alertas que quedaron. El insert no se separa
 * de la auditoría ni del outbox: si el proceso cae entre medio, una alerta quedaría sin auditar ni publicar y, como la
 * consulta ya la deja afuera, nunca se volvería a emitir.
 */
async function avisarSublote(
  deps: DependenciasDelPlan,
  ahora: Date,
  lote: RelojPorAvisar[],
): Promise<DatosAlertaDeReloj[]> {
  const conservar = conservarDe(deps);
  const porId = new Map<string, DatosAlertaDeReloj>();
  const filas = lote.map((r) => {
    // El estado lo decide el dominio; la consulta ya filtró con la misma regla.
    const estado = alertaDeRelojDe24Horas({ vence: r.vence }, ahora) ?? r.estado;
    const id = nuevoId("arl");
    porId.set(id, {
      sucesoId: r.suceso_id,
      numero: r.numero,
      empresaId: r.empresa_id,
      linea: r.linea,
      ramal: r.ramal,
      km: Number(r.km),
      relojId: r.id,
      tipo: r.tipo as DatosAlertaDeReloj["tipo"],
      estado,
      vence: iso(r.vence),
    });
    return { id, suceso_id: r.suceso_id, reloj_id: r.id, estado, avisado_en: ahora, conservar_hasta: conservar };
  });
  return enTransaccion(deps.db, async (trx) => {
    const insertadas = await trx
      .insertInto("sucesos.alertas_de_reloj_del_suceso")
      .values(filas)
      .onConflict((oc) => oc.constraint("una_alerta_por_estado").doNothing())
      .returning("id")
      .execute();
    // La marca que saca del índice a los relojes con su alerta de vencido, la de recién o la que otra corrida ya dejó
    // (el `on conflict` no la devuelve). Va antes de auditar, como en todo caso de uso que toca los relojes (la
    // edición, los cumplimientos, el descarte): primero las filas del reloj y después la cabeza de la auditoría, en el
    // mismo orden en todas las transacciones, así no se traban entre sí.
    await trx
      .updateTable("sucesos.relojes_del_suceso as r")
      .set({ alertado_vencido_en: ahora })
      .where(
        "r.id",
        "in",
        lote.map((reloj) => reloj.id),
      )
      .where("r.alertado_vencido_en", "is", null)
      .where(({ exists, selectFrom }) =>
        exists(
          selectFrom("sucesos.alertas_de_reloj_del_suceso as a")
            .select(sql.lit(1).as("uno"))
            .whereRef("a.reloj_id", "=", "r.id")
            .where("a.estado", "=", "vencido"),
        ),
      )
      // La misma regla que la edición (`sincronizarRelojes`): si una edición confirmada después de leer el lote llevó
      // el vencimiento al futuro y el reloj todavía no avisó «por vencer», no se marca. Sigue en el índice y recibe esa
      // alerta a la hora 18 (técnico 8.3.1; contrato 7.6.4.1 y 24.3.1).
      .where(({ eb, exists, selectFrom, or }) =>
        or([
          eb("r.vence", "<", ahora),
          exists(
            selectFrom("sucesos.alertas_de_reloj_del_suceso as a2")
              .select(sql.lit(1).as("uno"))
              .whereRef("a2.reloj_id", "=", "r.id")
              .where("a2.estado", "=", "por_vencer"),
          ),
        ]),
      )
      .execute();
    const nuevas: DatosAlertaDeReloj[] = [];
    // En el orden del lote (vence, id), no en el que devuelve el insert.
    const quedaron = new Set(insertadas.map((f) => f.id));
    for (const fila of filas) {
      if (!quedaron.has(fila.id)) continue;
      const alerta = porId.get(fila.id) as DatosAlertaDeReloj;
      await auditar<TablasDeSucesos>(trx, {
        actor: ACTOR_DE_LAS_ALERTAS_DE_RELOJES,
        accion: "avisar",
        recurso: `sucesos.alerta-de-reloj/${fila.id}`,
        despues: alerta,
      });
      await publicar(trx, { ...EVENTOS_DE_SUCESOS.alertaDeReloj, datos: alerta });
      nuevas.push(alerta);
    }
    return nuevas;
  });
}
