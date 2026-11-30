// Reloj del informe conjunto de existencia y estado de los bienes (REQ-BIE-003; contrato 5.2.1 inc. 1 y PBCG 3.2.2.2:
// dentro de la transición, hasta 120 días desde la firma del contrato). Lo corre la tarea programada de `src/worker.ts`:
// desde 30 días antes del vencimiento, cada empresa y línea con bienes transferidos recibe un aviso «por vencer» y, al
// vencer, uno «vencido», cada uno una sola vez (la tarea es idempotente), auditado y publicado en el outbox para quien
// notifique. El cierre del informe (T1-76, `informesConjuntos.ts`) cumple el reloj: una línea cerrada no avisa más.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import { type DatosAvisoDelInformeConjunto, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { estadoDelInformeConjunto } from "../dominio/relevamiento.ts";
import type { Db } from "./comun.ts";

export type DependenciasDelInformeConjunto = {
  db: Db;
  /** AAAA-MM-DD de la firma del contrato de concesión, de la configuración de la app. */
  firmaDelContrato: string;
  reloj?: Reloj;
};

/** Quién escribe los avisos en la auditoría. */
export const ACTOR_DEL_INFORME_CONJUNTO = "sistema:bienes.reloj-del-informe-conjunto";

/** Empresas y líneas con bienes transferidos vigentes, con cuántos siguen sin relevar. */
async function lineasConBienesTransferidos(db: Db) {
  const { rows } = await sql<{ empresa_id: string; linea: string; sin_relevar: number }>`
    select v.empresa_id, v.linea,
           count(*) filter (where coalesce(r.existencia, 'no_relevada') = 'no_relevada')::int as sin_relevar
      from bienes.versiones_bien v
      left join bienes.relevamientos r on r.bien_id = v.bien_id and r.empresa_id = v.empresa_id
     where v.vigente_hasta is null and v.clase = 'transferido'
       -- El cierre del informe de la línea cumple el reloj (T1-76): ya no se avisa.
       and not exists (
         select 1 from bienes.informes_conjuntos i where i.empresa_id = v.empresa_id and i.linea = v.linea
       )
     group by v.empresa_id, v.linea
     order by v.empresa_id, v.linea`.execute(db);
  return rows;
}

/** Evalúa el reloj y deja los avisos que falten. Devuelve los avisos nuevos. */
export async function avisarInformeConjunto(
  deps: DependenciasDelInformeConjunto,
): Promise<DatosAvisoDelInformeConjunto[]> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const reloj = estadoDelInformeConjunto(deps.firmaDelContrato, ahora);
  if (reloj.estado !== "por_vencer" && reloj.estado !== "vencido") return [];
  const nuevos: DatosAvisoDelInformeConjunto[] = [];
  for (const linea of await lineasConBienesTransferidos(deps.db)) {
    const aviso: DatosAvisoDelInformeConjunto = {
      empresaId: linea.empresa_id,
      linea: linea.linea,
      estado: reloj.estado,
      vence: reloj.vence.toISOString(),
      sinRelevar: linea.sin_relevar,
    };
    const avisado = await enTransaccion(deps.db, async (trx) => {
      const id = nuevoId("aic");
      const insertado = await trx
        .insertInto("bienes.avisos_informe_conjunto")
        .values({
          id,
          empresa_id: aviso.empresaId,
          linea: aviso.linea,
          estado: aviso.estado,
          vence: aviso.vence,
          sin_relevar: aviso.sinRelevar,
          registrado_en: ahora,
        })
        .onConflict((oc) => oc.constraint("un_aviso_por_estado").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!insertado) return false;
      await auditar<TablasDeBienes>(trx, {
        actor: ACTOR_DEL_INFORME_CONJUNTO,
        accion: "avisar",
        recurso: `bienes.aviso-informe-conjunto/${id}`,
        despues: aviso,
      });
      await publicar(trx, { ...EVENTOS_DE_BIENES.informeConjuntoAvisado, datos: aviso });
      return true;
    });
    if (avisado) nuevos.push(aviso);
  }
  return nuevos;
}
