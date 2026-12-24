# Requisitos de Integración con el control de trenes (STC)

Obligaciones del pliego sobre la integración con el sistema de control de trenes (STC) que Belgrano Cargas usa en las tres líneas: San Martín desde 2018 (boletín de servicio 230), Urquiza desde 2022 (boletines 131 y 137) y Belgrano desde 2022 (boletín de servicio 38, que reemplaza al Belsat). Fuentes: técnico 5.6.3 inc. 6, 9.2.2, 9.2.3, 9.3.1 inc. 3 y 9.3.2; contrato 5.2.1 inc. 7, 7.7.1 a 7.7.4 y anexo IV 5.2, 5.3.2 y 5.5; técnico anexo 2: boletín de servicio 38 con su apéndice ARO (STC) de Belgrano (PETG p. 260 a 290), boletín de servicio 230 con el ARO (STC) de San Martín (p. 464 a 486) y boletín de servicio 137 con el ARO (STC) de Urquiza (p. 487 a 508); reglamento operativo de San Martín y Urquiza (arts. 103, 116 y 142); reglamento operativo de Belgrano (arts. 61, 166 y 167); técnico anexo 1, SO-PE-001 V.3.9; PBCP Belgrano anexo 4 (acuerdos de Córdoba, Salta y Chaco). Las filas de la matriz por artículo están en [docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt) («Protección de trenes (integración)» y las filas de tráfico, personal y plataforma que nombran al STC) y el detalle en [docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/) (03 a 10, 15 a 18).

Este módulo es el adaptador entre el sistema propio y el STC, más un simulador que lo reemplaza hasta tener el manual de operación del STC (no está en el pliego) y la licencia. Las funciones de seguridad vital quedan en el STC: emitir, alterar y cancelar AUV, el bloqueo por sección, la supervisión por GPS y el frenado automático (FAT). El módulo recibe lo que el STC informa, lo registra y lo publica como eventos, y le envía lo que el sistema propio decide (restricciones de velocidad, programación de trenes y catálogo de secciones). No cumple por sí mismo las obligaciones de tráfico (TRA: seguimiento, escalada del tren sin contacto, grabación de audio, procedimiento sin sistema), boletines (BOL: emisión de boletines de vía y de servicio), acceso abierto (ACC: fiscalización de operadores), personal (PER: curso del STC), sucesos (SUC) ni red (RED), que usan o alimentan estos datos. El registro encadenado e inalterable es de la plataforma (REQ-PLA-003) y la ubicación por ramal y km también (REQ-PLA-007).

Abreviaturas: UP, unidad de penalización del anexo IV (100 × peaje máximo vigente); AC, Autoridad de Contralor (CNRT); TdP, toma de posesión; BCyL, Belgrano Cargas y Logística; BS, boletín de servicio; ARO (STC), apéndice al reglamento operativo para el STC; RO, reglamento operativo; AUV, autorización de uso de vía; SB, sección de bloqueo; SDC, sección detectora de cambios; PCC, puesto central de control (CCT en el RO de Belgrano); TB, terminal de a bordo (OBC); MCT, terminal del sistema anterior (ACT); FAT, frenado automático de tren; OF, operador ferroviario; SGCTF, sistema de gestión y control de tráfico ferroviario.

### REQ-STC-001 · Integración en tiempo real por una única interfaz

- Fuente: Técnico 9.3.1 inc. 3 («Sistema de Control de Tráfico, con capacidad para supervisar, coordinar y optimizar la circulación ferroviaria en tiempo real»); contrato 7.7.1; técnico 9.1.3 y contrato 5.3.1 inc. 3 (sistema operativo desde la TdP)
- Obligación: El SGCTF se integra con el sistema de control de tráfico en tiempo real, desde la TdP
- Plazo y multa: Desde la TdP. El pliego no da multa propia; el anexo IV 5.3.2 fija 1.000 UP si el ATS (supervisión automática de trenes) «no cumple su función o faltante», y se toma que alcanza a esta integración («Interpretación: validar con el asesor»). El pliego no cuantifica «tiempo real»: se toman 5 s de punta a punta («Interpretación: validar con el asesor»)
- Criterio de aceptación: El resto del sistema habla con el STC solo a través de una interfaz del módulo con dos sentidos: recibir (posiciones, AUV, mensajes, alarmas, eventos del FAT y estado del enlace) y enviar (restricciones, programación y catálogo de secciones); la misma batería de tests de contrato pasa contra el simulador y contra cada adaptador real; cada mensaje recibido se guarda y publica su evento en la misma transacción, y en el simulador el evento sale dentro de los 5 s de emitido el mensaje
- Etapa: 2
- Estado: pendiente

