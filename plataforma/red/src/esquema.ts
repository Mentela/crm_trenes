// Tablas del esquema `red` (db/migraciones/0001, 0002, 0006 y 0007) para Kysely. Se escriben con las funciones de escritura.ts,
// dentro de la transacción del caso de uso de `modulos/red-ferroviaria`, que audita y publica; acá están los tipos
// para leerlas y para los tests. Las fechas (`date`) se leen como texto con `::text` para no pasar por la zona horaria.
import type { ColumnType, GeneratedAlways } from "kysely";

/** Geometría PostGIS tal como la devuelve pg (EWKB en hexadecimal). Se escribe con `lineaWgs84` o `puntoWgs84`. */
export type Geometria = string & { readonly __geometria: true };

/** Km de una progresiva: `numeric(9, 3)` (resolución de 1 m). pg lo devuelve como texto. */
export type Km = ColumnType<string, string | number, string | number>;

/** `date` de vigencia: se escribe como 'AAAA-MM-DD'. pg lo devuelve como `Date` salvo que se lea con `::text`. */
export type FechaDeColumna = ColumnType<Date | string, string, string>;

/** Desde cuándo rige una versión (inclusive) y su baja (exclusive, `null` mientras rige). */
type Vigencia = {
  vigente_desde: FechaDeColumna;
  vigente_hasta: ColumnType<Date | string | null, string | null, string>;
};

export type TablasDeRed = {
  "red.lineas": { codigo: string; nombre: string };
  /** Un ramal existe aunque no tenga eje: se ubica por km. */
  "red.ramales": { id: string; linea: string; nombre: string };
  /** Versiones del eje de cada ramal. */
  "red.ejes": {
    id: GeneratedAlways<string>;
    ramal: string;
    /** Eje en WGS84 (EPSG 4326). */
    eje: Geometria;
    /** Eje en POSGAR 07 / Gauss-Krüger faja 5 (EPSG 5347), derivado del anterior: donde se miden las posiciones. */
    eje_posgar: GeneratedAlways<Geometria>;
  } & Vigencia;
  /** Versiones de los puntos fijos de km conocido. */
  "red.puntos_fijos": { id: GeneratedAlways<string>; ramal: string; km: Km; ubicacion: Geometria } & Vigencia;
  /** Posición (0 a 1) de cada punto fijo sobre cada versión del eje con la que comparte vigencia; la mantiene la base. */
  "red.calibracion": { eje: string; punto_fijo: string; fraccion: number };
  /** Identidad de cada estación, a la que referencian los atributos de `modulos/red-ferroviaria`. */
  "red.estaciones": {
    id: GeneratedAlways<string>;
    ramal: string;
    nombre: string;
    /** Se cargó mal y su nombre lo puede usar otra (T1-528): ya no cuenta. Lo marca `liberarNombreDeEstacion`. */
    nombre_liberado: ColumnType<boolean, never, true>;
  };
  /** Versiones del km de cada estación que valen: una vista de la tabla que sigue, sin las mal cargadas (T1-613). */
  "red.km_de_estaciones": { id: GeneratedAlways<string>; estacion: string; ramal: string; km: Km } & Vigencia;
  /** Todas las versiones del km, también las mal cargadas. Para leer la red va la vista. Las marca `corregirKmMalCargado`. */
  "red.versiones_de_km_de_estaciones": {
    id: GeneratedAlways<string>;
    estacion: string;
    ramal: string;
    km: Km;
    /** Por qué estaba mal, quién la corrigió y cuándo; `null` si vale. */
    mal_cargado_motivo: ColumnType<string | null, never, string>;
    mal_cargado_por: ColumnType<string | null, never, string>;
    mal_cargado_en: ColumnType<Date | null, never, never>;
    /** La mal cargada a la que reemplaza, de la que la base copia los días. */
    reemplaza_a: ColumnType<string | null, string | null | undefined, never>;
  } & Vigencia;
};
