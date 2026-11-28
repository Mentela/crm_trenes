// Tipos de Kysely de las tablas del esquema `acceso` (db/migraciones). `date` se lee con `::text` para no pasar por la
// zona horaria del proceso; los casos de uso lo convierten.
import type { ColumnType, Generated } from "kysely";

type Fecha = ColumnType<Date | string, string, string>;
type FechaOpcional = ColumnType<Date | string | null, string | null, string | null>;
type Instante = ColumnType<Date, Date | string | undefined, Date | string>;
type InstanteOpcional = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;

/** Lo que lleva toda fila: las dos empresas (inmutables, contrato 7.2.10.2), la línea y la conservación (24.3.3). */
type Alcance = {
  id: string;
  empresa_id: string;
  operador_empresa_id: string;
  linea: string;
  conservar_hasta: Fecha;
  registrado_por: string;
};

export type TablasDeAcceso = {
  "acceso.operadores": Alcance & {
    razon_social: string;
    rnof_numero: string;
    rnof_inscripto_el: Fecha;
    rnof_constancia: string;
    rnof_vence_el: FechaOpcional;
    vinculado: boolean;
    causa_vinculacion: string | null;
    vinculacion_vigente_desde: Fecha;
    vinculacion_fundamento: string;
    es_la_concesionaria: boolean;
    alta_confirmada_por: string | null;
    alta_confirmada_en: InstanteOpcional;
    version: Generated<number>;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "acceso.vinculaciones": Alcance & {
    operador_id: string;
    vinculado: boolean;
    causa: string | null;
    vigente_desde: Fecha;
    fundamento: string;
    registrado_en: Instante;
  };
  "acceso.solicitudes": Alcance & {
    descripcion: string;
    estado: Generated<string>;
    recibida_en: Instante;
    resuelta_por: string | null;
    resuelta_en: InstanteOpcional;
    convenio_vence_en: InstanteOpcional;
    motivo_rechazo: string | null;
    fundamento_rechazo: string | null;
    version: Generated<number>;
    actualizado_en: Instante;
  };
  "acceso.convenios": Alcance & {
    solicitud_id: string;
    operador_id: string;
    firmado_por_operador_el: Fecha;
    firmado_por_concesionario_el: Fecha;
    firmado_el: Fecha;
    vigente_desde: Fecha;
    clausula_acceso: string;
    clausula_seguridad_y_mantenimiento: string;
    clausula_peaje: string;
    clausula_resolucion_de_conflictos: string;
    modelo_version: string;
    registrado_en: Instante;
  };
};
