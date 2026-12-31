# Requisitos de Sucesos y emergencias (SUC)

Obligaciones del pliego sobre accidentes, incidencias y el plan de respuesta ante emergencias (PRE). Fuentes: técnico art. 8 y anexo 1 (norma SO-001 y procedimiento SO-PE-001 de BCyL, que rigen mientras el concesionario no presente su propio PRE); contrato 7.6, 9.3, 24 y 26 y anexo IV; reglamento operativo de San Martín y Urquiza; convenios del anexo 4 de los PBCP. Las filas de la matriz por artículo están en [docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt) y el detalle en [docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/) (05, 06, 03, 04, 07, 11 a 13, 17 a 19).

Abreviaturas: UP, unidad de penalización del anexo IV (100 × peaje máximo vigente); DH, días hábiles administrativos con feriados nacionales; AC, Autoridad de Contralor (CNRT); JST, Junta de Seguridad en el Transporte; OF, operador ferroviario. La multa de 10.000 UP por infracción es la del anexo IV 5.2 para «cualquier incumplimiento vinculado al SGSO y/o Plan de Respuesta ante Emergencias».

### REQ-SUC-001 · Aviso inicial con los once datos mínimos

- Fuente: SO-PE-001 V.1.1.1, V.3.1 y V.4.1; SO-001 IV.3.1.1; reglamento operativo art. 5; técnico 8.3.2
- Obligación: Todo accidente o incidente se informa de inmediato al centro de control con los once datos mínimos: fecha y hora; tren o locomotora; conductor y jefe de tren; origen y destino; km, división y ramal; si afecta la vía principal; magnitud; daños estimados en vía y su longitud; estado del tiempo; acceso vehicular; otros datos
- Plazo y multa: Inmediato; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: El alta rechaza un suceso sin hora del suceso, hora de conocimiento, ramal y km; los otros datos de los once que falten quedan listados en el suceso, y el suceso no puede pasar a «informado» mientras falte alguno sin la marca «no aplica» con fundamento
- Etapa: 1
- Estado: hecho

### REQ-SUC-002 · Clasificación con las tipologías del pliego

- Fuente: Técnico 2.1.1.1 (siete tipos de accidente) y 2.1.1.9 (incidencia operacional); SO-001 III.1 a III.3
- Obligación: Clasificar cada suceso como accidente ferroviario, en uno de los siete tipos cerrados (colisiones y choques; semicolisiones; descarrilamientos; eventos suicidas; incendios y derrames; daños humanos; otros), o como incidencia operacional sin consecuencia material o personal; las «no conformidades» y «deficiencias de seguridad» no son incidencias
- Plazo y multa: —
- Criterio de aceptación: Un accidente sin uno de los siete tipos se rechaza; un registro marcado como no conformidad o deficiencia de seguridad no entra al registro de incidencias y sale como evento para el SGSO; la gravedad usa la escala de SO-001 III.1.3 y III.2 (víctima fatal, herido, accidente grave, accidente leve, incidente grave)
- Etapa: 1
- Estado: hecho

### REQ-SUC-003 · Coordinar la respuesta y derivar los avisos

- Fuente: Contrato 7.6.1.1 y 7.6.1.2; técnico 8.1.7 inc. 1, 2 y 4; SO-PE-001 V.1.2, V.1.3, V.1.3.9, V.2.3, V.2.4 y V.3.3; SO-001 IV.3.3 y IV.4.3
- Obligación: El concesionario coordina la respuesta operacional a todo accidente según el PRE: avisa a las áreas de la jurisdicción, a emergencias (policía, emergencia médica, bomberos), a la Guardia Pasiva Legal, al operador del tren, a RR. HH. y la ART si hay personal herido, a Comercial si hay pérdida de carga y a las autoridades
- Plazo y multa: Inmediato; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Dado un suceso, la derivación sale de su tipo, gravedad, ramal y km (jurisdicción) y de si hay terceros, heridos, personal herido, pérdida de carga u operador; cada aviso queda con destinatario, hora, canal y constancia (huella del texto); el suceso publica el evento que usa el boletín de novedades (módulo BOL)
- Etapa: 1
- Estado: hecho

