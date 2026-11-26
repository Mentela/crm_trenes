# Requisitos de Boletines y avisos operativos (BOL)

Obligaciones del pliego sobre los boletines y los avisos de la operación: el sistema de boletines de novedades, alertas e incidentes; el boletín de vías diario para el conductor de cada tren; los boletines de vía y de servicio del reglamento operativo; las precauciones de velocidad que ordena Vía y Obras y emite el centro de control; los avisos de interrupciones, de trabajos que afectan ventanas y de atrasos al público. Fuentes: técnico 2.1.1.5, 4.7, 5.4.4.3, 7.6, 9.2.5, 9.2.6, 9.3.1 inc. 2, 24.3.2, 24.3.8, 24.3.9 y 26.5.2, y anexo 1 (SO-001 y SO-PE-001); contrato 7.3.3, 7.3.5, 7.3.6, 7.3.9, 7.6.1.2, 7.9.6 y 28.3.1.1 inc. 9 y anexo IV 5.2 y 5.5; circular 5, consulta 100; reglamento operativo de San Martín y Urquiza (técnico p. 291 a 400), arts. 2, 14, 40 a 43, 105, 120 a 134, 142, 161, 301, 314 y 608; Disposiciones de Seguridad Operativa (anexo 2 del técnico) IV.1, V.1.2, V.1.4, V.13.1 a V.13.3, X.4.1.13, X.7.7 y X.7.10; anexo del STC (boletines de servicio 38, 137 y 230), arts. 1, 12 y 13; convenio de Córdoba con SOFSE (PBCP Belgrano, anexo 4), art. 6 c). Las filas de la matriz por artículo están en [docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt) («Boletines y avisos operativos») y el detalle en [docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/) (03 a 09, 14 a 17).

Este módulo emite, numera, distribuye, anula y conserva los boletines y avisos. No emite la AUV ni la aplica en el tren (TRA y STC), no guarda la red (RED), no arma el parte diario de novedades a la CNRT (REQ-SUC-018) ni programa los trabajos (MAN y OBR): lee sus eventos y les entrega los boletines vigentes. El reglamento operativo que se cita es el de San Martín y Urquiza (anexo 2 del técnico); el de Belgrano solo está escaneado y se usa como apoyo.

Abreviaturas: UP, unidad de penalización del anexo IV (100 × peaje máximo vigente); DH, días hábiles administrativos con feriados nacionales; «Días», días corridos (PBCG 4.5.1); AC, Autoridad de Contralor (CNRT); TdP, toma de posesión; OF, operador ferroviario; RO, reglamento operativo; DSO, Disposiciones de Seguridad Operativa; PCC, puesto de control central (CCT en Belgrano, CCO en San Martín y Urquiza); BV, boletín de vía; BS, boletín de servicio; AUV, autorización de uso de vía; SB, sección de bloqueo del STC; STC, sistema de control de trenes. Todo el módulo rige desde la TdP, cuando el sistema de tráfico tiene que estar operativo (técnico 9.1.3), por eso la etapa es 2.

### REQ-BOL-001 · Sistema de boletines de novedades, alertas e incidentes

- Fuente: Técnico 9.3.1 inc. 2; anexo 1 del técnico: SO-001 IV.3.2.1 y SO-PE-001 II-III (el Sistema de Boletines es el único sistema informático declarado del plan de emergencias); RO, introducción (n) y art. 42 (boletines operativos, de novedades y de servicio)
- Obligación: Integrar el sistema de gestión con un sistema de boletines de novedades, alertas e incidentes, por el que el centro de control da la información primaria de cada accidente o incidente
- Plazo y multa: Permanente desde la TdP; —
- Criterio de aceptación: Cada boletín de novedades tiene número correlativo por línea, fecha y hora de emisión, tipo (novedad, alerta o incidente), línea, ramal y km, texto y autor; un evento de suceso de SUC crea el boletín de incidente vinculado a ese suceso sin volver a cargar sus datos; cada boletín emitido se publica como evento para los módulos que lo usan (SUC, REG y WEB); un boletín emitido no se edita ni se borra
- Etapa: 2
- Estado: pendiente

