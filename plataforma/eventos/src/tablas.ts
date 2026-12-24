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

/** `no_realizada`: no se envió porque la base es de pruebas o su marca es dudosa (marca.ts). Es final. */
export type EstadoDeEntrega = "pendiente" | "entregada" | "fallida" | "no_realizada";
