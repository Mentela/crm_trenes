// Alertas de los relojes del plan de respuesta, que corre la tarea programada de `src/worker.ts`: la revisión anual
// del PRE por vencer o vencida (REQ-SUC-020; contrato 7.6.2.3), 12 meses sin simulacro (REQ-SUC-021; contrato
// 7.6.2.4) y, cerrado el año calendario, el personal operativo y jerárquico sin capacitación (REQ-SUC-022; técnico
// 8.1.7 inc. 3). Cada aviso queda una sola vez por empresa, línea, tipo, estado y referencia (la tarea es idempotente),
// auditado y publicado en el outbox para quien notifique. El aviso no lleva legajos: la lista la da la consulta.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import { type DatosAlertaDelPre, EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { MESES_ENTRE_REVISIONES, MESES_ENTRE_SIMULACROS, relojAnual } from "../dominio/planDeRespuesta.ts";
import { personalSinCapacitacion } from "./capacitaciones.ts";
import { ahoraDe, type Concesion, conservarDe, type Db, type DependenciasDelPlan, hoyDe } from "./comun.ts";
import { ultimosRegistros } from "./versiones.ts";

/** Quién escribe los avisos en la auditoría. */
export const ACTOR_DE_LAS_ALERTAS = "sistema:sucesos.relojes-del-plan";

/**
 * Empresas y líneas con relojes que mirar: las obligadas por la concesión (aunque no hayan cargado nada: ese es el
 * incumplimiento total, contrato 7.6.2.3 y 7.6.2.4) y las que tienen algún registro del plan de respuesta.
 */
async function lineasConPlan(db: Db, obligadas: Concesion["obligadasAlPlan"] = []) {
  const { rows } = await sql<{ empresa_id: string; linea: string }>`
    select empresa_id, linea from sucesos.versiones_del_pre
    union select empresa_id, linea from sucesos.cambios_significativos_del_pre
    union select empresa_id, linea from sucesos.simulacros_del_pre
    union select empresa_id, linea from sucesos.personal_del_pre
    union select empresa_id, linea from sucesos.capacitaciones_del_pre
    order by 1, 2`.execute(db);
  const clave = (empresa: string, linea: string) => JSON.stringify([empresa, linea]);
  const todas = new Map(rows.map((r) => [clave(r.empresa_id, r.linea), r]));
  for (const { empresa, linea } of obligadas) todas.set(clave(empresa, linea), { empresa_id: empresa, linea });
  return [...todas.values()].sort((a, b) =>
    a.empresa_id === b.empresa_id ? a.linea.localeCompare(b.linea) : a.empresa_id.localeCompare(b.empresa_id),
  );
}

/** Deja el aviso si todavía no está; devuelve si es nuevo. */
async function avisar(deps: DependenciasDelPlan, aviso: DatosAlertaDelPre, referencia: string): Promise<boolean> {
  return enTransaccion(deps.db, async (trx) => {
    const id = nuevoId("apr");
    const insertado = await trx
      .insertInto("sucesos.avisos_del_pre")
      .values({
        id,
        empresa_id: aviso.empresaId,
        linea: aviso.linea,
        tipo: aviso.tipo,
        estado: aviso.estado,
        referencia,
        detalle: JSON.stringify(aviso),
        conservar_hasta: conservarDe(deps),
      })
      .onConflict((oc) => oc.constraint("un_aviso_por_estado").doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!insertado) return false;
    await auditar<TablasDeSucesos>(trx, {
      actor: ACTOR_DE_LAS_ALERTAS,
      accion: "avisar",
      recurso: `sucesos.aviso-del-pre/${id}`,
      despues: aviso,
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.alertaDelPre, datos: aviso });
    return true;
  });
}

/** Evalúa los relojes del plan de cada empresa y línea y deja los avisos que falten. Devuelve los avisos nuevos. */
export async function avisarRelojesDelPlan(deps: DependenciasDelPlan): Promise<DatosAlertaDelPre[]> {
  const ahora = ahoraDe(deps);
  const hoy = hoyDe(deps);
  // El año calendario que ya cerró, si es de la concesión (antes de la TdP no había obligación).
  const anioCerrado = Number(hoy.slice(0, 4)) - 1;
  const desdeLaTdp = Number(fechaCivilAR(deps.concesion.tomaDePosesion).slice(0, 4));
  const opciones = {
    tomaDePosesion: deps.concesion.tomaDePosesion,
    ...(deps.avisoDiasAntes === undefined ? {} : { avisoDiasAntes: deps.avisoDiasAntes }),
  };
  const nuevos: DatosAlertaDelPre[] = [];
  for (const { empresa_id: empresa, linea } of await lineasConPlan(deps.db, deps.concesion.obligadasAlPlan)) {
    const { revision, simulacro } = await ultimosRegistros(deps.db, empresa, linea);
    const relojes = [
      { tipo: "revision" as const, ultima: revision?.revisada_el ?? null, meses: MESES_ENTRE_REVISIONES },
      { tipo: "simulacro" as const, ultima: simulacro?.fecha ?? null, meses: MESES_ENTRE_SIMULACROS },
    ];
    for (const { tipo, ultima, meses } of relojes) {
      const reloj = relojAnual({ ...opciones, ultima, meses }, ahora);
      if (reloj.estado !== "por_vencer" && reloj.estado !== "vencido") continue;
      const aviso: DatosAlertaDelPre = {
        empresaId: empresa,
        linea,
        tipo,
        estado: reloj.estado,
        vence: reloj.vence.toISOString(),
        anio: null,
        sinCapacitacion: null,
      };
      if (await avisar(deps, aviso, aviso.vence as string)) nuevos.push(aviso);
    }
    if (anioCerrado >= desdeLaTdp) {
      const faltan = await personalSinCapacitacion(deps.db, { anio: anioCerrado, empresa, linea });
      if (faltan.length > 0) {
        const aviso: DatosAlertaDelPre = {
          empresaId: empresa,
          linea,
          tipo: "capacitacion",
          estado: "sin_capacitacion",
          vence: null,
          anio: anioCerrado,
          sinCapacitacion: faltan.length,
        };
        if (await avisar(deps, aviso, String(anioCerrado))) nuevos.push(aviso);
      }
    }
  }
  return nuevos;
}