### REQ-BOL-002 · Distribución del boletín según el tipo de suceso y el lugar

- Fuente: Anexo 1 del técnico: SO-PE-001 V.1.2, V.3.1, V.3.2, IV.4.1 y IV.4.4; contrato 7.6.1.2
- Obligación: El centro de control avisa por el sistema de boletines al Jefe de la Unidad de Producción y a los servicios de la jurisdicción (Vía y Obras, Mecánica, Transporte) y, por el mismo medio, a las gerencias y subgerencias que correspondan según el tipo de suceso y el lugar
- Plazo y multa: Inmediato; 10.000 UP por incumplimiento del Plan de Respuesta ante Emergencias (anexo IV 5.2)
- Criterio de aceptación: Los destinatarios salen de una matriz versionada por tipo de suceso y jurisdicción (línea, ramal y tramo de km), sin elegirlos a mano; cada entrega queda con destinatario, canal, hora y constancia (huella del texto); un boletín de corte de vía no se emite sin motivo, magnitud y tiempo estimado de normalización (SO-PE-001 V.4); cambiar la matriz no altera los destinatarios de los boletines ya emitidos
- Etapa: 2
- Estado: pendiente

### REQ-BOL-003 · Seguimiento del boletín hasta la normalización

- Fuente: Anexo 1 del técnico: SO-PE-001 V.1.3.10 y V.4; SO-001 IV.3.2.1
- Obligación: El Jefe de la Unidad de Producción mantiene informado al centro de control de la normalización (medios, personal, trabajos y estimación de rehabilitación) y el boletín se sigue hasta el cierre. En Belgrano lo carga por el sistema de boletines; en San Martín y Urquiza llama al CCO, que actualiza el boletín
- Plazo y multa: Continuo hasta la normalización; 10.000 UP por incumplimiento del Plan de Respuesta ante Emergencias (anexo IV 5.2)
- Criterio de aceptación: Cada actualización es una entrada nueva vinculada al boletín original, con hora, autor y origen (carga directa del Jefe de la Unidad de Producción o carga del PCC por llamada), y se distribuye a los mismos destinatarios; la configuración por línea define quién puede cargarla; el boletín no pasa a «cerrado» sin la hora real de normalización; un boletín de incidente abierto sin actualización durante el lapso configurable genera una alerta
- Etapa: 2
- Estado: pendiente

### REQ-BOL-004 · Confidencialidad y validación antes de difundir

- Fuente: Anexo 1 del técnico: SO-001 IV.3.1.3 y IV.3.1.4; RO art. 142
- Obligación: La información de accidentes e incidentes es confidencial: solo la difunden Prensa y Comunicación con Seguridad Operacional, con información validada por Seguridad Operacional; ningún empleado divulga el contenido de las comunicaciones fuera de sus destinatarios
- Plazo y multa: Permanente; —
- Criterio de aceptación: Un boletín de incidente solo lo leen sus destinatarios y los roles autorizados, y cada lectura queda en la auditoría; publicarlo fuera de los destinatarios internos (por ejemplo hacia WEB) exige la validación registrada de Seguridad Operacional, con fecha y autor; sin esa validación el evento de publicación no sale
- Etapa: 2
- Estado: pendiente

### REQ-BOL-005 · Boletín de vías diario para el conductor de cada tren

