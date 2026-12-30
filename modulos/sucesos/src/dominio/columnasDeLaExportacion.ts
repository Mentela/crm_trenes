// Clasificación de las columnas de texto y jsonb que salen en las exportaciones del módulo y no se reservan (T1-359;
// REQ-SUC-016 y REQ-SUC-017; Ley 25.326, arts. 2, 4 y 10). Las reservadas son `COLUMNAS_RESERVADAS` de `exportacion.ts` y
// las que la migración comenta como `reservado`, que ni salen. Estas listas no cambian lo que se exporta: existen para
// que una columna nueva no salga sin que alguien haya decidido. `http/expedienteReservado.test.ts` recorre lo que se
// exporta de verdad y falla si una columna de texto no está en ninguna, o si una lista nombra una que no existe.
//
// Quien agrega una columna de texto elige: si se escribe a mano y puede nombrar a una persona, `TEXTOS_LIBRES` (o el
// comentario `reservado` en la migración, si nunca tiene que salir sin los reservados); si sale de un catálogo, de un
// código o la arma el sistema, `COLUMNAS_PUBLICAS`.
//
// Pública no quiere decir que nadie la escriba: en `COLUMNAS_PUBLICAS` hay también textos escritos a mano que se decidió no
// reservar, como `tren`, `origen` y `clima` de un suceso, la denominación de un contacto o el contenido de una capacitación.
// Salen enteros sin los datos reservados: no hay que escribir ahí el nombre de una persona. En la auditoría, que no se puede
// corregir, los del suceso y el tren de un convenio van como «[reservado]» (`textosEnLaAuditoria.ts`, T1-567).

type Columnas = Readonly<Record<string, readonly string[]>>;

/** Ids (del registro y de los que apunta), empresa y ubicación: el mismo nombre dice lo mismo en todas las tablas. */
export const UBICACION_E_IDS: readonly string[] = [
  "id",
  "empresa_id",
  "linea",
  "ramal",
  "tramo_id",
  "suceso_id",
  "anulacion_id",
  "carga_id",
  "comunicacion_id",
  "cruce_id",
  "dano_id",
  "documento_id",
  "envio_id",
  "evidencia_id",
  "informe_id",
  "medida_id",
  "pedido_id",
  "persona_id",
  "rechazo_anterior_id",
  "reloj_id",
  "validacion_id",
  "version_id",
  "vinculo_id",
];

/**
 * Quién hizo cada cosa: el id de usuario que pone el servidor (`usuario:<id>`), nunca un nombre. Sale: la autoría de lo
 * registrado es parte de la prueba. El `autor` de una evidencia no está acá: lo escribe quien la carga y se reserva.
 */
export const QUIEN_LO_HIZO: readonly string[] = [
  "asociada_por",
  "aviso_registrado_por",
  "cargada_por",
  "cerrado_por",
  "firmado_por",
  "presentado_por",
  "registrado_por",
  "validado_por",
];

/**
 * Catálogos, códigos, datos operativos, textos que arma el sistema y los escritos a mano que se decidió no reservar: salen
 * completos en las dos exportaciones.
 */
