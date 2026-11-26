# Requisitos de Planificación y supervisión del tráfico (TRA)

Obligaciones del pliego sobre la Gestión de Tráfico como servicio y sobre el Sistema de Gestión y Control de Tráfico Ferroviario (SGCTF): planificación (diagramas, horarios, prioridades, itinerario y programa diario), capacidad y saturación por tramo, supervisión de la circulación en tiempo real, patios y despacho, registro y control de las vías libres otorgadas, contingencia sin sistema, interrupciones y suspensiones por ramal, coordinación con otras redes e indicadores. Fuentes: técnico 1.1, 2.1.1.4 a 2.1.1.6, 2.1.1.19, 3.1, 3.2, 5.4.4, 5.5.1 inc. 4, 6.1.3, 9.1, 9.2, 11.2, 24.3 y anexo 2 (reglamentos operativos de Belgrano y de San Martín y Urquiza, disposiciones de seguridad operativa y anexos del STC de los boletines de servicio 38, 137 y 230); PBCG 2.1.1.66, 2.1.1.68 y 4.2.2; contrato 1.1.1.24, 4.1.1 inc. 21 y 27, 5.2, 5.3.1 inc. 3, 5.5.1, 7.1 a 7.3, 7.7.2, 24.1.2, 28.3 y anexo IV (5.2, 5.3.1.2 y 5.3.2); circular 5 (C99, C100 y C123). Las filas de la matriz por artículo están en [docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt) y el detalle en [docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/) (01, 03 a 08, 14 a 16).

Este módulo planifica, registra y supervisa; no emite la AUV ni frena trenes, que son funciones de seguridad vital del STC (ver [docs/arquitectura.md](../../docs/arquitectura.md)). La conexión con el STC y la interoperabilidad con los sistemas de los operadores son de STC; los boletines de vía y de servicio, las precauciones, los avisos de interrupción y el registro de interrupciones de la cláusula 7.3.9 son de BOL; las solicitudes de acceso, la asignación de ventanas, los convenios y la fiscalización de operadores son de ACC; el cobro es de PEA; los sucesos son de SUC; la publicación es de WEB. TRA lee la red de RED (tramos, clase, velocidad, patios, secciones de bloqueo) y los registros inalterables, eventos, plazos y permisos de la plataforma (REQ-PLA-003 a REQ-PLA-006).

Abreviaturas: UP, unidad de penalización del anexo IV (100 × peaje máximo vigente); TdP, toma de posesión; BCyL, Belgrano Cargas y Logística; AC, Autoridad de Contralor (CNRT); OF, operador ferroviario; SGCTF, Sistema de Gestión y Control de Tráfico Ferroviario; CCT o PCC, centro o puesto de control de tráfico; CT, controlador de tráfico; AUV, autorización de uso de vía; SB, sección de bloqueo; TB, terminal de a bordo; FAT, frenado automático de tren; ET, encargado o jefe de tren; RO, reglamento operativo; BV y BS, boletín de vía y de servicio; MR, material rodante.

### REQ-TRA-001 · SGCTF operativo desde la toma de posesión

- Fuente: Técnico 9.1.1 a 9.1.3 («deberá estar operativo a partir de la Toma de Posesión»); contrato 4.1.1 inc. 21, 5.3.1 inc. 3 (alta de los sistemas de gestión e información el día de la TdP), 7.1.1 y 5.2.5 (BCyL presta el servicio hasta la TdP)
- Obligación: Implementar y mantener un SGCTF que asegure regularidad, seguridad, eficiencia y trazabilidad, dado de alta y operativo desde el día de la TdP de cada línea
- Plazo y multa: Desde la TdP; sin multa propia (la demora de la transición por culpa propia tiene penalidades del contrato 5.2)
- Criterio de aceptación: Cada línea tiene su fecha y hora de TdP; desde ese instante toda circulación de la línea se registra en TRA y antes no se puede registrar ninguna como propia; los datos anteriores importados quedan marcados «BCyL, anterior a la TdP» (REQ-TRA-003); la salud del módulo por línea informa «operativo» solo si responden la planificación, el registro de autorizaciones y la supervisión, y si el adaptador del STC está conectado o la línea está en modo de contingencia declarado (REQ-TRA-026)
- Etapa: 2
- Estado: pendiente

### REQ-TRA-002 · Decisión y comunicación del sistema de tráfico en la transición

- Fuente: Contrato 5.2.1 inc. 7 (mantener los sistemas de BCyL con licencias o proponer otro que cumpla el técnico art. 9), 5.2.2 inc. 2 (acordar la transferencia o comunicar a la AC el SGCTF desde la TdP) y 7.7.2 (sistema alternativo con «licencias, certificaciones y adecuaciones» necesarias); PBCG 3.2.11 (transición de hasta 120 días)
- Obligación: Decidir en la transición si se mantiene el sistema de BCyL o se usa uno alternativo que cumpla el técnico 9.2 y 9.3, y comunicarle a la AC el SGCTF que regirá desde la TdP
- Plazo y multa: Dentro de los 120 días de la transición y antes de la TdP; penalidades si la transición se vence por culpa propia. Qué «certificaciones» pide el 7.7.2 no está definido y se trata como pendiente de consulta («Interpretación: validar con el asesor»)
- Criterio de aceptación: Por línea se registra la decisión (mantener BCyL con licencias o sistema alternativo), su fecha y la constancia de la comunicación a la AC con su huella (REQ-PLA-008); un reloj desde la firma del contrato avisa antes del día 120 y antes de la TdP si falta la comunicación; la matriz de cumplimiento del técnico 9.2 y 9.3 lista cada inciso con los requisitos REQ que lo cubren y su estado, y se genera desde este archivo
- Etapa: 1
- Estado: pendiente

### REQ-TRA-003 · Línea de base de circulación y capacidad recibida

