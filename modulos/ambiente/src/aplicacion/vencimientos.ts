// Avisos de los documentos ambientales con vencimiento, que corren las tareas programadas de `src/worker.ts`:
// - Vencimiento de licencias y permisos (REQ-AMB-005; contrato 19.3.2 y 11.4) y de los permisos, seguros y planes de
//   gestión ambiental de los legajos de terceros (REQ-AMB-014; contrato 21.4 y 10.3): avisa cuando entran en la
//   anticipación configurada de cada documento y cuando vencen. Un documento renovado (otro posterior sobre el mismo
//   objeto o del mismo tipo en el mismo legajo) no avisa: rige el nuevo.
// - Vencimiento de los convenios y permisos de paso con la comunidad (REQ-AMB-012; contrato 19.6.8): igual, con la
//   anticipación de cada uno.
// - Reloj del SGAS hasta la TdP (REQ-AMB-004; contrato 19.1.2 y 19.6.1; anexo IV 5.5): por cada empresa con SGAS en
//   curso (alguna versión) o configurada como obligada, vence en la TdP y avisa antes si no hay versión presentada;
//   una presentación posterior a la TdP no oculta el incumplimiento: avisa «vencido» igual (T1-95).
// Cada aviso queda una sola vez por documento (o empresa) y estado, auditado y publicado en el outbox para quien
// notifique: las tareas son idempotentes aunque corran muchas veces.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import { type DatosRelojDelSgas, type DatosVencimientoAvisado, EVENTOS_DE_AMBIENTE } from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { vigencia } from "../dominio/documentos.ts";
import { type Concesion, fechaArgentina } from "../dominio/lineaDeBase.ts";
import { estadoDelAviso, relojDeLaTdp } from "../dominio/versiones.ts";
import type { Db } from "./comun.ts";

export type DependenciasDeLosAvisos = {
  db: Db;
  concesion: Concesion;
  reloj?: Reloj;
};

/** Quién escribe los avisos de vencimiento en la auditoría. */
export const ACTOR_DE_VENCIMIENTOS = "sistema:ambiente.vencimiento-de-documentos";
/** Quién escribe los avisos del reloj del SGAS en la auditoría. */
export const ACTOR_DEL_RELOJ_DEL_SGAS = "sistema:ambiente.reloj-del-sgas";

type Candidato = {
  clase: "licencia" | "documento_legajo" | "registro_social";
  id: string;
  empresa_id: string;
  linea: string | null;
  ramal: string | null;
  vence_el: string;
  aviso_dias_antes: number;
};

/**
 * Documentos que ya entraron en su anticipación (o vencieron), sin aviso de vencido todavía y sin un reemplazo que
 * venza después. El filtro grueso va en SQL; la vigencia exacta la decide `vigencia` del dominio.
 */
async function candidatos(db: Db, hoy: string): Promise<Candidato[]> {
  const { rows } = await sql<Candidato>`
    select 'licencia' as clase, l.id, l.empresa_id, l.linea, l.ramal, l.vence_el::text as vence_el, l.aviso_dias_antes
      from ambiente.licencias l
     where l.vence_el - l.aviso_dias_antes <= ${hoy}::date
       and not exists (
         select 1 from ambiente.avisos_vencimiento a where a.documento_id = l.id and a.estado = 'vencido')
       and not exists (
         select 1 from ambiente.licencias r
          where r.empresa_id = l.empresa_id and r.linea = l.linea and r.ramal is not distinct from l.ramal
            and r.alcance = l.alcance and r.objeto_clave = l.objeto_clave and r.vence_el > l.vence_el)
    union all
    select 'documento_legajo', d.id, d.empresa_id, g.linea, g.ramal, d.vence_el::text, d.aviso_dias_antes
      from ambiente.documentos_legajo d
      join ambiente.legajos_ambientales g on g.id = d.legajo_id
     where d.vence_el - d.aviso_dias_antes <= ${hoy}::date
       and not exists (
         select 1 from ambiente.avisos_vencimiento a where a.documento_id = d.id and a.estado = 'vencido')
       and not exists (
         select 1 from ambiente.documentos_legajo r
          where r.legajo_id = d.legajo_id and r.tipo = d.tipo and r.vence_el > d.vence_el)
    union all
    select 'registro_social', g.id, g.empresa_id, g.linea, g.ramal, g.vence_el::text, g.aviso_dias_antes
      from ambiente.registros_sociales g
     where g.vence_el is not null
       and g.vence_el - g.aviso_dias_antes <= ${hoy}::date
       and not exists (
         select 1 from ambiente.avisos_vencimiento a where a.documento_id = g.id and a.estado = 'vencido')
     order by 2`.execute(db);
  return rows;
}

