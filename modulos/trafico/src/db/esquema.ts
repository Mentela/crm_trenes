// Tipos de Kysely de las tablas del esquema `trafico` (db/migraciones). `date` se lee con `::text` para no pasar por
// la zona horaria del proceso; los casos de uso lo convierten.
import type { ColumnType, Generated } from "kysely";
import type { DecisionDeSistema, FaltaDelAviso } from "../dominio/catalogos.ts";
import type { Hito } from "../dominio/reloj.ts";

type Fecha = ColumnType<Date | string, string, string>;
type Instante = ColumnType<Date, Date | string | undefined, Date | string>;

export type TablasDeTrafico = {
  "trafico.decisiones_de_sistema": {
    id: string;
    /** Inmutable: la base rechaza el cambio (contrato 7.2.10.2). */
    empresa_id: string;
    linea: string;
    firma_del_contrato: Fecha;
    toma_de_posesion: Fecha;
    decision: DecisionDeSistema | null;
    decidida_el: Fecha | null;
    sistema: string | null;
    fundamento: string | null;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "trafico.comunicaciones_de_sistema": {
    id: string;
    empresa_id: string;
    decision_id: string;
    decision: DecisionDeSistema;
    sistema: string | null;
    comunicada_el: Fecha;
    referencia: string;
    clave: string;
    version_archivo: string;
    huella: string;
    tipo: string;
    tamano: number;
    registrada_por: string;
    registrada_en: Instante;
  };
  "trafico.avisos_de_comunicacion": {
    id: string;
    empresa_id: string;
    linea: string;
    /** `null` si la línea no tenía cargada la transición ni la decisión. */
    decision_id: string | null;
    hito: Hito;
    /** `null` en el aviso de un hito vencido. */
    umbral_dias: number | null;
    vence_el: Fecha;
    /** `null` solo en los avisos emitidos antes de la migración 0003. */
    falta: FaltaDelAviso | null;
    /** El día hábil en que se avisó un hito vencido; `null` en los avisos anticipados. */
    avisado_el: Fecha | null;
    emitido_en: Instante;
  };
};
