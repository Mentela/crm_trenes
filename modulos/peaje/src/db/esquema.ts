// Tipos de Kysely de las tablas del esquema `peaje` (db/migraciones). `numeric` llega de pg como texto (así no pasa
// por coma flotante) y `date` se lee con `::text` para no pasar por la zona horaria.
import type { ColumnType } from "kysely";

type Numero = ColumnType<string, string | number, never>;
type NumeroOpcional = ColumnType<string | null, string | number | null, never>;
type Fecha = ColumnType<string, string, never>;
type FechaOpcional = ColumnType<string | null, string | null, never>;

export type TablasDePeaje = {
  /** Inmutable: la base rechaza UPDATE, DELETE y TRUNCATE (REQ-PEA-001). */
  "peaje.valores_peaje_maximo": {
    id: ColumnType<string, string, never>;
    empresa_id: ColumnType<string, string, never>;
    linea: ColumnType<string, string, never>;
    causa: ColumnType<string, string, never>;
    valor: Numero;
    componente_recomposicion: NumeroOpcional;
    acto: ColumnType<string, string, never>;
    acto_fecha: Fecha;
    ramal: ColumnType<string | null, string | null, never>;
    km_desde: NumeroOpcional;
    km_hasta: NumeroOpcional;
    vigente_desde: Fecha;
    vigente_hasta: FechaOpcional;
    registrado_por: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, Date | string | undefined, never>;
  };
};
