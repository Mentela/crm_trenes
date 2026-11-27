// Tipos de Kysely de las tablas del esquema `stc` (db/migraciones). Las columnas `date` se leen con `::text` para no
// pasar por la zona horaria del proceso; los casos de uso las convierten.
import type { ColumnType, Generated } from "kysely";

type Fecha = ColumnType<Date | string, string, string>;
type Instante = ColumnType<Date, Date | string | undefined, Date | string>;

export type TablasDeStc = {
  "stc.sistemas_conectados": {
    id: string;
    /** Inmutable: la base rechaza el cambio (contrato 7.2.10.2). */
    empresa_id: string;
    linea: string;
    tipo: string;
    nombre: string;
    instrumento_tipo: string | null;
    instrumento_referencia: string | null;
    instrumento_vigente_desde: Fecha | null;
    instrumento_vence_el: Fecha | null;
    rige_desde: Fecha;
    /** Fin de la concesión más 10 años (contrato 24.3.3). */
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "stc.avisos_de_licencia": {
    id: string;
    empresa_id: string;
    linea: string;
    sistema_id: string;
    instrumento_referencia: string;
    vence_el: Fecha;
    umbral_dias: number;
    avisado_en: Instante;
    conservar_hasta: Fecha;
  };
};
