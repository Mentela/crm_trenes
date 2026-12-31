// Tipos de Kysely de las tablas del esquema `red_ferroviaria` (db/migraciones). Se escriben solo desde
// `../aplicacion/`, en la transacción del caso de uso que audita y publica. Las fechas (`date`) se leen como texto con
// `::text` y los km (`numeric`) llegan como texto: se pasan a número al salir.
import type { ColumnType, Generated, GeneratedAlways } from "kysely";
import type { TipoDeElementoDadoDeBaja } from "../contratos.ts";
import type { EstadoDelActa } from "../dominio/actaDeTdP.ts";

/** `numeric(9, 3)`: pg lo devuelve como texto. */
type Km = ColumnType<string, string | number, never>;
/** `date`: se escribe 'AAAA-MM-DD'; se lee con `::text` para no pasar por la zona horaria. */
type Fecha = ColumnType<Date | string, string, never>;
/** Los listados del pliego que se importan (`importaciones.listado`). */
type ListadoImportado = "ramales" | "anexo-iii" | "activos-lineales" | "anexo-2" | "pasos-a-nivel";

export type TablasDeRedFerroviaria = {
  "red_ferroviaria.tramos": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km_desde: Km;
    km_hasta: Km;
    origen_tipo: ColumnType<"anexo-i" | "acto-de-afectacion", "anexo-i" | "acto-de-afectacion", never>;
    origen_linea: ColumnType<string | null, string | null, never>;
    origen_pagina: ColumnType<number | null, number | null, never>;
    origen_fila: ColumnType<number | null, number | null, never>;
    origen_acto: ColumnType<string | null, string | null, never>;
    origen_fecha: ColumnType<Date | string | null, string | null, never>;
    vigente_desde: Fecha;
    /** La baja (exclusiva): solo se pone una vez. */
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
    /** El tramo del que es versión: el id de la primera (la base lo completa en la primera). */
    tramo_id: ColumnType<string, string | undefined, never>;
    /** El cambio que creó esta versión; `null` en la primera. */
    cambio_id: ColumnType<string | null, string | null | undefined, never>;
    /** El cambio que dio de baja el tramo entero: entonces no cuenta a ninguna fecha (T1-497). */
    baja_cambio_id: ColumnType<string | null, never, string>;
  };
  /** Cambios de la red con su vigencia (REQ-RED-033): no se editan ni se borran. */
  "red_ferroviaria.cambios": {
    id: GeneratedAlways<string>;
    recurso: ColumnType<string, string, never>;
    tipo: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    acto: ColumnType<string | null, string | null, never>;
    acto_fecha: ColumnType<Date | string | null, string | null, never>;
    fundamento: ColumnType<string | null, string | null, never>;
    autor: ColumnType<string, string, never>;
    retroactivo: ColumnType<boolean, boolean, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Límites de la concesión (REQ-RED-007): ramal + km con su tipo y su fuente. */
  "red_ferroviaria.limites": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km: Km;
    tipo: ColumnType<"fin-de-concesion" | "empalme" | "frontera", "fin-de-concesion" | "empalme" | "frontera", never>;
    fuente: ColumnType<string, string, never>;
    descripcion: ColumnType<string | null, string | null, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    /** El cambio que lo dio de baja por mal cargado: entonces no cuenta a ninguna fecha (T1-433). */
    baja_cambio_id: ColumnType<string | null, never, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Jurisdicción por segmento ramal + km (REQ-RED-020): provincia ISO 3166-2:AR, departamento y municipio. */
  "red_ferroviaria.jurisdicciones": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km_desde: Km;
    km_hasta: Km;
    provincia: ColumnType<string, string, never>;
    departamento: ColumnType<string | null, string | null, never>;
    municipio: ColumnType<string | null, string | null, never>;
    fuente: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Importaciones de los listados del pliego con la huella del archivo y su informe (REQ-RED-004). */
  "red_ferroviaria.importaciones": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    listado: ColumnType<ListadoImportado, ListadoImportado, never>;
    archivo: ColumnType<string, string, never>;
    huella: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    informe: ColumnType<unknown, string, never>;
    actor: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Filas cargadas de los listados de ramales: lo impreso, lo calculado y sus observaciones (REQ-RED-002). */
  "red_ferroviaria.tramos_del_listado": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    codigo_de_ramal: ColumnType<string, string, never>;
    entre: ColumnType<string | null, string | null, never>;
    km_desde: Km;
    km_hasta: Km;
    longitud: Km;
    longitud_impresa: Km;
    vias: ColumnType<number | null, number | null, never>;
    km_via_impreso: ColumnType<string | null, string | number | null, never>;
    situacion: ColumnType<"en-operacion" | "sin-operacion", "en-operacion" | "sin-operacion", never>;
    alcance: ColumnType<"concesion" | "fuera-de-la-concesion", "concesion" | "fuera-de-la-concesion", never>;
    tramo_id: ColumnType<string | null, string | null, never>;
    archivo: ColumnType<string, string, never>;
    pagina: ColumnType<number, number, never>;
    fila: ColumnType<number, number, never>;
    texto: ColumnType<string, string, never>;
    observaciones: ColumnType<string[], string[], never>;
    importacion_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /**
   * Qué pasó, al dar de baja un límite mal cargado, con cada fila que dejaba fuera de la concesión (T1-433): el tramo que
   * se le dio de alta o el tramo con el que se superpone. Solo se agregan.
   */
  "red_ferroviaria.incorporaciones_del_listado": {
    id: GeneratedAlways<string>;
    fila_id: ColumnType<string, string, never>;
    tramo_id: ColumnType<string | null, string | null, never>;
    superpuesta_con: ColumnType<string | null, string | null, never>;
    cambio_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Correcciones de las filas de los listados de ramales (T1-497): la fila entera como vale desde cada una; vale la última. */
  "red_ferroviaria.correcciones_de_filas_del_listado": {
    id: GeneratedAlways<string>;
    fila_id: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    entre: ColumnType<string | null, string | null, never>;
    km_desde: Km;
    km_hasta: Km;
    longitud_impresa: Km;
    vias: ColumnType<number | null, number | null, never>;
    km_via_impreso: ColumnType<string | null, string | number | null, never>;
    situacion: ColumnType<"en-operacion" | "sin-operacion", "en-operacion" | "sin-operacion", never>;
    cambio_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Situación de cada tramo con su causa y el cambio que la respalda (REQ-RED-005). */
  "red_ferroviaria.situaciones": {
    id: GeneratedAlways<string>;
    tramo_id: ColumnType<string, string, never>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    situacion: ColumnType<string, string, never>;
    causa: ColumnType<string, string, never>;
    habilitacion_obra: ColumnType<string | null, string | null, never>;
    habilitacion_acto: ColumnType<string | null, string | null, never>;
    habilitacion_fecha: ColumnType<Date | string | null, string | null, never>;
    cambio_id: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Responsables de mantenimiento y de circulación por segmento ramal + km (REQ-RED-006). */
  "red_ferroviaria.responsables": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km_desde: Km;
    km_hasta: Km;
    funcion: ColumnType<string, string, never>;
    empresa: ColumnType<string, string, never>;
    tipo: ColumnType<string, string, never>;
    autorizacion_acto: ColumnType<string | null, string | null, never>;
    autorizacion_fecha: ColumnType<Date | string | null, string | null, never>;
    cambio_id: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
    /** El cambio que la anuló porque se cargó por error; `null` si vale (T1-422). */
    anulada_cambio_id: ColumnType<string | null, never, string>;
  };
  /** El fin que tenía una asignación cada vez que se adelantó (T1-422). */
  "red_ferroviaria.fines_adelantados_de_responsables": {
    id: GeneratedAlways<string>;
    responsable_id: ColumnType<string, string, never>;
    fin_anterior: ColumnType<Date | string, string, never>;
    fin: ColumnType<Date | string, string, never>;
    cambio_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Filas cargadas de las tablas de clase de vía del anexo III (REQ-RED-008 y REQ-RED-009). */
  "red_ferroviaria.filas_del_anexo_iii": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    archivo: ColumnType<string, string, never>;
    pagina: ColumnType<number, number, never>;
    fila: ColumnType<number, number, never>;
    texto: ColumnType<string, string, never>;
    datos: ColumnType<unknown, string, never>;
    observaciones: ColumnType<string[], string[], never>;
    importacion_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Capas de atributos de la vía por segmento ramal + km, versionadas (REQ-RED-008). */
  "red_ferroviaria.segmentos_de_capa": {
    id: GeneratedAlways<string>;
    /** El segmento del que es versión: el id de la primera (la base lo completa en la primera). */
    segmento_id: ColumnType<string, string | undefined, never>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    capa: ColumnType<string, string, never>;
    via: ColumnType<string, string | undefined, never>;
    km_desde: Km;
    km_hasta: Km;
    valor: ColumnType<unknown, string, never>;
    fila_del_anexo_iii_id: ColumnType<string | null, string | null | undefined, never>;
    /** La fila del listado de activos lineales de la que sale el segmento de superestructura (REQ-RED-011). */
    fila_de_activos_lineales_id: ColumnType<string | null, string | null | undefined, never>;
    cambio_id: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    /** El id del cambio que respalda cada dato; `null` si todos son de `cambio_id` (T1-444). */
    respaldos: ColumnType<unknown, string | null | undefined, never>;
    /** El cambio que la reemplazó porque estaba mal cargada (T1-444): no se lee como parte de la red. */
    reemplazada_por: ColumnType<string | null, never, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Filas cargadas de los listados de activos lineales del anexo 1 de cada línea (REQ-RED-011). */
  "red_ferroviaria.filas_de_activos_lineales": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    archivo: ColumnType<string, string, never>;
    pagina: ColumnType<number, number, never>;
    fila: ColumnType<number, number, never>;
    texto: ColumnType<string, string, never>;
    datos: ColumnType<unknown, string, never>;
    observaciones: ColumnType<string[], string[], never>;
    importacion_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Zonas de vía de cada línea para el registro de inspecciones (REQ-RED-021). */
  "red_ferroviaria.zonas": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    codigo: ColumnType<string, string, never>;
    nombre: ColumnType<string, string, never>;
    fuente: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Límites por ramal y km de cada versión de una zona (REQ-RED-021). */
  "red_ferroviaria.limites_de_zona": {
    id: GeneratedAlways<string>;
    zona_id: ColumnType<string, string, never>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km_desde: Km;
    km_hasta: Km;
    cambio_id: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Cierres de la carga de las zonas de una línea a una fecha (REQ-RED-021). */
  "red_ferroviaria.cierres_de_zonas": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    fecha: Fecha;
    zonas: ColumnType<number, number, never>;
    km_operativos: ColumnType<string, string, never>;
    actor: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Atributos de las estaciones, apeaderos, puertos y patios de `red.estaciones` (REQ-RED-012). */
  "red_ferroviaria.puntos_de_la_red": {
    id: GeneratedAlways<string>;
    estacion_id: ColumnType<string, string, never>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    tipo: ColumnType<string, string, never>;
    patio_km_inicio: ColumnType<string | null, string | null, never>;
    patio_km_fin: ColumnType<string | null, string | null, never>;
    fuente: ColumnType<string, string, never>;
    actor: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Posición de cada estación del anexo 2, original y en grados decimales (REQ-RED-012). */
  "red_ferroviaria.coordenadas_de_puntos": {
    id: GeneratedAlways<string>;
    estacion_id: ColumnType<string, string, never>;
    linea: ColumnType<string, string, never>;
    archivo: ColumnType<string, string, never>;
    pagina: ColumnType<number, number, never>;
    fila: ColumnType<number, number, never>;
    texto: ColumnType<string, string, never>;
    datos: ColumnType<unknown, string, never>;
    latitud_original: ColumnType<string, string, never>;
    longitud_original: ColumnType<string, string, never>;
    latitud: ColumnType<string, string | number, never>;
    longitud: ColumnType<string, string | number, never>;
    importacion_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Desvíos particulares: empalme, titular, habilitación y baja (REQ-RED-012). */
  "red_ferroviaria.desvios_particulares": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km: Km;
    titular: ColumnType<string, string, never>;
    descripcion: ColumnType<string | null, string | null, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /**
   * Pasos a nivel del anexo 1: lo que no cambia (REQ-RED-013). `null` es «sin dato», con su texto en `sin_dato`; un
   * campo fijo «sin dato» solo se completa una vez, con su fila en `datos_fijos_completados_de_pasos` (T1-100).
   */
  "red_ferroviaria.pasos_a_nivel": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km: Km;
    denominacion: ColumnType<string | null, string | null, string>;
    provincia: ColumnType<string | null, string | null, string>;
    tipo: ColumnType<string | null, string | null, string>;
    caracter: ColumnType<string | null, string | null, string>;
    sin_dato: ColumnType<unknown, string, string>;
    archivo: ColumnType<string, string, never>;
    pagina: ColumnType<number, number, never>;
    fila: ColumnType<number, number, never>;
    texto: ColumnType<string, string, never>;
    datos: ColumnType<unknown, string, never>;
    importacion_id: ColumnType<string, string, never>;
    /** Baja del PaN (exclusive; `null` mientras rige), que conserva su historia (REQ-RED-014). */
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /**
   * Correcciones del km y de los datos del anexo de un PaN (T1-419). Solo se agregan. `pasos_a_nivel` guarda lo cargado:
   * para leer un PaN a una fecha se usa `pasosConSusDatos` (`aplicacion/pasosANivel.ts`).
   */
  "red_ferroviaria.correcciones_de_pasos_a_nivel": {
    id: GeneratedAlways<string>;
    paso_a_nivel_id: ColumnType<string, string, never>;
    campo: ColumnType<string, string, never>;
    caso: ColumnType<string, string, never>;
    anterior: ColumnType<string, string, never>;
    valor: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    cambio_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Protección, zona urbana y señales P.1 y P.3 de cada PaN, versionadas (REQ-RED-013). */
  "red_ferroviaria.atributos_de_pasos_a_nivel": {
    id: GeneratedAlways<string>;
    paso_a_nivel_id: ColumnType<string, string, never>;
    proteccion: ColumnType<string | null, string | null, never>;
    zona_urbana: ColumnType<boolean | null, boolean | null, never>;
    senal_p1: ColumnType<boolean | null, boolean | null, never>;
    senal_p3: ColumnType<boolean | null, boolean | null, never>;
    sin_dato: ColumnType<unknown, string, never>;
    cambio_id: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Condición legal de cada cruce, versionada (REQ-RED-014). Sin versión, «sin dato». */
  "red_ferroviaria.condiciones_legales_de_pasos": {
    id: GeneratedAlways<string>;
    paso_a_nivel_id: ColumnType<string, string, never>;
    condicion: ColumnType<string, string, never>;
    antecedente: ColumnType<string | null, string | null, never>;
    cambio_id: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /**
   * Correcciones de la condición legal de un cruce (T1-446). Solo se agregan; `condicion` en `null` es «sin dato». Para
   * leer la condición a una fecha se usa `condicionesALaFecha` (`aplicacion/condicionLegal.ts`), que junta las dos tablas.
   */
  "red_ferroviaria.correcciones_de_condiciones_legales": {
    id: GeneratedAlways<string>;
    paso_a_nivel_id: ColumnType<string, string, never>;
    caso: ColumnType<string, string, never>;
    condicion_anterior: ColumnType<string | null, string | null, never>;
    antecedente_anterior: ColumnType<string | null, string | null, never>;
    condicion: ColumnType<string | null, string | null, never>;
    antecedente: ColumnType<string | null, string | null, never>;
    vigente_desde: Fecha;
    cambio_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Acciones legales por un cruce no autorizado (REQ-RED-014; anexo IV 5.3.3). Solo se agregan. */
  "red_ferroviaria.acciones_legales_de_pasos": {
    id: GeneratedAlways<string>;
    paso_a_nivel_id: ColumnType<string, string, never>;
    fecha: ColumnType<Date | string, string, never>;
    tipo: ColumnType<string, string, never>;
    constancia: ColumnType<string, string, never>;
    actor: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Autoridad vial de cada PaN vehicular, versionada (REQ-RED-015). Sin versión, «sin dato». */
  "red_ferroviaria.autoridades_viales_de_pasos": {
    id: GeneratedAlways<string>;
    paso_a_nivel_id: ColumnType<string, string, never>;
    nivel: ColumnType<string, string, never>;
    nombre: ColumnType<string, string, never>;
    cambio_id: ColumnType<string, string, never>;
    vigente_desde: Fecha;
    vigente_hasta: ColumnType<Date | string | null, string | null, string>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Señales P.1 y P.3 colocadas por el concesionario (REQ-RED-015; técnico 27.10.4). Solo se agregan. */
  /** Campos fijos de un PaN que estaban «sin dato», completados una sola vez con su fundamento (REQ-RED-013). */
  "red_ferroviaria.datos_fijos_completados_de_pasos": {
    id: GeneratedAlways<string>;
    paso_a_nivel_id: ColumnType<string, string, never>;
    campo: ColumnType<string, string, never>;
    valor: ColumnType<string, string, never>;
    texto_del_anexo: ColumnType<string, string, never>;
    fundamento: ColumnType<string, string, never>;
    actor: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Nombres corregidos de líneas, ramales y estaciones (T1-379): reconocen un elemento por su nombre anterior. */
  "red_ferroviaria.correcciones_de_nombres": {
    id: GeneratedAlways<string>;
    de: ColumnType<"linea" | "ramal" | "estacion", "linea" | "ramal" | "estacion", never>;
    elemento_id: ColumnType<string, string, never>;
    anterior: ColumnType<string, string, never>;
    nombre: ColumnType<string, string, never>;
    motivo: ColumnType<string, string, never>;
    actor: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  "red_ferroviaria.senales_colocadas_en_pasos": {
    id: GeneratedAlways<string>;
    paso_a_nivel_id: ColumnType<string, string, never>;
    senal: ColumnType<string, string, never>;
    fecha: ColumnType<Date | string, string, never>;
    constancia: ColumnType<string, string, never>;
    actor: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Obras de arte del anexo 1 (REQ-RED-017). `null` es «sin dato», con su texto en `sin_dato`. */
  "red_ferroviaria.obras_de_arte": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km: Km;
    tipo: ColumnType<string | null, string | null, never>;
    tablero: ColumnType<string | null, string | null, never>;
    longitud_m: ColumnType<string | null, string | null, never>;
    luz_m: ColumnType<string | null, string | null, never>;
    material: ColumnType<string | null, string | null, never>;
    provincia: ColumnType<string | null, string | null, never>;
    estados: ColumnType<unknown, string, never>;
    observaciones: ColumnType<string | null, string | null, never>;
    alcance: ColumnType<"concesion" | "fuera-de-la-concesion", "concesion" | "fuera-de-la-concesion", never>;
    sin_dato: ColumnType<unknown, string, never>;
    vigente_desde: Fecha;
    archivo: ColumnType<string, string, never>;
    pagina: ColumnType<number, number, never>;
    fila: ColumnType<number, number, never>;
    texto: ColumnType<string, string, never>;
    datos: ColumnType<unknown, string, never>;
    importacion_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /**
   * Correcciones del km y de los datos del anexo de una OdA (T1-482); `null` es «sin dato». Solo se agregan.
   * `obras_de_arte` guarda lo cargado: para leer una OdA a una fecha se usa `aplicacion/obrasDeArte.ts`.
   */
  "red_ferroviaria.correcciones_de_obras_de_arte": {
    id: GeneratedAlways<string>;
    obra_de_arte_id: ColumnType<string, string, never>;
    campo: ColumnType<string, string, never>;
    caso: ColumnType<string, string, never>;
    anterior: ColumnType<string | null, string | null, never>;
    valor: ColumnType<string | null, string | null, never>;
    vigente_desde: Fecha;
    cambio_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /**
   * Correcciones del tipo y de los límites de patio de una estación (T1-420). Solo se agregan. `puntos_de_la_red` guarda lo
   * cargado: para leer una estación a una fecha se usa `aplicacion/datosDeEstacion.ts`.
   */
  "red_ferroviaria.correcciones_de_puntos": {
    id: GeneratedAlways<string>;
    estacion_id: ColumnType<string, string, never>;
    caso: ColumnType<string, string, never>;
    tipo_anterior: ColumnType<string, string, never>;
    patio_km_inicio_anterior: ColumnType<string | null, string | null, never>;
    patio_km_fin_anterior: ColumnType<string | null, string | null, never>;
    tipo: ColumnType<string, string, never>;
    patio_km_inicio: ColumnType<string | null, string | null, never>;
    patio_km_fin: ColumnType<string | null, string | null, never>;
    vigente_desde: Fecha;
    cambio_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Correcciones de la posición de una estación (T1-420); `null` es sin posición. Solo se agregan. */
  "red_ferroviaria.correcciones_de_posiciones": {
    id: GeneratedAlways<string>;
    estacion_id: ColumnType<string, string, never>;
    caso: ColumnType<string, string, never>;
    latitud_anterior: ColumnType<string | null, string | number | null, never>;
    longitud_anterior: ColumnType<string | null, string | number | null, never>;
    latitud_original: ColumnType<string | null, string | null, never>;
    longitud_original: ColumnType<string | null, string | null, never>;
    latitud: ColumnType<string | null, string | number | null, never>;
    longitud: ColumnType<string | null, string | number | null, never>;
    vigente_desde: Fecha;
    cambio_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Calificación de cada OdA con fecha, origen e inspector (REQ-RED-018). Solo se agregan. */
  "red_ferroviaria.calificaciones_de_obras_de_arte": {
    id: GeneratedAlways<string>;
    obra_de_arte_id: ColumnType<string, string, never>;
    calificacion: ColumnType<string, string, never>;
    valor_original: ColumnType<string, string, never>;
    fecha: ColumnType<Date | string, string, never>;
    origen: ColumnType<string, string, never>;
    inspector: ColumnType<string | null, string | null, never>;
    observaciones: ColumnType<string | null, string | null, never>;
    actor: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Otros activos por clase del técnico 26.1.1, ramal y km (REQ-RED-019). Solo se agregan. */
  "red_ferroviaria.activos": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    clase: ColumnType<string, string, never>;
    km: ColumnType<string | null, string | null, never>;
    km_desde: ColumnType<string | null, string | null, never>;
    km_hasta: ColumnType<string | null, string | null, never>;
    descripcion: ColumnType<string, string, never>;
    fuente: ColumnType<string, string, never>;
    vinculo_tipo: ColumnType<string | null, string | null, never>;
    vinculo_id: ColumnType<string | null, string | null, never>;
    vigente_desde: Fecha;
    actor: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Estaciones, PaN, OdA y segmentos de capa mal cargados: no cuentan a ninguna fecha (T1-514). Solo se agregan. */
  "red_ferroviaria.bajas_de_elementos": {
    id: GeneratedAlways<string>;
    tipo: ColumnType<TipoDeElementoDadoDeBaja, TipoDeElementoDadoDeBaja, never>;
    elemento_id: ColumnType<string, string, never>;
    linea: ColumnType<string, string, never>;
    ramal: ColumnType<string, string, never>;
    km_desde: Km;
    km_hasta: Km;
    capa: ColumnType<string | null, string | null, never>;
    pagina: ColumnType<number | null, number | null, never>;
    fila: ColumnType<number | null, number | null, never>;
    cambio_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Baja de un PaN por el cierre de un cruce irregular que informó sucesos (REQ-RED-014). Solo se agregan. */
  "red_ferroviaria.bajas_por_cierre_de_cruce": {
    id: GeneratedAlways<string>;
    suceso_id: ColumnType<string, string, never>;
    suceso_numero: ColumnType<string, string, never>;
    acta_de_cierre: ColumnType<string | null, string | null, never>;
    cerrado_en: ColumnType<Date, Date | string, never>;
    paso_a_nivel_id: ColumnType<string, string, never>;
    evento_id: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Registro de errores de los suscriptores del módulo (REQ-RED-014). Solo se agregan. */
  "red_ferroviaria.mensajes_rechazados": {
    id: GeneratedAlways<string>;
    suscriptor: ColumnType<string, string, never>;
    evento_id: ColumnType<string, string, never>;
    tipo: ColumnType<string, string, never>;
    version: ColumnType<number, number, never>;
    motivo: ColumnType<string, string, never>;
    errores: ColumnType<{ campo: string; mensaje: string }[], string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
  /** Actas de TdP registradas por una persona y confirmadas por otra, o descartadas (REQ-RED-022; T1-421). */
  "red_ferroviaria.actas_de_tdp": {
    id: GeneratedAlways<string>;
    linea: ColumnType<string, string, never>;
    fecha_del_acta: ColumnType<Date | string, string, never>;
    referencia_del_acta: ColumnType<string, string, never>;
    archivo_clave: ColumnType<string, string, never>;
    archivo_version: ColumnType<string, string, never>;
    archivo_huella: ColumnType<string, string, never>;
    archivo_tamano: ColumnType<string, number, never>;
    huella_del_inventario: ColumnType<string, string, never>;
    huella_del_resto: ColumnType<string, string, never>;
    /** El formato de lo que congela; una de antes de T1-611 es del 1. */
    formato: ColumnType<number, number, never>;
    textos_omitidos: ColumnType<unknown, string, never>;
    /** El valor al azar de sus huellas; `null` en una del formato 1. */
    sal: ColumnType<string | null, string, never>;
    registrada_por: ColumnType<string, string, never>;
    registrada_en: ColumnType<Date, Date, never>;
    estado: ColumnType<EstadoDelActa, never, EstadoDelActa>;
    respondida_por: ColumnType<string | null, never, string>;
    respondida_en: ColumnType<Date | null, never, Date>;
    motivo_del_descarte: ColumnType<string | null, never, string>;
    inventario_id: ColumnType<string | null, never, string>;
  };
  /** Los textos que la auditoría referencia por su id, sin copiarlos (T1-500; Ley 25.326). Solo se agregan. */
  "red_ferroviaria.textos_de_la_auditoria": {
    id: ColumnType<string, string, never>;
    recurso: ColumnType<string, string, never>;
    campo: ColumnType<string, string, never>;
    texto: ColumnType<string, string, never>;
    linea: ColumnType<string, string, never>;
    registrado_por: ColumnType<string, string, never>;
    registrado_en: ColumnType<Date, never, never> & Generated<Date>;
  };
};
