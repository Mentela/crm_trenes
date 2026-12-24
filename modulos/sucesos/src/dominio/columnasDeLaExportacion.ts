// Clasificación de las columnas de texto y jsonb que salen en las exportaciones del módulo y no se reservan (T1-359;
// REQ-SUC-016 y REQ-SUC-017; Ley 25.326, arts. 2, 4 y 10). Las reservadas son `COLUMNAS_RESERVADAS` de `exportacion.ts` y
// las que la migración comenta como `reservado`, que ni salen. Estas listas no cambian lo que se exporta: existen para
// que una columna nueva no salga sin que alguien haya decidido. `http/expedienteReservado.test.ts` recorre lo que se
// exporta de verdad y falla si una columna de texto no está en ninguna, o si una lista nombra una que no existe.
//
// Quien agrega una columna de texto elige: si se escribe a mano y puede nombrar a una persona, `TEXTOS_LIBRES` (o el
// comentario `reservado` en la migración, si nunca tiene que salir sin los reservados); si sale de un catálogo, de un
// código o la arma el sistema, `COLUMNAS_PUBLICAS`.

type Columnas = Readonly<Record<string, readonly string[]>>;

/** Ids (del registro y de los que apunta), empresa y ubicación: el mismo nombre dice lo mismo en todas las tablas. */
export const UBICACION_E_IDS: readonly string[] = [
  "id",
  "empresa_id",
  "linea",
  "ramal",
  "tramo_id",
  "suceso_id",
  "carga_id",
  "comunicacion_id",
  "cruce_id",
  "dano_id",
  "documento_id",
  "evidencia_id",
  "informe_id",
  "medida_id",
  "pedido_id",
  "persona_id",
  "reloj_id",
  "validacion_id",
  "version_id",
  "vinculo_id",
];

/**
 * Quién hizo cada cosa: `usuario:<id>` (o `dispositivo:<id>` en el autor de una evidencia), nunca un nombre. Por decidir:
 * es un identificador de una persona empleada y hoy sale; la autoría de lo registrado es parte de la prueba.
 */
export const QUIEN_LO_HIZO: readonly string[] = [
  "asociada_por",
  "autor",
  "aviso_registrado_por",
  "cargada_por",
  "cerrado_por",
  "firmado_por",
  "presentado_por",
  "registrado_por",
  "validado_por",
];

/** Catálogos, códigos, datos operativos y textos que arma el sistema: salen completos en las dos exportaciones. */
export const COLUMNAS_PUBLICAS: Columnas = {
  alertas_de_reloj_del_suceso: ["estado"],
  alertas_de_remision: ["tipo", "periodo", "estado"],
  avisos_del_pre: ["tipo", "estado", "referencia", "detalle"],
  // El motivo y la norma los arma la derivación (`derivacion.ts`), no quien carga el aviso.
  avisos_del_suceso: ["tipo", "destino", "motivo", "norma", "jurisdiccion", "canal"],
  bienes_afectados_del_dano: ["tipo"],
  cambios_significativos_del_pre: ["tipo"],
  // La clave lleva solo ids y la extensión; la huella es la del archivo, no la de un texto.
  cargas_de_evidencia: ["clave", "tipo", "huella"],
  comunicaciones_del_suceso: ["tipo", "canal", "destino", "papel"],
  conciliaciones_de_cargas_de_evidencia: ["estado", "motivo", "version_encontrada", "huella_encontrada"],
  constancias_de_comunicacion: ["momento"],
  contactos_de_emergencia: ["tipo", "provincia", "departamento", "municipio"],
  coordinaciones_del_pre: ["operador"],
  costos_del_dano: ["area", "rubro", "unidad"],
  cumplimientos_de_reloj: ["motivo", "comunicacion_tipo"],
  // La huella es la de los costos firmados, que salen enteros, no la de la descripción.
  danos_de_terceros: ["reconstruccion", "huella", "cargo_ocupado"],
  datos_del_vinculo: ["clase", "gravedad"],
  // Las dos huellas son de archivos (la copia de la demanda y la constancia del aviso), no de los textos reservados.
  demandas_del_suceso: ["tipo", "plazo", "aviso_medio", "copia_huella", "constancia_huella"],
  documentos_del_suceso: ["tipo"],
  envios_a_la_cnrt: ["tipo", "periodo"],
  evidencias_del_suceso: ["clave", "version_archivo", "huella", "tipo", "origen_de_captura"],
  expedientes_del_suceso: ["paso_a_nivel", "empresa_operadora"],
  // De un documento no reservado: su contenido sale en `contenidos_de_documentos.json`, y la huella es la de él.
  firmas_de_documento: ["firmante", "huella", "cargo_ocupado"],
  versiones_de_documento: ["huella", "archivo_clave", "archivo_version"],
  medidas_del_suceso: ["origen", "autoridad", "estado"],
  normalizaciones_del_suceso: ["boletin_de_precaucion"],
  ordenes_de_paso_del_suceso: ["orden"],
  recursos_de_auxilio: ["tipo", "estado"],
  relojes_del_suceso: ["clave", "tipo"],
  // `magnitud` y `no_aplica` se reservan por ruta: el resto del objeto (vagones, dato que no aplica) sale.
  sucesos: [
    "numero",
    "estado",
    "clase",
    "categoria",
    "subtipo",
    "gravedad",
    "registro",
    "tren",
    "locomotora",
    "origen",
    "destino",
    "clima",
    "motivos_de_hecho_relevante",
    "no_conformidad",
    "datos_faltantes",
  ],
  validaciones_de_comunicacion: ["decision"],
  validaciones_de_difusion: ["destino"],
  verificaciones_del_expediente: ["verificacion"],
  versiones_del_pre: ["titulo", "referencia_documento", "cambios_atendidos"],
  vinculos_con_convenio: ["convenio", "tren"],
};

/**
 * Se escriben a mano y podrían llevar un dato personal, pero reservarlas no está decidido: hoy salen completas. Salvo la
 * referencia de la demanda, son del plan de respuesta: van en la exportación general y nunca en el expediente.
 */
export const COLUMNAS_POR_DECIDIR: Columnas = {
  cambios_significativos_del_pre: ["descripcion"],
  capacitaciones_del_pre: ["contenido", "instructor", "constancia"],
  contactos_de_emergencia: ["denominacion", "telefono", "canal_alternativo"],
  coordinaciones_del_pre: ["constancia"],
  // La ruta la pide «sin datos personales»: el número del expediente judicial o del reclamo.
  demandas_del_suceso: ["referencia"],
  recursos_de_auxilio: ["descripcion", "base"],
  simulacros_del_pre: ["escenario", "participantes", "resultados", "acciones"],
  versiones_del_pre: ["motivo", "responsable", "constancia_cnrt"],
};
