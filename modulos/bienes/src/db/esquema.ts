// Tipos de Kysely de las tablas del esquema `bienes` (db/migraciones). `numeric` llega de pg como texto (así no pasa
// por coma flotante) y las columnas que no cambian nunca no se pueden escribir en un UPDATE.
import type { ColumnType } from "kysely";

type Fija<T> = ColumnType<T, T, never>;
type Instante = ColumnType<Date, Date | string, Date | string>;
/** Se escribe solo en el alta (puede faltar) y nunca en un UPDATE: el origen en los anexos (REQ-BIE-002). */
type DelAlta<T> = ColumnType<T | null, T | null | undefined, never>;

export type TablasDeBienes = {
  /** La identidad de cada bien, con su ubicación actual. La base rechaza DELETE, TRUNCATE y cambiar la empresa. */
  "bienes.bienes": {
    id: Fija<string>;
    empresa_id: Fija<string>;
    linea: string;
    ramal: string | null;
    version: ColumnType<number, number | undefined, number>;
    registrado_por: Fija<string>;
    registrado_en: Fija<Date | string>;
    actualizado_en: Instante;
    /** Origen en los anexos 1 a 3 del PBCP y marcas de la importación (REQ-BIE-002). La base rechaza cambiarlos. */
    origen_linea: DelAlta<string>;
    origen_anexo: DelAlta<number>;
    origen_pagina: DelAlta<number>;
    origen_fila: DelAlta<number>;
    origen_archivo: DelAlta<string>;
    origen_texto: DelAlta<string>;
    latitud_impresa: DelAlta<string>;
    longitud_impresa: DelAlta<string>;
    clave_de_duplicado: DelAlta<string>;
    duplicado_de: DelAlta<string>;
    sin_ubicar_motivo: DelAlta<string>;
  };
  /** Una versión por cambio. La base solo deja cerrarla una vez (`vigente_hasta`) y nunca borrarla. */
  "bienes.versiones_bien": {
    bien_id: Fija<string>;
    numero: Fija<number>;
    empresa_id: Fija<string>;
    clase: Fija<string>;
    linea: Fija<string>;
    tipo: Fija<string>;
    descripcion: Fija<string>;
    ramal: Fija<string | null>;
    km: Fija<string | number | null>;
    lat: Fija<number | null>;
    lon: Fija<number | null>;
    acto_afectacion_referencia: Fija<string | null>;
    acto_afectacion_fecha: Fija<string | null>;
    tramo_id: Fija<string | null>;
    /** REQ-BIE-002: la fila del anexo no se pudo ubicar; la versión va por línea. */
    sin_ubicar: ColumnType<boolean, boolean | undefined, never>;
    autor: Fija<string>;
    vigente_desde: Fija<Date | string>;
    vigente_hasta: ColumnType<Date | null, Date | string | null | undefined, Date | string>;
  };
};