### REQ-SUC-004 · Iniciar la restitución en 24 horas

- Fuente: Técnico 8.3.1; contrato 7.6.4.5
- Obligación: Ante un accidente, iniciar los trabajos para restituir la circulación dentro de las 24 h de ocurrido el suceso o de que haya entrado en conocimiento del concesionario
- Plazo y multa: 24 h; 10.000 UP por infracción al PRE (anexo IV 5.2). Base del reloj: la hora de conocimiento, que nunca es anterior a la del suceso («Interpretación: validar con el asesor»: el pliego admite las dos horas y se toma la más tardía)
- Criterio de aceptación: Un accidente que interrumpe la circulación abre un reloj obligatorio que vence 24 h después de la hora de conocimiento, avisa a las 18 h y se cumple al registrar la hora de inicio de los trabajos; un inicio registrado después del vencimiento queda como «cumplido tarde»
- Etapa: 1
- Estado: hecho

### REQ-SUC-005 · Procurar restablecer la circulación en 24 horas

- Fuente: Contrato 7.6.4.1; técnico 24.3.3
- Obligación: Intervenir de inmediato, liberar la vía y procurar restablecer la circulación dentro de las 24 h de ocurrido el suceso o de su conocimiento
- Plazo y multa: 24 h, obligación de medios («procurando»); sin multa propia. Es un reloj distinto del de REQ-SUC-004 («Interpretación: validar con el asesor»: el técnico obliga a iniciar; el contrato pide procurar restablecer)
- Criterio de aceptación: Un suceso que interrumpe la circulación abre un reloj marcado «objetivo», separado del de inicio de la restitución, que se cumple al normalizar el tramo; la normalización registra la hora real y la duración de la interrupción por ramal
- Etapa: 1
- Estado: hecho

### REQ-SUC-006 · Informar el hecho relevante en 24 horas

- Fuente: Contrato 24.3.1 y 4.1.1 inc. 20
- Obligación: Informar al Concedente y a la CNRT dentro de las 24 h de conocido todo hecho que pueda afectar significativamente la continuidad del servicio, la seguridad operacional, el cumplimiento del contrato o la conservación de los bienes
- Plazo y multa: 24 h desde el conocimiento; 100 UP por día de demora y 1.000 UP por día si la información no se presenta (anexo IV 5.5). El reloj arranca solo cuando el suceso tiene un motivo (víctimas fatales, heridos, accidente grave, interrupción de la vía principal, incendio o derrame, incidente grave) y corre hasta que alguien lo descarta con fundamento («Interpretación: validar con el asesor»)
- Criterio de aceptación: Un suceso con alguno de esos motivos abre el reloj de 24 h desde la hora de conocimiento; descartarlo exige un fundamento que queda guardado sin poder cambiarse, y la auditoría lo referencia; el reloj se cumple cuando la comunicación al Concedente y a la CNRT sale con hora y constancia (huella del texto enviado)
- Etapa: 1
- Estado: hecho

### REQ-SUC-007 · Pedido de informe al personal y descargo en 48 horas

- Fuente: SO-PE-001 V.1.11, V.3.4 a V.3.7 y formularios SO-PE-001/06 y /07
- Obligación: Normalizada la circulación, el referente de Seguridad Operacional pide informe al personal interviniente, que responde por escrito las circunstancias y causas del evento
- Plazo y multa: 48 h desde la notificación del pedido; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Cada pedido de informe notificado abre un reloj de 48 h por agente, que se cumple al recibir el descargo firmado; pedido y descargo quedan en el expediente con su huella y son confidenciales (solo los ven los roles autorizados)
- Etapa: 1
- Estado: hecho