- Fuente: Técnico 5.4.4.3; RO arts. 43 y 120; convenio de Córdoba con SOFSE (PBCP Belgrano, anexo 4), art. 6 c)
- Obligación: Emitir todos los días un boletín de vías, según el reglamento operativo, que debe recibir el conductor de los trenes de cada operador ferroviario
- Plazo y multa: Diario; —. Armarlo por tren con los BV vigentes en su recorrido es lectura propia del 5.4.4.3, que no fija el contenido («Interpretación: validar con el asesor»)
- Criterio de aceptación: Para cada tren programado del día (dato de TRA) el sistema arma su boletín de vías con todos los BV y renglones vigentes que se superponen con su recorrido (ramal y km de origen a destino) en su horario, o «ninguno»; la entrega al conductor de cada operador queda con hora y constancia de recepción; un tren que parte sin constancia de entrega de su boletín del día genera una alerta; un BV emitido después de la entrega genera un boletín complementario para los trenes afectados
- Etapa: 2
- Estado: pendiente

### REQ-BOL-006 · Boletines vigentes en poder de la dotación antes de partir

- Fuente: RO arts. 120 y 301; DSO IV.1 a)
- Obligación: Antes de partir, en el origen o en un relevo, el jefe de tren y el conductor tienen copia de todos los BV vigentes para su recorrido y de los BS vigentes
- Plazo y multa: En cada partida y relevo; —
- Criterio de aceptación: Dado un tren, una hora y un recorrido, el sistema lista los BV y BS vigentes que la dotación debe tener; registrar la partida o el relevo exige la confirmación de que la dotación los recibió (copia entregada o descarga a bordo); una partida sin esa confirmación queda marcada y genera una alerta
- Etapa: 2
- Estado: pendiente

### REQ-BOL-007 · Boletines de vía numerados, vigentes hasta su cancelación y sin enmiendas

- Fuente: RO arts. 14, 43, 105 y 120
- Obligación: Los BV los emite el Operador de Control según la necesidad, numerados correlativamente, con las restricciones y novedades de vía que no están en el Itinerario, y rigen hasta su cancelación. No se admiten raspaduras ni enmiendas: ante un error se emite una fórmula nueva
- Plazo y multa: Permanente; —. El RO no dice sobre qué serie corre la numeración: se toma una serie por línea, sin reinicio anual, como los boletines de servicio 38, 137 y 230 («Interpretación: validar con el asesor»)
- Criterio de aceptación: Solo un usuario con rol de Operador de Control emite un BV; el número sale de la serie de la línea, sin huecos ni repetidos aun con emisiones simultáneas; el BV tiene división, lugar, fecha y hora desde la que rige y sigue vigente hasta que se anula (REQ-BOL-009), sin fecha de fin implícita; la base rechaza modificar un BV emitido y corregirlo solo es posible con un BV nuevo que anula al anterior
- Etapa: 2
- Estado: pendiente

### REQ-BOL-008 · Formularios A y B del boletín de vía

- Fuente: RO arts. 120, 125, 126 y 129 y formularios A y B (técnico p. 325 a 327); anexo del STC arts. 1, 12 y 13 (boletín A, velocidad reducida; boletín B, velocidad cero con «Contacto»)
- Obligación: El BV modifica la velocidad máxima del Itinerario con el formulario A (restricciones de velocidad) y protege trabajos con el formulario B (norma 125); cada cuadrilla o equipo de vía tiene su propio BV, y una vía fuera de servicio no se usa salvo que el BV diga quién puede autorizarlo
- Plazo y multa: Cada emisión; —
- Criterio de aceptación: Un renglón A exige límites (ramal y km de inicio y fin, o estación y estación), velocidad entre 5 km/h y la del Itinerario, vías, banderas y dirección; un renglón B exige límites, horas desde y hasta, vías, «detenerse» sí o no y número de cuadrilla, y su velocidad es cero; cada renglón con velocidad cero tiene «Contacto» (nombre del responsable, COD01 para paso a nivel con protección activa que no funciona o no está atendido, COD02 para cambio a verificar); el km de cada renglón se valida contra el ramal en RED; un formulario tiene como máximo los renglones del modelo; no se acepta un BV B que proteja a una cuadrilla o equipo ya protegido por otro BV vigente; un renglón de vía fuera de servicio exige nombre o cargo del autorizante
- Etapa: 2
- Estado: pendiente

