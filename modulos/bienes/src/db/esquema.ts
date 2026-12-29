// Tipos de Kysely de las tablas del esquema `bienes` (db/migraciones). `numeric` llega de pg como texto (así no pasa
// por coma flotante) y las columnas que no cambian nunca no se pueden escribir en un UPDATE.
import type { ColumnType } from "kysely";
import type {
  EstadoDePedidoDeCierre,
  HallazgoDeFotoPerdida,
  HallazgoDelCierreDeFotos,
} from "../dominio/cierreDeFotos.ts";
import type { EstadoDePdfCerrado, HallazgoDePdf } from "../dominio/cierreDePdf.ts";
import type { EstadoDePedidoDeCongelamiento } from "../dominio/pedidoDeCongelamiento.ts";

type Fija<T> = ColumnType<T, T, never>;

/**
 * T1-135: una foto es una intención de carga hasta que el almacén guarda su archivo; `fallida` si la conciliación
 * encuentra que el archivo no llegó (no ocupa la huella ni el tope).
 */
export type EstadoDeFoto = "pendiente" | "guardada" | "fallida";
/** T1-217: el PDF del acta del inventario inicial o la constancia de envío de una comunicación de su huella. */
export type TipoDePdfDelActa = "acta" | "constancia-de-envio";
/** T1-217: `pendiente` hasta que la transacción del acta la asienta o la conciliación la marca. */
export type EstadoDeIntencionDePdf = "pendiente" | "asentada" | "huerfana" | "fallida";
type Instante = ColumnType<Date, Date | string, Date | string>;
/** Se escribe solo en el alta (puede faltar) y nunca en un UPDATE: el origen en los anexos (REQ-BIE-002). */
type DelAlta<T> = ColumnType<T | null, T | null | undefined, never>;

