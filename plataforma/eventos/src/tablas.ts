// Tablas del esquema `eventos` (db/migraciones/0001-eventos.sql) para Kysely.
import type { Generated } from "@crm/db";

export type TablasDeEventos = {
  "eventos.outbox": {
    seq: Generated<string>;
    id: string;
    tipo: string;
    version: number;
    ocurrido: Date;
    datos: unknown;
    reservados: Generated<string[]>;
    /** Su módulo lo declaró externo (`eventoExterno`). No se cambia después de guardado. */
    externo: Generated<boolean>;
    publicado_en: Generated<Date>;
    despachado_en: Date | null;
  };
  "eventos.recepciones": {
    suscriptor: string;
    evento_id: string;
    recibido_en: Generated<Date>;
  };
  "eventos.suscripciones": {
    id: string;
    nombre: string;
    url: string;
    secreto: string;
    tipos: string[];
    activa: Generated<boolean>;
    creada_en: Generated<Date>;
    actualizada_en: Generated<Date>;
  };
  "eventos.entregas": {
    id: string;
    suscripcion_id: string;
    evento_id: string;
    estado: Generated<EstadoDeEntrega>;
    intentos: Generated<number>;
    ultimo_codigo: number | null;
    ultimo_error: string | null;
    creada_en: Generated<Date>;
    actualizada_en: Generated<Date>;
  };
};

/**
 * Los decide la marca de la base (marca.ts):
 * - `retenida`: la marca es dudosa. Sin trabajo en pg-boss: espera a que diga `produccion`.
 * - `reencolada`: estuvo retenida y tiene otra vez su trabajo. Es una pendiente que solo sale si la marca dice
 *   `produccion`, también después de reiniciar.
 * - `no_realizada`: la base es de pruebas, o el evento no está declarado externo (T1-550). Es final.
 *
 * Los decide la pausa de la suscripción, y no exigen la marca:
 * - `pausada`: nunca estuvo retenida. Sin trabajo en pg-boss: espera a que se reactive la suscripción.
 * - `reanudada`: estuvo pausada y tiene otra vez su trabajo. Es una pendiente que solo atiende ese trabajo.
 */
export type EstadoDeEntrega =
  | "pendiente"
  | "entregada"
  | "fallida"
  | "retenida"
  | "reencolada"
  | "no_realizada"
  | "pausada"
  | "reanudada";