### REQ-BOL-009 · Anulación total o parcial de un boletín de vía

- Fuente: RO arts. 134.1 y 134.2
- Obligación: Un BV se anula en todo o en parte (una línea o una parte) con las fórmulas del RO, por transmisión verbal, por un BV nuevo o por el renglón «otras instrucciones específicas» de una AUV, y se retiene copia del documento que lo anula; desde entonces lo anulado no tiene validez
- Plazo y multa: Cada anulación; —
- Criterio de aceptación: La anulación registra qué anula (renglón, parte o todo), la hora desde la que rige, el documento anulante (BV nuevo, AUV o transmisión verbal con su colación) y su autor; el sistema genera el texto de la fórmula («BOLETIN DE VIA NRO. __ DEL (fecha) NO VALE» y sus variantes por línea y por parte); lo anulado deja de figurar como vigente desde esa hora y sigue apareciendo, marcado «ANULADA», en el historial; nada se borra
- Etapa: 2
- Estado: pendiente

### REQ-BOL-010 · Boletines de vía vigentes consignados en cada AUV

- Fuente: Técnico 2.1.1.5; RO arts. 14 y 120; anexo del STC art. 1
- Obligación: Al emitir cada AUV se consignan los números de los BV vigentes que afectan la circulación del tren, o «ninguno» o «NIL» si no hay; con el STC la AUV en pantalla contiene todas las restricciones y los últimos BS vigentes del sector
- Plazo y multa: En cada AUV; —. La AUV la emite TRA o el STC; este módulo entrega los boletines vigentes
- Criterio de aceptación: Dado un ramal, un tramo de km o una lista de SB y una hora, el módulo devuelve los BV y renglones vigentes que se superponen y los últimos BS vigentes del sector, o «NIL» si no hay; al recibir el evento de una AUV emitida, compara los BV consignados con los vigentes a la hora de emisión y, si falta alguno, la marca como inconsistente y genera una alerta
- Etapa: 2
- Estado: pendiente

### REQ-BOL-011 · Restricciones nuevas o levantadas comunicadas a los trenes en circulación

- Fuente: Anexo del STC arts. 1, 12 y 13 (macros «Inclusión de restricción de velocidad» y «Exclusión de restricción de velocidad»)
- Obligación: Si se establece o se levanta una restricción en una SB ya habilitada por una AUV, el sistema la comunica automáticamente al personal del tren, con tipo de restricción, sección, km inicial y final, velocidad y contacto
- Plazo y multa: En el momento del cambio; —. Esperar el acuse del STC y alertar si no llega es diseño propio, no del pliego («Interpretación: validar con el asesor»)
- Criterio de aceptación: Emitir o anular un renglón de BV publica un evento de inclusión o exclusión de restricción con los campos de la macro (tipo A o B, SB, km inicial, km final, velocidad y contacto), que el adaptador del STC (módulo STC) envía; el acuse del STC queda registrado con su hora; sin acuse dentro del lapso configurable se genera una alerta al Operador de Control
- Etapa: 2
- Estado: pendiente

### REQ-BOL-012 · Colación, retransmisión y copias de los boletines de vía

- Fuente: RO arts. 121, 124, 131, 132, 133 y 161
- Obligación: El BV transmitido verbalmente se repite al Operador de Control, que responde «Correcto» con la hora y sus iniciales; puede retransmitirse con constancia; las copias adicionales se repiten al Operador, que deja constancia de fecha, hora, lugar y nombre de quien las copió; la oficina de entrega archiva copia de todos los boletines; un BV restrictivo para un tren en el límite de la restricción o cerca de él no se transmite hasta que el jefe de tren o el conductor asegure que puede cumplirlo
- Plazo y multa: Cada transmisión y cada copia; —. La distancia que vale como «cerca del límite» es configurable porque el RO no la fija («Interpretación: validar con el asesor»)
- Criterio de aceptación: Una transmisión verbal no queda «colacionada» sin la hora de aprobación, el apellido de quien copió y las iniciales del Operador; cada retransmisión registra a quién se retransmitió; cada copia adicional registra fecha, hora, lugar y nombre del copiador y queda archivada vinculada al BV; un BV restrictivo para un tren a menos de la distancia configurada del límite no se marca transmitido sin la confirmación registrada del jefe de tren o del conductor
- Etapa: 2
- Estado: pendiente