- Fuente: PBCG 4.2.2.1 a 4.2.2.4 (el oferente declara conocer las velocidades máximas, las condiciones de circulación y capacidad y el porcentaje de descarrilamientos) y 2.1.1.68 (Línea de Base Operativa del RIGI); contrato 5.2.7 (información de BCyL «completa, verificable y utilizable», sin garantía de exactitud) y 5.2.5
- Obligación: Partir de la circulación y la capacidad que deja BCyL, para comparar el desempeño propio con el heredado y separar lo anterior de lo posterior a la TdP
- Plazo y multa: Transición; sin multa propia
- Criterio de aceptación: La importación de la historia de circulación de BCyL deja cada circulación con su origen y la marca «anterior a la TdP», rechaza o deja observadas las filas inconsistentes con el motivo y el texto original, y es idempotente; el día de la TdP se congela una foto de la capacidad y de los trenes por día de cada tramo (REQ-TRA-010) con versión y huella, que ya no cambia; los indicadores (REQ-TRA-033) se pueden comparar contra esa línea de base
- Etapa: 2 (pasado desde la etapa 1 el 2026-11-26, por la revisión de la planificación: la foto de capacidad usa el método de REQ-TRA-010, que es de la etapa 2; la etapa 1 no se podría cerrar)
- Estado: pendiente

### REQ-TRA-004 · Procesos estandarizados: ciclo de vida de cada circulación

- Fuente: Técnico 9.2.1 inc. 1 (procesos operativos estandarizados) e inc. 3 (trazabilidad de cada circulación); reglamento operativo de Belgrano, art. 151 (el CCT tiene la programación diaria, la formación, el despacho y el control de la marcha)
- Obligación: Gestionar cada circulación con procesos estandarizados y trazables en las tres líneas
- Plazo y multa: Desde la TdP; sin multa propia
- Criterio de aceptación: Toda circulación de las tres líneas sigue la misma máquina de estados (programada, alistada, lista para partir, con AUV, en marcha, arribada, cerrada o cancelada); una transición no permitida se rechaza con el motivo; cada transición guarda quién, cuándo y desde qué fuente (STC, operador, CCT, carga manual) y queda en el registro inalterable (REQ-PLA-003)
- Etapa: 2
- Estado: pendiente

### REQ-TRA-005 · Diagramas y horarios de circulación

- Fuente: Técnico 3.1 inc. 1 (diagramas, horarios y prioridades de circulación); reglamento operativo de San Martín y Urquiza, introducción inc. k (trenes de carga diagramados según el tráfico; los de pasajeros con el horario acordado con los prestadores y aprobado por la autoridad concedente) y art. 14 («PCC: unidad responsable de ejecutar el programa de trenes»)
- Obligación: Planificar el tráfico con diagramas y horarios; los horarios de pasajeros se acuerdan con el prestador y los aprueba la autoridad concedente
- Plazo y multa: Permanente desde la TdP; sin multa propia
- Criterio de aceptación: Cada surco planificado tiene operador, tipo de tren (carga, pasajeros, servicio, zorra o maquinaria), origen, destino, recorrido por ramal y km, hora en cada punto y vigencia; un surco que no respeta las velocidades vigentes de los tramos (REQ-RED-010) se rechaza; un horario de pasajeros no entra en vigencia sin el acto de aprobación registrado; cada cambio crea una versión y la consulta a una fecha devuelve el diagrama que regía
- Etapa: 2
- Estado: pendiente

### REQ-TRA-006 · Prioridades de circulación

- Fuente: Técnico 3.1 inc. 1; anexo del STC de Belgrano (BS 38), art. 13 (en los cruces el tren de pasajeros toma la vía principal salvo razones operativas); reglamento operativo de San Martín y Urquiza, art. 602 (los trenes de pasajeros nunca salen antes de horario); convenio Retiro–Rufino con SOFSE (prioridad de los trenes de pasajeros)
- Obligación: Fijar y aplicar las prioridades de circulación entre trenes
- Plazo y multa: Permanente desde la TdP; sin multa propia (el trato no discriminatorio entre operadores lo controla ACC)
- Criterio de aceptación: Las reglas de prioridad están en una tabla versionada con su fuente; ante dos surcos en conflicto el sistema propone el orden según las reglas vigentes y guarda la regla aplicada y quién confirmó; un despacho de un tren de pasajeros antes de su hora de horario se rechaza
- Etapa: 2
- Estado: pendiente

### REQ-TRA-007 · Itinerario de servicio versionado

- Fuente: Reglamento operativo de San Martín y Urquiza, art. 14 (itinerario: información de la línea, instalaciones, instrucciones de movimiento y horario de los trenes regulares), 40 (cada itinerario reemplaza al anterior desde su vigencia) y 41 (distribución al menos 24 h antes); anexo del STC de Belgrano (BS 38), términos (el itinerario lista los sectores STC, sus SB y sus límites kilométricos); disposiciones de seguridad operativa IV.1 a) (copia del itinerario vigente para partir)
- Obligación: Emitir el itinerario de servicio por línea, con versiones que se reemplazan desde su vigencia y se distribuyen con anticipación
- Plazo y multa: Al menos 24 h antes de su vigencia; sin multa propia (el boletín de servicio que lo anuncia es de BOL)
- Criterio de aceptación: El itinerario se genera desde la red vigente (REQ-RED-030, REQ-RED-012 y REQ-RED-010) y los horarios regulares (REQ-TRA-005) con número, versión, fecha de vigencia y huella; no se puede publicar con una vigencia a menos de 24 h; al publicarse emite un evento para BOL; dada una fecha, el sistema devuelve el itinerario que regía y nunca dos vigentes a la vez para la misma línea
- Etapa: 2
- Estado: pendiente