### REQ-SUC-008 · Expediente del suceso en 5 días hábiles

- Fuente: Técnico 8.3.2 y 8.3.3; contrato 7.6.4.2; SO-PE-001 V.1.6 a V.1.11, V.2.5, V.3.8, V.4 y formularios /02 a /05; SO-001 IV.3.1.2 a
- Obligación: Iniciar la investigación interna de causas y reunir pruebas, sin perjuicio de la JST; el expediente completo llega a Seguridad Operacional, en digital y en papel, dentro de los 5 DH de ocurrido el accidente
- Plazo y multa: 5 DH desde el suceso; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: El reloj vence al final del quinto día hábil posterior al suceso, sin contar feriados nacionales; el expediente exige los documentos que pide el tipo de suceso (descarrilamiento: informe sectorial /02 con las cuatro firmas y planilla de recursos /04; accidente con terceros o corte de vía: informe /03, con la /04 si hubo daños; incidente: informe /05) y no se puede presentar si falta alguno o alguna firma
- Etapa: 1
- Estado: hecho

### REQ-SUC-009 · Informe de investigación con causas, medidas y cronograma

- Fuente: Técnico 8.3.3 y 8.3.4; contrato 7.6.4.2 y 7.6.4.3
- Obligación: Cada investigación interna termina en un informe con las causas, las medidas correctivas y su cronograma
- Plazo y multa: Al cerrar la investigación; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Un suceso no se cierra sin un informe de investigación firmado que tenga al menos una causa y una medida correctiva con responsable y fecha, o el fundamento de por qué no hacen falta medidas
- Etapa: 1
- Estado: hecho

### REQ-SUC-010 · Preservar las evidencias

- Fuente: Técnico 8.3.4; contrato 7.6.4.3; SO-001 IV.2 y IV.3.1.2 c; SO-PE-001 V.1.5.3 y V.3.9.2; reglamento operativo arts. 400 y 404
- Obligación: Preservar las evidencias para las investigaciones técnicas y judiciales: fotos y video del lugar, documentos firmados, descarga del registrador de eventos y de la terminal a bordo, inspecciones posteriores
- Plazo y multa: Desde el suceso; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Cada evidencia se guarda con su huella SHA-256, autor, hora de carga y hora de captura; un intento de reemplazarla o borrarla falla; corregir un documento firmado crea una versión nueva y conserva la anterior; la verificación del expediente recalcula las huellas y detecta una alterada
- Etapa: 1
- Estado: hecho

### REQ-SUC-011 · Acta conjunta con el operador en el suceso

- Fuente: SO-001 IV.4.5; SO-PE-001 V.3.8 y V.5; convenios con SOFSE del anexo 4 de los PBCP (acuerdo marco 2014 y adenda 2017, art. 8; acuerdos de Salta y Chaco 2025, cl. 7; Retiro–Rufino, cl. 6; Garupá–Encarnación, cl. 4)
- Obligación: En un accidente de un operador en la red, labrar un acta conjunta de ambas empresas con el hecho, la mecánica y las causas, firmada por los responsables de las dos, para presentar a la Autoridad de Control
- Plazo y multa: En el suceso; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Si el suceso involucra un tren de un operador, el expediente exige el acta conjunta con hecho, mecánica y causas y las firmas del concesionario y del operador. Con la sola firma del concesionario el acta queda pendiente y el expediente se presenta únicamente con la constancia de que se le requirió la firma al operador (a quién, cuándo, por qué medio y el comprobante); lo presentado dice «firma del operador pendiente». Sin la firma del concesionario, o sin esa constancia, no se presenta. La firma del operador puede sumarse después, con su fecha, sin cambiar lo presentado. El cierre exige siempre las dos firmas («Interpretación: validar con el asesor»)
- Etapa: 1
- Estado: en-curso

### REQ-SUC-012 · Informe conjunto final con el operador

