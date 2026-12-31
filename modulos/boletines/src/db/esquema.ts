// Tipos de Kysely de las tablas del esquema `boletines` (db/migraciones). `date` se lee con `::text` para no pasar por la
// zona horaria del proceso.
import type { ColumnType, Generated, GeneratedAlways } from "kysely";
import type { FuncionDesignada, TipoDeBoletin } from "../dominio/catalogos.ts";

type Fecha = ColumnType<Date | string, string, string>;
type Instante = ColumnType<Date, Date, Date>;

export type TablasDeBoletines = {
  "boletines.boletines_de_novedades": {
    id: string;
    orden: GeneratedAlways<string>;
    /** La pone la base: el siguiente de la línea. */
    numero: Generated<number>;
    empresa_id: string;
    linea: string;
    ramal: string;
    km: ColumnType<string, number, never>;
    tipo: TipoDeBoletin;
    texto: string;
    autor: string;
    emitido_en: Instante;
    suceso_id: string | null;
    suceso_numero: string | null;
    evento_id: string | null;
  };
  "boletines.designaciones": {
    id: string;
    orden: GeneratedAlways<string>;
    empresa_id: string;
    linea: string;
    funcion: FuncionDesignada;
    usuario_id: string;
    vigente_desde: Fecha;
    vigente_hasta: Fecha | null;
    designado_por: string;
    designado_en: Instante;
    actualizada_por: string;
    actualizada_en: Instante;
    revocada_en: Instante | null;
    version: Generated<number>;
  };
};