### REQ-TRA-008 · Programa diario y detalle de trenes a circular

- Fuente: Reglamento operativo de Belgrano, art. 151, 152 (programa de operativo, aviso de llegada y orden de salida que emite el CCT), 154 y 257 (formulario «Detalle de trenes a circular»: tren o locomotora, origen, destino, ramal, progresiva, hora y sentido, enviado temprano a hora fija); técnico 5.4.4.2 (planes de carga anuales y mensuales de los OF)
- Obligación: Programar cada día los trenes a partir de los diagramas y los planes de carga, y avisar a estaciones, zorras y cuadrillas qué trenes van a circular
- Plazo y multa: Diario; sin multa propia
- Criterio de aceptación: El programa del día se genera desde los surcos vigentes, los planes de carga cargados en ACC y los trenes adicionales aprobados; el detalle de trenes a circular de cada estación tiene todos los campos del formulario y se emite a la hora fijada para esa estación; un cambio posterior crea una versión nueva y notifica solo a las estaciones afectadas; el programa de operativo, el aviso de llegada y la orden de salida se emiten desde el programa con número y hora
- Etapa: 2
- Estado: pendiente

### REQ-TRA-009 · Trenes no programados y zorras

- Fuente: Anexo del STC de Belgrano (BS 38), términos («un tren no programado que pide entrar se programa automáticamente según su tipo»); disposiciones de seguridad operativa X.4.1.9 (no encarrilar una zorra a menos de 10 minutos de la pasada de un tren) y X.4.1.13 c.5 y c.6 (tren no programado que cruza el detalle de una zorra: BV que previene al jefe de la zorra)
- Obligación: Incorporar al programa los trenes no programados y cuidar los conflictos con las zorras y la maquinaria en la vía
- Plazo y multa: En el momento; sin multa propia
- Criterio de aceptación: Un pedido de entrada de un tren no programado crea una circulación marcada «no programada» con el tipo que declara; si su recorrido y su hora se cruzan con el detalle declarado de una zorra, el sistema publica un evento para que BOL emita el BV y no deja pasar la circulación a «lista para partir» hasta que BOL confirme la emisión; un encarrilamiento de zorra declarado a menos de 10 minutos de la hora de pasada de un tren por ese punto se rechaza con el tren que lo impide
- Etapa: 2
- Estado: pendiente

### REQ-TRA-010 · Capacidad por tramo en trenes por día

- Fuente: Técnico 3.1 inc. 2 (definición, medición y seguimiento de la capacidad) y 5.5.1 inc. 4 (capacidad disponible y comprometida en trenes por día en los ramales troncales); contrato 7.2.3.3 (asignación por factores objetivos y comprobables)
- Obligación: Definir, medir y seguir la capacidad de cada sector y tramo, expresada en trenes por día, y la parte comprometida
- Plazo y multa: Permanente desde la TdP; sin multa propia (la publicación es de WEB y su falta se penaliza según el técnico 5.5.2). El pliego no fija el método de cálculo: se adopta uno documentado y versionado («Interpretación: validar con el asesor»)
- Criterio de aceptación: La capacidad de cada tramo se calcula con un método versionado a partir de la red vigente (vía única o doble, puntos de cruce, SB, velocidades y restricciones vigentes) y guarda el método, sus parámetros y la fecha; la capacidad comprometida es la suma de los surcos asignados por ACC para ese día; un cambio en la red o en las restricciones recalcula los tramos afectados; recalcular con la misma versión y los mismos datos da el mismo resultado
- Etapa: 2
- Estado: pendiente

### REQ-TRA-011 · Saturación por sector y tramo

- Fuente: Técnico 3.1 inc. 2 («evaluación de los niveles de saturación de cada sector y tramo de la red concesionada») e inc. 5 (coordinar la capacidad con los OF) y 5.4.4.2 (escalonar los planes de carga en tramos congestionados)
- Obligación: Evaluar los niveles de saturación de cada sector y tramo y coordinar la capacidad con los OF
- Plazo y multa: Permanente desde la TdP; sin multa propia
- Criterio de aceptación: La saturación de un tramo en un día es la capacidad comprometida sobre la capacidad (REQ-TRA-010); los umbrales de saturación son configurables y versionados; el listado de tramos sobre el umbral sale por línea y por día con su serie histórica; un tramo saturado permite registrar el pedido de escalonamiento a cada OF con su respuesta y fecha
- Etapa: 2
- Estado: pendiente

### REQ-TRA-012 · Trabajos y obras compatibles con las ventanas asignadas

- Fuente: Contrato 7.3.5 (programar mantenimiento y obras sin afectar las ventanas ya asignadas) y 7.3.7 (reprogramar con los OF afectados); técnico 11.2 inc. 2, 24.3.1, 24.3.2 (corte por obra con notificación previa a la AC y aviso a los OF con 30 días) y 25.2.7.2.12 (cortes nocturnos para PaN); circular 5, C123 (frentes de obra simultáneos coordinados con el tráfico)
- Obligación: Planificar los cortes y ventanas de trabajo de forma compatible con la circulación y reprogramar con los OF cuando no se puede evitar la afectación
- Plazo y multa: Cada corte; aviso a los OF con 30 días por obra (el aviso es de BOL); sin multa propia
- Criterio de aceptación: Una ventana de trabajo pedida por MAN u OBR sobre un tramo y un horario se compara con los surcos asignados y devuelve los que afecta; una ventana que afecta surcos asignados no se aprueba sin una reprogramación registrada para cada uno, con el OF notificado y su respuesta; una ventana de obra a menos de 30 días de su inicio queda marcada «sin aviso de 30 días» para BOL y la AC
- Etapa: 2
- Estado: pendiente

### REQ-TRA-013 · Seguimiento de cada tren en tiempo real