export type TablasDeBienes = {
  /** La identidad de cada bien, con su ubicación actual. La base rechaza DELETE, TRUNCATE y cambiar la empresa. */
  "bienes.bienes": {
    id: Fija<string>;
    empresa_id: Fija<string>;
    linea: string;
    ramal: string | null;
    version: ColumnType<number, number | undefined, number>;
    registrado_por: Fija<string>;
    registrado_en: Fija<Date | string>;
    actualizado_en: Instante;
    /** Origen en los anexos 1 a 3 del PBCP y marcas de la importación (REQ-BIE-002). La base rechaza cambiarlos. */
    origen_linea: DelAlta<string>;
    origen_anexo: DelAlta<number>;
    origen_pagina: DelAlta<number>;
    origen_fila: DelAlta<number>;
    origen_archivo: DelAlta<string>;
    origen_texto: DelAlta<string>;
    latitud_impresa: DelAlta<string>;
    longitud_impresa: DelAlta<string>;
    clave_de_duplicado: DelAlta<string>;
    duplicado_de: DelAlta<string>;
    sin_ubicar_motivo: DelAlta<string>;
  };
  /** Una versión por cambio. La base solo deja cerrarla una vez (`vigente_hasta`) y nunca borrarla. */
  "bienes.versiones_bien": {
    bien_id: Fija<string>;
    numero: Fija<number>;
    empresa_id: Fija<string>;
    clase: Fija<string>;
    linea: Fija<string>;
    tipo: Fija<string>;
    descripcion: Fija<string>;
    ramal: Fija<string | null>;
    km: Fija<string | number | null>;
    lat: Fija<number | null>;
    lon: Fija<number | null>;
    acto_afectacion_referencia: Fija<string | null>;
    acto_afectacion_fecha: Fija<string | null>;
    tramo_id: Fija<string | null>;
    /** REQ-BIE-002: la fila del anexo no se pudo ubicar; la versión va por línea. */
    sin_ubicar: ColumnType<boolean, boolean | undefined, never>;
    /** REQ-BIE-007: el estado del bien en esta versión (`bueno`, `regular`, `malo` o `fuera_de_servicio`). */
    estado: ColumnType<string | null, string | null | undefined, never>;
    autor: Fija<string>;
    vigente_desde: Fija<Date | string>;
    vigente_hasta: ColumnType<Date | null, Date | string | null | undefined, Date | string>;
  };
  /** REQ-BIE-003: un relevamiento por bien transferido. La empresa y el bien no cambian. */
  "bienes.relevamientos": {
    id: Fija<string>;
    bien_id: Fija<string>;
    empresa_id: Fija<string>;
    existencia: string;
    estado_fisico: string | null;
    estado_juridico: string | null;
    contratos_y_gravamenes: ColumnType<unknown, string, string>;
    fecha: ColumnType<string | null, string | null, string | null>;
    responsable: string | null;
    version: ColumnType<number, number | undefined, number>;
    registrado_por: Fija<string>;
    registrado_en: Fija<Date | string>;
    actualizado_por: string;
    actualizado_en: Instante;
  };
  /** REQ-BIE-004: una ocupación de un inmueble, con su zona y su carácter. */
  "bienes.ocupaciones": {
    id: Fija<string>;
    bien_id: Fija<string>;
    empresa_id: Fija<string>;
    linea: string;
    ramal: string | null;
    zona_poligono: ColumnType<unknown, string | null, string | null>;
    zona_ramal: string | null;
    zona_km_desde: ColumnType<string | null, number | null, number | null>;
    zona_km_hasta: ColumnType<string | null, number | null, number | null>;
    caracter: string;
    detalle: string | null;
    desde: ColumnType<string | null, string | null, string | null>;
    liberada_el: ColumnType<string | null, string | null, string | null>;
    version: ColumnType<number, number | undefined, number>;
    registrada_por: Fija<string>;
    registrada_en: Fija<Date | string>;
    actualizada_por: string;
    actualizada_en: Instante;
  };
  /** REQ-BIE-004: la identidad del ocupante. Tabla `reservado` (Ley 25.326): ninguna ruta de T1-44 la lee. */
  "bienes.ocupantes": {
    ocupacion_id: Fija<string>;
    empresa_id: Fija<string>;
    identidad: string | null;
    registrado_por: Fija<string>;
    registrado_en: Fija<Date | string>;
    actualizado_por: string;
    actualizado_en: Instante;
  };
  /** REQ-BIE-003: avisos del reloj del informe conjunto, uno por empresa, línea y estado. */
  "bienes.avisos_informe_conjunto": {
    id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    estado: Fija<string>;
    vence: Fija<Date | string>;
    sin_relevar: Fija<number>;
    registrado_en: Fija<Date | string>;
  };
  /** REQ-BIE-003: el informe conjunto cerrado, uno por empresa y línea. No cambia ni se borra. */
  "bienes.informes_conjuntos": {
    id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    contenido: ColumnType<unknown, string, never>;
    bienes: Fija<number>;
    en_discrepancia: Fija<number>;
    cerrado_por: Fija<string>;
    cerrado_en: Fija<Date | string>;
  };
  /**
   * T1-133 (contrato 6.3.5): cada bien de un informe cerrado, con la línea y la clase que tenía al cierre. No cambia ni
   * se borra.
   */
  "bienes.bienes_de_informe_conjunto": {
    informe_id: Fija<string>;
    bien_id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    clase: Fija<string>;
  };
  /** REQ-BIE-005: una observación del concesionario sobre el estado de un bien transferido. No cambia. */
  "bienes.observaciones": {
    id: Fija<string>;
    bien_id: Fija<string>;
    empresa_id: Fija<string>;
    texto: Fija<string>;
    anexo_campo: Fija<string>;
    anexo_valor: Fija<string>;
    pide_desafectacion: ColumnType<boolean, boolean | undefined, never>;
    registrada_por: Fija<string>;
    registrada_en: Fija<Date | string>;
  };
  /** REQ-BIE-005: una foto de una observación, con su huella SHA-256, autor y hora de captura. No cambia. */
  "bienes.fotos_de_observacion": {
    id: Fija<string>;
    observacion_id: Fija<string>;
    empresa_id: Fija<string>;
    huella: Fija<string>;
    nombre: Fija<string>;
    autor: Fija<string>;
    capturada_en: Fija<Date | string>;
    registrada_por: Fija<string>;
    registrada_en: Fija<Date | string>;
    /** El orden de carga: lo pone la base. */
    secuencia: ColumnType<string, never, never>;
    /** T1-135: el archivo en el almacén (nulos en las fotos de antes, que eran solo metadatos). */
    archivo_clave: ColumnType<string | null, string, never>;
    /** La versión que devolvió el almacén: se completa una sola vez, al pasar a `guardada`. */
    archivo_version: ColumnType<string | null, never, string>;
    tipo: ColumnType<string | null, string, never>;
    tamano: ColumnType<string | null, number, never>;
    /** `pendiente` (la intención de carga) hasta que el almacén guarda el archivo; después, `guardada` o `fallida`. */
    estado: ColumnType<EstadoDeFoto, EstadoDeFoto | undefined, EstadoDeFoto>;
    /**
     * T1-204: el último intento de carga. Nace igual a `registrada_en` y el reintento de una pendiente lo adelanta; la
     * conciliación cuenta la antigüedad desde acá.
     */
    intentada_en: ColumnType<Date | string, Date | string | undefined, Date | string>;
  };
  /** REQ-BIE-006: el inventario inicial del Acta de TdP, uno por empresa y línea. No cambia ni se borra. */
  "bienes.inventarios_iniciales": {
    id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    informe_conjunto_id: Fija<string>;
    fecha_del_acta: Fija<string>;
    referencia_del_acta: Fija<string>;
    contenido: ColumnType<unknown, string, never>;
    huella: Fija<string>;
    bienes: Fija<number>;
    en_discrepancia: Fija<number>;
    congelado_por: Fija<string>;
    congelado_en: Fija<Date | string>;
    /** ADR 0017 (D): el registro de la auditoría del congelamiento; nulo solo antes de T1-167. */
    auditoria_secuencia: ColumnType<string | null, number, never>;
    auditoria_huella: Fija<string | null>;
    /** T1-476: el pedido y quién lo pidió; nulos solo si se congeló en un solo paso, antes de la 0020. */
    pedido_id: Fija<string | null>;
    pedido_por: Fija<string | null>;
  };
  /** T1-476: el pedido de congelar el inventario inicial. Su único cambio, una vez, es cómo termina. */
  "bienes.pedidos_de_congelamiento": {
    id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    informe_conjunto_id: Fija<string>;
    fecha_del_acta: Fija<string>;
    referencia_del_acta: Fija<string>;
    huella: Fija<string>;
    /** T1-564 (0025). Reservado: el valor al azar del contenido. Nulo solo en los pedidos de antes; uno nuevo lo lleva. */
    sal: ColumnType<string | null, string, never>;
    pedido_por: Fija<string>;
    pedido_en: Fija<Date | string>;
    estado: ColumnType<EstadoDePedidoDeCongelamiento, never, EstadoDePedidoDeCongelamiento>;
    respondido_por: ColumnType<string | null, never, string>;
    respondido_en: ColumnType<Date | string | null, never, Date | string>;
    /** Reservado (Ley 25.326): texto libre de quien rechaza o retira. */
    motivo: ColumnType<string | null, never, string>;
    inventario_id: ColumnType<string | null, never, string>;
  };
  /** REQ-BIE-006 (T1-167): el acta firmada fuera del sistema, con su PDF y quién firmó según el acta. Una por inventario. */
  "bienes.actas_de_inventario_inicial": {
    id: Fija<string>;
    inventario_id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    huella_del_contenido: Fija<string>;
    archivo_clave: Fija<string>;
    archivo_version: Fija<string>;
    archivo_huella: Fija<string>;
    archivo_tamano: ColumnType<string, number, never>;
    constancias: ColumnType<unknown, string, never>;
    cargada_por: Fija<string>;
    cargada_en: Fija<Date | string>;
    auditoria_secuencia: ColumnType<string, number, never>;
    auditoria_huella: Fija<string>;
  };
  /** REQ-BIE-006 (T1-167; contrato 34.3): cada comunicación fehaciente de la huella, con su constancia. */
  "bienes.comunicaciones_de_la_huella": {
    id: Fija<string>;
    inventario_id: Fija<string>;
    acta_id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    medio: Fija<string>;
    destinatarios: Fija<string[]>;
    fecha_de_envio: Fija<string>;
    huella_del_contenido: Fija<string>;
    huella_del_acta: Fija<string>;
    constancia_clave: Fija<string>;
    constancia_version: Fija<string>;
    constancia_huella: Fija<string>;
    constancia_tamano: ColumnType<string, number, never>;
    registrada_por: Fija<string>;
    registrada_en: Fija<Date | string>;
    auditoria_secuencia: ColumnType<string, number, never>;
    auditoria_huella: Fija<string>;
  };
  /**
   * T1-217 (REQ-BIE-006; ADR 0002): la intención de cada PDF del acta y de sus comunicaciones, registrada antes de
   * subirlo. Nace `pendiente`; su único cambio es pasar a `asentada`, `huerfana` o `fallida` (trigger).
   */
  "bienes.intenciones_de_pdf_del_acta": {
    id: Fija<string>;
    inventario_id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    tipo: Fija<TipoDePdfDelActa>;
    documento_id: Fija<string>;
    archivo_clave: Fija<string>;
    huella: Fija<string>;
    tamano: ColumnType<string, number, never>;
    registrada_por: Fija<string>;
    registrada_en: Fija<Date | string>;
    estado: ColumnType<EstadoDeIntencionDePdf, EstadoDeIntencionDePdf | undefined, EstadoDeIntencionDePdf>;
    /** T1-354 (0015): corridas seguidas en que venció la lectura del contenido. Nace en 0; la conciliación suma de a 1. */
    lecturas_vencidas: ColumnType<number, never, number>;
  };
  /** REQ-BIE-007: un reclamo de la AC sobre un bien. La empresa no cambia; no se borra. */
  "bienes.reclamos_de_la_ac": {
    id: Fija<string>;
    bien_id: string;
    empresa_id: Fija<string>;
    linea: string;
    ramal: string | null;
    fecha: string;
    referencia: string;
    descripcion: string;
    /** El estado que constató la AC: dato de la AC, se escribe en el alta y no se cambia. */
    estado_constatado: DelAlta<string>;
    version: ColumnType<number, number | undefined, number>;
    registrado_por: Fija<string>;
    registrado_en: Fija<Date | string>;
    actualizado_por: string;
    actualizado_en: Instante;
  };
  /**
   * REQ-BIE-007 (T1-175; ADR 0017, A + D): el acta de constatación de la AC de un reclamo, con su PDF, el estado que
   * figura en ella y la constancia de quién constató según el acta. Una por reclamo; su huella no se repite.
   */
  "bienes.constataciones_de_reclamo": {
    id: Fija<string>;
    reclamo_id: Fija<string>;
    estado_constatado: Fija<string>;
    constato_nombre: Fija<string>;
    constato_cargo: Fija<string>;
    fecha_de_constatacion: Fija<string>;
    archivo_clave: Fija<string>;
    archivo_version: Fija<string>;
    archivo_huella: Fija<string>;
    archivo_tamano: ColumnType<string, number, never>;
    cargada_por: Fija<string>;
    cargada_en: Fija<Date | string>;
    auditoria_secuencia: ColumnType<string, number, never>;
    auditoria_huella: Fija<string>;
  };
  /** REQ-BIE-007 (T1-175): la confirmación del escudo por una persona distinta de quien cargó el acta. */
  "bienes.confirmaciones_de_constatacion": {
    id: Fija<string>;
    constatacion_id: Fija<string>;
    reclamo_id: Fija<string>;
    confirmada_por: Fija<string>;
    confirmada_en: Fija<Date | string>;
    auditoria_secuencia: ColumnType<string, number, never>;
    auditoria_huella: Fija<string>;
  };
  /**
   * REQ-BIE-007 (T1-369; contrato 9.6.7 y 5.4.2): las constataciones que quedaron anteriores a la TdP que rige al congelar
   * un inventario inicial. Una marca por constatación; no cambia ni se borra.
   */
  "bienes.constataciones_anteriores_a_la_tdp": {
    constatacion_id: Fija<string>;
    inventario_id: Fija<string>;
    fecha_de_la_tdp: Fija<string>;
    cita: Fija<string>;
    marcada_por: Fija<string>;
    marcada_en: Fija<Date | string>;
    auditoria_secuencia: ColumnType<string, number, never>;
    auditoria_huella: Fija<string>;
  };
  /** REQ-BIE-007 (T1-175; contrato 34.3): cada comunicación fehaciente de la huella del acta de constatación. */
  "bienes.comunicaciones_de_constatacion": {
    id: Fija<string>;
    constatacion_id: Fija<string>;
    reclamo_id: Fija<string>;
    medio: Fija<string>;
    destinatarios: Fija<string[]>;
    fecha_de_envio: Fija<string>;
    huella_del_acta: Fija<string>;
    constancia_clave: Fija<string>;
    constancia_version: Fija<string>;
    constancia_huella: Fija<string>;
    constancia_tamano: ColumnType<string, number, never>;
    registrada_por: Fija<string>;
    registrada_en: Fija<Date | string>;
    auditoria_secuencia: ColumnType<string, number, never>;
    auditoria_huella: Fija<string>;
  };
  /**
   * T1-273: la marca de cada rechazo por el límite de cargas de fotos que se auditó (a lo sumo uno por usuario y por
   * ventana). No cambia ni se borra.
   */
  "bienes.rechazos_de_cargas_de_fotos": {
    id: ColumnType<string, never, never>;
    actor: Fija<string>;
    rechazado_en: Fija<Date | string>;
  };
  /**
   * T1-499: los textos que pueden nombrar a una persona y que la auditoría referencia por id sin copiarlos (Ley 25.326;
   * `reservado`). No cambian ni se borran.
   */
  "bienes.textos_de_la_auditoria": {
    id: Fija<string>;
    recurso: Fija<string>;
    campo: Fija<string>;
    texto: Fija<string>;
    empresa_id: Fija<string>;
    registrado_por: Fija<string>;
    registrado_en: ColumnType<Date | string, never, never>;
  };
  /** T1-398: el pedido de cerrar a mano fotos perdidas. Su único cambio, una vez, es la respuesta de otra persona o el retiro. */
  "bienes.pedidos_de_cierre_de_fotos": {
    id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    motivo: Fija<string>;
    cantidad: Fija<number>;
    pedido_por: Fija<string>;
    pedido_en: Fija<Date | string>;
    estado: ColumnType<EstadoDePedidoDeCierre, never, EstadoDePedidoDeCierre>;
    respondido_por: ColumnType<string | null, never, string>;
    respondido_en: ColumnType<Date | string | null, never, Date | string>;
    motivo_del_rechazo: ColumnType<string | null, never, string>;
    /** T1-417: lo retira quien lo pidió, con su motivo. */
    retirado_por: ColumnType<string | null, never, string>;
    retirado_en: ColumnType<Date | string | null, never, Date | string>;
    motivo_del_retiro: ColumnType<string | null, never, string>;
  };
  /** T1-398: cada foto de un pedido de cierre, con lo que respondió el almacén al pedir. No cambia. */
  "bienes.fotos_de_pedido_de_cierre": {
    pedido_id: Fija<string>;
    foto_id: Fija<string>;
    empresa_id: Fija<string>;
    hallazgo: Fija<HallazgoDelCierreDeFotos>;
    /** T1-536: el archivo que está en la clave de la foto. */
    version_encontrada: Fija<string | null>;
    huella_encontrada: Fija<string | null>;
  };
  /** T1-423: una foto `guardada` que ya no está en el almacén, para que alguien la investigue. No cambia. */
  "bienes.fotos_guardadas_perdidas": {
    foto_id: Fija<string>;
    empresa_id: Fija<string>;
    hallazgo: Fija<HallazgoDeFotoPerdida>;
    /** Puede ser de otra empresa que la foto: ninguna ruta lo muestra. */
    registrada_por: Fija<string>;
    registrada_en: Fija<Date | string>;
  };
  /** T1-423: por cada foto de un pedido de cierre, las guardadas perdidas que se saltearon al comprobar el almacén. */
  "bienes.controles_salteados_del_cierre": {
    pedido_id: Fija<string>;
    foto_id: Fija<string>;
    control_id: Fija<string>;
    hallazgo: Fija<HallazgoDeFotoPerdida>;
  };
  /**
   * T1-534: el pedido de cerrar a mano un PDF del acta que quedó `pendiente`. Su único cambio, una vez, es cómo termina.
   * Los motivos son `reservado` (Ley 25.326).
   */
  "bienes.pedidos_de_cierre_de_pdf": {
    id: Fija<string>;
    intencion_id: Fija<string>;
    empresa_id: Fija<string>;
    linea: Fija<string>;
    motivo: Fija<string>;
    hallazgo: Fija<HallazgoDePdf>;
    quedaria: Fija<EstadoDePdfCerrado>;
    version_encontrada: Fija<string | null>;
    huella_encontrada: Fija<string | null>;
    pedido_por: Fija<string>;
    pedido_en: Fija<Date | string>;
    estado: ColumnType<EstadoDePedidoDeCierre, never, EstadoDePedidoDeCierre>;
    /** Quién y cuándo lo confirmó, lo rechazó o lo retiró. */
    respondido_por: ColumnType<string | null, never, string>;
    respondido_en: ColumnType<Date | string | null, never, Date | string>;
    motivo_de_la_respuesta: ColumnType<string | null, never, string>;
  };
  /** T1-534: un PDF `asentada` que ya no está en el almacén, para que alguien lo investigue. No cambia. */
  "bienes.pdfs_asentados_perdidos": {
    intencion_id: Fija<string>;
    empresa_id: Fija<string>;
    hallazgo: Fija<HallazgoDeFotoPerdida>;
    /** Puede ser de otra empresa que el PDF: ninguna ruta lo muestra. */
    registrada_por: Fija<string>;
    registrada_en: Fija<Date | string>;
  };
  /** T1-534: los asentados perdidos que se saltearon al comprobar el almacén de un pedido. No cambia. */
  "bienes.controles_salteados_del_cierre_de_pdf": {
    pedido_id: Fija<string>;
    control_id: Fija<string>;
    hallazgo: Fija<HallazgoDeFotoPerdida>;
  };
};
