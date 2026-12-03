// Tipos de Kysely de las tablas del esquema `exportacion` (db/migraciones). Lo que no cambia nunca va con `never` en la
// actualización; el resto lo controla además la base (trigger `pedido_sin_retroceso`).
import type { ColumnType, JSONColumnType } from "kysely";
import type { EstadoDelPedido } from "../dominio/pedido.ts";

type Fijo<T> = ColumnType<T, T, never>;
type Opcional<T> = ColumnType<T | null, T | null | undefined, T | null>;
type InstanteOpcional = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;

export type TablasDeExportacion = {
  /** Sin DELETE ni TRUNCATE; nace en `pedido` y solo avanza por las transiciones válidas (ADR 0016). */
  "exportacion.pedidos": {
    id: Fijo<string>;
    empresa_id: Fijo<string>;
    pedido_por: Fijo<string>;
    alcance: ColumnType<"completa", "completa" | undefined, never>;
    incluye_reservados: Fijo<boolean>;
    motivo: Fijo<string>;
    estado: ColumnType<EstadoDelPedido, "pedido" | undefined, EstadoDelPedido>;
    pedido_en: ColumnType<Date, Date | string | undefined, never>;
    resuelto_por: Opcional<string>;
    resuelto_por_empresa: Opcional<string>;
    resuelto_en: InstanteOpcional;
    motivo_de_resolucion: Opcional<string>;
    intentos: ColumnType<number, 0 | undefined, number>;
    en_curso_en: InstanteOpcional;
    clave: Opcional<string>;
    version: Opcional<string>;
    vence_el: InstanteOpcional;
    manifiesto: JSONColumnType<Record<string, unknown> | null, string | null | undefined, string | null>;
    listo_en: InstanteOpcional;
    motivo_de_falla: Opcional<string>;
    fallido_en: InstanteOpcional;
    vencido_en: InstanteOpcional;
  };
};
