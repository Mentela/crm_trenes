// Tipos de Kysely de las tablas del esquema `ambiente` (db/migraciones). `numeric` llega de pg como texto y `date` se
// lee con `::text` para no pasar por la zona horaria; los casos de uso los convierten.
import type { ColumnType, Generated } from "kysely";

type Numero = ColumnType<string, string | number, string | number>;
type Fecha = ColumnType<Date | string, string, string>;
type Instante = ColumnType<Date, Date | string | undefined, Date | string>;
type Origen = "archivo" | "dispositivo";

type Registro = {
  id: string;
  /** Inmutable: la base rechaza el cambio (contrato 7.2.10.2). */
  empresa_id: string;
  linea: string;
  ramal: string;
  relevado_el: Fecha;
  /** Fin de la concesión más 10 años (contrato 24.3.3). */
  conservar_hasta: Fecha;
  version: Generated<number>;
  registrado_por: string;
  registrado_en: Instante;
  actualizado_en: Instante;
};

export type TablasDeAmbiente = {
  "ambiente.puntos_linea_base": Registro & { km: Numero; descripcion: string };
  "ambiente.pasivos_linea_base": Registro & {
    km_inicio: Numero;
    km_fin: Numero;
    tipo: string;
    descripcion: string | null;
    extension_estimada_m: Numero;
  };
  "ambiente.fotos_linea_base": {
    id: string;
    empresa_id: string;
    punto_id: string | null;
    pasivo_id: string | null;
    clave: string;
    version_archivo: string;
    huella: string;
    tipo: string;
    tamano: number;
    tomada_en: Instante;
    lat: number;
    lon: number;
    origen_fecha: Origen;
    origen_posicion: Origen;
    conservar_hasta: Fecha;
    subida_en: Instante;
  };
  "ambiente.versiones_linea_base": {
    id: string;
    empresa_id: string;
    linea: string;
    numero: number;
    /** SHA-256 del JSON canónico de `contenido`. */
    huella: string;
    /** Lo congelado no cambia: lo rechaza la base (0003-versiones-de-la-linea-de-base.sql). */
    contenido: ColumnType<unknown, string, never>;
    cantidad_de_puntos: number;
    cantidad_de_pasivos: number;
    cantidad_de_fotos: number;
    estado: ColumnType<string, string | undefined, string>;
    presentada_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    congelada_por: string;
    congelada_en: Instante;
    conservar_hasta: Fecha;
    version: Generated<number>;
    actualizado_en: Instante;
  };
  "ambiente.actos_ac_linea_base": {
    id: string;
    empresa_id: string;
    linea: string;
    version_id: string;
    resultado: string;
    fecha: Fecha;
    referencia: string;
    observaciones: string | null;
    registrado_por: string;
    registrado_en: Instante;
    conservar_hasta: Fecha;
  };
  "ambiente.avisos_reloj_linea_base": {
    id: string;
    empresa_id: string;
    linea: string;
    estado: string;
    vence: Instante;
    avisado_en: Instante;
    conservar_hasta: Fecha;
  };
};
