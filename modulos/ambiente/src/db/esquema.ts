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

/** Archivo de respaldo de un documento en el almacén: no cambia nunca (lo rechaza la base). */
type Archivo = {
  documento_clave: string;
  documento_version: string;
  documento_huella: string;
  documento_tipo: string;
  documento_tamano: ColumnType<string, number, never>;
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
  "ambiente.versiones_sgas": Archivo & {
    id: string;
    empresa_id: string;
    numero: number;
    vigente_desde: Fecha;
    responsable: string;
    normas_de_referencia: string[];
    presentada_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    registrada_por: string;
    registrada_en: Instante;
    conservar_hasta: Fecha;
    version: Generated<number>;
    actualizado_en: Instante;
  };
  /** Presentaciones a la AC de una versión de la línea de base o del SGAS: inalterables (0011-presentaciones-a-la-ac.sql). */
  "ambiente.presentaciones_ac": {
    id: string;
    empresa_id: string;
    objeto: "linea_de_base" | "sgas";
    linea: string | null;
    version_linea_base_id: string | null;
    version_sgas_id: string | null;
    numero: number;
    huella: string;
    presentada_en: Instante;
    medio: string;
    referencia: string;
    documento_clave: string | null;
    documento_version: string | null;
    documento_huella: string | null;
    documento_tipo: string | null;
    documento_tamano: ColumnType<string | null, number | null | undefined, never>;
    registrada_por: string;
    registrada_en: Instante;
    conservar_hasta: Fecha;
  };
  "ambiente.licencias": Archivo & {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string | null;
    alcance: string;
    objeto: string;
    objeto_clave: string;
    autoridad: string;
    numero: string;
    emitida_el: Fecha;
    vence_el: Fecha;
    aviso_dias_antes: number;
    registrada_por: string;
    registrada_en: Instante;
    conservar_hasta: Fecha;
    version: Generated<number>;
    actualizado_en: Instante;
  };
  "ambiente.legajos_ambientales": {
    id: string;
    empresa_id: string;
    linea: string | null;
    ramal: string | null;
    razon_social: string;
    /** 11 dígitos, sin guiones. */
    cuit: string;
    tipo: string;
    registrado_por: string;
    registrado_en: Instante;
    conservar_hasta: Fecha;
    version: Generated<number>;
    actualizado_en: Instante;
  };
  "ambiente.documentos_legajo": Archivo & {
    id: string;
    empresa_id: string;
    legajo_id: string;
    tipo: string;
    descripcion: string;
    emitido_el: Fecha | null;
    vence_el: Fecha;
    aviso_dias_antes: number;
    registrado_por: string;
    registrado_en: Instante;
    conservar_hasta: Fecha;
  };
  "ambiente.asignaciones_legajo": {
    id: string;
    empresa_id: string;
    legajo_id: string;
    destino: string;
    objeto: string;
    linea: string | null;
    ramal: string | null;
    habilitado: boolean;
    faltantes: string[];
    vencidos: string[];
    asignado_por: string;
    asignado_en: Instante;
    conservar_hasta: Fecha;
  };
  "ambiente.avisos_vencimiento": {
    id: string;
    empresa_id: string;
    linea: string | null;
    ramal: string | null;
    clase: string;
    documento_id: string;
    estado: string;
    vence_el: Fecha;
    avisado_en: Instante;
    conservar_hasta: Fecha;
  };
  "ambiente.avisos_reloj_sgas": {
    id: string;
    empresa_id: string;
    estado: string;
    vence: Instante;
    avisado_en: Instante;
    conservar_hasta: Fecha;
  };
  "ambiente.pasivos_detectados": {
    id: string;
    /** Inmutable: la base rechaza el cambio (contrato 7.2.10.2). */
    empresa_id: string;
    linea: string;
    ramal: string;
    km_inicio: Numero;
    km_fin: Numero;
    tipo: string;
    descripcion: string;
    detectado_en: Instante;
    clasificacion: string | null;
    fundamento: string | null;
    pasivo_linea_base_id: string | null;
    version_linea_base_id: string | null;
    clasificado_por: string | null;
    clasificado_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    /** Vencimiento del aviso a la AC del preexistente no conocido (REQ-AMB-007). */
    aviso_vence_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.remediaciones_pasivos": {
    id: string;
    /** Inmutable: la base rechaza el cambio (contrato 7.2.10.2). */
    empresa_id: string;
    /** Los del pasivo detectado: lo siguen si se mueve. */
    linea: string;
    ramal: string;
    pasivo_detectado_id: string;
    responsable: string;
    acciones: string;
    fecha_comprometida: Fecha;
    requiere_informe: boolean;
    estado: ColumnType<string, string | undefined, string>;
    /** Solo de una remediación «remediada»: lo remediado no cambia (lo rechaza la base). */
    remediado_el: ColumnType<Date | string | null, string | null | undefined, string | null>;
    observaciones_del_cierre: string | null;
    cerrado_por: string | null;
    cerrado_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.evidencias_remediacion": {
    id: string;
    empresa_id: string;
    remediacion_id: string;
    orden: number;
    clase: string;
    descripcion: string | null;
    clave: string;
    version_archivo: string;
    huella: string;
    tipo: string;
    tamano: ColumnType<string, number, never>;
    tomada_en: ColumnType<Date | null, Date | string | null, never>;
    lat: number | null;
    lon: number | null;
    origen_fecha: Origen | null;
    origen_posicion: Origen | null;
    conservar_hasta: Fecha;
    subida_en: Instante;
  };
  "ambiente.avisos_remediacion": {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    remediacion_id: string;
    fecha_comprometida: Fecha;
    avisado_en: Instante;
    conservar_hasta: Fecha;
  };
  "ambiente.aspectos_inspeccion": {
    catalogo_version: number;
    codigo: string;
    nombre: string;
    orden: number;
    vigente_desde: Fecha;
  };
  "ambiente.inspecciones_ambientales": {
    id: string;
    /** Inmutable: la base rechaza el cambio (contrato 7.2.10.2). */
    empresa_id: string;
    linea: string;
    ramal: string;
    km: Numero;
    sitio: string;
    sitio_nombre: string | null;
    /** Lo constatado (fecha, aspecto, resultado y observaciones) no cambia: lo rechaza la base. */
    realizada_el: Fecha;
    responsable: string;
    ambito: string;
    catalogo_version: number;
    aspecto: string;
    resultado: string;
    observaciones: string | null;
    legajo_id: string | null;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.evidencias_inspeccion": {
    id: string;
    empresa_id: string;
    inspeccion_id: string;
    orden: number;
    descripcion: string | null;
    clave: string;
    version_archivo: string;
    huella: string;
    tipo: string;
    tamano: ColumnType<string, number, never>;
    conservar_hasta: Fecha;
    subida_en: Instante;
  };
  "ambiente.desvios_ambientales": {
    id: string;
    empresa_id: string;
    /** Los de la inspección: la siguen si se mueve. */
    linea: string;
    ramal: string;
    inspeccion_id: string;
    descripcion: string;
    detectado_el: Fecha;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.acciones_correctivas": {
    id: string;
    empresa_id: string;
    /** Los del desvío: lo siguen si se mueve. */
    linea: string;
    ramal: string;
    desvio_id: string;
    analisis_de_causa: string;
    descripcion: string;
    responsable: string;
    fecha_implementacion: Fecha;
    estado: ColumnType<string, string | undefined, string>;
    ronda: ColumnType<number, number | undefined, number>;
    implementada_el: ColumnType<Date | string | null, string | null | undefined, string | null>;
    implementada_por: string | null;
    implementada_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    cerrada_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.evidencias_accion_correctiva": {
    id: string;
    empresa_id: string;
    accion_id: string;
    ronda: number;
    orden: number;
    descripcion: string | null;
    clave: string;
    version_archivo: string;
    huella: string;
    tipo: string;
    tamano: ColumnType<string, number, never>;
    conservar_hasta: Fecha;
    subida_en: Instante;
  };
  "ambiente.verificaciones_eficacia": {
    id: string;
    empresa_id: string;
    accion_id: string;
    ronda: number;
    verificada_el: Fecha;
    verificada_por: string;
    resultado: string;
    observaciones: string | null;
    conservar_hasta: Fecha;
    registrada_en: Instante;
  };
  "ambiente.avisos_accion_correctiva": {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    accion_id: string;
    fecha_implementacion: Fecha;
    avisado_en: Instante;
    conservar_hasta: Fecha;
  };
  "ambiente.incidentes_ambientales": {
    id: string;
    /** Del evento del suceso; inmutable (contrato 7.2.10.2). */
    empresa_id: string;
    /** Los del suceso: lo siguen mientras el incidente está abierto. */
    linea: string;
    ramal: string;
    km: Numero;
    suceso_id: string;
    suceso_numero: string;
    hora_suceso: ColumnType<Date, Date | string, Date | string>;
    origenes: string[];
    estado: ColumnType<string, string | undefined, string>;
    impacto_magnitud: string | null;
    impacto_componentes: string[] | null;
    impacto_descripcion: string | null;
    evaluado_por: string | null;
    evaluado_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    fundamento_cierre: string | null;
    cerrado_por: string | null;
    cerrado_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    suceso_actualizado_en: ColumnType<Date, Date | string, Date | string>;
    conservar_hasta: Fecha;
    version: Generated<number>;
    abierto_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.medidas_contencion": {
    id: string;
    empresa_id: string;
    incidente_id: string;
    descripcion: string;
    responsable: string;
    aplicada_el: Fecha;
    registrada_por: string;
    conservar_hasta: Fecha;
    registrada_en: Instante;
  };
  "ambiente.evidencias_medida_contencion": {
    id: string;
    empresa_id: string;
    medida_id: string;
    orden: number;
    descripcion: string | null;
    clave: string;
    version_archivo: string;
    huella: string;
    tipo: string;
    tamano: ColumnType<string, number, never>;
    conservar_hasta: Fecha;
    subida_en: Instante;
  };
  "ambiente.avisos_seguridad_trabajo": {
    id: string;
    empresa_id: string;
    incidente_id: string;
    avisado_en: ColumnType<Date, Date | string, never>;
    destinatario: string;
    medio: string;
    constancia: string;
    documento_clave: string | null;
    documento_version: string | null;
    documento_huella: string | null;
    documento_tipo: string | null;
    documento_tamano: ColumnType<string | null, number | null, never>;
    registrado_por: string;
    conservar_hasta: Fecha;
    registrado_en: Instante;
  };
  "ambiente.tipos_residuo": { codigo: string; nombre: string; peligroso: boolean; orden: number };
  "ambiente.retiros_residuos": {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    km: Numero;
    obra: string;
    tipo: string;
    peligroso: boolean;
    cantidad: Numero;
    unidad: string;
    retirado_el: Fecha;
    transportista: string;
    destino: string;
    manifiesto: string | null;
    estado: ColumnType<string, string | undefined, string>;
    dispuesto_el: ColumnType<Date | string | null, string | null | undefined, string | null>;
    cerrado_por: string | null;
    cerrado_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    certificado_clave: string | null;
    certificado_version: string | null;
    certificado_huella: string | null;
    certificado_tipo: string | null;
    certificado_tamano: ColumnType<string | null, number | null | undefined, number | null>;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.registros_sociales": Archivo & {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    km: Numero;
    clase: string;
    fecha: Fecha;
    partes: string[];
    asunto: string;
    vence_el: ColumnType<Date | string | null, string | null, string | null>;
    aviso_dias_antes: number;
    documento_clase: string;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.reclamos_comunidad": {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    km: Numero;
    recibido_el: Fecha;
    reclamante: string;
    contacto: string | null;
    canal: string;
    descripcion: string;
    plazo_dias: number;
    responder_antes_del: Fecha;
    estado: ColumnType<string, string | undefined, string>;
    respuesta: string | null;
    respondido_el: ColumnType<Date | string | null, string | null | undefined, string | null>;
    respondido_por: string | null;
    respondido_en: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.avisos_reclamo": {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    reclamo_id: string;
    responder_antes_del: Fecha;
    avisado_en: Instante;
    conservar_hasta: Fecha;
  };
  "ambiente.pedidos_informacion": {
    id: string;
    empresa_id: string;
    linea: string | null;
    ramal: string | null;
    recibido_en: Instante;
    requirente: string;
    referencia: string | null;
    asunto: string;
    plazo_cantidad: number;
    plazo_unidad: string;
    vence_en: Instante;
    conservar_hasta: Fecha;
    version: Generated<number>;
    registrado_por: string;
    registrado_en: Instante;
    actualizado_en: Instante;
  };
  "ambiente.documentos_pedido_informacion": Archivo & {
    id: string;
    empresa_id: string;
    pedido_id: string;
    clase: string;
    descripcion: string;
    origen: string;
    origen_id: string | null;
    conservar_hasta: Fecha;
    vinculado_por: string;
    vinculado_en: Instante;
  };
  /** Comunicación a la AC del pasivo preexistente no conocido: inalterable (0012-comunicaciones-a-la-ac.sql). */
  "ambiente.comunicaciones_pasivo": {
    id: string;
    empresa_id: string;
    linea: string;
    ramal: string;
    pasivo_detectado_id: string;
    texto: string;
    texto_huella: string;
    fotos: ColumnType<unknown, string, never>;
    huella: string;
    enviada_en: Instante;
    medio: string;
    referencia: string;
    aviso_vence_en: Instante;
    a_tiempo: boolean;
    registrada_por: string;
    registrada_en: Instante;
    conservar_hasta: Fecha;
  };
  /** Respuesta a un pedido de información de la AC: inalterable (0012-comunicaciones-a-la-ac.sql). */
  "ambiente.respuestas_pedido_informacion": {
    id: string;
    empresa_id: string;
    linea: string | null;
    ramal: string | null;
    pedido_id: string;
    texto: string;
    texto_huella: string;
    documentos: ColumnType<unknown, string, never>;
    huella: string;
    enviada_en: Instante;
    medio: string;
    referencia: string;
    vence_en: Instante;
    a_tiempo: boolean;
    registrada_por: string;
    registrada_en: Instante;
    conservar_hasta: Fecha;
  };
  /** Los textos que la auditoría referencia sin copiarlos: inalterable (0015-textos-de-la-auditoria.sql). */
  "ambiente.textos_de_la_auditoria": {
    id: string;
    recurso: string;
    campo: string;
    texto: string;
    empresa_id: string;
    registrado_por: string;
    registrado_en: Instante;
    conservar_hasta: Fecha;
  };
  /** Las huellas que la auditoría y los eventos comprometen con sal: inalterable (0015-textos-de-la-auditoria.sql). */
  "ambiente.huellas_de_la_auditoria": {
    id: string;
    recurso: string;
    sal: string;
    /** En la base, jsonb: se escribe como texto. */
    huellas: ColumnType<{ texto: string; conjunto: string }, string, never>;
    empresa_id: string;
    registrado_por: string;
    registrado_en: Instante;
    conservar_hasta: Fecha;
  };
  /** Un pedido con archivos, anotado antes de subirlos: inalterable (0016-envios-con-archivos.sql). */
  "ambiente.envios_con_archivos": {
    id: string;
    operacion: string;
    registro_id: string;
    huella_de_la_clave: string | null;
    sello_del_contenido: string | null;
    empresa_id: string;
    enviado_por: string;
    anotado_en: Instante;
    conservar_hasta: Fecha;
  };
  /** Cada archivo de un envío, con la clave a la que se sube: inalterable (0016-envios-con-archivos.sql). */
  "ambiente.cargas_de_archivos": {
    id: string;
    envio_id: string;
    empresa_id: string;
    orden: number;
    clave: string;
    tipo: string;
    tamano: ColumnType<string, number, never>;
    huella: string;
    conservar_hasta: Fecha;
  };
};