- Fuente: Técnico 8.3.6 y 8.4.1
- Obligación: La investigación concluye con un informe conjunto del operador ferroviario y el concesionario que identifica causas, responsables y medidas, y se presenta a la Autoridad de Control
- Plazo y multa: Al cerrar la investigación; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Un suceso con operador no se cierra sin el informe conjunto con causas, responsables y medidas firmado por las dos partes; su presentación a la CNRT queda con hora y constancia, y el informe se adjunta a la fila del suceso en el registro de REQ-SUC-014
- Etapa: 1
- Estado: en-curso

### REQ-SUC-013 · Medidas correctivas con evidencia de eficacia

- Fuente: Técnico 8.2.1, 8.2.2 y 8.3.5; contrato 7.6.3.1 y 7.6.4.4
- Obligación: Aplicar las medidas preventivas y correctivas de los informes y las que pidan la CNRT, la JST u otra autoridad, en el plazo que fijen o en uno razonable, y verificar con evidencia documental que se aplicaron y son eficaces
- Plazo y multa: El que fije la autoridad; si no lo fija, uno razonable que carga quien registra la medida («Interpretación: validar con el asesor» qué plazo es razonable); 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Cada medida tiene origen (investigación propia, CNRT, JST u otra autoridad), responsable y vencimiento; no pasa a «cumplida» sin evidencia adjunta ni a «verificada» sin la evaluación de eficacia; una medida vencida sin cumplir genera una alerta
- Etapa: 1
- Estado: hecho

### REQ-SUC-014 · Registro semestral de accidentes e incidencias

- Fuente: Técnico 8.4.1; contrato 7.6.5.1 y 24.1.3.1
- Obligación: Llevar un registro actualizado de todos los accidentes ferroviarios y las incidencias operacionales sin consecuencia material o personal, con fecha, lugar, tipología, causas presuntas, consecuencias, medidas adoptadas y el informe conjunto, y remitirlo a la CNRT cada semestre
- Plazo y multa: Semestral; 100 UP por día de demora (anexo IV 5.5, informes de la cláusula 24); incompleto cuenta como no presentado. El contrato no fija el día de remisión: semestres contados desde la toma de posesión y fecha de remisión configurable («Interpretación: validar con el asesor»)
- Criterio de aceptación: El registro de un semestre incluye todos los accidentes e incidencias con fecha dentro del período, con los siete campos por fila; se emite con fecha de corte y regenerarlo con la misma versión y corte da el mismo archivo; un reloj avisa antes de la fecha de remisión y se cumple con el envío con constancia
- Etapa: 1
- Estado: hecho

### REQ-SUC-015 · Forma del registro fijada por la CNRT o la JST

- Fuente: Técnico 8.4.1 («podrán disponer la forma y/o alcance»); consulta sugerida 6
- Obligación: La AC y la JST pueden disponer la forma y el alcance de los elementos del registro de accidentes e incidencias
- Plazo y multa: Cuando la autoridad lo disponga; —
- Criterio de aceptación: Los campos y el orden del registro emitido salen de una plantilla versionada; cambiar la plantilla no altera los registros ya emitidos, que se regeneran con su versión original
- Etapa: 1
- Estado: hecho

### REQ-SUC-016 · Conservar los registros durante la concesión y 10 años más

- Fuente: Técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3
- Obligación: Conservar los registros e informes de accidentes e incidencias durante todo el plazo de vigencia y no menos de 10 años desde su terminación, o el plazo mayor de la ley aplicable
- Plazo y multa: Plazo de vigencia (50 años) más 10 años; —
- Criterio de aceptación: Sucesos, expedientes, evidencias y registros emitidos no se pueden borrar: la base rechaza el DELETE; cada uno lleva su fecha de conservación (fin de la concesión más 10 años) y la exportación completa en formato abierto los incluye con sus huellas verificables
- Etapa: 1
- Estado: hecho

### REQ-SUC-017 · Colaborar con la JST sin omisiones

