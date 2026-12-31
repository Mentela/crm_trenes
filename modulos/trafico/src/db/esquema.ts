// Tipos de Kysely de las tablas del esquema `trafico` (db/migraciones). `date` se lee con `::text` para no pasar por
// la zona horaria del proceso; los casos de uso lo convierten.
import type { ColumnType, Generated } from "kysely";
import type { DecisionDeSistema, FaltaDelAviso } from "../dominio/catalogos.ts";
import type { EstadoDeCirculacion, FuenteDeTransicion, Pertenencia } from "../dominio/circulaciones.ts";
import type { KmSinVelocidad } from "../dominio/recorrido.ts";
import type { Hito } from "../dominio/reloj.ts";
import type { MotivoDelDescarte, TipoDeTren } from "../dominio/surcos.ts";
import type { EstadoDePedidoDeToma } from "../dominio/tomaDePosesion.ts";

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
  /** Cada hora de la toma de posesión cargada: solo cambia cómo termina, una vez. */
  "trafico.pedidos_de_toma_de_posesion": {
    id: string;
    /** El orden de carga; lo pone la base. */
    orden: ColumnType<string, never, never>;
    empresa_id: string;
    linea: string;
    /** La versión de la toma de posesión que deja si se confirma. */
    version: number;
    fecha_del_acta: Fecha;
    referencia_del_acta: string;
    toma_de_posesion: Date;
    respaldo: string;
    motivo: string | null;
    cargado_por: string;
    cargado_en: Date;
    estado: Generated<EstadoDePedidoDeToma>;
    respondido_por: string | null;
    respondido_en: Date | null;
    motivo_del_descarte: string | null;
    /** Cuántos cambian de lado, contados al pedirlo; los cuatro nulos en los anteriores a la migración 0007. */
    trenes_a_propia: number | null;
    hechos_a_propia: number | null;
    trenes_a_bcyl: number | null;
    hechos_a_bcyl: number | null;
    acepta_propias_antes: Generated<boolean>;
    /** Cuáles cambian de lado; nula en los anteriores a la migración 0008. */
    huella_de_los_cambios: string | null;
  };
  /** La que rige: una fila por línea, idéntica a su pedido confirmado (la base lo exige). */
  "trafico.tomas_de_posesion": {
    id: string;
    empresa_id: string;
    linea: string;
    version: number;
    fecha_del_acta: Fecha;
    referencia_del_acta: string;
    toma_de_posesion: Date;
    respaldo: string;
    pedido_id: string;
    cargada_por: string;
    confirmada_por: string;
    confirmada_en: Date;
  };
  /** El tren programado; solo se agrega. Su estado es el de su última transición. */
  "trafico.circulaciones": {
    id: string;
    /** El orden de carga; lo pone la base. */
    orden: ColumnType<string, never, never>;
    empresa_id: string;
    /** La empresa que corre el tren. */
    operador_empresa_id: string;
    linea: string;
    /** El ramal de donde sale. */
    ramal: string;
    tren: string;
    salida_programada: Date;
    programada_por: string;
    programada_en: Date;
  };
  /** Cada paso de una circulación; solo se agrega. */
  "trafico.transiciones_de_circulacion": {
    id: string;
    circulacion_id: string;
    empresa_id: string;
    operador_empresa_id: string;
    linea: string;
    ramal: string;
    orden: number;
    desde: EstadoDeCirculacion | null;
    hacia: EstadoDeCirculacion;
    fuente: FuenteDeTransicion;
    informada_por: string;
    /** Cuándo pasó, según quien informa. */
    hora_del_hecho: Date;
    /** Cuándo se cargó, con el reloj del sistema. */
    hora_de_recepcion: Date;
    /** La marca de desfase; la calcula la base (migración 0006). */
    desfase_segundos: ColumnType<number | null, never, never>;
    motivo: string | null;
  };
  /** Cada corrección pedida de la hora de un paso: solo cambia cómo termina, una vez (T2-101). */
  "trafico.pedidos_de_correccion_de_hora": {
    id: string;
    /** El orden de carga; lo pone la base. */
    orden: ColumnType<string, never, never>;
    transicion_id: string;
    circulacion_id: string;
    empresa_id: string;
    operador_empresa_id: string;
    linea: string;
    ramal: string;
    /** La que deja si se confirma: vale la confirmada de mayor versión. */
    version: number;
    hora_anterior: Date;
    hora_corregida: Date;
    lado_de: Pertenencia;
    lado_a: Pertenencia;
    motivo: string;
    respaldo: string;
    pedido_por: string;
    pedido_en: Date;
    estado: Generated<EstadoDePedidoDeToma>;
    respondido_por: string | null;
    respondido_en: Date | null;
    motivo_del_descarte: string | null;
  };
  /** Vista: cada paso con la hora que vale. La lee todo lo que decide de quién es un hecho; la original no cambia. */
  "trafico.pasos_de_circulacion": {
    id: ColumnType<string, never, never>;
    circulacion_id: ColumnType<string, never, never>;
    empresa_id: ColumnType<string, never, never>;
    operador_empresa_id: ColumnType<string, never, never>;
    linea: ColumnType<string, never, never>;
    ramal: ColumnType<string, never, never>;
    orden: ColumnType<number, never, never>;
    desde: ColumnType<EstadoDeCirculacion | null, never, never>;
    hacia: ColumnType<EstadoDeCirculacion, never, never>;
    fuente: ColumnType<FuenteDeTransicion, never, never>;
    informada_por: ColumnType<string, never, never>;
    /** La original, como la informaron. */
    hora_del_hecho: ColumnType<Date, never, never>;
    hora_de_recepcion: ColumnType<Date, never, never>;
    desfase_segundos: ColumnType<number | null, never, never>;
    motivo: ColumnType<string | null, never, never>;
    /** La de la última corrección confirmada; nula si no tiene. */
    hora_corregida: ColumnType<Date | null, never, never>;
    /** La corregida o, si no hay, la original. */
    hora_vigente: ColumnType<Date, never, never>;
  };
  "trafico.surcos": {
    id: string;
    orden: Generated<number>;
    empresa_id: string;
    /** La empresa que corre el tren. */
    operador_empresa_id: string;
    linea: string;
    tren: string;
    tipo: TipoDeTren;
    creado_por: string;
    creado_en: Date;
    /** El del mismo tren con otro tipo, mal cargado, al que este corrige. */
    reemplaza_a: string | null;
  };
  "trafico.versiones_de_surco": {
    id: string;
    surco_id: string;
    empresa_id: string;
    operador_empresa_id: string;
    linea: string;
    tipo: TipoDeTren;
    version: number;
    ramales: string[];
    vigente_desde: Fecha;
    /** 1 lunes a 7 domingo; nulo, deja de circular. */
    dias: number[] | null;
    cantidad_de_puntos: number;
    km_sin_velocidad: ColumnType<KmSinVelocidad[], string, never>;
    registrada_por: string;
    registrada_en: Date;
  };
  "trafico.puntos_de_surco": {
    version_id: string;
    empresa_id: string;
    operador_empresa_id: string;
    linea: string;
    orden: number;
    ramal: string;
    km: ColumnType<string, number, never>;
    /** Desde las 00:00, hora argentina, del día en que sale el tren. */
    llega_minuto: number;
    sale_minuto: number;
  };
  "trafico.aprobaciones_de_surco": {
    version_id: string;
    empresa_id: string;
    operador_empresa_id: string;
    linea: string;
    tipo: TipoDeTren;
    acto: string;
    fecha_del_acto: Fecha;
    acuerdo_con_el_prestador: string;
    registrada_por: string;
    registrada_en: Date;
  };
  "trafico.descartes_de_surco": {
    version_id: string;
    empresa_id: string;
    operador_empresa_id: string;
    linea: string;
    tipo: TipoDeTren;
    motivo: MotivoDelDescarte;
    registrado_por: string;
    registrado_en: Date;
  };
  /** Por qué cambió de tipo un tren. Quién lo escribió y cuándo son los de su surco. */
  "trafico.motivos_de_correccion_de_surco": {
    id: string;
    /** El surco nuevo. */
    surco_id: string;
    empresa_id: string;
    operador_empresa_id: string;
    linea: string;
    tipo: TipoDeTren;
    /** Reservado (Ley 25.326): lo lee solo la concesionaria. */
    motivo: string;
  };
  /** Vista: desde y hasta qué día rige cada versión; las que no rigen nunca no están. */
  "trafico.vigencias_de_surco": {
    version_id: ColumnType<string, never, never>;
    surco_id: ColumnType<string, never, never>;
    version: ColumnType<number, never, never>;
    desde: ColumnType<Date, never, never>;
    hasta: ColumnType<Date | null, never, never>;
  };
};