### REQ-STC-002 · Sistema conectado en cada línea y su licencia

- Fuente: Contrato 5.2.1 inc. 7 (en la transición, decidir si se mantienen los sistemas de BCyL con sus licencias o se propone otro que cumpla el técnico art. 9) y 7.7.2 (sistema de BCyL con licencias vigentes, o sistema alternativo con «las licencias, certificaciones y adecuaciones necesarias»); PBCP Belgrano anexo 4 (ningún contrato de software ni licencia del STC pasa al concesionario)
- Obligación: Elegir y documentar en la transición qué sistema de control de tráfico se usa en cada línea y tener sus licencias vigentes
- Plazo y multa: Transición (120 días); 1.000 UP por día de atraso si falta para la TdP (anexo IV 5.5, condiciones de la cl. 5.2.1)
- Criterio de aceptación: Cada línea tiene configurado un sistema conectado (STC de BCyL, sistema alternativo o simulador) con el instrumento que lo respalda (licencia o contrato), su vigencia y la fecha desde la que rige; en producción la API arranca siempre y, desde la TdP, las rutas de operación de STC y tráfico de una línea con el simulador, sin sistema conectado o con la licencia vencida responden 503 `stc-no-habilitado` hasta que se regulariza, sin afectar a las otras líneas (ADR 0019); una licencia avisa con 90 y 30 días de anticipación a su vencimiento (reloj de REQ-PLA-005) y, vencida, una vez por día hábil mientras siga así; una línea con el simulador o sin sistema avisa 30 y 7 días antes de la TdP; los avisos los ve una persona del concesionario; cada cambio de configuración queda auditado
- Etapa: 1
- Estado: en-curso

### REQ-STC-003 · Simulador del STC

- Fuente: Técnico 9.3.1 inc. 3; ARO (STC) de BS 38, arts. 3, 5, 12, 15, 16 y 17 y de BS 230 y 137, arts. 2, 5, 13, 16, 17 y 18 (comportamiento que hay que reproducir); docs/fuentes/plan_de_construccion.md (falta el manual del STC: adaptador con interfaz propia y simulador)
- Obligación: Mientras no se tenga el manual de operación del STC ni la licencia, contar con un simulador que se comporte como el STC descrito en los boletines, para construir, probar y capacitar
- Plazo y multa: Antes de la TdP; sin multa propia
- Criterio de aceptación: El simulador implementa la misma interfaz que el adaptador real (REQ-STC-001) y reproduce, con reloj simulado y semilla fija, los escenarios: viaje normal (solicitud de entrada, AUV, confirmación, posición en cada SB, fin de viaje), AUV permisiva, de socorro y de auxilio por cola, alta y baja de restricciones, interrupción de vía, tren sin contacto, evento del FAT y caída del enlace; correr dos veces un escenario con la misma semilla da la misma secuencia de mensajes
- Etapa: 2
- Estado: pendiente

### REQ-STC-004 · Frontera con la seguridad vital