- Fuente: Técnico 3.1 inc. 4 (gestión y supervisión de las operaciones en tiempo real) e inc. 8 (seguimiento de la circulación), 9.1.2 (información en tiempo real y registros históricos) y 9.2.1 inc. 3 (trazabilidad de cada circulación en la red); boletín de servicio 38 (el STC informa al PCC en forma continua la posición del tren por GPS); anexo del STC de Belgrano (BS 38), art. 3 (informe de posición al entrar a cada SB)
- Obligación: Seguir cada circulación en tiempo real y conservar su recorrido
- Plazo y multa: Tiempo real desde la TdP; sin multa propia
- Criterio de aceptación: Cada informe de posición se guarda con tren, hora, ramal y km, velocidad, SB y fuente (STC, operador o carga manual); la posición actual de un tren es el último informe válido y un informe con hora anterior al último no la pisa; la reconstrucción del recorrido de una circulación devuelve en orden la salida, los pasos por SB y puntos del itinerario y la llegada; un informe que cae fuera de la red concesionada o fuera de su AUV vigente se marca para el CT
- Etapa: 2
- Estado: pendiente

### REQ-TRA-014 · Velocidad máxima autorizada en cada tramo

- Fuente: Técnico 3.1 inc. 8 («verificación de las velocidades máximas autorizadas para la Clase de Vía correspondiente a cada tramo»); PBCG 2.1.1.21 (Res. ex SGT 87/2019); reglamento operativo de Belgrano, art. 069 b (las velocidades temporales prevalecen sobre las permanentes) y 170 (empujados 20 km/h; cambios no asegurados 12 km/h); anexo del STC de Urquiza (BS 137), art. 17 nota y 18.2 (con la TB inoperable o sin FAT, no más de 30 km/h); anexo IV 5.2 («No acatamiento de limitaciones de velocidad o carga»)
- Obligación: Verificar que cada tren respete la velocidad máxima autorizada de cada tramo
- Plazo y multa: Tiempo real; 10.000 UP por tramo y por día de no acatamiento (anexo IV 5.2). Varios excesos en el mismo tramo de RED el mismo día cuentan como una infracción («Interpretación: validar con el asesor»)
- Criterio de aceptación: La velocidad máxima autorizada de un tren en un punto y un instante es la menor entre la permanente del tramo (REQ-RED-010), las precauciones vigentes de BOL y los topes del tren (sin FAT o con TB inoperable 30 km/h, empujado 20 km/h, velocidad reducida); cada informe de posición con velocidad mayor queda como exceso con tren, tramo, día, velocidad medida y autorizada; el listado por tramo y por día da la exposición de 10.000 UP; un tren con FAT o TB inoperable informado por el STC queda con el tope de 30 km/h hasta que se informe su reparación
- Etapa: 2
- Estado: pendiente

### REQ-TRA-015 · Atrasos y desvíos respecto del programa

- Fuente: Reglamento operativo de San Martín y Urquiza, art. 608 (atraso de más de 10 minutos en trenes urbanos o de 30 en generales: aviso al público con sus causas; el operador de control informa a las estaciones); contrato 5.5.1 (servicio «sin interrupciones en las rutas y frecuencias programadas»); técnico 5.6.1 y 5.6.2 (respeto de las ventanas asignadas)
- Obligación: Medir los atrasos y los desvíos de cada circulación respecto de su programa y avisar cuando superan los umbrales
- Plazo y multa: En el momento; sin multa propia (el aviso al público es de BOL y WEB; la fiscalización del OF que no respeta su ventana es de ACC). Se toma como «urbano» el tren de pasajeros que el itinerario marca así («Interpretación: validar con el asesor»)
- Criterio de aceptación: El atraso de una circulación en cada punto es la diferencia entre la hora real (REQ-TRA-013) y la programada; al superar 10 minutos un tren urbano o 30 un tren general se publica un evento con el tren, el atraso y la causa cargada, una sola vez por umbral; una circulación que sale de su ventana asignada genera un evento para ACC; el cumplimiento de rutas y frecuencias programadas sale por línea, operador y mes
- Etapa: 2
- Estado: pendiente

### REQ-TRA-016 · Alistamiento y «tren listo para partir» antes de la AUV

- Fuente: Técnico 3.1 inc. 9 («tren listo para partir», «requisito necesario y previo al otorgamiento de la AUV») y 2.1.1.4 (alistamiento: inspección de locomotora, verificación de documentos y carga, acople y pruebas de freno, autorización final); disposiciones de seguridad operativa IV.1 (documentos para partir y certificado de habilitación de la locomotora); reglamento operativo de Belgrano, art. 135 (despacho con anomalía «constando por escrito»); anexo IV 5.2 («Circulación de Operadores en incumplimiento del Marco Regulatorio», 10.000 UP por formación)
- Obligación: Verificar en cada despacho que el tren esté listo para partir antes de pedir u otorgar la AUV
- Plazo y multa: Cada despacho; 10.000 UP por formación que circule en incumplimiento (anexo IV 5.2)
- Criterio de aceptación: Una circulación no pasa a «lista para partir» sin las cuatro actividades de alistamiento registradas con responsable y hora, los documentos de partida verificados y la habilitación vigente del OF y de la locomotora según ACC y MRO; sin ese estado TRA no envía al STC el pedido de AUV y responde con lo que falta; una anomalía no grave permite el despacho solo con su constancia escrita adjunta
- Etapa: 2
- Estado: pendiente

### REQ-TRA-017 · Formación del tren y vagones tomados, dejados y diferidos