### REQ-BOL-013 · Boletines de servicio numerados y distribuidos 24 horas antes

- Fuente: RO arts. 2 y 43 (la matriz por artículo lo atribuye al art. 41)
- Obligación: Los BS se numeran en forma consecutiva, los emite un funcionario facultado y se distribuyen no menos de 24 h antes de la fecha y hora de su vigencia; contienen normas y modificaciones al RO y al Itinerario. Un artículo del RO se emite, cancela o modifica por BS solo con aprobación de la autoridad nacional competente, identificando la resolución
- Plazo y multa: 24 h antes de la vigencia; —
- Criterio de aceptación: El número sale de la serie consecutiva de la línea, sin huecos ni repetidos; solo un usuario de la lista de funcionarios facultados lo emite; el sistema rechaza un BS cuya vigencia empiece antes de 24 h desde la hora de distribución registrada; un BS que modifica un artículo del RO no se emite sin el número y la fecha de la resolución que lo aprueba; la distribución queda con destinatarios, hora y constancia
- Etapa: 2
- Estado: pendiente

### REQ-BOL-014 · Nuevo Itinerario anunciado por boletín de servicio y reiterado en el boletín de vía

- Fuente: RO arts. 40 y 41
- Obligación: Cada Itinerario reemplaza al anterior desde su vigencia; su aviso se da por BS, se distribuye al menos 24 h antes del comienzo de su vigencia y la vigencia se anuncia además en un BV reiterado durante los seis días siguientes
- Plazo y multa: 24 h antes de la vigencia; BV reiterado 6 días; —. El Itinerario lo arma TRA; este módulo lo anuncia
- Criterio de aceptación: Un Itinerario nuevo (evento de TRA) no puede entrar en vigencia sin un BS asociado distribuido al menos 24 h antes; desde su vigencia, el aviso aparece en el boletín de vías diario (REQ-BOL-005) de los seis días siguientes y no en el séptimo
- Etapa: 2
- Estado: pendiente

### REQ-BOL-015 · Instrucciones especiales, circulares y avisos

- Fuente: RO arts. 42, 43 y 130
- Obligación: Las instrucciones especiales amplían el RO, pueden cancelar o modificar otras y se publican por boletín de novedades, BS e Itinerario; si se anticipan a un BS van por BV, y el Superintendente u otro funcionario facultado puede modificarlas o cancelarlas por BV; las demás instrucciones y novedades se comunican por circulares y avisos
- Plazo y multa: Cada instrucción; —
- Criterio de aceptación: Cada instrucción especial tiene número, versión, vigencia y el documento que la publica (boletín de novedades, BS, BV o Itinerario); una instrucción anticipada por BV queda vinculada al BS que después la incorpora; solo un funcionario facultado la modifica o cancela, y la versión cancelada sigue consultable con el documento que la canceló; dada una fecha, el sistema lista las instrucciones especiales vigentes
- Etapa: 2
- Estado: pendiente

### REQ-BOL-016 · Lectura de los boletines antes de cada jornada