- Fuente: Técnico 9.3.1 inc. 3 (pide integrarse con el sistema de control, no construirlo); BS 38 párr. 2 y ARO (STC) arts. 1, 5, 8 y 17; BS 230 y 137, ARO (STC) art. 18 (FAT); hallazgos 07 §16 y 16 §4 (funciones vitales)
- Obligación: Las funciones de seguridad vital (emitir, alterar o cancelar AUV, bloquear secciones, frenar trenes) quedan en el STC; el sistema propio registra, planifica y supervisa
- Plazo y multa: Permanente; sin multa propia. Que esta frontera cumple el 9.3.1 es una lectura propia («Interpretación: validar con el asesor»)
- Criterio de aceptación: La interfaz con el STC no tiene ninguna operación para emitir, alterar o cancelar una AUV ni para frenar o liberar el freno de un tren (un test recorre la interfaz y falla si aparece una); toda escritura hacia el STC (restricción, programación, catálogo) sale de un registro aprobado con usuario, hora y número de origen, y un envío sin ese origen se rechaza
- Etapa: 2
- Estado: pendiente

### REQ-STC-005 · Canal autenticado con el STC

- Fuente: Técnico 9.2.3 (ciberseguridad, control de accesos y protección frente a accesos no autorizados); ARO (STC) de BS 38, término AUV («registrada en forma inviolable»)
- Obligación: Proteger la comunicación con el STC frente a accesos no autorizados
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Un mensaje que llega sin autenticación válida (firma o certificado del STC configurado) se rechaza, no genera eventos y queda en el log de seguridad con su origen; las credenciales del adaptador no están en el código ni en la base en claro; un mensaje repetido con el mismo identificador de origen no se procesa dos veces
- Etapa: 2
- Estado: pendiente

### REQ-STC-006 · Estado del enlace y recuperación tras una caída

- Fuente: Técnico 9.2.2 (24 h y operación ante indisponibilidad total o parcial); ARO (STC) de BS 38, definiciones generales (si se interrumpen las comunicaciones los trenes se detienen de inmediato) y art. 16 (fallas del STC); BS 230 y 137, ARO (STC) art. 17.1 (falla de las comunicaciones del STC)
- Obligación: Saber en todo momento si la integración con el STC funciona y, al volver, no perder ni duplicar lo ocurrido durante la caída
- Plazo y multa: Inmediato; sin multa propia
- Criterio de aceptación: Si el STC no responde ni envía latidos durante el tiempo configurado por línea, el enlace pasa a «caído» y se publica el evento con la hora del último mensaje, que usan TRA (procedimiento sin sistema) y BOL; al reconectar se piden los mensajes pendientes, se procesan en el orden de origen sin duplicados, el enlace vuelve a «operativo» con evento propio y el hueco sin datos queda listado con su inicio y su fin; el historial de estados del enlace se consulta por línea y período
- Etapa: 2
- Estado: pendiente

### REQ-STC-007 · Posición de cada tren

- Fuente: BS 38 párr. 2 y BS 230 intro («informa al PCC de forma continua la posición del tren a través del sistema GPS»); ARO (STC) de BS 38, art. 3, y de BS 230 y 137, art. 2 (mensaje 06 al entrar a cada SB); ARO (STC) de BS 38, término STC (coincidencia entre lo informado y el GPS); técnico 3.1 inc. 8 (seguimiento de trenes, en TRA)
- Obligación: Recibir de forma continua la posición, la velocidad y el sentido de cada tren y la entrada a cada SB
- Plazo y multa: Tiempo real; la multa por seguimiento (10.000 UP por tramo y día, técnico 3.1 inc. 8) es de TRA
- Criterio de aceptación: Cada posición se guarda con tren, locomotora, SB, ramal y km (REQ-PLA-007), velocidad, sentido, hora de origen y hora de recepción; una posición más vieja que la última guardada no la reemplaza como posición actual; una posición fuera de la concesión (REQ-RED-001) o fuera de las SB de la AUV vigente del tren se marca y publica un evento; una hora de origen que difiere de la de recepción en más del margen configurado se marca como reloj desfasado
- Etapa: 2
- Estado: pendiente

### REQ-STC-008 · Registro inviolable de cada AUV y su ciclo

