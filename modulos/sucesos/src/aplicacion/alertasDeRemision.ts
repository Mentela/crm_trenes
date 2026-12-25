// Alertas de lo que falta remitir a la CNRT, que corren las tareas programadas de `src/worker.ts` (T1-36): el día sin
// parte diario enviado (REQ-SUC-018; SO-PE-001 V.1.5 y V.1.12) y el reloj de remisión del registro semestral
// (REQ-SUC-014; técnico 8.4.1; contrato 7.6.5.1; anexo IV 5.5). Los envíos los registra T1-72 en `envios_a_la_cnrt`; uno
// anulado (T1-452) no cuenta, y el período que se queda sin envío se alerta de nuevo, una vez por esa anulación.
// Cada alerta queda una sola vez por empresa, línea, documento, período y estado (las tareas son idempotentes),
// auditada y publicada en el outbox para quien notifique.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId } from "@crm/nucleo";
import { finDelDiaAR, sumarDias } from "@crm/plazos";
import { type DatosAlertaDeRemision, EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import {
  type DocumentoRemitido,
  diasSinParte,
  relojDeRemision,
  semestreDe,
  semestreDeLaConcesion,
} from "../dominio/parteYRegistro.ts";
import { ahoraDe, type Concesion, conservarDe, type Db, type DependenciasDelPlan, hoyDe, iso } from "./comun.ts";
import { opcionesDeRemision } from "./parteYRegistro.ts";

/** Quién escribe las alertas en la auditoría. */
export const ACTOR_DE_LAS_ALERTAS_DE_REMISION = "sistema:sucesos.remisiones-a-la-cnrt";

/**
 * Días hacia atrás que mira la alerta del parte en cada corrida: una corrida perdida se recupera en la siguiente sin
 * repasar toda la concesión.
 */
export const VENTANA_DEL_PARTE_DIAS = 7;

/**
 * Empresas y líneas que remiten: las obligadas por la concesión (`concesion.obligadasAlPlan`, la concesionaria en cada
 * línea; contrato 7.6.5.1 y SO-001 IV.3.2.1: el parte y el registro son del concesionario, y un día sin novedades
 * también tiene parte) y las que ya remitieron algo, aunque ese envío se haya anulado. Un operador o un subcontratista que
 * carga sucesos no remite.
 */
async function lineasQueRemiten(db: Db, obligadas: Concesion["obligadasAlPlan"] = []) {
  const rows = await db.selectFrom("sucesos.envios_a_la_cnrt").select(["empresa_id", "linea"]).distinct().execute();
  const clave = (empresa: string, linea: string) => JSON.stringify([empresa, linea]);
  const todas = new Map(rows.map((r) => [clave(r.empresa_id, r.linea), r]));
  for (const { empresa, linea } of obligadas) todas.set(clave(empresa, linea), { empresa_id: empresa, linea });
  return [...todas.values()].sort((a, b) =>
    a.empresa_id === b.empresa_id ? a.linea.localeCompare(b.linea) : a.empresa_id.localeCompare(b.empresa_id),
  );
}

/**
 * Los períodos de un documento con algún envío registrado: la hora declarada del primero que vale, o null si se anularon
 * todos, y la última anulación.
 */
const periodosConEnvio = (db: Db, tipo: DocumentoRemitido) =>
  db
    .selectFrom("sucesos.envios_a_la_cnrt as e")
    .leftJoin("sucesos.anulaciones_de_envio_a_la_cnrt as a", "a.envio_id", "e.id")
    .select([
      "e.empresa_id",
      "e.linea",
      "e.periodo",
      sql<Date | null>`min(e.enviado_en) filter (where a.id is null)`.as("enviado_en"),
      sql<string | null>`(array_agg(a.id order by a.anulado_en desc, a.id desc) filter (where a.id is not null))[1]`.as(
        "anulacion_id",
      ),
    ])
    .where("e.tipo", "=", tipo)
    .groupBy(["e.empresa_id", "e.linea", "e.periodo"]);

/** Deja la alerta si todavía no está; devuelve si es nueva. */
async function alertar(deps: DependenciasDelPlan, alerta: DatosAlertaDeRemision): Promise<boolean> {
  return enTransaccion(deps.db, async (trx) => {
    const id = nuevoId("alr");
    const insertada = await trx
      .insertInto("sucesos.alertas_de_remision")
      .values({
        id,
        empresa_id: alerta.empresaId,
        linea: alerta.linea,
        tipo: alerta.documento,
        periodo: alerta.periodo,
        estado: alerta.estado,
        anulacion_id: alerta.anulacionId ?? null,
        vence: alerta.vence,
        avisado_en: alerta.avisadaEn,
        conservar_hasta: conservarDe(deps),
      })
      .onConflict((oc) => oc.constraint("una_alerta_de_remision").doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!insertada) return false;
    await auditar<TablasDeSucesos>(trx, {
      actor: ACTOR_DE_LAS_ALERTAS_DE_REMISION,
      accion: "avisar",
      recurso: `sucesos.alerta-de-remision/${id}`,
      despues: alerta,
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.alertaDeRemision, datos: alerta });
    return true;
  });
}

/**
 * Alerta cada día cuyo parte diario venció sin enviarse (REQ-SUC-018): el parte del día D vence al terminar D+1
 * (`diasSinParte`). Mira los últimos `VENTANA_DEL_PARTE_DIAS` días de cada empresa y línea y, sin límite de antigüedad, los
 * que se quedaron sin envío porque se anuló. Devuelve las nuevas.
 */
export async function avisarPartesSinEnviar(deps: DependenciasDelPlan): Promise<DatosAlertaDeRemision[]> {
  const ahora = ahoraDe(deps);
  const hoy = hoyDe(deps);
  const desde = sumarDias(hoy, -(VENTANA_DEL_PARTE_DIAS + 1));
  const nuevas: DatosAlertaDeRemision[] = [];
  for (const { empresa_id: empresa, linea } of await lineasQueRemiten(deps.db, deps.concesion.obligadasAlPlan)) {
    const conEnvio = await periodosConEnvio(deps.db, "parte_diario")
      .where("e.empresa_id", "=", empresa)
      .where("e.linea", "=", linea)
      .having(sql<boolean>`e.periodo >= ${desde} or bool_and(a.id is not null)`)
      .execute();
    const anulacionDe = new Map(conEnvio.map((e) => [e.periodo, e.anulacion_id]));
    const anteriores = conEnvio.filter((e) => e.periodo < desde).map((e) => e.periodo);
    const recientes = diasSinParte({
      tomaDePosesion: deps.concesion.tomaDePosesion,
      hoy,
      enviados: new Set(conEnvio.filter((e) => e.enviado_en !== null).map((e) => e.periodo)),
      ventanaDias: VENTANA_DEL_PARTE_DIAS,
    });
    const dias = [...anteriores.sort().map((dia) => ({ dia, vence: finDelDiaAR(sumarDias(dia, 1)) })), ...recientes];
    for (const { dia, vence } of dias) {
      const anulacionId = anulacionDe.get(dia);
      const alerta: DatosAlertaDeRemision = {
        empresaId: empresa,
        linea,
        documento: "parte_diario",
        periodo: dia,
        estado: "sin_enviar",
        vence: iso(vence),
        avisadaEn: iso(ahora),
        ...(anulacionId ? { anulacionId } : {}),
      };
      if (await alertar(deps, alerta)) nuevas.push(alerta);
    }
  }
  return nuevas;
}

/**
 * El reloj de remisión del registro semestral (REQ-SUC-014): para cada semestre cerrado sin remitir, avisa por vencer
 * desde la anticipación configurada y vencido después de la fecha de remisión. Devuelve las nuevas.
 */
export async function avisarRemisionDelRegistro(deps: DependenciasDelPlan): Promise<DatosAlertaDeRemision[]> {
  const ahora = ahoraDe(deps);
  const actual = semestreDe(deps.concesion.tomaDePosesion, hoyDe(deps));
  if (actual === null || actual === 1) return [];
  const opciones = opcionesDeRemision(deps.concesion);
  const conEnvio = await periodosConEnvio(deps.db, "registro_semestral").execute();
  const porPeriodo = new Map(conEnvio.map((e) => [JSON.stringify([e.empresa_id, e.linea, e.periodo]), e]));
  const nuevas: DatosAlertaDeRemision[] = [];
  for (const { empresa_id: empresa, linea } of await lineasQueRemiten(deps.db, deps.concesion.obligadasAlPlan)) {
    for (let numero = 1; numero < actual; numero++) {
      const semestre = semestreDeLaConcesion(deps.concesion.tomaDePosesion, numero);
      const { enviado_en: enviado = null, anulacion_id: anulacionId = null } =
        porPeriodo.get(JSON.stringify([empresa, linea, String(numero)])) ?? {};
      const reloj = relojDeRemision(semestre, opciones, enviado && new Date(enviado), ahora);
      if (reloj.estado !== "por_vencer" && reloj.estado !== "vencido") continue;
      const alerta: DatosAlertaDeRemision = {
        empresaId: empresa,
        linea,
        documento: "registro_semestral",
        periodo: String(numero),
        estado: reloj.estado,
        vence: iso(reloj.vence),
        avisadaEn: iso(ahora),
        ...(anulacionId ? { anulacionId } : {}),
      };
      if (await alertar(deps, alerta)) nuevas.push(alerta);
    }
  }
  return nuevas;
}