- Fuente: RO arts. 2, 43 y 120; técnico 7.6
- Obligación: Jefes de tren, conductores y demás personal releen los BS y BV de su territorio antes de cada jornada o recorrido, y cada miembro de la dotación lee los BV recibidos; los operadores ferroviarios conocen los cambios aprobados de los procedimientos de seguridad
- Plazo y multa: Antes de cada jornada o recorrido; —. El RO pide releer pero no exige constancia: registrar la confirmación de lectura es una propuesta propia («Interpretación: validar con el asesor»)
- Criterio de aceptación: Al tomar servicio, el agente confirma que leyó los BS y BV vigentes de su territorio que el sistema le muestra, y queda la hora de la confirmación; un BS o BV emitido después de la confirmación queda pendiente de lectura para ese agente; el listado de confirmaciones por agente, operador y fecha se exporta
- Etapa: 2
- Estado: pendiente

### REQ-BOL-017 · Precauciones temporarias: Vía y Obras las ordena y el centro de control las emite

- Fuente: DSO V.13.2 y V.13.3; contrato 7.3.3; técnico 26.5.2 (el Responsable Técnico de Vía fija las prestaciones máximas según el estado de la vía); circular 5, consulta 100
- Obligación: Ante una afectación, tomar medidas para mantener la circulación, como restricciones temporales de velocidad; las precauciones temporarias las establecen agentes autorizados de Vía y Obras, las comunican al Operador de Control Central y éste las ordena al jefe de tren por BV
- Plazo y multa: Al ordenarse; 10.000 UP por tramo y por día si no se acatan y 5.000 UP por tramo y por día si no se establecen (anexo IV 5.2)
- Criterio de aceptación: Solo un agente de la lista de autorizados de Vía y Obras ordena una precaución, con ramal, km de inicio y fin, velocidad o carga máxima, motivo y vigencia; el Operador de Control la emite como renglón de un BV vinculado a la orden; una orden sin emitir dentro del lapso configurable genera una alerta; levantar la precaución exige la orden de Vía y Obras y anula el renglón (REQ-BOL-009); una precaución señalizada en la vía por la cuadrilla antes de la orden (DSO V.13.3) se registra con la hora del aviso al PCC
- Etapa: 2
- Estado: pendiente

### REQ-BOL-018 · Limitación exigida por un trabajo o un suceso y no establecida

- Fuente: Anexo IV 5.2 (trabajos o eventos que exigían limitación de velocidad o carga y no se estableció); técnico 24.3.8 y 24.3.9 (al terminar cada corte de vía se fijan las velocidades máximas)
- Obligación: Todo trabajo o evento que exija limitar la velocidad o la carga tiene establecida la limitación, y al terminar cada corte de vía se fijan las velocidades máximas según el estado del tramo
- Plazo y multa: Desde el inicio del trabajo o del evento; 5.000 UP por tramo y por día (anexo IV 5.2). Que la exigencia se marque en el trabajo o en el suceso y que el control lo haga este módulo es lectura propia del anexo («Interpretación: validar con el asesor»)
- Criterio de aceptación: Un trabajo de MAN u OBR o un suceso de SUC marcado «exige limitación» publica un evento con ramal y tramo de km; si a la hora de inicio no hay un renglón de BV vigente que cubra el tramo, se genera la alerta «limitación no establecida» por tramo y por día hasta que se emita; cerrar un corte de vía exige un BV con las velocidades máximas del tramo o la constancia fundada de que rige la del Itinerario
- Etapa: 2
- Estado: pendiente

### REQ-BOL-019 · Acatamiento de las limitaciones de velocidad

- Fuente: Anexo IV 5.2 (no acatamiento de limitaciones de velocidad o carga); DSO V.1.4
- Obligación: Los trenes respetan la velocidad del Itinerario con las restricciones dadas por boletines o por tableros de precaución
- Plazo y multa: Permanente; 10.000 UP por tramo y por día (anexo IV 5.2). Detectar el exceso con la posición y la velocidad que informa el STC es diseño propio («Interpretación: validar con el asesor»)
- Criterio de aceptación: Con las posiciones y velocidades de cada tren (evento del STC), el módulo cruza cada punto con los renglones de BV vigentes en ese ramal y km a esa hora; cada exceso queda registrado con tren, operador, tramo, hora, velocidad medida y permitida y renglón de BV, genera una alerta y se lista por tramo y por día
- Etapa: 2
- Estado: pendiente