- Fuente: ARO (STC) de BS 38, término AUV (p. 264) y arts. 5, 7 y 8; ARO (STC) de BS 230 y 137, término AUV y arts. 4, 5, 6, 7 y 8; técnico 9.2.5 (registros electrónicos de autorizaciones de circulación); matriz, plataforma: «AUV y mensajes registrados en forma inviolable en el centro de control»
- Obligación: Registrar en forma inviolable cada AUV que otorga el STC con sus campos y todos sus cambios: emisión, confirmación del jefe de tren, alteración (solo para acortar el destino), cancelación (solo con el tren en la SB de origen) y secciones liberadas
- Plazo y multa: Todo el plazo de la concesión (técnico 9.2.5); 10 años más (contrato 24.3.3)
- Criterio de aceptación: Cada AUV guarda número, tren, tren delante (permisiva), tipo (absoluta, permisiva, socorro, auxilio por cola), SB de inicio y de fin, secciones, boletín de servicio vigente, restricciones por renglón, velocidad máxima, último vagón y observaciones, tal como llegaron; cada cambio es un registro nuevo encadenado (REQ-PLA-003) y la base rechaza modificar o borrar uno; una alteración que alarga el destino, una cancelación con el tren fuera de la SB de origen o una AUV que no se confirma se registran igual y publican un evento de inconsistencia para TRA; la AUV vigente de un tren a una fecha y hora pasada se puede reconstruir
- Etapa: 2
- Estado: pendiente

### REQ-STC-009 · Mensajes y macros del STC

- Fuente: ARO (STC) de BS 230 y 137, arts. 2, 9, 11 y 14 (mensajes 01, 02, 06, 08, 09, 10 y 42; cruces); ARO (STC) de BS 38, arts. 3, 5, 8, 10, 12 y 13 (macros «Solicitud entrada a la vía», «AUV», «Solicitud de confirmación de autorización», «Solicitud de interrupción de vía», «Inclusión» y «Exclusión de restricción de velocidad», «Cruce de trenes») y término Macro
- Obligación: Registrar en forma inviolable toda la mensajería entre el PCC y los trenes: macros predefinidas con sus campos y mensajes de texto libre
- Plazo y multa: Cada mensaje; sin multa propia
- Criterio de aceptación: Existe un catálogo versionado de macros con sus campos por línea; un mensaje de una macro conocida se guarda con sus campos validados (por ejemplo, el 08 con prefijo, cantidad y SB y el 42 además con «SB libre»); un mensaje de una macro desconocida o con campos inválidos se guarda en crudo, se marca y avisa; el texto libre se guarda completo; cada mensaje queda con emisor, destinatario, hora de origen y de recepción y su respuesta, si la tiene, en el registro encadenado (REQ-PLA-003), y la base rechaza modificar o borrar uno
- Etapa: 2
- Estado: pendiente

### REQ-STC-010 · Tren sin contacto: eventos para la escalada

- Fuente: ARO (STC) de BS 38, art. 15.2; ARO (STC) de BS 230 y 137, art. 16.2 (ALERTA a más de 20 min sin comunicación con la TB; EMERGENCIA al vencer el tiempo estimado de llegada; «situación operativa de alto riesgo» 30 min después de la hora en que debía reportarse en la SB de destino de la AUV); matriz, tráfico: «Tren sin contacto»
- Obligación: Detectar la falta de comunicación con la TB de cada tren con AUV vigente y avisar en los tres umbrales, aunque la alarma del STC no llegue
- Plazo y multa: 20 min y 30 min, automático; sin multa propia. La hora en que el tren «debía reportarse» se toma de la llegada prevista que informe el STC y, si no la informa, del horario programado del tren para la SB de destino («Interpretación: validar con el asesor»). El protocolo de respuesta y las 3 h de las zonas sin radio (RO art. 116.5) son de TRA
- Criterio de aceptación: Con reloj simulado, un tren con AUV vigente que deja de reportar no genera nada a los 20 min justos y publica «alerta» al pasar los 20 min con el último punto y hora de contacto; publica «emergencia» al vencer la llegada prevista y «alto riesgo» 30 min después; una alarma del mismo tipo que llega del STC se vincula a la propia sin duplicarla; un mensaje del tren corta la cuenta y publica «contacto recuperado»
- Etapa: 2
- Estado: pendiente