export const COLUMNAS_PUBLICAS: Columnas = {
  alertas_de_reloj_del_suceso: ["estado"],
  alertas_de_remision: ["tipo", "periodo", "estado"],
  // De una lista cerrada, sin nada de quien anuló: la ve la CNRT. El motivo y quién son reservados.
  anulaciones_de_envio_a_la_cnrt: ["causa"],
  avisos_del_pre: ["tipo", "estado", "referencia", "detalle"],
  // El motivo y la norma los arma la derivación (`derivacion.ts`), no quien carga el aviso.
  avisos_del_suceso: ["tipo", "destino", "motivo", "norma", "jurisdiccion", "canal"],
  bienes_afectados_del_dano: ["tipo"],
  // Los valores son solo de campos que no escribe una persona; los que sí van en dos columnas marcadas `reservado`, que sin los
  // reservados no salen (T1-496; `cambiosDelSuceso.ts`, y la migración 0039 lo exige).
  cambios_del_suceso: ["campo", "valor_anterior", "valor_nuevo"],
  cambios_significativos_del_pre: ["tipo"],
  // Del plan de respuesta, qué se enseñó: en una capacitación lo reservado es quién y su constancia (T1-456).
  capacitaciones_del_pre: ["contenido"],
  // La clave lleva solo ids y la extensión; la huella es la del archivo, no la de un texto.
  cargas_de_evidencia: ["clave", "tipo", "huella"],
  comunicaciones_del_suceso: ["tipo", "canal", "destino", "papel"],
  conciliaciones_de_cargas_de_evidencia: ["estado", "motivo", "version_encontrada", "huella_encontrada"],
  constancias_de_comunicacion: ["momento"],
  // La denominación es la de la dependencia («Comisaría 3ra»); el teléfono y el canal alternativo se reservan.
  contactos_de_emergencia: ["tipo", "denominacion", "provincia", "departamento", "municipio"],
  coordinaciones_del_pre: ["operador"],
  // Ids de los tramos de la red, antes y después de corregir la ubicación (T1-442).
  correcciones_de_ubicacion: ["tramo_anterior", "tramo_nuevo"],
  costos_del_dano: ["area", "rubro", "unidad"],
  cumplimientos_de_reloj: ["motivo", "comunicacion_tipo"],
  // La huella es la de los costos firmados, que salen enteros, no la de la descripción.
  danos_de_terceros: ["reconstruccion", "huella", "cargo_ocupado"],
  datos_del_vinculo: ["clase", "gravedad"],
  // Las dos huellas son de archivos (la copia de la demanda y la constancia del aviso), no de los textos reservados.
  demandas_del_suceso: ["tipo", "plazo", "aviso_medio", "copia_huella", "constancia_huella"],
  // `sucesos` lleva los ids de los que entran, y `textos_reservados`, el número del suceso y el campo que se tapó, sin su
  // texto. La huella es la del PDF, que ya se emite con esos textos reservados.
  documentos_a_la_cnrt: ["tipo", "periodo", "plantilla", "huella", "sucesos", "textos_reservados"],
  documentos_del_suceso: ["tipo"],
  envios_a_la_cnrt: [
    "tipo",
    "periodo",
    "huella",
    "canal",
    "archivo_clave",
    "archivo_version",
    "archivo_huella",
    "archivo_tipo",
  ],
  evidencias_del_suceso: ["clave", "version_archivo", "huella", "tipo", "origen_de_captura"],
  expedientes_del_suceso: ["paso_a_nivel", "empresa_operadora"],
  // De un documento no reservado. Su huella y la de sus firmas se reservan con el contenido (T1-455): en
  // `contenidos_de_documentos.json` los valores salen como «[reservado]» sin los datos reservados.
  firmas_de_documento: ["firmante", "cargo_ocupado"],
  versiones_de_documento: ["archivo_clave", "archivo_version"],
  medidas_del_suceso: ["origen", "estado"],
  normalizaciones_del_suceso: ["boletin_de_precaucion"],
  ordenes_de_paso_del_suceso: ["orden"],
  recursos_de_auxilio: ["tipo", "descripcion", "base", "estado"],
  relojes_del_suceso: ["clave", "tipo"],
  simulacros_del_pre: ["escenario"],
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
  // El recurso y el campo los arma el sistema, con ids y nombres de campos; el texto se reserva.
  textos_de_la_auditoria: ["tipo", "recurso", "campo"],
  validaciones_de_comunicacion: ["decision"],
  validaciones_de_difusion: ["destino"],
  validaciones_de_envio_a_la_cnrt: ["decision"],
  verificaciones_del_expediente: ["verificacion"],
  versiones_del_pre: ["titulo", "referencia_documento", "cambios_atendidos", "constancia_cnrt"],
  vinculos_con_convenio: ["convenio", "tren"],
};
