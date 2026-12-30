// Tipos de Kysely de las tablas del esquema `sucesos` (db/migraciones/0002-suceso.sql, 0003-expediente.sql,
// 0004-plan-de-respuesta.sql, 0005-alta-del-suceso.sql, 0006-expediente-documentos-y-firmas.sql,
// 0008-pedidos-de-informe-y-cruces.sql, 0009-avisos-contactos-y-recursos.sql, 0010-normalizacion.sql,
// 0011-evidencias-y-personas.sql, 0012-investigacion-y-medidas.sql, 0013-danos-y-arrollamientos.sql,
// 0014-convenios-de-pasajeros.sql, 0015-parte-y-registro.sql, 0016-comunicaciones-con-constancia.sql y las siguientes,
// como 0025-conciliaciones-de-cargas-de-evidencia.sql). `numeric`
// llega de pg como texto y `date` se lee con `::text` para no pasar por la zona horaria; los casos de uso los
// convierten. Ninguna tabla admite DELETE (REQ-SUC-016): no hay casos de uso que borren.
import type { ColumnType, Generated, GeneratedAlways } from "kysely";
import type { DatoMinimoId } from "../dominio/avisoInicial.ts";
import type { Categoria, Clase, Gravedad, NoConformidad } from "../dominio/catalogos.ts";
import type { Registro } from "../dominio/clasificacion.ts";
import type { MotivoDelCumplimiento, PapelDelDestino } from "../dominio/comunicaciones.ts";
import type { MedioDeAviso, TipoDeDemanda } from "../dominio/convenios.ts";
import type { AreaDeLaPlanilla, EstadoDeReconstruccion, TipoDeBien } from "../dominio/danos.ts";
import type { TipoDeAviso } from "../dominio/derivacion.ts";
import type { EstadoDeRecurso, TipoDeContacto, TipoDeRecurso } from "../dominio/emergencias.ts";
import type { Firmante, TipoDeDocumento } from "../dominio/expediente.ts";
import type { DocumentoRemitido, EstadoDeRemision } from "../dominio/parteYRegistro.ts";
import type { AccionDerivada, CategoriaDePersonal, Participante, TipoDeCambio } from "../dominio/planDeRespuesta.ts";
import type { PlazoDeConvenio, TipoDeReloj } from "../dominio/relojes.ts";
import type { CausaDeAnulacion, TextoReservado } from "../dominio/remisionALaCnrt.ts";
import type { CampoReservable } from "../dominio/reservasAMano.ts";
import type { DecisionSobreElEnvio } from "../dominio/validacionDeEnvio.ts";

/** Columna que admite null y se puede omitir al insertar. */
type Opcional<T> = ColumnType<T | null, T | null | undefined, T | null>;
type Numero = ColumnType<string, string | number, string | number>;
type Fecha = ColumnType<Date | string, string, string>;
type Instante = ColumnType<Date, Date | string, Date | string>;
type InstanteOpcional = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
type Automatico = ColumnType<Date, Date | string | undefined, Date | string>;
type Json<T> = ColumnType<T, string | undefined, string>;

/** Cómo quedó una carga de evidencia conciliada con el almacén (0025, T1-334). */
export type EstadoDeConciliacionDeCarga = "huerfana" | "fallida" | "asentada";
export type MotivoDeConciliacionDeCarga =
  | "sin-evidencia"
  | "otra-huella"
  | "archivo-sin-huella"
  | "archivo-ausente"
  | "evidencia-registrada"
  | "subida-tardia";

type EstadoDelSuceso = "registrado" | "informado" | "normalizado" | "en_investigacion" | "cerrado";
type RolDePersona =
  | "conductor"
  | "jefe_tren"
  | "testigo"
  | "victima"
  | "personal"
  | "conductor_vehiculo"
  | "socorrista";
type TipoDeComunicacion =
  | "hecho_relevante"
  | "arrollamiento"
  | "informe_pasajeros"
  | "informe_conjunto"
  | "fuerza_mayor_notificacion"
  | "fuerza_mayor_informe"
  | "aseguradora";

type OrigenDeMedida = "investigacion" | "cnrt" | "jst" | "otra_autoridad";
type EstadoDeMedida = "pendiente" | "cumplida" | "verificada";
type OrigenDeCaptura = "archivo" | "dispositivo" | "declarada";

/** Fecha de conservación (fin de la concesión más 10 años, `dominio/conservacion.ts`): se extiende, nunca se acorta. */
type Conservacion = { conservar_hasta: Fecha };

