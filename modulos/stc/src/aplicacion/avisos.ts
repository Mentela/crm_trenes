// Avisos de vencimiento de la licencia o el contrato de cada sistema conectado (REQ-STC-002): 90 y 30 días antes, con
// el reloj de `@crm/plazos` (dominio/licencia.ts). Lo corre la tarea programada del worker (`src/worker.ts`) una vez
// por día; es idempotente: cada aviso (sistema, instrumento, vencimiento y umbral) se guarda una sola vez y solo
// entonces se audita y se publica `stc.licencia-por-vencer`. Una licencia renovada (otra referencia o vencimiento)
// vuelve a avisar.
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId } from "@crm/nucleo";
import { type DatosLicenciaPorVencer, EVENTOS_DE_STC } from "../contratos.ts";
import type { TablasDeStc } from "../db/esquema.ts";
import { avisosDebidos } from "../dominio/licencia.ts";
import type { Db } from "./comun.ts";
import { consultaDeSistemas, datosDe } from "./sistemas.ts";

/** Quien emite los avisos: el worker, no una persona. */
export const ACTOR_DE_AVISOS = "sistema:stc.avisos-de-licencia";

/** Emite los avisos (de todas las empresas: lo corre el sistema, no un usuario) que correspondan en `ahora` y todavía no se emitieron; devuelve los que emitió. */
export async function avisarVencimientosDeLicencias(db: Db, ahora: Date): Promise<DatosLicenciaPorVencer[]> {
  const filas = await consultaDeSistemas(db).where("s.instrumento_tipo", "is not", null).orderBy("s.id").execute();
  const emitidos: DatosLicenciaPorVencer[] = [];
  for (const fila of filas) {
    const { instrumento, linea } = datosDe(fila);
    if (!instrumento) continue;
    for (const aviso of avisosDebidos(instrumento, ahora)) {
      const datos = await enTransaccion(db, async (trx) => {
        const insertado = await trx
          .insertInto("stc.avisos_de_licencia")
          .values({
            id: nuevoId("avl"),
            empresa_id: fila.empresa_id,
            linea,
            sistema_id: fila.id,
            instrumento_referencia: instrumento.referencia,
            vence_el: aviso.venceEl,
            umbral_dias: aviso.umbralDias,
            // Se conserva lo mismo que el sistema conectado que lo originó (contrato 24.3.3).
            conservar_hasta: fila.conservar_hasta as string,
          })
          .onConflict((c) => c.constraint("un_aviso_por_umbral").doNothing())
          .returning("id")
          .executeTakeFirst();
        if (!insertado) return null;
        const datos: DatosLicenciaPorVencer = {
          avisoId: insertado.id,
          sistemaId: fila.id,
          empresaId: fila.empresa_id,
          linea,
          tipoDeInstrumento: instrumento.tipo,
          referencia: instrumento.referencia,
          venceEl: aviso.venceEl,
          umbralDias: aviso.umbralDias,
          restanteDias: aviso.restanteDias,
        };
        await auditar<TablasDeStc>(trx, {
          actor: ACTOR_DE_AVISOS,
          accion: "crear",
          recurso: `stc.aviso-de-licencia/${insertado.id}`,
          despues: datos,
        });
        await publicar(trx, { ...EVENTOS_DE_STC.licenciaPorVencer, datos });
        return datos;
      });
      if (datos) emitidos.push(datos);
    }
  }
  return emitidos;
}