- Fuente: Reglamento operativo de Belgrano, art. 072 (captura de formación: locomotoras, número de fin de tren, cantidad y tipo, tonelaje, número, tipo y producto de cada vagón), 131, 155 (confirmación de salida con el motivo si la hora difiere de la orden de salida), 159, 199 y 200 (vagones dejados y tomados); reglamento operativo de Belgrano, art. 318 y 322 (vagón diferido: no se engancha sin una orden de salida que lo incluya)
- Obligación: Registrar la formación de cada tren y sus cambios en el recorrido, y no despachar vagones diferidos
- Plazo y multa: Cada tren; sin multa propia
- Criterio de aceptación: Cada circulación tiene una formación con locomotoras, vagones en orden con número, tipo, producto y tonelaje, total arrastrado y número del fin de tren; cada toma o dejada de vagones guarda lugar (ramal y km o patio), hora y vagones; un vagón en estado «diferido» no puede entrar en una orden de salida; la confirmación de salida exige el motivo cuando su hora difiere de la orden de salida
- Etapa: 2
- Estado: pendiente

### REQ-TRA-018 · Ocupación de patios y estacionamiento de 72 horas

- Fuente: Técnico 3.1 inc. 9 (gestión operativa de patios ligada al despacho), 3.2 (excluye las maniobras que no afectan la ruta crítica), 2.1.1.19 (patio ferroviario) y 6.1.3 (incluido en el peaje: estacionamiento hasta 72 h del MR en tránsito); reglamento operativo de Belgrano, art. 291 y 294 (petición para estacionar vagones y para maniobras)
- Obligación: Gestionar la ocupación de los patios ligada al despacho y controlar el estacionamiento del MR en tránsito
- Plazo y multa: Permanente; sin multa propia (el incumplimiento de los servicios obligatorios, 1.500 UP, es de ACC, y el cobro del exceso es de PEA). Las 72 h se cuentan desde que el MR en tránsito queda estacionado en el patio hasta que sale, sin sumar estadías distintas («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada vía de patio (REQ-RED-012) muestra los vehículos estacionados con OF, hora de entrada y condición (en tránsito, diferido, en carga); una petición de estacionamiento o de maniobra queda con su autorización y lugar asignado; a las 72 h de estacionamiento de un MR en tránsito se publica un evento para ACC y PEA con el vehículo, el OF y las horas
- Etapa: 2
- Estado: pendiente

### REQ-TRA-019 · Registro y control de las vías libres otorgadas

- Fuente: Reglamento operativo de San Martín y Urquiza, introducción a), p. 293 («sistema de computación para registro y control de las vías libres otorgadas, así como compatibilidad de aquellas con las que se quisiere otorgar»), art. 103 (sin hora de aprobación no vale), 105 y 106 (sin enmiendas; un cambio es una AUV nueva que anula la anterior), 107 y 108 (liberación por tramos; un solo tren en los mismos límites salvo las excepciones) y 120 (cada AUV consigna los BV vigentes o «NIL»); técnico 2.1.1.5; anexo del STC de Belgrano (BS 38), términos (la AUV «queda registrada en forma inviolable») y art. 7
- Obligación: Registrar y controlar en el puesto de control cada vía libre otorgada y su compatibilidad con las que se quieran otorgar
- Plazo y multa: Cada AUV; sin multa propia. El control de compatibilidad de TRA es de gestión y no reemplaza la protección vital del STC («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada AUV, emitida por el STC o copiada a mano, queda con número, tren, tipo (absoluta, permisiva, de socorro, de auxilio por cola), SB o puntos de inicio y fin, BV consignados o «NIL», hora de aprobación, confirmación, liberaciones parciales y anulación; una AUV manual sin hora de aprobación queda «no válida»; ninguna AUV se modifica: un cambio se registra como AUV nueva que anula la anterior; un pedido que se superpone con una AUV vigente de otro tren se marca incompatible salvo permisiva en el mismo sentido o de socorro; una AUV cuyo listado de BV no coincide con los vigentes de BOL en sus SB se marca para el CT
- Etapa: 2
- Estado: pendiente

### REQ-TRA-020 · Bloqueos de protección

- Fuente: Reglamento operativo de Belgrano, art. 066, 078 («establecer un bloqueo de protección en el sector afectado a fin de evitar la emisión de AUV»), 079 y 207; anexo del STC de Belgrano (BS 38), art. 10 (ocupación para trabajos: velocidad cero e interrupción de vía por SB)
- Obligación: Proteger un trecho obstruido o con trabajos impidiendo que se otorguen AUV sobre él
- Plazo y multa: Inmediato; sin multa propia
- Criterio de aceptación: Un bloqueo de protección tiene ramal, km desde y hasta (o SB), origen (Vía y Obras, supervisor del CCT o automático), motivo y hora; mientras está vigente, todo pedido de AUV que lo toque queda incompatible (REQ-TRA-019) y se envía al STC como restricción; solo lo levanta un rol autorizado, con hora y motivo; si al ponerlo hay una AUV vigente sobre el trecho, el sistema la muestra al CT para el mensaje de emergencia
- Etapa: 2
- Estado: pendiente

### REQ-TRA-021 · Mensajería y reportes con los trenes

- Fuente: Reglamento operativo de Belgrano, art. 003 (informar al CCT todo lo que afecte el movimiento de trenes), 009 (lo que el ET envía al CCT «quedará registrada como declaración jurada»), 051, 053, 081 (reportes: cambios, formación, anomalía de vía, abandono de sector, solicitud de AUV, problema de locomotora, combustible) y 152 (catálogo de emisiones del CCT, con pedidos de explicación por infracciones)
- Obligación: Recibir, registrar y atender la mensajería entre el centro de control, los trenes y las estaciones
- Plazo y multa: En el momento; sin multa propia
- Criterio de aceptación: Cada mensaje queda con número, tipo (macro o texto libre), emisor, destinatario, hora y circulación, y no se puede alterar; los reportes codificados se convierten en registros tipados; un reporte de anomalía de vía con ramal y km publica un evento para BOL y MAN; un problema de locomotora o un tren detenido cambia el estado de la circulación y queda a la vista del CT; los pedidos de explicación por infracciones quedan ligados a la circulación y a la persona
- Etapa: 2
- Estado: pendiente

### REQ-TRA-022 · Registro de trenes por estación

- Fuente: Reglamento operativo de Belgrano, art. 074 (registro de trenes: horas de aviso de llegada, orden de salida, llegada, confirmaciones y salida, número y copia de la AUV retransmitida, zorras y su hora presunta de regreso; sin raspaduras ni sobrescritos; firma con hora al tomar y dejar servicio) y 014 b; reglamento operativo de San Martín y Urquiza, art. 114 B.2 y 114 (caducidad) (la estación de control lleva un registro de todas las AUV retransmitidas y de las horas de liberación)
- Obligación: Llevar por estación el registro de trenes y de las AUV retransmitidas
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Cada estación con personal tiene su registro con todas las columnas del art. 074, alimentado desde las circulaciones y los mensajes; una corrección no borra el asiento original, que sigue visible junto a la corrección con quién y cuándo; la toma y la dejada de servicio del personal quedan con hora; el registro de un día se cierra y se puede emitir con huella
- Etapa: 2
- Estado: pendiente

### REQ-TRA-023 · Entrega de turno del centro de control

- Fuente: Reglamento operativo de Belgrano, art. 066 (el supervisor saliente informa la marcha de los trenes, los mensajes de precaución, las velocidades temporales, los bloqueos de protección, las locomotoras con comunicaciones averiadas y las discrepancias entre las órdenes del CCT y las confirmaciones; todo queda en el libro de novedades)
- Obligación: Entregar el turno del centro de control con las novedades mínimas asentadas
- Plazo y multa: Cada cambio de turno; sin multa propia
- Criterio de aceptación: El parte de entrega de turno se genera solo con cada rubro del art. 066 a la hora de corte; el saliente agrega novedades y el entrante lo recibe con su firma y hora; un turno sin parte recibido queda marcado; las discrepancias entre órdenes del CCT y confirmaciones de estaciones salen calculadas y no a mano
- Etapa: 2
- Estado: pendiente

### REQ-TRA-024 · Registro electrónico durante todo el plazo

- Fuente: Técnico 9.2.5 (registros electrónicos de las autorizaciones de circulación, asignaciones de capacidad, incidencias operacionales y demás actuaciones durante todo el plazo) y 9.2.1 inc. 5 (base unificada con todas las acciones de planeamiento y operación); contrato 7.2.9.1 y 7.2.9.2 (conservar lo usado para asignar capacidad, con acceso de la AC en cualquier momento) y 24.3.3 (concesión y 10 años más)
- Obligación: Conservar electrónicamente toda autorización, asignación, incidencia y actuación del tráfico durante la concesión y 10 años más
- Plazo y multa: Toda la concesión y 10 años más; sin multa propia (la información no entregada a la AC es de REG)
- Criterio de aceptación: Cada AUV, asignación de capacidad recibida de ACC, incidencia operacional, orden del CCT, mensaje y cambio de plan queda en la cadena inalterable de la plataforma (REQ-PLA-003) con su retención; la consulta por tren, tramo, operador o rango de fechas devuelve la cronología completa; la AC la consulta en solo lectura y cada consulta suya queda auditada (REQ-PLA-006); la exportación de un período es reproducible y verificable
- Etapa: 2
- Estado: pendiente

### REQ-TRA-025 · Contingencia: AUV copiada a mano y comunicaciones grabadas

- Fuente: Reglamento operativo de San Martín y Urquiza, art. 114 y 116.1.2 (registro magnetofónico de las comunicaciones por la línea de control); anexo del STC de Belgrano (BS 38), art. 6 («el sistema deberá disponer de equipos de grabación de audio» de las comunicaciones PCC–trenes; AUV telefónica copiada) y art. 16; anexo del STC de San Martín (BS 230), art. 17.1 y 17.3; anexo del STC de Urquiza (BS 137), art. 17.1 y 17.3 (zorras sin TB); reglamento operativo de San Martín y Urquiza, art. 142 y 407 (confidencialidad de las comunicaciones)
- Obligación: Cuando falla el sistema, emitir las AUV por el medio disponible, copiarlas a mano y grabar las comunicaciones operativas con los trenes y las zorras
- Plazo y multa: Durante la falla; sin multa propia (un incumplimiento del plan de emergencias es de SUC). Los equipos de grabación son de telecomunicaciones; TRA guarda e indexa las grabaciones
- Criterio de aceptación: Un sector pasa a «modo de contingencia» con hora, motivo y quién lo declara, y eso se notifica a los trenes afectados; en ese modo cada AUV se registra con todos los campos del formulario manual y con la grabación de la comunicación asociada como archivo con huella (REQ-PLA-008); una AUV manual sin grabación asociada queda observada; escuchar una grabación exige un permiso específico y queda auditado; al volver al modo normal se registra la hora y las AUV manuales vigentes se concilian con las del STC
- Etapa: 2
- Estado: pendiente

### REQ-TRA-026 · Operación sin sistema y carga posterior

- Fuente: Técnico 9.2.2 (disponible las 24 h, con procedimientos documentados para operar si el sistema cae) y 9.2.1 inc. 4 («incluso con procesos manuales de respaldo»); reglamento operativo de Belgrano, art. 074 (registro de trenes en papel)
- Obligación: Operar el tráfico sin el SGCTF con procedimientos documentados y recuperar después todo lo actuado
- Plazo y multa: Permanente; niveles mínimos de disponibilidad «que se establezcan» (consulta pendiente, REQ-PLA-010)
- Criterio de aceptación: Para cada línea hay formularios imprimibles (AUV, registro de trenes, formación, entrega de turno) generados con el estado al último momento disponible; lo actuado en papel se carga después con su hora real y la marca «cargado a posteriori» con quién y cuándo, sin perder el orden cronológico; la carga detecta AUV superpuestas o sin cierre en el período y las lista para revisar
- Etapa: 2
- Estado: pendiente

### REQ-TRA-027 · Tren sin contacto: alerta, emergencia y zonas sin radio

- Fuente: Anexo del STC de Belgrano (BS 38), art. 15.2; anexo del STC de San Martín (BS 230), art. 16.2; anexo del STC de Urquiza (BS 137), art. 16.2 (alerta a los 20 minutos sin comunicación con la TB; emergencia a los 30 minutos de la hora en que debía informar su llegada a la SB de destino); reglamento operativo de San Martín y Urquiza, art. 116.5 (en zona sin radio, emergencia a las 3 h de la hora en que debía comunicarse); reglamento operativo de Belgrano, art. 206 (30 minutos sin respuesta: máximo riesgo)
- Obligación: Detectar los trenes sin contacto y escalar a alerta y emergencia en los plazos del reglamento
- Plazo y multa: Automático; sin multa propia. En sectores sin STC se usa la regla de 3 h desde la hora fijada en la AUV, y donde la AUV no fija hora se toma la hora prevista de llegada a su límite («Interpretación: validar con el asesor»)
- Criterio de aceptación: Con informes de posición simulados, una circulación con AUV vigente pasa a «alerta» a los 20 minutos sin contacto y a «emergencia» a los 30 minutos de la hora prevista de llegada a la SB de destino sin noticias; en un sector sin cobertura, a las 3 h de la hora en que debía comunicarse; cada cambio de estado publica un evento (la emergencia, para SUC) y muestra los trenes próximos y el cruce previsto; un contacto nuevo vuelve la circulación a normal con la hora
- Etapa: 2
- Estado: pendiente

### REQ-TRA-028 · Afectaciones: programación especial y restablecimiento

- Fuente: Contrato 7.3.2 (restablecer la circulación «en el menor tiempo técnicamente posible»), 7.3.3 (restricciones temporales de velocidad, operación por vía única, programación especial de tráfico), 7.3.7 (reprogramar ventanas con los OF) y 7.3.10 (responsabilidad ante los OF según los programas de carga comprometidos); técnico 3.1 inc. 6
- Obligación: Ante una afectación, mantener la circulación con programación especial, reprogramar con los OF y restablecer en el menor tiempo posible
- Plazo y multa: En el momento; sin multa propia (el registro y el aviso de la interrupción son de BOL; el suceso, de SUC)
- Criterio de aceptación: Una interrupción publicada por BOL o SUC sobre un tramo marca las circulaciones programadas que lo cruzan; la programación especial es una versión del programa con su motivo y vigencia; cada OF afectado queda notificado con constancia y su respuesta; la hora de restablecimiento cierra la afectación y el tiempo hasta restablecer y los surcos perdidos por OF salen calculados, para los informes y para cuantificar daños
- Etapa: 2
- Estado: pendiente

### REQ-TRA-029 · Suspensiones por ramal y riesgo de abandono

- Fuente: Contrato 28.3.1.1 inc. 9 (abandono: suspensión de 30 días corridos seguidos o 60 no consecutivos en un año calendario que impida la continuidad operativa de la línea o de un ramal) y 28.3.2 (no subsanable); contrato 7.3.1 (eximentes: fuerza mayor, cambio de ley o acto de autoridad, solo mientras duren); circular 5, C100 (el bajo tráfico no exime)
- Obligación: Seguir las suspensiones de la circulación por ramal para no llegar a la causal de abandono
- Plazo y multa: Seguimiento continuo; rescisión no subsanable. Cuenta un día cuando el ramal no tuvo circulación posible en todo el día en al menos un tramo en operación, y los días con eximente se cuentan pero se muestran aparte con su causa («Interpretación: validar con el asesor»)
- Criterio de aceptación: Por ramal y año calendario el sistema cuenta los días de suspensión seguidos y alternos desde las interrupciones registradas (BOL y SUC) y la situación de los tramos (REQ-RED-005), sin contar los tramos sin operación ni a la demanda; avisa al llegar a umbrales configurables antes de 30 y de 60; el cómputo de un año pasado se reproduce igual; el tablero de riesgo de caducidad de REG recibe el contador
- Etapa: 2
- Estado: pendiente

### REQ-TRA-030 · Coordinación con otras redes y autoridades

- Fuente: Contrato 4.1.1 inc. 27 (coordinar el tráfico con los OF, con el «Administrador de Infraestructura de otras redes» y con las autoridades, «a fin de asegurar la interoperabilidad y continuidad»); técnico 7.7; convenios con SOFSE (Pilar–Cabred, límite RITO/ACT km 73,3: datos del tren y macro para entrar a la red ACT) y FEPASA–SOFSE–BCyL (Garupá–Encarnación); REQ-RED-006 y REQ-RED-007
- Obligación: Coordinar el paso de los trenes con las redes vecinas y con las autoridades
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Cada empalme o límite con otra red (REQ-RED-007) tiene su administrador y el protocolo de entrega; una circulación que cruza ese punto exige el registro de la entrega o recepción con hora y los datos del tren enviados; los tramos cuya circulación gestiona otro (REQ-RED-006) se ven en TRA pero no admiten AUV ni programación propias; las comunicaciones con autoridades quedan con constancia
- Etapa: 2
- Estado: pendiente

### REQ-TRA-031 · Intercambio de datos con los operadores con respaldo manual

- Fuente: Técnico 9.2.1 inc. 4 («intercambio de datos entre Operadores Ferroviarios, incluso con procesos manuales de respaldo»); contrato 7.7.4 (los OF usan un sistema compatible e interoperable); REQ-PLA-004
- Obligación: Intercambiar con los OF los datos de la circulación, con un respaldo manual cuando falla la vía electrónica
- Plazo y multa: Permanente desde la TdP; sin multa propia (la especificación de interoperabilidad es de STC)
- Criterio de aceptación: Un OF recibe por evento firmado los cambios de sus surcos, su programa, sus atrasos y sus AUV, y envía su formación y sus avisos por la API; cada dato guarda su fuente; el CCT puede cargar a mano lo que el OF mandó por otro medio, con la fuente «manual» y el comprobante adjunto; un OF solo ve y envía datos de sus propios trenes (REQ-PLA-006)
- Etapa: 2
- Estado: pendiente

### REQ-TRA-032 · Visualización consolidada de la operación y la cadena logística

- Fuente: Técnico 9.2.1 inc. 2 (visualización consolidada de la operación y la cadena logística); reglamento operativo de Belgrano, art. 051 y 152 (programa de operativo, condición de operativo y descarga de operativos); anexo del STC de Belgrano (BS 38), términos (panel sinóptico con estados de AUV por colores y alarmas)
- Obligación: Mostrar en un solo lugar la operación de la línea y la cadena logística de cada carga
- Plazo y multa: Desde la TdP; sin multa propia
- Criterio de aceptación: La vista de la operación devuelve, a un instante, los trenes en circulación con posición, estado, AUV vigente y atraso, los bloqueos y afectaciones vigentes y la ocupación de los patios; cada operativo de carga se sigue desde el programa de carga en el desvío particular hasta la descarga, pasando por el tren que lo lleva; el contenido respeta el alcance de quien consulta (empresa, línea, ramal y OF) y la CNRT lo ve en solo lectura
- Etapa: 2
- Estado: pendiente

### REQ-TRA-033 · Indicadores de desempeño verificables

- Fuente: Técnico 3.1 inc. 7 (registro, monitoreo y reporte con «indicadores de desempeño que permitan su verificación y trazabilidad») y 9.2.1 inc. 6
- Obligación: Reportar la operación con indicadores verificables y trazables
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Cada indicador (puntualidad, trenes por día por tramo, km-tren, toneladas brutas por km circuladas, utilización de la capacidad, tiempos de AUV, afectaciones y tiempos de restablecimiento) tiene una fórmula versionada; su valor se calcula con una fecha de corte y regenerarlo con la misma versión y corte da el mismo resultado (REQ-PLA-009); desde cada valor se llega a las circulaciones que lo componen
- Etapa: 2
- Estado: pendiente

### REQ-TRA-034 · Trenes por día del registro de tráfico para graduar multas

- Fuente: Anexo IV 5.3.1.2 (obras de arte: tráfico afectado de menos de 10 trenes por día +0 %, de 10 a 30 +10 %, más de 30 +20 %, según el «registro de control de tráfico ferroviario»); contrato 1.1.1.24 (cambio de ley que disminuye el flujo de tránsito o de carga)
- Obligación: Dar los trenes por día que pasan por un punto o tramo, que gradúan las multas y prueban la variación del tráfico
- Plazo y multa: A pedido; agrava entre 0 y 20 % la multa por obra de arte (anexo IV 5.3.1.2). Se toma el promedio de trenes por día de los 30 días anteriores a la fecha de la constatación («Interpretación: validar con el asesor»)
- Criterio de aceptación: Dada una ubicación por ramal y km o un tramo y una fecha, el sistema devuelve los trenes que pasaron por día en los 30 días anteriores, el promedio y la franja del anexo IV (menos de 10, de 10 a 30, más de 30), con las circulaciones que lo componen; la serie mensual de trenes y toneladas por tramo se conserva para comparar períodos
- Etapa: 2
- Estado: pendiente

### REQ-TRA-035 · Datos de circulación para los informes y la conciliación

- Fuente: Contrato 7.2.8.1 inc. vi (porcentaje de uso de la capacidad en el informe mensual de gestión de acceso), 24.1.2 inc. 2, 3 y 6 (demanda verificada, carga y volumen, km recorridos y trenes de pasajeros) y 21.2.4.2 inc. 2 (informe del subcontratista de ramal); circular 5, C99 (el peaje se calcula con lo declarado en la solicitud y el plan de carga: hay que conciliarlo con lo circulado)
- Obligación: Proveer lo circulado de verdad para los informes mensuales y para conciliar lo declarado por los OF
- Plazo y multa: Mensual; 100 UP por día de demora del informe, que es de REG y ACC
- Criterio de aceptación: Por mes, empresa (concesionario o subcontratista), OF y tramo se obtienen trenes, km recorridos, toneladas brutas y toneladas-km brutas circuladas, km de trenes de pasajeros y su frecuencia, y el porcentaje de uso de la capacidad (REQ-TRA-010); la conciliación contra los planes de carga declarados en ACC lista por OF y tramo las diferencias con su signo; los datos de un mes cerrado no cambian y una corrección posterior queda como ajuste con fecha
- Etapa: 2
- Estado: pendiente

### REQ-TRA-036 · Hora oficial

- Fuente: Reglamento operativo de San Martín y Urquiza, art. 30 y 32 (relojes con la hora oficial; ajustar si difieren más de 30 segundos); reglamento operativo de Belgrano, art. 135 (sincronizar la hora: prevalece la de tráfico); disposiciones de seguridad operativa IV.1 b) (corroborar la hora oficial al comenzar la jornada)
- Obligación: Operar con la hora oficial y detectar los relojes desfasados
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Toda hora que guarda TRA se toma del servidor sincronizado y se muestra en la hora oficial argentina; un dato externo (STC, OF, TB) cuya hora difiere en más de 30 segundos de la de recepción queda marcado con la diferencia, y se guardan las dos horas; el listado de fuentes con desfase sale por día
- Etapa: 2
- Estado: pendiente
