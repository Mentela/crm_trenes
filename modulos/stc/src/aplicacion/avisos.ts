// Avisos de vencimiento de la licencia o el contrato de cada línea (REQ-STC-002): 90 y 30 días antes, con el reloj de
// `@crm/plazos` (dominio/licencia.ts). Lo corre la tarea programada del worker (`src/worker.ts`) una vez por día. Se
// avisa el instrumento vigente a la fecha de la configuración que rige, aunque ya esté cargada la renovación; si la
// renovación (o un sistema nuevo con su instrumento) ya rige desde el vencimiento, no se avisa. Es idempotente: cada
// aviso (línea, instrumento, vencimiento y umbral) se guarda una sola vez y solo entonces se audita y se publica
// `stc.licencia-por-vencer`. Una renovación (otra referencia o vencimiento) vuelve a avisar cuando le toca.
// Lo ya vencido lo avisa `avisosDeLinea.ts`.
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId } from "@crm/nucleo";
import { type DatosLicenciaPorVencer, EVENTOS_DE_STC } from "../contratos.ts";
import type { TablasDeStc } from "../db/esquema.ts";
import { avisosDeLaLinea } from "../dominio/licencia.ts";
import type { Db } from "./comun.ts";
import { type AlFallarUnaLinea, reunirFallas } from "./fallasDeAvisos.ts";
import { configuracionesConRenovaciones, porLinea } from "./sistemas.ts";

/** Quien emite los avisos: el worker, no una persona. */
export const ACTOR_DE_AVISOS = "sistema:stc.avisos-de-licencia";

/**
 * Emite los avisos (de todas las empresas: lo corre el sistema, no un usuario) que correspondan en `ahora` y todavía no se
 * emitieron; devuelve los que emitió. Una línea que falla no corta las demás: va a `alFallar` o, sin él, se lanza al final.
 */
export async function avisarVencimientosDeLicencias(
  db: Db,
  ahora: Date,
  alFallar?: AlFallarUnaLinea,
): Promise<DatosLicenciaPorVencer[]> {
  const fallas = reunirFallas(alFallar);
  const emitidos: DatosLicenciaPorVencer[] = [];
  for (const { empresa, linea, configuraciones } of porLinea(await configuracionesConRenovaciones(db))) {
    await fallas.en({ aviso: "licencia-por-vencer", empresaId: empresa, linea }, async () => {
      const debidos = avisosDeLaLinea(configuraciones, linea, ahora);
      if (!debidos) return;
      const { sistema, instrumento } = debidos;
      for (const aviso of debidos.avisos) {
        const datos = await enTransaccion(db, async (trx) => {
          // La misma licencia puede seguir en una configuración nueva de la línea (otro nombre, otra fecha desde la que
          // rige): el aviso es por línea e instrumento, no por configuración.
          const yaAvisado = await trx
            .selectFrom("stc.avisos_de_licencia")
            .select("id")
            .where("empresa_id", "=", sistema.empresaId)
            .where("linea", "=", linea)
            .where("instrumento_referencia", "=", instrumento.referencia)
            .where("vence_el", "=", aviso.venceEl)
            .where("umbral_dias", "=", aviso.umbralDias)
            .executeTakeFirst();
          if (yaAvisado) return null;
          const insertado = await trx
            .insertInto("stc.avisos_de_licencia")
            .values({
              id: nuevoId("avl"),
              empresa_id: sistema.empresaId,
              linea,
              sistema_id: sistema.id,
              instrumento_referencia: instrumento.referencia,
              vence_el: aviso.venceEl,
              umbral_dias: aviso.umbralDias,
              // Se conserva lo mismo que el sistema conectado que lo originó (contrato 24.3.3).
              conservar_hasta: sistema.conservarHasta,
            })
            .onConflict((c) => c.constraint("un_aviso_por_umbral").doNothing())
            .returning("id")
            .executeTakeFirst();
          if (!insertado) return null;
          const datos: DatosLicenciaPorVencer = {
            avisoId: insertado.id,
            sistemaId: sistema.id,
            empresaId: sistema.empresaId,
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
    });
  }
  fallas.terminar();
  return emitidos;
}