- Fuente: Técnico 8.4.2 y 8.3.3; contrato 7.6.4.2; SO-001 IV.3.2.1 d
- Obligación: Prestar a la JST y a las demás autoridades competentes la máxima colaboración y la información disponible, sin omisiones
- Plazo y multa: A pedido de la autoridad; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: La exportación del expediente de un suceso para una autoridad incluye todos sus documentos, evidencias con huella, comunicaciones e historial de auditoría; incluye los datos personales reservados solo si se registra la autoridad y el motivo del pedido, y queda auditada
- Etapa: 1
- Estado: en-curso

### REQ-SUC-018 · Parte diario de novedades a la CNRT

- Fuente: Anexo 1 del técnico: SO-001 IV.3.2.1, SO-PE-001 V.1.5, V.1.12, V.3.9 y formulario SO-PE-001/01
- Obligación: Seguridad Operacional arma cada día el parte de novedades (novedades del día, novedades anteriores, ampliaciones, cortes de vía permanentes y medidas preventivas) y lo envía a las áreas y a la CNRT por correo
- Plazo y multa: Diario; —
- Criterio de aceptación: El parte del día D incluye los sucesos con fecha D, los anteriores todavía abiertos, sus ampliaciones y los cortes de vía vigentes; su envío queda con hora y constancia; un día sin parte enviado genera una alerta
- Etapa: 1
- Estado: hecho

### REQ-SUC-019 · Plan de respuesta vigente comunicado en la transición

- Fuente: Contrato 7.6.2.1 y 7.6.2.2; técnico 8.1.1 a 8.1.3 y 8.1.6
- Obligación: Tener un PRE comunicado a la CNRT durante la etapa de transición y coordinado con los operadores; si el concesionario no presenta uno propio, rige el del anexo 1 (SO-001 y SO-PE-001); asegurar que lo cumplan el personal propio, los contratistas y los operadores
- Plazo y multa: Etapa de transición; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: El sistema registra qué versión del PRE rige, desde qué fecha, con la constancia de comunicación a la CNRT y la de coordinación con cada operador; sin versión propia comunicada, la vigente es la del anexo 1
- Etapa: 1
- Estado: hecho

### REQ-SUC-020 · Revisión anual del plan de respuesta

- Fuente: Contrato 7.6.2.3; técnico 8.1.4
- Obligación: Revisar el PRE al menos una vez por año y cada vez que haya cambios significativos en la infraestructura o en la operación
- Plazo y multa: Anual y ante cambios significativos; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Cada revisión queda como versión del PRE con fecha, motivo y responsable; un reloj vence a los 12 meses de la última revisión y avisa antes; un cambio significativo registrado abre una revisión pendiente
- Etapa: 1
- Estado: hecho

### REQ-SUC-021 · Simulacros con operadores y organismos públicos

- Fuente: Contrato 7.6.2.4; técnico 8.1.5
- Obligación: Hacer simulacros periódicos del PRE con los operadores y los organismos públicos
- Plazo y multa: Periódico sin frecuencia fija; se toma al menos uno por año («Interpretación: validar con el asesor»); 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Cada simulacro registra fecha, escenario, participantes (operadores y organismos), resultados y acciones derivadas con evidencia; pasados 12 meses sin simulacro se genera una alerta
- Etapa: 1
- Estado: hecho

### REQ-SUC-022 · Capacitación anual en el plan de respuesta

- Fuente: Técnico 8.1.7 inc. 3; contrato 7.6.2
- Obligación: Capacitar en el PRE al personal operativo y jerárquico al menos una vez por año calendario; la AC puede exigir los registros de toda la concesión
- Plazo y multa: Anual (año calendario); 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Cada capacitación registra fecha, contenido, instructor, asistentes y constancia; al cierre del año calendario el sistema lista a quienes del personal operativo y jerárquico no la tienen; el registro de cualquier año se exporta para la CNRT
- Etapa: 1
- Estado: hecho