### REQ-STC-011 · TB y FAT de cada vehículo

- Fuente: BS 230 intro y ARO (STC) etapa de transición (convivencia de MCT y TB); BS 137 intro (al terminar la transición solo circulan trenes con TB, y todo tren con TB circula con el FAT habilitado); ARO (STC) de BS 38, arts. 16 y 17; ARO (STC) de BS 230 y 137, arts. 17.2, 17.3 y 18.2 (con TB inoperable o sin FAT operable, el PCC lo sabe y el tren no pasa de 30 km/h; la anulación del FAT en trenes con TB averiada se fija por boletín de servicio; zorras sin TB solo con autorización expresa de la empresa)
- Obligación: Saber qué terminal lleva cada vehículo y si su TB y su FAT están operables, y que el PCC conozca los trenes que circulan sin ellos
- Plazo y multa: Permanente; sin multa propia (el no acatamiento de limitaciones de velocidad, 10.000 UP por tramo y día, anexo IV 5.2, lo controla TRA)
- Criterio de aceptación: Cada locomotora y zorra tiene tipo de terminal (TB, MCT o ninguna) y estado de TB y de FAT con fecha desde y fuente (STC o carga manual); un FAT anulado exige el número del boletín de servicio que lo dispone y una zorra sin TB con AUV exige la autorización de la empresa registrada; un tren sin TB operable o sin FAT operable que informa más de 30 km/h publica un evento de exceso; la lista de trenes en circulación sin TB o sin FAT operable sale en todo momento
- Etapa: 2
- Estado: pendiente

### REQ-STC-012 · Eventos del FAT y de la cerca electrónica

- Fuente: BS 38, «Sistema de frenado automático de tren (FAT)», y ARO (STC) art. 17.1; BS 230 y 137, ARO (STC) art. 18.1 (exceso de velocidad: alarmas, corte de tracción y freno; sobrepaso de los límites de la AUV: freno al tren y a los que circulan cerca, «cerca electrónica»); SO-PE-001 V.3.9 (datos del sistema OBC/STC para la investigación)
- Obligación: Registrar cada actuación del FAT como insumo para sucesos y para la supervisión
- Plazo y multa: Cada evento; sin multa propia
- Criterio de aceptación: Cada actuación se guarda con tren, causa (exceso de velocidad o sobrepaso de límites), etapa alcanzada (alarma, corte de tracción, freno), posición, velocidad, velocidad máxima y límites de la AUV vigente y, para la cerca electrónica, los trenes frenados por cercanía; cada actuación con freno publica un evento que SUC puede tomar para abrir un suceso; el listado de actuaciones se filtra por línea, ramal, tren y período
- Etapa: 2
- Estado: pendiente

### REQ-STC-013 · Restricciones de velocidad enviadas al STC

- Fuente: ARO (STC) de BS 230 y 137, arts. 1 y 13; ARO (STC) de BS 38, art. 12 (el STC incluye en cada AUV las restricciones de sus SB y comunica las altas y bajas; renglón con SB, km de inicio y de fin y velocidad máxima; tipo A de 5 a xx km/h y tipo B velocidad cero con «Contacto»: responsable de la cuadrilla, COD01 paso a nivel con protección activa que no funciona o no está atendido, COD02 cambio a verificar); Disposiciones de Seguridad Operativa V.13.2 y contrato 7.3.3 (Vía y Obras ordena, el centro de control emite); técnico 9.3.1 inc. 2
- Obligación: Que cada restricción temporaria aprobada llegue al STC y se aplique en las AUV, y que lo vigente en el STC coincida con lo vigente en el sistema propio
- Plazo y multa: Al ordenarse; 10.000 UP por tramo y día si no se acatan y 5.000 si no se establecen (anexo IV 5.2)
- Criterio de aceptación: Una restricción aprobada en BOL se envía con SB, km de inicio y de fin dentro de los límites de la SB, velocidad, tipo y contacto; velocidad cero exige tipo B y contacto, y una velocidad mayor que 0 y menor que 5 km/h, o mayor que la máxima permanente del tramo (RED) se rechaza; la confirmación del STC queda registrada y, sin confirmación en el tiempo configurado, la restricción queda «no aplicada en el STC» con evento; una conciliación periódica compara las restricciones vigentes en el STC con las propias y publica cada diferencia; la baja sigue el mismo circuito
- Etapa: 2
- Estado: pendiente

