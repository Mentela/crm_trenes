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
  /** Licencias o contratos cargados después del alta, con su vigencia (historial; migración 0003). */
  "stc.renovaciones": {
    id: string;
    /** Inmutable, y siempre la del sistema (clave foránea compuesta). */
    empresa_id: string;
    /** La del sistema: si se corrige la línea del sistema, la sigue. */
    linea: string;
    sistema_id: string;
    tipo: string;
    referencia: string;
    vigente_desde: Fecha;
    vence_el: Fecha;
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
  /** Avisos de una línea que no puede operar: licencia vencida o sin empezar, simulador o sin sistema (migración 0005). */
  "stc.avisos_de_linea": {
    id: string;
    empresa_id: string;
    linea: string;
    motivo: string;
    sistema_id: string | null;
    instrumento_referencia: string | null;
    vence_el: Fecha;
    /** 30 o 7 antes de la TdP; nulo en los de cada día hábil. */
    umbral_dias: number | null;
    /** Fecha civil argentina en que el aviso tenía que salir; `avisado_en`, la hora real en que salió (T1-667). */
    dia: Fecha;
    avisado_en: Instante;
    /** Nula si no hay un sistema del que tomarla: se conserva sin fecha límite. */
    conservar_hasta: Fecha | null;
  };
};
