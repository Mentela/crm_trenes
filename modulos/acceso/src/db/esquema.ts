// Tipos de Kysely de las tablas del esquema `acceso` (db/migraciones). `date` se lee con `::text` para no pasar por la
// zona horaria del proceso; los casos de uso lo convierten.
import type { ColumnType, Generated } from "kysely";

import type { DatosDeCriterios } from "../dominio/criterios.ts";
import type { EstadoDeEvidencia, Falta } from "../dominio/fiscalizacion.ts";
import type { TipoDeUnidad } from "../dominio/materialRodante.ts";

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
    /** Versión aprobada del procedimiento con la que se tramitó (REQ-ACC-002); `null` si no había ninguna. */
    procedimiento_version_id: string | null;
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
    /** Versión del convenio modelo (REQ-ACC-003); `null` solo en convenios anteriores a la migración 0003. */
    modelo_version_id: string | null;
    registrado_en: Instante;
  };
  /** Versiones del procedimiento de solicitud y del convenio modelo, únicos de la concesión (sin operador ni línea). */
  "acceso.versiones": {
    id: string;
    empresa_id: string;
    documento: string;
    numero: number;
    titulo: string;
    referencia: string;
    cambios: string | null;
    estado: Generated<string>;
    presentada_el: FechaOpcional;
    constancia_de_presentacion: string | null;
    presentada_por: string | null;
    silencio_vence_el: FechaOpcional;
    aprobada_el: FechaOpcional;
    acto_de_aprobacion: string | null;
    aprobada_por: string | null;
    respondida_el: FechaOpcional;
    resultado_de_respuesta: string | null;
    constancia_de_respuesta: string | null;
    respondida_por: string | null;
    reemplazada_en: InstanteOpcional;
    reemplazada_por: string | null;
    reemplazada_el: FechaOpcional;
    correccion: string | null;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "acceso.adendas": Alcance & {
    convenio_id: string;
    modelo_version_id: string;
    firmada_el: Fecha;
    referencia: string;
    registrado_en: Instante;
  };
  /** Versiones de los criterios de asignación (0006): de toda la concesión. Publicada, la fila no cambia. */
  "acceso.criterios": {
    id: string;
    empresa_id: string;
    numero: number;
    factores: ColumnType<DatosDeCriterios["factores"], string, never>;
    cambios: string | null;
    publicada_en: InstanteOpcional;
    publicada_por: string | null;
    conservar_hasta: Fecha;
    registrado_por: string;
    registrado_en: Instante;
    /** Reservadas: las de los compromisos que lleva la auditoría (`criteriosEnLaAuditoria.ts`). Ninguna ruta las muestra. */
    sal_del_contenido: ColumnType<string, string, never>;
    sal_de_las_mediciones: ColumnType<string, string, never>;
  };
  /** Una por operador registrado y línea en cada publicación, con el mismo instante. */
  "acceso.constancias_de_criterios": Alcance & {
    criterios_id: string;
    publicada_en: ColumnType<Date, Date | string, never>;
    registrado_en: Instante;
  };
  /** Los textos que la auditoría referencia sin copiarlos (0005, T1-502). Solo se agregan y se leen. */
  "acceso.textos_de_la_auditoria": {
    id: string;
    recurso: string;
    campo: string;
    /** Reservado (Ley 25.326): puede nombrar a una persona. */
    texto: string;
    empresa_id: string;
    conservar_hasta: Fecha;
    registrado_por: string;
    registrado_en: Instante;
  };
  /** Fiscalización de los operadores (0007). Las acreditaciones y los mínimos son de toda la concesión. */
  "acceso.acreditaciones": {
    id: string;
    empresa_id: string;
    codigo: string;
    descripcion: string;
    exigible_desde: Fecha;
    retirada_en: InstanteOpcional;
    retirada_por: string | null;
    motivo_del_retiro: string | null;
    conservar_hasta: Fecha;
    registrado_por: string;
    registrado_en: Instante;
  };
  "acceso.unidades": Alcance & {
    operador_id: string;
    identificacion: string;
    tipo: TipoDeUnidad;
    tara_kg: number;
    version: Generated<number>;
    registrado_en: Instante;
  };
  /** Cada archivo, anotado antes de subirlo. La evidencia que lo usa lleva su mismo id. */
  "acceso.cargas_de_evidencias": Alcance & {
    operador_id: string;
    unidad_id: string | null;
    condicion: string;
    clave: string;
    tipo: string;
    /** `bigint`: el driver lo da como texto. */
    tamano: ColumnType<string, number, never>;
    /** Reservadas (Ley 25.326): ninguna ruta las muestra. */
    huella: string;
    sal: string;
    /** Entró por el cupo de renovación, con el tope alcanzado. */
    por_renovacion: boolean;
    registrado_en: Instante;
  };
  "acceso.evidencias": Alcance & {
    operador_id: string;
    unidad_id: string | null;
    condicion: string;
    vence_el: FechaOpcional;
    /** Reservado, como los dos motivos (Ley 25.326). */
    responsable: string;
    version_archivo: string;
    estado: Generated<EstadoDeEvidencia>;
    presentada_en: Instante;
    resuelta_en: InstanteOpcional;
    resuelta_por: string | null;
    motivo_del_rechazo: string | null;
    revocada_en: InstanteOpcional;
    revocada_por: string | null;
    motivo_de_la_revocacion: string | null;
  };
  "acceso.aptitudes": Alcance & {
    operador_id: string;
    numero: number;
    apto: boolean;
    desde: Instante;
    detectada_en: Instante;
    faltas: ColumnType<Falta[], string, never>;
    registrado_en: Instante;
  };
  "acceso.avisos_de_vencimiento": Alcance & {
    operador_id: string;
    evidencia_id: string;
    vence_el: Fecha;
    registrado_en: Instante;
  };
  "acceso.diametros_minimos": {
    /** El orden en que se registraron: desempata dos de la misma fecha. */
    secuencia: Generated<string>;
    id: string;
    empresa_id: string;
    tipo: TipoDeUnidad;
    /** `numeric`: el driver lo da como texto. */
    minimo_mm: ColumnType<string, number, never>;
    fundamento: string;
    rige_desde: Fecha;
    conservar_hasta: Fecha;
    registrado_por: string;
    registrado_en: Instante;
  };
  "acceso.mediciones_de_rueda": Alcance & {
    /** El orden en que se registraron: desempata dos de la misma fecha. */
    secuencia: Generated<string>;
    unidad_id: string;
    diametro_mm: ColumnType<string, number, never>;
    medida_el: Fecha;
    registrado_en: Instante;
  };
  "acceso.compatibilidades_de_stc": {
    /** El orden en que se registraron: desempata dos de la misma fecha. */
    secuencia: Generated<string>;
    id: string;
    empresa_id: string;
    operador_empresa_id: string;
    locomotora: string;
    identificador: string;
    version_de_la_terminal: string;
    compatible: boolean;
    verificada_en: Instante;
    evento_id: string;
    conservar_hasta: Fecha;
    registrado_en: Instante;
  };
};