### REQ-STC-014 · Interrupciones de vía por sección

- Fuente: ARO (STC) de BS 38, art. 10 (solicitud de interrupción de hasta 4 SB con responsable, confirmación y liberación por el mismo solicitante; sin TB, planilla «Interrupción de sector» con número y marca «ANULADA»); ARO (STC) de BS 230 y 137, art. 11 (el STC genera un número por cada SB interrumpida); RO de San Martín y Urquiza, art. 111
- Obligación: Registrar cada interrupción de vía para trabajos o maniobras y vincularla con el trabajo que la motiva
- Plazo y multa: Cada interrupción; sin multa propia (las 5.000 UP por trabajos sin limitación establecida, anexo IV 5.2, las controla BOL)
- Criterio de aceptación: Cada interrupción se guarda con número por SB, SB comprendidas, responsable, hora de pedido, de confirmación y de liberación y origen (macro o planilla); una liberación hecha por otra persona que el solicitante se marca; la interrupción se vincula con la ventana de trabajo de MAN u OBR que coincide en SB y horario, y una interrupción sin ventana o abierta después del fin de su ventana publica un evento; una AUV vigente sobre una SB interrumpida publica una inconsistencia
- Etapa: 2
- Estado: pendiente

### REQ-STC-015 · Catálogo de secciones de bloqueo

- Fuente: ARO (STC) de BS 38, términos Itinerario, punto singular, SB y SDC (p. 264, 268 y 269) y art. 1; ARO (STC) de BS 230 y 137, términos AUV, SB, punto singular y SDC (p. 467 y 468) y art. 2 (patios registrados con modo maniobra y 30 km/h); hallazgo 16 §4 (un error de configuración en estos datos es un riesgo vital)
- Obligación: Llevar por línea los sectores con STC, sus SB, puntos singulares, SDC y patios registrados con identificación y límites kilométricos, como los publica el Itinerario, y mantenerlos iguales a los del STC
- Plazo y multa: Para la TdP; los cambios de nomenclatura se comunican por boletín de servicio; sin multa propia
- Criterio de aceptación: Cada SB tiene ramal, km desde y hasta, vía y nombre; el nombre se valida contra la nomenclatura (siglas de las dos estaciones entre estaciones de vía única; sigla más P, D o X dentro de una estación; número de vía en vía doble) salvo variante con el boletín de servicio que la dispone; dos SB de la misma vía no se superponen y los km de un sector con STC sin SB se listan; cada cambio exige boletín de servicio y fecha y conserva la versión anterior; la exportación al Itinerario y la conciliación con el catálogo del STC listan cada diferencia
- Etapa: 2
- Estado: pendiente

### REQ-STC-016 · Programación de trenes hacia el STC

- Fuente: ARO (STC) de BS 230 y 137, art. 5 (el PCC otorga la AUV según la programación del tren); ARO (STC) de BS 38, término STC (un tren no programado que pide entrar se programa automáticamente según su tipo) y art. 3 (macro «Solicitud entrada a la vía»: solicitud, tren, SB, destino, conductor, orden de servicio)
- Obligación: Que el STC tenga la programación de los trenes que planifica el sistema propio y que todo tren no programado que pide entrar quede registrado
- Plazo y multa: Cada tren; sin multa propia
- Criterio de aceptación: Un tren programado en TRA se envía con prefijo, tipo, operador, locomotoras, SB de origen y de destino y horario, y sus cambios y cancelaciones también; la confirmación del STC queda registrada; una solicitud de entrada de un prefijo sin programación crea un tren «no programado» con lo que trae el mensaje y publica un evento para TRA; una solicitud de un tren de un operador sin convenio vigente (ACC) se marca
- Etapa: 2
- Estado: pendiente