/** Deja los avisos de vencimiento que falten (REQ-AMB-005, REQ-AMB-012 y REQ-AMB-014). Devuelve los avisos nuevos. */
export async function avisarVencimientos(deps: DependenciasDeLosAvisos): Promise<DatosVencimientoAvisado[]> {
  const hoy = fechaArgentina((deps.reloj ?? relojDelSistema).ahora());
  const nuevos: DatosVencimientoAvisado[] = [];
  for (const c of await candidatos(deps.db, hoy)) {
    const estado = vigencia({ venceEl: c.vence_el, avisoDiasAntes: c.aviso_dias_antes }, hoy);
    if (estado === "vigente") continue;
    const aviso: DatosVencimientoAvisado = {
      clase: c.clase,
      documentoId: c.id,
      empresaId: c.empresa_id,
      linea: c.linea,
      ramal: c.ramal,
      estado,
      venceEl: c.vence_el,
    };
    const avisado = await enTransaccion(deps.db, async (trx) => {
      const id = nuevoId("avd");
      const insertado = await trx
        .insertInto("ambiente.avisos_vencimiento")
        .values({
          id,
          empresa_id: aviso.empresaId,
          linea: aviso.linea,
          ramal: aviso.ramal,
          clase: aviso.clase,
          documento_id: aviso.documentoId,
          estado: aviso.estado,
          vence_el: aviso.venceEl,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        })
        .onConflict((oc) => oc.constraint("un_aviso_por_documento_y_estado").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!insertado) return false;
      await auditar<TablasDeAmbiente>(trx, {
        actor: ACTOR_DE_VENCIMIENTOS,
        accion: "avisar",
        recurso: `ambiente.aviso-vencimiento/${id}`,
        despues: aviso,
      });
      await publicar(trx, { ...EVENTOS_DE_AMBIENTE.vencimientoAvisado, datos: aviso });
      return true;
    });
    if (avisado) nuevos.push(aviso);
  }
  return nuevos;
}

export type DependenciasDelRelojDelSgas = DependenciasDeLosAvisos & {
  /** Días antes de la TdP en que empieza a avisar (por omisión, `AVISO_POR_DEFECTO_DIAS`). */
  avisoDiasAntes?: number;
  /** Empresas obligadas a presentar el SGAS aunque todavía no hayan cargado ninguna versión (el concesionario). */
  empresasConSgas?: readonly string[];
};

/** Evalúa el reloj del SGAS de cada empresa y deja los avisos que falten (REQ-AMB-004). Devuelve los nuevos. */
export async function avisarRelojesDelSgas(deps: DependenciasDelRelojDelSgas): Promise<DatosRelojDelSgas[]> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const { rows } = await sql<{ empresa_id: string; presentada_en: Date | null }>`
    with empresas as (
      select empresa_id from ambiente.versiones_sgas
      union select unnest(${[...(deps.empresasConSgas ?? [])]}::text[])
    )
    select e.empresa_id,
           (select min(s.presentada_en) from ambiente.versiones_sgas s where s.empresa_id = e.empresa_id)
             as presentada_en
      from empresas e
     order by e.empresa_id`.execute(deps.db);
  const nuevos: DatosRelojDelSgas[] = [];
  for (const empresa of rows) {
    const reloj = relojDeLaTdp(
      {
        tomaDePosesion: deps.concesion.tomaDePosesion,
        ...(deps.avisoDiasAntes === undefined ? {} : { avisoDiasAntes: deps.avisoDiasAntes }),
        presentadaEn: empresa.presentada_en ? new Date(empresa.presentada_en) : null,
      },
      ahora,
    );
    const estado = estadoDelAviso(reloj);
    if (estado === null) continue;
    const aviso: DatosRelojDelSgas = {
      empresaId: empresa.empresa_id,
      estado,
      vence: reloj.vence.toISOString(),
    };
    const avisado = await enTransaccion(deps.db, async (trx) => {
      const id = nuevoId("ars");
      const insertado = await trx
        .insertInto("ambiente.avisos_reloj_sgas")
        .values({
          id,
          empresa_id: aviso.empresaId,
          estado: aviso.estado,
          vence: aviso.vence,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        })
        .onConflict((oc) => oc.constraint("un_aviso_del_sgas_por_estado").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!insertado) return false;
      await auditar<TablasDeAmbiente>(trx, {
        actor: ACTOR_DEL_RELOJ_DEL_SGAS,
        accion: "avisar",
        recurso: `ambiente.aviso-reloj-sgas/${id}`,
        despues: aviso,
      });
      await publicar(trx, { ...EVENTOS_DE_AMBIENTE.relojDelSgasAvisado, datos: aviso });
      return true;
    });
    if (avisado) nuevos.push(aviso);
  }
  return nuevos;
}
