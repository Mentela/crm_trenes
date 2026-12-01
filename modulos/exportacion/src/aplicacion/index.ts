// Casos de uso del pedido de exportación completa (ADR 0016): toda escritura pasa por acá, en una transacción que
// también audita y publica el evento en el outbox (ADR 0003). Pedir, aprobar, rechazar y consultar llegan con T1-148;
// el avance por el trabajo (en curso, listo, fallido, vencido), con T1-149. Por ahora solo las dependencias.
import type { Kysely } from "@crm/db";
import type { TablasDeExportacion } from "../db/esquema.ts";

/** Lo que los casos de uso reciben de las apps: por ahora, solo la base (con `crm_app`). */
export type DependenciasDeExportacion = { db: Kysely<TablasDeExportacion> };