### REQ-STC-017 · Tripulación en la TB y habilitación para el STC

- Fuente: BS 230 intro y BS 131 (todo el personal de trenes debe estar capacitado en el STC según su manual de operación); RO de Belgrano, arts. 166 y 167; ARO (STC) de BS 230 y 137, arts. 2 (login, embarque y cambio de conductor) y 12 (relevo con verificación de las AUV vigentes); ARO (STC) de BS 38, arts. 3 y 11; matriz, personal: «Curso del STC aprobado para tomar servicio»
- Obligación: Saber quién opera cada tren en la TB y que solo tome servicio personal con el curso del STC aprobado
- Plazo y multa: Antes de operar; sin multa propia
- Criterio de aceptación: Cada login, embarque, desembarque, cambio de conductor y relevo se guarda con persona, rol, tren y hora; el relevo guarda las AUV vigentes en ese momento; un login de una persona desconocida o sin el curso del STC vigente según PER publica un evento para TRA y PER
- Etapa: 2
- Estado: pendiente

### REQ-STC-018 · AUV de contingencia en el mismo registro

- Fuente: ARO (STC) de BS 38, arts. 6 (AUV telefónica: formulario con tipo, número, fecha, hora, tren, lugar, AUV que anula, SB de procedencia y destino, SB intermedias, tramos a velocidad reducida, límites de velocidad, boletín en efecto, otras instrucciones, hora de OK, controlador y quien copia; sin raspaduras; no vale sin hora de aprobación) y 16; ARO (STC) de BS 230 y 137, arts. 6 y 17.1 a 17.3; RO de San Martín y Urquiza, art. 103
- Obligación: Cuando el STC no puede emitir o mostrar la AUV, la que se otorga por el medio disponible y se copia a mano queda en el mismo registro que las del STC
- Plazo y multa: Durante la falla; sin multa propia. Copiar, grabar el audio y avisar el procedimiento de emergencia son de TRA
- Criterio de aceptación: Una AUV de contingencia se carga con todos los campos del formulario del art. 6 en el registro de REQ-STC-008, con su numeración propia sin chocar con la del STC; no queda vigente sin hora de OK y controlador; no se edita: se corrige anulándola con otra; al volver el enlace, una AUV de contingencia vigente que se superpone en SB con una del STC publica una inconsistencia; la consulta de AUV de un tren devuelve las dos fuentes en orden
- Etapa: 2
- Estado: pendiente

### REQ-STC-019 · Equipos compatibles de los operadores

- Fuente: Técnico 5.6.3 inc. 6 (material rodante con sistemas de control de tráfico plenamente compatibles con los del concesionario, verificado de forma sistemática y continua); contrato 7.7.4; PBCP Belgrano anexo 4, acuerdo de Salta cl. 2 (p. 134) y acuerdo de Chaco cl. 2 (p. 227): SOFSE equipa sus trenes con equipos compatibles con el sistema satelital de AUV y su TB; matriz, protección de trenes: convenios Retiro–Rufino y FEPASA y sistema satelital MCT (el texto de esos convenios no se relevó)
- Obligación: Exigir que el material de los operadores tenga equipos compatibles con las AUV y con el sistema satelital antes de circular
- Plazo y multa: Antes de circular; 10.000 UP por formación que circule en incumplimiento del marco regulatorio (anexo IV 5.2)
- Criterio de aceptación: Cada locomotora de un operador tiene su terminal registrada con identificador, tipo, versión compatible y fecha de la última verificación; la programación de un tren (REQ-STC-016) cuya locomotora de cabeza no tiene terminal compatible habilitada se rechaza con el motivo; una posición o mensaje de una terminal no registrada publica un evento; el estado de compatibilidad de cada locomotora sale para la fiscalización de ACC
- Etapa: 2
- Estado: pendiente

### REQ-STC-020 · Especificaciones de interoperabilidad para los operadores