### REQ-BOL-020 · Otros casos que obligan a emitir un boletín de vía

- Fuente: DSO V.1.2 (paso a nivel con barreras no atendidas), X.4.1.13 c.5) (zorra en la vía para un tren no programado), X.7.7 (instalación o retiro de semáforos) y X.7.10 (cambio o cerrojo desconectado); RO arts. 127 (equipos de dimensiones excesivas) y 314 (4) (cuadrilla liberada de proteger los equipos que deja en la vía)
- Obligación: El Operador de Control deja constancia en un BV de cada uno de esos casos para prevenir a los trenes afectados
- Plazo y multa: Antes de que pase el primer tren afectado; —
- Criterio de aceptación: Cada caso tiene un motivo de un catálogo con sus campos obligatorios (paso a nivel; zorra con su detalle de trenes a circular; semáforo; cambio o cerrojo con número y tipo; equipo con el tren o locomotora que lo maneja; vías afectadas con la cuadrilla liberada); el evento que lo origina en otro módulo (MAN, TRA o STC) crea un borrador de BV para el Operador de Control; si un tren con AUV sobre ese tramo entra antes de que el BV se emita, se genera una alerta
- Etapa: 2
- Estado: pendiente

### REQ-BOL-021 · Aviso de interrupción, restricción o contingencia

- Fuente: Contrato 7.3.9
- Obligación: Informar oportunamente a la CNRT y a los operadores toda interrupción, restricción o contingencia, indicando su causa, duración estimada, medidas de mitigación implementadas y tiempo estimado de normalización
- Plazo y multa: En el momento; —
- Criterio de aceptación: Una interrupción, restricción o contingencia (evento de SUC o TRA, o alta manual) no se puede comunicar sin causa, duración estimada, medidas de mitigación y hora estimada de normalización; el aviso va a la CNRT y a los operadores con ventanas asignadas en el tramo en ese período (dato de TRA) con hora y constancia (huella del texto); cambiar la hora estimada de normalización genera un aviso de actualización a los mismos destinatarios
- Etapa: 2
- Estado: pendiente

### REQ-BOL-022 · Registro de interrupciones a disposición de la CNRT

- Fuente: Contrato 7.3.9 y 28.3.1.1 inc. 9 (abandono: suspensión de 30 Días seguidos o 60 no consecutivos en un año calendario)
- Obligación: Llevar un registro de interrupciones con causas, medidas adoptadas, tiempos de respuesta y de reposición, a disposición de la CNRT
- Plazo y multa: Permanente; si la CNRT lo pide y no se entrega, 1.000 UP por día de demora (anexo IV 5.5, falta de presentación de información, «Interpretación: validar con el asesor»). El abandono es causal de resolución no subsanable
- Criterio de aceptación: Cada interrupción tiene línea, ramal, tramo de km, hora de inicio, de respuesta y de reposición, causa y medidas, y los tiempos de respuesta y de reposición se calculan solos; el registro se exporta por período, línea y ramal con fecha de corte; el sistema suma por ramal los días de suspensión del año calendario (seguidos y no consecutivos) y alerta antes de llegar a 30 seguidos o a 60 no consecutivos con umbrales configurables
- Etapa: 2
- Estado: pendiente

### REQ-BOL-023 · Aviso de trabajos que afectan ventanas con 5 días hábiles