### REQ-SUC-023 · Recursos y contactos de emergencia por jurisdicción

- Fuente: Técnico 8.1.7 inc. 4 y 5; SO-001 IV.3.3 (Guardia Pasiva Legal 24 h); SO-PE-001 V.1.1.1 y V.1.3
- Obligación: Coordinar con las autoridades y tener disponibles equipos de auxilio, comunicaciones, brigadas y material de señalamiento
- Plazo y multa: Permanente; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Dado un ramal y un km, el sistema devuelve los contactos de emergencias de esa jurisdicción, los del centro de control y la guardia legal, y los recursos de auxilio con su base y estado; un recurso fuera de servicio no se ofrece como disponible
- Etapa: 1
- Estado: hecho

### REQ-SUC-024 · Denuncia, testigos y víctimas con datos reservados

- Fuente: SO-001 IV.3.1.2 b; SO-PE-001 V.2.1, V.3.3.5 a V.3.3.8 y formulario /03; reglamento operativo arts. 403 y 406
- Obligación: Hacer la denuncia policial en todos los casos (o exposición civil si la policía no la toma) e identificar a testigos, víctimas, conductores de vehículos y a quien socorrió, con nombre, documento, domicilio y teléfono
- Plazo y multa: Inmediato; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Un suceso con terceros no se presenta sin la denuncia o la exposición civil (comisaría, fecha y número); los datos personales de testigos, víctimas y lesiones se guardan en campos reservados que solo ven los roles autorizados, y cada consulta queda auditada (Ley 25.326)
- Etapa: 1
- Estado: hecho

### REQ-SUC-025 · Confidencialidad y difusión validada

- Fuente: SO-001 IV.3.1.3 y IV.3.1.4; reglamento operativo art. 407
- Obligación: La información de accidentes e incidentes es confidencial; solo se difunde validada por Seguridad Operacional y por los voceros autorizados; los datos de terceros y de empleados lesionados solo se dan a representantes autorizados o funcionarios públicos
- Plazo y multa: Permanente; —
- Criterio de aceptación: Los eventos de integración y los envíos a terceros nunca llevan los datos personales reservados; una comunicación externa del suceso que no sea a una autoridad exige la validación previa de Seguridad Operacional, que queda auditada
- Etapa: 1
- Estado: hecho

### REQ-SUC-026 · Arrollamientos: registro de la CNRT y denuncia a la ART

- Fuente: Convenios colectivos del anexo 4 de los PBCP: CCT LF art. 34 y CCT UF (Res. SRT 558/2009 y 65/2011)
- Obligación: Ante un arrollamiento, comunicarlo al registro habilitado por la CNRT, hacer la denuncia inmediata a la ART, someter al conductor a evaluación psicofísica y a entrevistas mensuales, con actas fechadas y firmadas archivadas en orden cronológico; se tienen en cuenta los arrollamientos anteriores del trabajador
- Plazo y multa: ART inmediato; registro de la CNRT en el plazo y forma que fije la CNRT; entrevistas mensuales; sin multa del anexo IV. El seguimiento médico mensual lo lleva el módulo de personal (PER) y este módulo dispara el circuito («Interpretación: validar con el asesor»)
- Criterio de aceptación: Un suceso de tipo colisión con persona y conductor identificado genera las comunicaciones al registro de la CNRT y a la ART con hora y constancia, y publica el evento que abre el seguimiento del conductor; el historial de arrollamientos por trabajador se consulta desde sus sucesos
- Etapa: 1
- Estado: hecho

### REQ-SUC-027 · Daños de terceros: registro, costos y reconstrucción