- Fuente: Técnico 9.3.2 (el concesionario fija las especificaciones técnicas mínimas de interoperabilidad que deben cumplir los sistemas de los operadores); contrato 7.7.4 (todos los operadores usan un sistema compatible e interoperable)
- Obligación: Publicar y mantener las especificaciones mínimas con las que los sistemas de los operadores interactúan con el SGCTF
- Plazo y multa: Transición; sin multa propia
- Criterio de aceptación: La especificación (contrato de la API y esquemas de los eventos y mensajes) se genera desde el código con versión; un test de contrato falla si la implementación no la cumple; un cambio incompatible en una versión publicada falla la compuerta salvo que suba la versión mayor; los ejemplos de la especificación se validan contra sus esquemas; un operador puede probar contra el simulador (REQ-STC-003) con la misma interfaz
- Etapa: 2 (pasado desde la etapa 1 el 2026-11-26, por la revisión de la planificación: probar contra el simulador de REQ-STC-003, que es de la etapa 2; la etapa 1 no se podría cerrar)
- Estado: pendiente

### REQ-STC-021 · Aviso de cambio de sistema con 3 meses

- Fuente: Contrato 7.7.3 (el SGCTF se puede cambiar durante la concesión sin afectar la operación, avisando a la CNRT y a los operadores con una antelación no menor a 3 meses)
- Obligación: Avisar a la CNRT y a cada operador cualquier cambio del sistema de control de tráfico al menos 3 meses antes de su entrada en vigencia
- Plazo y multa: 3 meses antes; sin multa propia. Se toma que también cuenta como cambio una nueva versión mayor de las especificaciones de interoperabilidad (REQ-STC-020) («Interpretación: validar con el asesor»)
- Criterio de aceptación: Un cambio del sistema conectado en una línea (REQ-STC-002) o de versión mayor de la especificación exige fecha programada y la constancia de aviso a la CNRT y a cada operador con convenio vigente; activar el cambio antes de 3 meses calendario desde el último aviso se rechaza; los operadores sin aviso se listan; el cambio sin aviso no se puede activar
- Etapa: 2
- Estado: pendiente

### REQ-STC-022 · Datos del STC como prueba

- Fuente: Técnico anexo 1, SO-PE-001 V.3.9 (Seguridad Operativa puede pedir los datos del registrador de eventos y del sistema OBC/STC); PBCP Belgrano anexo 4, acuerdo de Córdoba art. 10 (si falla el registrador del tren vale la grabación del puesto de control de BCyL); anexo IV 7 (el descargo solo admite prueba documental)
- Obligación: Entregar, para una investigación o un descargo, todo lo que el STC registró de un tren o de un tramo en un período
- Plazo y multa: A pedido; sin multa propia
- Criterio de aceptación: Dados un tren o un ramal con km, y un período, sale una exportación con posiciones, AUV y sus cambios, mensajes, interrupciones, eventos del FAT y estado del enlace, ordenados por hora de origen, con la huella de la cadena de REQ-PLA-003; generarla dos veces con el mismo corte da el mismo archivo (REQ-PLA-009); un suceso de SUC puede adjuntarla
- Etapa: 2
- Estado: pendiente

### REQ-STC-023 · Acceso a los datos del STC

- Fuente: Técnico 9.2.3 (control de accesos); RO de San Martín y Urquiza, art. 142 (no divulgar el contenido de las comunicaciones fuera de sus destinatarios) y art. 407 (confidencialidad de los accidentes); técnico 10.2 (acceso de la CNRT)
- Obligación: Restringir quién ve los datos del STC y dejar constancia de cada consulta
- Plazo y multa: Permanente; sin multa propia. Que un operador vea solo sus trenes y no la posición de los de otros es una lectura propia del acceso abierto («Interpretación: validar con el asesor»)
- Criterio de aceptación: Un usuario solo ve trenes, AUV y mensajes de su empresa, línea y ramal (REQ-PLA-006); un operador ve solo sus trenes; la CNRT ve todo en solo lectura; el texto libre de los mensajes solo lo ven el centro de control y quien investiga un suceso; cada consulta y exportación queda auditada con usuario, filtro y hora
- Etapa: 2
- Estado: pendiente