- Fuente: Contrato 7.3.5 y 7.3.6
- Obligación: Si un trabajo de mantenimiento u obra no puede evitar afectar las ventanas de paso ya asignadas, comunicarlo a la CNRT y al operador afectado con no menos de 5 DH de anticipación, salvo emergencia, en que se avisa tan pronto como sea razonablemente posible
- Plazo y multa: 5 DH antes del inicio; —
- Criterio de aceptación: Un trabajo programado que se superpone con ventanas asignadas (dato de TRA) abre un reloj que vence al inicio del quinto DH anterior al comienzo del trabajo, sin contar feriados nacionales; se cumple con el aviso a la CNRT y a cada operador afectado con hora y constancia; un aviso después del vencimiento queda «cumplido tarde» salvo que el trabajo esté marcado «emergencia» con fundamento, que queda en la auditoría
- Etapa: 2
- Estado: pendiente

### REQ-BOL-024 · Corte de vía por obra con aviso a los operadores 30 días antes

- Fuente: Técnico 24.3.2
- Obligación: Para cortar la vía por obra, notificar antes a la AC e informar a los operadores ferroviarios con una antelación mínima de 30 Días, teniendo en cuenta sus programas de carga
- Plazo y multa: 30 Días antes del corte; —
- Criterio de aceptación: Un corte de vía por obra (evento de OBR o MAN) abre un reloj que vence 30 Días corridos antes de su inicio para el aviso a los operadores con tráfico en el tramo, y exige la notificación previa a la AC antes del inicio; cada aviso queda con hora y constancia; un corte que empieza sin la notificación a la AC o con avisos tardíos queda marcado y genera una alerta
- Etapa: 2
- Estado: pendiente

### REQ-BOL-025 · Aviso al público de los atrasos de trenes

- Fuente: RO art. 608
- Obligación: Si un tren atrasa más de 10 minutos en servicios urbanos o más de 30 en los generales, la estación pone a la vista del público un aviso con el atraso y sus causas; el Operador de Control informa a las estaciones
- Plazo y multa: Al superar 10 min (urbanos) o 30 min (generales); —. La clase de cada servicio (urbano o general) es un dato configurable del servicio en TRA
- Criterio de aceptación: Cuando el atraso estimado de un tren de pasajeros (dato de TRA) supera el umbral de su clase, el sistema genera el aviso con el atraso y la causa para cada estación siguiente de su recorrido y lo envía con hora y constancia; un atraso que se actualiza genera un aviso nuevo; el aviso se publica como evento para WEB
- Etapa: 2
- Estado: pendiente

### REQ-BOL-026 · Reglamento operativo vigente y sus cambios a disposición de los operadores

- Fuente: Contrato 7.9.6; técnico 4.7 y 7.6; RO art. 2
- Obligación: Tener el reglamento operativo vigente y sus cambios a disposición de todos los operadores y personas autorizadas, con difusión y acceso permanente, y asegurar que los operadores conozcan los cambios aprobados; cada empleado alcanzado tiene un ejemplar actualizado
- Plazo y multa: Permanente; —. La aprobación de la CNRT de cada cambio la lleva el módulo SGS; este módulo lo difunde por BS
- Criterio de aceptación: Cada versión del RO tiene vigencia, resolución que la aprueba y documento con huella; dada una fecha, el sistema devuelve la versión vigente; un cambio aprobado se difunde por BS (REQ-BOL-013) a cada operador con constancia de recepción, y el listado de operadores sin constancia se emite por versión
- Etapa: 2
- Estado: pendiente

### REQ-BOL-027 · Conservar los boletines y reconstruir los vigentes a cualquier fecha

- Fuente: Técnico 9.2.5 y 9.2.6; RO art. 131
- Obligación: Conservar en registros electrónicos durante todo el plazo de la concesión los boletines, sus copias y sus avisos, y entregarlos al final con sus datos
- Plazo y multa: Plazo de vigencia de la concesión; —
- Criterio de aceptación: Boletines de novedades, BV, BS, anulaciones, colaciones, copias, constancias de entrega y avisos no se pueden borrar: la base rechaza el DELETE; dada una fecha y hora pasada y un ramal, el sistema reconstruye los BV y renglones vigentes en ese momento; la exportación completa en formato abierto incluye todos los registros con sus huellas verificables
- Etapa: 2
- Estado: pendiente
