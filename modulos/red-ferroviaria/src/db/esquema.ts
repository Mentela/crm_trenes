// Tipos de Kysely de las tablas del esquema `red_ferroviaria` (db/migraciones). Se escriben solo desde
// `../aplicacion/`, en la transacción del caso de uso que audita y publica. Las fechas (`date`) se leen como texto con
// `::text` y los km (`numeric`) llegan como texto: se pasan a número al salir.
import type { ColumnType, Generated, GeneratedAlways } from "kysely";

/** `numeric(9, 3)`: pg lo devuelve como texto. */
type Km = ColumnType<string, string | number, never>;
/** `date`: se escribe 'AAAA-MM-DD'; se lee con `::text` para no pasar por la zona horaria. */
type Fecha = ColumnType<Date | string, string, never>;

export type TablasDeRedFerroviaria = {
  "red_ferroviaria.tramos": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km_desde: Km;
    km_hasta: Km;
    origen_tipo: ColumnType<"anexo-i" | "acto-de-afectacion", "anexo-i" | "acto-de-afectacion", never>;
    origen_linea: ColumnType<string | null, string | null, never>;
    origen_pagina: ColumnType<number | null, number | null, never>;
    origen_fila: ColumnType<number | null, number | null, never>;
    origen_acto: ColumnType<string | null, string | null, never>;
    origen_fecha: ColumnType<Date | string | null, string | null, never>;
    vigente_desde: Fecha;
    /** La baja (exclusiva): solo se pone una vez. */
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
    /** El tramo del que es versión: el id de la primera (la base lo completa en la primera). */
    tramo_id: ColumnType<string, string | undefined, never>;
    /** El cambio que creó esta versión; `null` en la primera. */
    cambio_id: ColumnType<string | null, string | null | undefined, never>;
  };
  /** Cambios de la red con su vigencia (REQ-RED-033): no se editan ni se borran. */
  "red_ferroviaria.cambios": {
    id: GeneratedAlways<string>;
    recurso: ColumnType<string, string, never>;
    tipo: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    acto: ColumnType<string | null, string | null, never>;
    acto_fecha: ColumnType<Date | string | null, string | null, never>;
    fundamento: ColumnType<string | null, string | null, never>;
    autor: ColumnType<string, string, never>;
    retroactivo: ColumnType<boolean, boolean, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
};