/** Lo que cuelga de un suceso: se autoriza a través de él y nunca cambia de suceso. */
type DelSuceso = { id: string; suceso_id: string } & Conservacion;

export type TablasDeSucesos = {
  "sucesos.sucesos": Conservacion & {
    id: string;
    numero: string;
    /** Inmutable: la base rechaza el cambio (contrato 7.2.10.2). */
    empresa_id: string;
    linea: string;
    ramal: string;
    km: Numero;
    estado: ColumnType<EstadoDelSuceso, EstadoDelSuceso | undefined, EstadoDelSuceso>;
    clase: Clase;
    categoria: Categoria;
    subtipo: string | null;
    gravedad: Gravedad;
    registro: Registro;
    hora_suceso: Instante;
    hora_conocimiento: Instante;
    con_terceros: boolean;
    victimas_fatales: Generated<number>;
    heridos_graves: Generated<number>;
    heridos_leves: Generated<number>;
    interrumpe: boolean;
    afecta_via_principal: Opcional<boolean>;
    tren: Opcional<string>;
    locomotora: Opcional<string>;
    origen: Opcional<string>;
    destino: Opcional<string>;
    /** `Magnitud` de `dominio/avisoInicial.ts`, como JSON. */
    magnitud: ColumnType<unknown | null, string | null | undefined, string | null>;
    danos_via_m: ColumnType<string | null, string | number | null | undefined, string | number | null>;
    clima: Opcional<string>;
    acceso_vehicular: Opcional<boolean>;
    otros_datos: Opcional<string>;
    /** `NoAplica[]` de `dominio/avisoInicial.ts`, como JSON. */
    no_aplica: Json<{ dato: string; fundamento: string }[]>;
    motivos_de_hecho_relevante: ColumnType<string[], string[] | undefined, string[]>;
    descarte_de_hecho_relevante: Opcional<string>;
    inicio_trabajos: InstanteOpcional;
    normalizado_en: InstanteOpcional;
    /** Cierre del suceso (T1-30). Que cerrado no cambie más es una decisión nuestra: ningún artículo lo pide. */
    cerrado_en: InstanteOpcional;
    cerrado_por: Opcional<string>;
    /** REQ-RED-001: la ubicación cae fuera de la concesión a la fecha del suceso (`ConsultasDeRed.tramo`). */
    fuera_de_la_concesion: Generated<boolean>;
    /** Tramo concesionado que contiene la ubicación a la fecha del suceso; null si está fuera. */
    tramo_id: Opcional<string>;
    incendio: Generated<boolean>;
    derrame: Generated<boolean>;
    dano_ambiental: Generated<boolean>;
    no_conformidad: Opcional<NoConformidad>;
    /** Ids de los once datos mínimos que faltan sin «no aplica» fundado (REQ-SUC-001). */
    datos_faltantes: ColumnType<DatoMinimoId[], DatoMinimoId[] | undefined, DatoMinimoId[]>;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Reservada (Ley 25.326): solo la lee el caso de uso auditado (T1-86). */
  "sucesos.personas_del_suceso": DelSuceso & {
    rol: RolDePersona;
    nombre: Opcional<string>;
    documento: Opcional<string>;
    legajo: Opcional<string>;
    contacto: Opcional<string>;
    /** 0011 (T1-29). */
    domicilio: Opcional<string>;
    lesiones: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  "sucesos.relojes_del_suceso": DelSuceso & {
    clave: string;
    tipo: TipoDeReloj;
    inicio: Instante;
    vence: Instante;
    cumplido_en: InstanteOpcional;
    descartado_en: InstanteOpcional;
    fundamento_del_descarte: Opcional<string>;
    registrado_en: Automatico;
    actualizado_en: Automatico;
    /** Hora de carga del cumplimiento y del descarte: las pone la base (0018, T1-141; REQ-SUC-034). */
    cumplimiento_registrado_en: Generated<Date | null>;
    descarte_registrado_en: Generated<Date | null>;
    /** Hora en que la tarea dejó o encontró la alerta «vencido» del reloj: sale del índice por cursor (0024, T1-324). */
    alertado_vencido_en: Generated<Date | null>;
    /**
     * La hora declarada de un envío retroactivo con la evidencia de cada destino, si cae en plazo y la del registro no
     * (vencimiento inclusivo), a validar por otro usuario (0029, T1-172; contrato 24.3.1). Mientras está, el reloj no cuenta como cumplido ni como vencido.
     */
    a_validar_en: InstanteOpcional;
  };
  "sucesos.avisos_del_suceso": DelSuceso & {
    tipo: TipoDeAviso;
    destino: string;
    motivo: string;
    norma: string;
    obligatorio: boolean;
    jurisdiccion: Opcional<string>;
    destinatario: Opcional<string>;
    canal: Opcional<string>;
    enviado_en: InstanteOpcional;
    huella: Opcional<string>;
    /** La validación de Seguridad Operacional que cita un aviso externo que no va a una autoridad (0009). */
    validacion_id: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  "sucesos.comunicaciones_del_suceso": DelSuceso & {
    tipo: TipoDeComunicacion;
    destinatario: string;
    canal: string;
    asunto: string;
    texto: string;
    /** SHA-256 del texto: la constancia de lo enviado. Ni el texto ni la huella cambian. */
    huella: string;
    /** Destino de la derivación al que fue y su papel (0016, T1-73); null en las filas de antes. */
    destino: Opcional<string>;
    papel: Opcional<PapelDelDestino>;
    enviada_en: InstanteOpcional;
    constancia: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Uno por suceso: lo que se presenta a Seguridad Operacional (REQ-SUC-008). */
  "sucesos.expedientes_del_suceso": DelSuceso & {
    /** SO-001 IV.4.5 y SO-PE-001 V.5: con un tren de un operador, el acta conjunta. */
    con_operador: ColumnType<boolean, boolean | undefined, boolean>;
    /** SO-PE-001 V.3.7: con daños, la planilla /04. */
    con_danos: ColumnType<boolean, boolean | undefined, boolean>;
    paso_a_nivel: Opcional<"regular" | "cruce_irregular">;
    /** La empresa operadora del suceso: solo un usuario suyo firma por el operador (SO-PE-001 V.5). */
    empresa_operadora: Opcional<string>;
    version: ColumnType<number, number | undefined, number>;
    /** Una sola vez: después el expediente no cambia. */
    presentado_en: InstanteOpcional;
    presentado_por: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Inalterable: el tipo no cambia; el contenido va en sus versiones. */
  "sucesos.documentos_del_suceso": DelSuceso & {
    tipo: TipoDeDocumento;
    /** La pone la base según el tipo (/03 y denuncia; Ley 25.326): su contenido no sale por las rutas generales. */
    reservado: ColumnType<boolean, never, never>;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /** Consecutivas desde 1; una versión con firmas no se modifica (corregir es agregar la siguiente). */
  "sucesos.versiones_de_documento": DelSuceso & {
    documento_id: string;
    numero: number;
    contenido: Json<Record<string, unknown>>;
    /** SHA-256 del contenido o del archivo: lo que firman las firmas. */
    huella: string;
    archivo_clave: Opcional<string>;
    archivo_version: Opcional<string>;
    /** Obligatorio desde la segunda versión. */
    motivo: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Inalterable: sobre la versión vigente y con su huella. */
  "sucesos.firmas_de_documento": DelSuceso & {
    version_id: string;
    firmante: Firmante;
    huella: string;
    firmado_por: string;
    /**
     * El cargo con el que firmó, como lo ocupaba quien firmó (`textoDeCargo` de `@crm/identidad`; ADR 0013). Nulo solo
     * en las firmas anteriores a T1-91: toda firma nueva lo exige (migración 0017).
     */
    cargo_ocupado: Opcional<string>;
    firmado_en: Automatico;
  };
  /** Pedido de informe al agente (SO-PE-001/06): solo id y notificación; lo reservado va aparte. Inalterable. */
  "sucesos.pedidos_de_informe": DelSuceso & {
    notificado_en: Instante;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /** Reservada (Ley 25.326): el agente y lo que se le pregunta. Solo la lee la lectura auditada (T1-87). */
  "sucesos.pedidos_de_informe_reservados": Conservacion & {
    pedido_id: string;
    suceso_id: string;
    agente_nombre: Opcional<string>;
    agente_legajo: Opcional<string>;
    contenido: Json<Record<string, unknown>>;
    huella: string;
  };
  /** Descargo firmado del agente (SO-PE-001/07): solo ids y horas. Uno por pedido; inalterable. */
  "sucesos.descargos_de_pedido": DelSuceso & {
    pedido_id: string;
    firmado_en: Instante;
    recibido_en: Instante;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /** Reservada (Ley 25.326): lo que responde el agente. Solo la lee la lectura auditada (T1-87). */
  "sucesos.descargos_reservados": Conservacion & {
    descargo_id: string;
    suceso_id: string;
    contenido: Json<Record<string, unknown>>;
    huella: string;
  };
  /** Orden de relevamiento o de cierre después de un accidente en el paso (SO-PE-001 V.3.3.2 a V.3.3.4). */
  "sucesos.ordenes_de_paso_del_suceso": DelSuceso & {
    orden: "relevamiento" | "cierre";
    emitida_en: Automatico;
    registrado_por: string;
  };
  /** Cierre del cruce irregular con su constancia de escribano (SO-PE-001 V.3.3.4). Uno por suceso. */
  "sucesos.cierres_de_cruce_del_suceso": DelSuceso & {
    cruce_id: Opcional<string>;
    cerrado_en: Instante;
    documento_id: string;
    registrado_por: string;
    registrado_en: Automatico;
  };
  "sucesos.medidas_del_suceso": DelSuceso & {
    origen: OrigenDeMedida;
    /** Obligatoria si el origen es «otra_autoridad». */
    autoridad: Opcional<string>;
    descripcion: string;
    responsable: string;
    vence: Fecha;
    estado: ColumnType<EstadoDeMedida, EstadoDeMedida | undefined, EstadoDeMedida>;
    cumplida_en: InstanteOpcional;
    verificada_en: InstanteOpcional;
    evaluacion_de_eficacia: Opcional<string>;
    /** El informe de investigación del que sale (solo las de origen «investigacion»; 0012, T1-30). */
    informe_id: Opcional<string>;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Inalterable: el archivo está en `@crm/archivos`; acá su referencia exacta, su huella y su origen. */
  "sucesos.evidencias_del_suceso": DelSuceso & {
    documento_id: Opcional<string>;
    medida_id: Opcional<string>;
    clave: string;
    version_archivo: string;
    huella: string;
    tipo: string;
    tamano: ColumnType<string, string | number, string | number>;
    nombre_de_archivo: Opcional<string>;
    descripcion: Opcional<string>;
    /** Identificador (`usuario:…`, `dispositivo:…`), nunca un nombre. */
    autor: string;
    capturada_en: Instante;
    origen_de_captura: OrigenDeCaptura;
    cargada_por: string;
    cargada_en: Automatico;
  };
  /** Cada revisión del PRE es una versión (REQ-SUC-019 y REQ-SUC-020): lo revisado no cambia, la comunicación se completa una vez. */
  "sucesos.versiones_del_pre": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    numero: number;
    titulo: string;
    referencia_documento: string;
    revisada_el: Fecha;
    motivo: string;
    responsable: string;
    vigente_desde: Fecha;
    cambios_atendidos: ColumnType<string[], string[] | undefined, string[]>;
    comunicada_el: ColumnType<Date | string | null, string | null | undefined, string | null>;
    constancia_cnrt: Opcional<string>;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Inalterable: la constancia de la coordinación con un operador. */
  "sucesos.coordinaciones_del_pre": Conservacion & {
    id: string;
    version_id: string;
    empresa_id: string;
    linea: string;
    operador: string;
    coordinada_el: Fecha;
    constancia: string;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /** Inalterable: pendiente de revisión mientras ninguna versión lo atienda. */
  "sucesos.cambios_significativos_del_pre": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    tipo: TipoDeCambio;
    descripcion: string;
    ocurrido_el: Fecha;
    registrado_por: string;
    registrado_en: Automatico;
  };
  "sucesos.simulacros_del_pre": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    km: Numero;
    fecha: Fecha;
    escenario: string;
    participantes: Json<Participante[]>;
    resultados: string;
    acciones: Json<AccionDerivada[]>;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Reservada (Ley 25.326): padrón del personal operativo y jerárquico que se capacita en el PRE. */
  "sucesos.personal_del_pre": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    legajo: string;
    nombre: string;
    categoria: CategoriaDePersonal;
    activo: ColumnType<boolean, boolean | undefined, boolean>;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  "sucesos.capacitaciones_del_pre": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    fecha: Fecha;
    contenido: string;
    instructor: string;
    /** Legajos (reservado). */
    asistentes: string[];
    constancia: string;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Inalterable: uno por empresa, línea, tipo, estado y referencia. */
  "sucesos.avisos_del_pre": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    tipo: "revision" | "simulacro" | "capacitacion";
    estado: "por_vencer" | "vencido" | "sin_capacitacion";
    referencia: string;
    detalle: Json<Record<string, unknown>>;
    registrado_en: Automatico;
  };
  /** Inalterable (0009, T1-27): la validación de Seguridad Operacional de un texto para un destino externo. */
  "sucesos.validaciones_de_difusion": DelSuceso & {
    destino: string;
    huella: string;
    validado_por: string;
    validado_en: Automatico;
  };
  /** Datos maestros por empresa, línea y ramal (0009, T1-27; REQ-SUC-023). */
  "sucesos.contactos_de_emergencia": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    tipo: TipoDeContacto;
    /** El servicio u oficina: institucional, nunca una persona. */
    denominacion: string;
    telefono: string;
    canal_alternativo: Opcional<string>;
    provincia: Opcional<string>;
    departamento: Opcional<string>;
    municipio: Opcional<string>;
    activo: Generated<boolean>;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  "sucesos.recursos_de_auxilio": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    tipo: TipoDeRecurso;
    descripcion: string;
    base: string;
    base_km: Numero;
    estado: EstadoDeRecurso;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Inalterable: una por reloj de 24 h y estado. */
  "sucesos.alertas_de_reloj_del_suceso": DelSuceso & {
    reloj_id: string;
    estado: "por_vencer" | "vencido";
    avisado_en: Automatico;
  };
  /**
   * Inalterable: una por suceso (0010, T1-28; REQ-SUC-005 y REQ-SUC-033). La interrupción, si la hubo, va del suceso a
   * la normalización; `duracion_minutos` la calcula la base.
   */
  "sucesos.normalizaciones_del_suceso": DelSuceso & {
    normalizado_en: Instante;
    interrupcion_desde: InstanteOpcional;
    interrupcion_hasta: InstanteOpcional;
    duracion_minutos: ColumnType<number | null, never, never>;
    danos_en_la_via: boolean;
    boletin_de_precaucion: Opcional<string>;
    fundamento_sin_precaucion: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /**
   * Informe de la investigación interna, uno por suceso (0012, T1-30; REQ-SUC-009): firmado no cambia más.
   * `causas` es un arreglo de textos.
   */
  "sucesos.informes_de_investigacion": DelSuceso & {
    causas: Json<string[]>;
    conclusiones: Opcional<string>;
    fundamento_sin_medidas: Opcional<string>;
    version: Generated<number>;
    firmado_por: Opcional<string>;
    firmado_en: InstanteOpcional;
    huella: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /**
   * La intención de carga de una evidencia, confirmada antes de subir el archivo (0022, T1-129; REQ-SUC-010): una sin
   * evidencia con su id es un archivo huérfano. Cuenta para el límite de cargas. Inalterable.
   */
  "sucesos.cargas_de_evidencia": DelSuceso & {
    medida_id: Opcional<string>;
    clave: string;
    tipo: string;
    tamano: ColumnType<string, string | number, string | number>;
    huella: string;
    cargada_por: string;
    iniciada_en: Instante;
  };
  /**
   * La marca de la conciliación de una carga sin evidencia, una por carga (0025, T1-334; REQ-SUC-010): `huerfana` (el
   * archivo está en el almacén, con la versión y la huella encontradas), `fallida` (no está) o `asentada` (la evidencia
   * apareció mientras se conciliaba). Inalterable.
   */
  "sucesos.conciliaciones_de_cargas_de_evidencia": Conservacion & {
    carga_id: string;
    suceso_id: string;
    estado: EstadoDeConciliacionDeCarga;
    motivo: MotivoDeConciliacionDeCarga;
    version_encontrada: Opcional<string>;
    huella_encontrada: Opcional<string>;
    conciliada_en: Instante;
  };
  /**
   * El cursor de la conciliación de las cargas, una sola fila (0026, T1-346; REQ-SUC-010): la última carga que miró la
   * corrida; nulo, la próxima empieza por la primera. Estado técnico de la tarea: se actualiza y no se audita.
   */
  "sucesos.cursor_de_la_conciliacion_de_cargas": {
    unica: ColumnType<boolean, boolean | undefined, never>;
    carga_id: string | null;
    conservar_hasta: ColumnType<string, string | undefined, string>;
  };
  /**
   * El candado de la verificación del expediente, una fila por suceso (0022, T1-129; REQ-SUC-010): la tiene `verificacion`
   * hasta `vence_en`. Se suelta poniendo `vence_en` en la hora de la base; no se borra.
   */
  "sucesos.verificaciones_del_expediente": Conservacion & {
    suceso_id: string;
    verificacion: string;
    tomada_en: Instante;
    vence_en: Instante;
  };
  /**
   * El informe emitido cuya emisión ya se auditó y publicó, uno por informe (0023, T1-144; REQ-SUC-034). Inalterable.
   */
  "sucesos.informes_registrados": Conservacion & {
    informe_id: string;
    empresa_id: string;
    linea: string | null;
    registrado_en: Automatico;
  };
  /** El aviso de la medida vencida sin cumplir, uno por medida (0012, T1-30; REQ-SUC-013). Inalterable. */
  "sucesos.alertas_de_medida": DelSuceso & {
    medida_id: string;
    avisado_en: Automatico;
  };
  /**
   * Daño por terceros, uno por suceso (0013, T1-31; REQ-SUC-027; contrato 9.3.3): la reconstrucción solo avanza y la
   * planilla /04 firmada no cambia.
   */
  "sucesos.danos_de_terceros": DelSuceso & {
    descripcion: string;
    reconstruccion: ColumnType<EstadoDeReconstruccion, EstadoDeReconstruccion | undefined, EstadoDeReconstruccion>;
    reconstruccion_iniciada_en: InstanteOpcional;
    reconstruccion_cerrada_en: InstanteOpcional;
    planilla_inicio: InstanteOpcional;
    planilla_fin: InstanteOpcional;
    firmado_por: Opcional<string>;
    firmado_en: InstanteOpcional;
    huella: Opcional<string>;
    /**
     * El cargo con el que se firmó la planilla /04, como lo ocupaba quien firmó (0027, T1-240; ADR 0013): `jefe_up`,
     * `jefe_up@linea` o `jefe_up@linea/ramal`. Nulo sin firmar o en las planillas firmadas antes de exigirlo.
     */
    cargo_ocupado: Opcional<string>;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Automatico;
    actualizado_en: Automatico;
  };
  /** Un bien afectado por el daño, por ramal y km (0013). Inalterable. */
  "sucesos.bienes_afectados_del_dano": DelSuceso & {
    dano_id: string;
    tipo: TipoDeBien;
    descripcion: string;
    ramal: string;
    km: Numero;
    /** 0021 (T1-137): fuera de la concesión a la fecha del suceso se registra igual, marcado y sin tramo. */
    fuera_de_la_concesion: Generated<boolean>;
    tramo_id: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /** Un renglón de la planilla SO-PE-001/04 (0013): importes como texto con dos decimales. Inalterable. */
  "sucesos.costos_del_dano": DelSuceso & {
    dano_id: string;
    area: AreaDeLaPlanilla;
    rubro: string;
    cantidad: Numero;
    unidad: string;
    precio_unitario: Numero;
    total: Numero;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /** Arrollamiento con el conductor identificado, uno por suceso (0013; REQ-SUC-026). Inalterable. */
  "sucesos.arrollamientos_del_suceso": DelSuceso & {
    persona_id: string;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /** El convenio de pasajeros del suceso, uno por suceso (0014, T1-32; REQ-SUC-028). Inalterable. */
  "sucesos.vinculos_con_convenio": DelSuceso & {
    convenio: string;
    tren: string;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /** Demanda o reclamo con el plazo de su convenio y el aviso, que se completa una vez (0014; REQ-SUC-029). */
  "sucesos.demandas_del_suceso": DelSuceso & {
    vinculo_id: string;
    tipo: TipoDeDemanda;
    referencia: string;
    recibida_en: Instante;
    plazo: PlazoDeConvenio;
    aviso_enviado_en: InstanteOpcional;
    aviso_medio: Opcional<MedioDeAviso>;
    aviso_destinatario: Opcional<string>;
    copia_nombre: Opcional<string>;
    copia_huella: Opcional<string>;
    constancia_referencia: Opcional<string>;
    constancia_huella: Opcional<string>;
    aviso_registrado_por: Opcional<string>;
    aviso_registrado_en: InstanteOpcional;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /**
   * Que el parte de un día o el registro de un semestre se remitió a la CNRT (0015, T1-36; REQ-SUC-014 y REQ-SUC-018).
   * Lo escribe el envío con constancia (T1-72); la alerta del día sin parte y el reloj de remisión lo leen. Desde 0031
   * apunta al documento emitido, con su huella. Inalterable.
   */
  "sucesos.envios_a_la_cnrt": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    tipo: DocumentoRemitido;
    /** `AAAA-MM-DD` del parte o el número del semestre, como texto. */
    periodo: string;
    enviado_en: Instante;
    documento_id: string;
    huella: string;
    canal: string;
    /** Reservados en las exportaciones (Ley 25.326): pueden nombrar a una persona. */
    destinatario: string;
    constancia: string;
    /** El archivo que prueba el envío: los cuatro o ninguno. */
    archivo_clave: Opcional<string>;
    archivo_version: Opcional<string>;
    archivo_huella: Opcional<string>;
    archivo_tipo: Opcional<string>;
    registrado_por: string;
    registrado_en: Automatico;
  };
  /**
   * Cada parte diario o registro semestral emitido (0031, T1-72; REQ-SUC-014, REQ-SUC-015 y REQ-SUC-018). El `id` es el del
   * informe: `informes.emitidos` guarda los datos con los que se generó y dónde está el PDF. Inalterable.
   */
  "sucesos.documentos_a_la_cnrt": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    tipo: DocumentoRemitido;
    periodo: string;
    plantilla: string;
    version_plantilla: number;
    corte: Instante;
    huella: string;
    /** Los ids de los sucesos que lleva. */
    sucesos: Json<string[]>;
    textos_reservados: Json<TextoReservado[]>;
    emitido_por: string;
    emitido_en: Instante;
  };
  /** La decisión sobre un envío cargado tarde con una hora declarada en plazo (0031, T1-72). Una por envío; inalterable. */
  "sucesos.validaciones_de_envio_a_la_cnrt": Conservacion & {
    id: string;
    envio_id: string;
    empresa_id: string;
    linea: string;
    decision: DecisionSobreElEnvio;
    /** Texto libre: `reservado` en las exportaciones (Ley 25.326). */
    fundamento: string;
    cargo_ocupado: string;
    decidida_por: string;
    decidida_en: Instante;
    /** El rechazo del período que tuvo a la vista quien decidió después (0034, T1-474). Una sola decisión por rechazo. */
    rechazo_anterior_id: Opcional<string>;
  };
  /** Que un envío no valía (0032, T1-452; REQ-SUC-014 y REQ-SUC-018). Una por envío, que queda; inalterable. */
  "sucesos.anulaciones_de_envio_a_la_cnrt": Conservacion & {
    id: string;
    envio_id: string;
    /** La decisión que tenía el envío al anularlo, si la había. */
    validacion_id: Opcional<string>;
    empresa_id: string;
    linea: string;
    /** La ve la CNRT (0034, T1-474). La base la exige al agregar; null, «sin dato», solo en las anteriores. */
    causa: ColumnType<CausaDeAnulacion | null, CausaDeAnulacion, never>;
    /** Texto libre: `reservado` en las exportaciones (Ley 25.326). */
    motivo: string;
    anulado_por: string;
    anulado_en: Instante;
  };
  /**
   * El aviso de un parte sin enviar o de un registro por vencer o vencido, uno por estado (0015) y por anulación que dejó al
   * período sin envío (0032). Inalterable.
   */
  "sucesos.alertas_de_remision": Conservacion & {
    id: string;
    empresa_id: string;
    linea: string;
    tipo: DocumentoRemitido;
    periodo: string;
    estado: EstadoDeRemision;
    anulacion_id: Opcional<string>;
    vence: Instante;
    avisado_en: Instante;
  };
  /**
   * Lo que la estadística por convenio suma del suceso, al vincularlo y después de cada edición que lo cambia (0018,
   * T1-141; REQ-SUC-028). La estadística a un corte usa la última foto registrada hasta el corte. Inalterable.
   */
  "sucesos.datos_del_vinculo": DelSuceso & {
    secuencia: Generated<string>;
    vinculo_id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    clase: Clase;
    gravedad: Gravedad;
    hora_suceso: Instante;
    victimas_fatales: number;
    heridos_graves: number;
    heridos_leves: number;
    registrado_en: Instante;
  };
  /**
   * La evidencia del suceso con su huella que prueba el envío de una comunicación a un destino (0028, T1-172;
   * contrato 24.3.1): en el envío o después. Inalterable.
   */
  "sucesos.constancias_de_comunicacion": DelSuceso & {
    comunicacion_id: string;
    evidencia_id: string;
    momento: "envio" | "posterior";
    asociada_por: string;
    asociada_en: Instante;
  };
  /** Cada cumplimiento de un reloj por una comunicación, con su motivo; el vigente está en el reloj (0028). */
  "sucesos.cumplimientos_de_reloj": DelSuceso & {
    secuencia: Generated<string>;
    reloj_id: string;
    cumplido_en: Instante;
    motivo: MotivoDelCumplimiento;
    comunicacion_tipo: string;
    registrado_por: string;
    registrado_en: Instante;
  };
  /**
   * La decisión de otro usuario, con el cargo de Jefe de UP, sobre un envío retroactivo a validar (0030, T1-358;
   * contrato 24.3.1). Una por envío; inalterable.
   */
  "sucesos.validaciones_de_comunicacion": DelSuceso & {
    comunicacion_id: string;
    decision: DecisionSobreElEnvio;
    /** Texto libre: `reservado` en las exportaciones (Ley 25.326). */
    fundamento: string;
    cargo_ocupado: string;
    decidida_por: string;
    decidida_en: Instante;
  };
  /**
   * Los textos que la auditoría referencia por su id sin copiarlos: el valor anterior de uno que se editó, el motivo de un
   * acceso (0033, T1-473; Ley 25.326) y el de una corrección (0035, T1-442). Del suceso, o de una empresa y una línea. Inalterable.
   */
  "sucesos.textos_de_la_auditoria": Conservacion & {
    id: string;
    tipo:
      | "valor_anterior"
      | "acceso"
      | "motivo_de_correccion"
      | "fundamento_de_descarte"
      | "motivo_de_reserva"
      | "motivo_de_envio_en_claro";
    /** El recurso del registro de auditoría que nombra la fila. */
    recurso: string;
    /** Dónde estaba el texto en ese registro: su ruta en `antes`, o el campo del pedido. */
    campo: string;
    /** Texto libre: `reservado` en las exportaciones (Ley 25.326). */
    texto: string;
    suceso_id: Opcional<string>;
    empresa_id: Opcional<string>;
    linea: Opcional<string>;
    ramal: Opcional<string>;
    registrado_por: string;
    registrado_en: Generated<Date>;
  };
  /**
   * Las huellas que la auditoría compromete con sal, sin mostrarlas (0036, T1-501; Ley 25.326): las de una exportación hecha
   * con los datos reservados y la de los datos del registro semestral. Toda la tabla es `reservado`. Inalterable; la aplicación
   * solo agrega.
   */
  "sucesos.huellas_de_la_auditoria": Conservacion & {
    id: string;
    /** El recurso del registro de auditoría que nombra la fila. */
    recurso: string;
    /** 32 bytes al azar en hexadecimal, distintos por fila. */
    sal: string;
    /** Nombre → SHA-256. */
    huellas: Json<Record<string, string>>;
    registrado_por: string;
    registrado_en: Generated<Date>;
  };
  /**
   * Qué texto se reservó a mano en un documento para la CNRT, o cuál volvió a salir, quién y cuándo (0038, T1-494; Ley 25.326).
   * Toda la tabla es `reservado`; el motivo está en `textos_de_la_auditoria`. Inalterable; la aplicación solo agrega.
   */
  "sucesos.reservas_a_mano": DelSuceso & {
    /** El orden en que se guardaron: de un mismo texto vale la última decisión. */
    orden: GeneratedAlways<string>;
    documento_id: string;
    campo: CampoReservable;
    medida_id: Opcional<string>;
    informe_id: Opcional<string>;
    version_del_texto: number;
    /** SHA-256 del texto: dice cuál de las causas del informe es, sin copiarla. */
    huella_del_texto: string;
    en_claro: boolean;
    motivo_id: string;
    reservado_por: string;
    reservado_en: Instante;
  };
  /**
   * Qué cambió cada corrección de la ubicación de un suceso (0035, T1-442): sale en el expediente también sin los reservados.
   * El motivo está en `textos_de_la_auditoria` y quién corrigió, en la auditoría. Inalterable; la aplicación solo agrega.
   */
  "sucesos.correcciones_de_ubicacion": DelSuceso & {
    /** La versión con la que quedó el suceso. */
    version: number;
    fuera_de_la_concesion_anterior: boolean;
    fuera_de_la_concesion_nueva: boolean;
    tramo_anterior: Opcional<string>;
    tramo_nuevo: Opcional<string>;
    corregido_en: Generated<Date>;
  };
  /**
   * Qué cambió de un suceso desde el alta (0039, T1-496), una fila por dato: sale en el expediente también sin los reservados,
   * sin el motivo ni quién. Inalterable; la aplicación solo agrega. Los campos, en `dominio/cambiosDelSuceso.ts`.
   */
  "sucesos.cambios_del_suceso": DelSuceso & {
    /** La versión con la que quedó el suceso. */
    version: number;
    campo: string;
    /** Falso: el dato es reservado o lo escribe una persona, y los dos valores públicos van nulos. */
    con_valores: boolean;
    valor_anterior: Opcional<string>;
    valor_nuevo: Opcional<string>;
    /** Lo que se escribe a mano (`CON_VALORES_RESERVADOS`): sale solo con los datos reservados (Ley 25.326). */
    valor_anterior_reservado: Opcional<string>;
    valor_nuevo_reservado: Opcional<string>;
    cambiado_en: Generated<Date>;
  };
};
