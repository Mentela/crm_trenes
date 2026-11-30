// Reloj de la línea de base hasta la TdP (REQ-AMB-003; contrato 19.4.1 y anexo IV 5.5: 5.000 UP por infracción y
// 1.000 UP por día sin subsanar). La línea de base se presenta en la etapa de transición: el reloj de cada empresa y
// línea con línea de base en curso vence en la TdP configurada y avisa antes si no hay versión presentada; una
// presentación posterior a la TdP no oculta el incumplimiento: avisa «vencido» igual (T1-95). Lo corre la
// tarea programada de `src/worker.ts`; cada aviso queda una sola vez por estado (la tarea es idempotente), auditado y
// publicado en el outbox para quien notifique.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import { type DatosRelojDeLaLineaDeBase, EVENTOS_DE_AMBIENTE } from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import type { Concesion } from "../dominio/lineaDeBase.ts";
import { estadoDelAviso, relojDeLaTdp } from "../dominio/versiones.ts";
import type { Db } from "./comun.ts";

export type DependenciasDelReloj = {
  db: Db;
  concesion: Concesion;
  reloj?: Reloj;
  /** Días antes de la TdP en que empieza a avisar (por omisión, `AVISO_POR_DEFECTO_DIAS`). */
  avisoDiasAntes?: number;
};

/** Quién escribe los avisos en la auditoría. */
export const ACTOR_DEL_RELOJ = "sistema:ambiente.reloj-de-la-tdp";

/**
 * Empresas y líneas con línea de base en curso (algún punto, pasivo o versión) y la primera presentación de cada una.
 * Una versión sobre la que la AC ya se expidió cuenta como presentada a más tardar al final del día del acto: la AC no
 * se expide sobre lo que no recibió (la presentación con constancia la registra T1-78).
 */
async function lineasDeBaseEnCurso(db: Db) {
  const { rows } = await sql<{ empresa_id: string; linea: string; presentada_en: Date | null }>`
    with lineas as (
      select empresa_id, linea from ambiente.puntos_linea_base
      union select empresa_id, linea from ambiente.pasivos_linea_base
      union select empresa_id, linea from ambiente.versiones_linea_base
    )
    select l.empresa_id, l.linea, (
      select min(coalesce(
        v.presentada_en,
        ((a.fecha + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires') - interval '1 millisecond'
      ))
      from ambiente.versiones_linea_base v
      left join ambiente.actos_ac_linea_base a on a.version_id = v.id
      where v.empresa_id = l.empresa_id and v.linea = l.linea
    ) as presentada_en
    from lineas l
    order by l.empresa_id, l.linea`.execute(db);
  return rows;
}

export type AvisoDelReloj = DatosRelojDeLaLineaDeBase;

/** Evalúa el reloj de cada línea de base en curso y deja los avisos que falten. Devuelve los avisos nuevos. */
export async function avisarRelojesDeLaTdp(deps: DependenciasDelReloj): Promise<AvisoDelReloj[]> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const nuevos: AvisoDelReloj[] = [];
  for (const linea of await lineasDeBaseEnCurso(deps.db)) {
    const reloj = relojDeLaTdp(
      {
        tomaDePosesion: deps.concesion.tomaDePosesion,
        ...(deps.avisoDiasAntes === undefined ? {} : { avisoDiasAntes: deps.avisoDiasAntes }),
        presentadaEn: linea.presentada_en ? new Date(linea.presentada_en) : null,
      },
      ahora,
    );
    const estado = estadoDelAviso(reloj);
    if (estado === null) continue;
    const aviso: AvisoDelReloj = {
      empresaId: linea.empresa_id,
      linea: linea.linea,
      estado,
      vence: reloj.vence.toISOString(),
    };
    const avisado = await enTransaccion(deps.db, async (trx) => {
      const id = nuevoId("arl");
      const insertado = await trx
        .insertInto("ambiente.avisos_reloj_linea_base")
        .values({
          id,
          empresa_id: aviso.empresaId,
          linea: aviso.linea,
          estado: aviso.estado,
          vence: aviso.vence,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        })
        .onConflict((oc) => oc.constraint("un_aviso_por_estado").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!insertado) return false;
      await auditar<TablasDeAmbiente>(trx, {
        actor: ACTOR_DEL_RELOJ,
        accion: "avisar",
        recurso: `ambiente.aviso-reloj-linea-base/${id}`,
        despues: aviso,
      });
      await publicar(trx, { ...EVENTOS_DE_AMBIENTE.relojDeLaLineaDeBaseAvisado, datos: aviso });
      return true;
    });
    if (avisado) nuevos.push(aviso);
  }
  return nuevos;
}
