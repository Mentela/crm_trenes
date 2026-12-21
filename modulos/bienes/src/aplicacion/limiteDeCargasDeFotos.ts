// Límite de frecuencia de las cargas de fotos de las observaciones por usuario (T1-273; REQ-BIE-005; ADR 0002: el
// almacén es COMPLIANCE y lo subido no se borra). Lo llaman `registrarObservacion` y `agregarFotos` (también en el
// reintento de T1-204) dentro de la transacción que registra las intenciones de carga, después de autorizar: así un
// pedido sin permiso no toma el candado, no cuenta y no audita un rechazo.
//
// Sigue el patrón del límite de las evidencias de sucesos (T1-129, `modulos/sucesos/src/aplicacion/evidencias.ts`), que
// vive en ese módulo y no en `plataforma`: un módulo no importa otro (solo sus contratos), así que acá se repite la forma
// (candado de transacción por usuario, conteo en la base, 429). El rechazo se audita en la misma transacción que cuenta,
// a lo sumo una vez por usuario y por ventana, como `verificarParaTerceros` (T1-212).
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  admitirCargaDeFotos,
  DemasiadasCargasDeFotos,
  LIMITE_DE_CARGAS_DE_FOTOS,
} from "../dominio/limiteDeCargasDeFotos.ts";
import { actorDe, type DependenciasDeBienes } from "./bienes.ts";
import type { Trx } from "./comun.ts";

/** Sobre qué se pidió cargar las fotos: la observación (al sumar) o el bien (en el alta). */
export type DestinoDeLasFotos = { observacionId: string } | { bienId: string };

const recursoDe = (destino: DestinoDeLasFotos) =>
  "observacionId" in destino ? `bienes.observacion/${destino.observacionId}` : `bienes.bien/${destino.bienId}`;

/**
 * Cuenta las fotos que el usuario registró en la ventana (las intenciones de carga, en cualquier estado) más las
 * `pedidas`, detrás de un candado de transacción por usuario: dos pedidos simultáneos del mismo usuario no cuentan sin
 * verse, porque el que llega segundo espera a que el primero confirme sus intenciones. Si pasa el tope, audita el
 * rechazo (si no hay otro auditado en la ventana) y devuelve el 429 **sin lanzarlo**: el llamador no registra nada,
 * deja confirmar la transacción (para que la auditoría quede) y lo lanza después. Si no, `null`.
 */
export async function rechazoPorElLimiteDeCargas(
  trx: Trx,
  deps: DependenciasDeBienes,
  usuario: Usuario,
  pedidas: number,
  ahora: Date,
  destino: DestinoDeLasFotos,
): Promise<DemasiadasCargasDeFotos | null> {
  if (pedidas <= 0) return null;
  const limite = deps.limiteDeCargasDeFotos ?? LIMITE_DE_CARGAS_DE_FOTOS;
  const actor = actorDe(usuario);
  await sql`select pg_advisory_xact_lock(hashtextextended(${`bienes.cargas-de-fotos/${actor}`}, 0))`.execute(trx);
  const desde = new Date(ahora.getTime() - limite.ventanaMs);
  const registradas = await trx
    .selectFrom("bienes.fotos_de_observacion")
    .select("registrada_en")
    .where("registrada_por", "=", actor)
    .where("registrada_en", ">", desde)
    .execute();
  const admision = admitirCargaDeFotos(
    registradas.map((f) => new Date(f.registrada_en)),
    pedidas,
    ahora,
    limite,
  );
  if (admision.admitida) return null;

  const yaAuditado = await trx
    .selectFrom("bienes.rechazos_de_cargas_de_fotos")
    .select("id")
    .where("actor", "=", actor)
    .where("rechazado_en", ">", desde)
    .executeTakeFirst();
  if (!yaAuditado) {
    // Nunca el contenido de las fotos: solo cuántas se pidieron y cuántas había.
    await auditar<TablasDeBienes>(trx, {
      actor,
      accion: "rechazar-carga-de-fotos",
      recurso: recursoDe(destino),
      despues: {
        ...destino,
        pedidas,
        contadas: admision.contadas,
        limite,
        reintentarEnSegundos: admision.reintentarEnSegundos,
      },
    });
    await trx.insertInto("bienes.rechazos_de_cargas_de_fotos").values({ actor, rechazado_en: ahora }).execute();
  }
  return new DemasiadasCargasDeFotos(pedidas, admision.contadas, limite, admision.reintentarEnSegundos);
}

export {
  DemasiadasCargasDeFotos,
  LIMITE_DE_CARGAS_DE_FOTOS,
  type LimiteDeCargasDeFotos,
} from "../dominio/limiteDeCargasDeFotos.ts";