- Fuente: Contrato 9.3.3 a 9.3.5; SO-001 IV.4.7; SO-PE-001 V.1.3.9 y formulario SO-PE-001/04
- Obligación: El concesionario asume la pérdida o destrucción de los bienes desde la toma de posesión, incluso por hechos de terceros (vandalismo, robo, protesta social, accidentes de tránsito), y debe reconstruirlos; registrar los recursos usados y cuantificar los daños para el reclamo al tercero o a la aseguradora
- Plazo y multa: Al ocurrir; la producción del daño es incumplimiento sancionable (contrato 9.3.5 y cláusula 25)
- Criterio de aceptación: Un suceso de daño por terceros registra los bienes afectados por ramal y km, los recursos y costos por área de la planilla /04 y el estado de la reconstrucción hasta su cierre; al firmarse la planilla se publica el evento de costos del suceso para el ERP
- Etapa: 1
- Estado: hecho

### REQ-SUC-028 · Accidentes con trenes de pasajeros: estadísticas e informe

- Fuente: Convenios con SOFSE del anexo 4 de los PBCP (acuerdo marco 2014, arts. 7 y 8; Retiro–Rufino; Garupá–Encarnación); circular 5, consulta 98 (el concesionario continúa esos contratos)
- Obligación: Conservar registros y estadísticas de cada evento dañoso con trenes de pasajeros hasta que prescriban las acciones, informar los accidentes e incidentes a la Autoridad de Control y dar copia a SOFSE
- Plazo y multa: Al ocurrir; conservación hasta la prescripción; —
- Criterio de aceptación: Un suceso con un tren de pasajeros queda vinculado al convenio que corresponde; su informe a la CNRT sale con copia al operador de pasajeros y constancia de ambos envíos; el sistema emite la estadística de accidentes por convenio y período
- Etapa: 1
- Estado: hecho

### REQ-SUC-029 · Aviso de demandas y reclamos al operador de pasajeros

- Fuente: Convenios con SOFSE del anexo 4 de los PBCP: acuerdo marco 2014 art. 7 y contrato de Córdoba 2014 art. 17 (2 días); acuerdos de Salta y Chaco 2025, cl. 8 (2 días hábiles); Retiro–Rufino, cl. 7 (48 horas); Garupá–Encarnación, cl. 10 (2 días hábiles)
- Obligación: Avisar a la otra parte en forma fehaciente toda demanda o reclamo que la involucre, con copia de lo recibido, y citarla como tercero
- Plazo y multa: 48 h o 2 días (hábiles según el convenio) desde la recepción; sin multa del anexo IV, pero sin citación se pierde el derecho a reembolso
- Criterio de aceptación: Una demanda o reclamo vinculado a un suceso con operador de pasajeros abre un reloj con el plazo y el calendario del convenio (48 h corridas o 2 días hábiles) y se cumple con el aviso enviado con copia adjunta y constancia
- Etapa: 1
- Estado: hecho

### REQ-SUC-030 · Denuncia del siniestro a la aseguradora en 24 horas

- Fuente: SO-PE-001 V.6; SO-001 IV.4.6
- Obligación: La Jefatura de Seguros notifica el siniestro a la compañía de seguros por correo dentro de las 24 h de recibida la información del parte diario
- Plazo y multa: 24 h desde el parte diario que incluye el suceso; procedimiento vigente, sin multa propia (la demo lo cuenta desde la hora de conocimiento: «Interpretación: validar con el asesor» cuál base usar)
- Criterio de aceptación: Un accidente abre el reloj de 24 h desde el envío del primer parte diario que lo incluye; se cumple con la notificación a la aseguradora con hora y constancia
- Etapa: 1
- Estado: en-curso

### REQ-SUC-031 · Fuerza mayor a partir del expediente

- Fuente: Contrato 26.2 y 26.3; anexo IV 6
- Obligación: No se sanciona lo causado por fuerza mayor si el concesionario lo notifica al Concedente dentro de los 10 DH de ocurrido o conocido y, dentro de los 10 DH siguientes, presenta un informe de circunstancias, consecuencias y medidas con las pruebas
- Plazo y multa: 10 DH para notificar y 10 DH desde la notificación para el informe; sin ellos se pierde la eximición
- Criterio de aceptación: Marcar un suceso como posible fuerza mayor abre el reloj de 10 DH desde el conocimiento; enviada la notificación, abre el de 10 DH para el informe, que se arma con los documentos y evidencias del expediente y sale con constancia
- Etapa: 1
- Estado: en-curso

### REQ-SUC-032 · Paso a nivel y cruce irregular después del accidente

- Fuente: SO-PE-001 V.3.3.2 a V.3.3.4
- Obligación: Si el accidente fue en un paso a nivel, Infraestructura lo releva con el mayor detalle y corrige las deficiencias después de documentarlas; si fue en un cruce irregular, Vía y Obras lo cierra con fotos, documentos y constancia de escribano
- Plazo y multa: Después del accidente; 10.000 UP por infracción al PRE (anexo IV 5.2)
- Criterio de aceptación: Un accidente en un paso a nivel o cruce irregular publica el evento que abre la orden de relevamiento (o de cierre) en mantenimiento; el expediente no se presenta sin el relevamiento adjunto, y el cierre de un cruce irregular exige la constancia de escribano
- Etapa: 1
- Estado: hecho

### REQ-SUC-033 · Precaución de velocidad por daños en la vía

- Fuente: Anexo IV 5.2 (trabajos o eventos que exigían limitación de velocidad o carga y no se estableció); técnico 8.1.7 inc. 2
- Obligación: Si el suceso deja la vía en condiciones que exigen limitar velocidad o carga, establecer la limitación
- Plazo y multa: Al normalizar; 5.000 UP por tramo y por día si no se establece (anexo IV 5.2). Vincular la precaución al suceso es lectura propia del anexo («Interpretación: validar con el asesor»)
- Criterio de aceptación: Un suceso con daños en la vía no se normaliza sin el número del boletín de precaución emitido (módulo BOL) o la constancia fundada de que no hace falta
- Etapa: 1
- Estado: hecho

### REQ-SUC-034 · Tablero de seguimiento hasta el cierre

- Fuente: SO-PE-001 V.7; SO-001 IV.3.2.1 y IV.4.8 («7.8.1»)
- Obligación: Seguir cada suceso hasta su cierre e informar el estado de situación a la gerencia de línea y a la alta dirección
- Plazo y multa: Durante todo el suceso; —
- Criterio de aceptación: El tablero lista los sucesos abiertos con sus relojes en estado (en curso, por vencer, vencido, cumplido, cumplido tarde), ordenados por el vencimiento más próximo; el informe de estado de situación de una línea se emite con fecha de corte
- Etapa: 1
- Estado: hecho

### REQ-SUC-035 · Indicadores y recurrencia

- Fuente: SO-PE-001 V.1.12, V.2.1, V.2.6 y V.3.3.7
- Obligación: Concentrar la información de los sucesos para los indicadores de gestión y analizar la frecuencia en cada lugar para disponer paliativos
- Plazo y multa: Permanente; —
- Criterio de aceptación: Los indicadores cuentan sucesos por tipo, gravedad, línea, ramal y período; un suceso en un km o paso a nivel con sucesos previos en los últimos 12 meses queda marcado como recurrente con sus antecedentes
- Etapa: 1
- Estado: hecho

### REQ-SUC-036 · Exposición de referencia a multas

- Fuente: Anexo IV 3 (UP = 100 × peaje máximo vigente) y 5.2 y 5.5; circular 3 (peajes máximos por línea)
- Obligación: Conocer la exposición a multas de cada plazo vencido
- Plazo y multa: —. Asociar un reloj vencido a una multa del anexo IV es lectura propia; se muestra como «exposición de referencia», nunca como monto exigible («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada reloj vencido muestra la multa de referencia en UP y su valor en US$ con el peaje máximo del escenario elegido; cambiar el peaje máximo recalcula el valor y no cambia las UP
- Etapa: 1
- Estado: hecho
