# Requisitos de Acceso abierto y operadores (ACC)

Obligaciones del pliego sobre el acceso abierto a la red y la relación con los operadores ferroviarios: el procedimiento de solicitud de acceso y el convenio modelo de la transición, los convenios de circulación, la contratación de capacidad y los planes de carga, la asignación de ventanas con criterios publicados, la neutralidad frente a los operadores vinculados, la fiscalización de los operadores, los servicios obligatorios, los conflictos y el informe mensual de gestión de acceso. Fuentes: contrato (anexo 3 del PBCG) cláusulas 1.1.1.68, 1.1.1.115, 5.2.1, 5.2.2, 7.2, 21.2.4.2, 21.2.6 y 24.1.2 y anexo IV; PBCG 2.1.1.106 y 2.1.1.136; técnico 2.1.1.8, 2.1.1.20, 3.1, 5.1 a 5.7, 6.1 y 27.8.2; circulares 4 (modificación 1 del PBCG 2.1.1.143) y 5 (consultas 83, 98, 99 y 116, y aclaración de oficio sobre la Res. MEC 1984/2026); convenios de pasajeros del anexo 4 de los PBCP. Las filas de la matriz por artículo están en [docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt) (sección «Acceso abierto y operadores») y el detalle en [docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/) (01, 03, 04, 05, 06, 10, 12 a 14, 17 y 19; en ellos el módulo se llama M4).

Abreviaturas: UP, unidad de penalización del anexo IV (100 × peaje máximo vigente); DH, días hábiles administrativos con feriados nacionales; «días» sin más son corridos (contrato 1.2.1.15); AC, Autoridad de Contralor (CNRT); AR, Autoridad Regulatoria; ARC, Autoridad Regulatoria Contractual; CON, Concedente; OF, operador ferroviario; RNOF, Registro Nacional de Operadores Ferroviarios (Dto. 1924/2015 y Disp. CNRT 219/2021); TdP, toma de posesión; SOFSE, Operadora Ferroviaria S. E.; BCyL, Belgrano Cargas y Logística. Un operador **vinculado** es el propio concesionario si opera trenes (la sociedad del contrato puede hacerlo: circular 4, modificación 1), una empresa controlada, controlante o del mismo grupo, o un ex integrante del oferente (contrato 7.2.3.4).

La [Res. MEC 1984/2026](../../docs/normas/res-mec-1984-2026.md) no venía en el paquete de la licitación y se consiguió el 2026-12-29. Rige desde su publicación, el 16/11/2026. Fija el procedimiento de solicitud, el convenio, lo que se publica, las causales para denegar y el trato no discriminatorio (anexo, arts. 3 a 7). Donde la norma y el pliego difieren, cada requisito lo dice. Dos diferencias no cambian un requisito de este archivo: la norma define a los vinculados por relación de control y acá se mantiene la definición del contrato, que es más amplia; y la norma deja libre el precio del combustible (art. 12) mientras el pliego le pone un tope, que sigue vigente.

Frontera con otros módulos: la clase de vía de cada tramo y su aptitud para el acceso son de RED (REQ-RED-028), y ACC aplica las condiciones; la capacidad por tramo, los horarios, la circulación real y la autorización de cada tren son de TRA, que lee de ACC qué operadores, formaciones y ventanas están habilitados; el cálculo, la facturación y el tope del peaje, el combustible a operadores y los servicios adicionales son de PEA, que toma de ACC lo que declaran los operadores (circular 5, consulta 99); el aviso de trabajos que afectan ventanas y de cortes de obra (contrato 7.3.6; técnico 24.3.2) y el boletín de vías diario para los conductores de cada operador (técnico 5.4.4.3) son de BOL; las especificaciones de interoperabilidad de los sistemas de los operadores (técnico 9.3.2; contrato 7.7.4) y el aviso de cambio de sistema (7.7.3) son de TRA y STC; el acta y el informe conjunto con el operador después de un suceso, y los avisos de demandas a SOFSE, son de SUC (REQ-SUC-011, 012, 028 y 029); el armado y envío del informe mensual de la cláusula 24 y los expedientes sancionatorios son de REG, que toma de ACC el informe de gestión de acceso; la publicación en la web de los rubros del técnico 5.5.1 es de WEB.

### REQ-ACC-001 · Operadores inscriptos en el RNOF y marca de vinculación

- Fuente: Contrato 1.1.1.115, 7.2.1.1 y 7.2.3.4; PBCG 2.1.1.106 y 2.1.1.136; técnico 5.1.1 y 5.2.1; circular 4, modificación 1 (PBCG 2.1.1.143: la sociedad del contrato puede operar trenes)
- Obligación: Garantizar el acceso abierto a todo operador inscripto en el RNOF que cumpla el marco regulatorio y el art. 5.4 del técnico, incluido el propio concesionario si se inscribe, e identificar a los operadores vinculados
- Plazo y multa: Desde la transición, porque los convenios se firman antes de la TdP (REQ-ACC-005); sin multa propia
- Criterio de aceptación: El alta de un operador exige número de inscripción en el RNOF, fecha y constancia, y la marca «vinculado» con su causa (concesionario, controlada, controlante, mismo grupo o ex integrante del oferente) o «no vinculado»; una solicitud de un operador sin inscripción vigente se recibe pero no puede aprobarse, y el rechazo cita ese motivo; cada cambio de la marca de vinculación queda en la auditoría con fecha de vigencia y fundamento
- Etapa: 1
- Estado: hecho

### REQ-ACC-002 · Procedimiento de solicitud de acceso aprobado y versionado

- Fuente: Contrato 5.2.1 inc. 5, 7.2.3.1 y 7.2.3.2; técnico 5.4.1.1 a 5.4.1.3; anexo IV 5.5 (condiciones para la TdP de la cl. 5.2.1); Res. MEC 1984/2026, anexo, art. 3
- Obligación: Presentar a la AR en la transición, para su aprobación, el procedimiento de solicitud de acceso a las vías («implementación sistema open access»), ajustado al Reglamento de Acceso Abierto, que rige desde su aprobación hasta el fin de la concesión; todo cambio requiere aprobación previa. La Secretaría de Transporte se expide en 15 DH desde la presentación; si no lo hace, el procedimiento presentado se puede aplicar en forma provisional, sin quedar aprobado, y se adecua al que se apruebe después. El mismo plazo y efecto valen para sus modificaciones
- Plazo y multa: Etapa de transición (120 días); 1.000 UP por día de atraso en las condiciones para la TdP (anexo IV 5.5). El reloj de la multa corre desde la TdP mientras no conste la presentación; la aprobación no condiciona la TdP (contrato 5.2.3) («Interpretación: validar con el asesor»: el anexo no dice si cuenta la presentación o la aprobación). 15 DH para la Secretaría desde la presentación (Res. MEC 1984/2026, anexo, art. 3). «Interpretación: validar con el asesor»: el contrato pide aprobación previa para todo cambio (7.2.3) y la norma permite aplicarlo en forma provisional, «sin perjuicio» del contrato; hasta que se resuelva, un cambio provisional no reemplaza solo al procedimiento aprobado
- Criterio de aceptación: El procedimiento tiene versiones con estado (borrador, presentado, aprobado, reemplazado), fecha y constancia de presentación y fecha del acto de aprobación; hay a lo sumo una versión aprobada vigente; un cambio crea una versión nueva que no reemplaza a la aprobada hasta tener su aprobación; cada solicitud guarda la versión con la que se tramitó; la lista de pendientes de la transición muestra el procedimiento hasta registrar su presentación, y desde la TdP sin presentación muestra la exposición de 1.000 UP por día; presentar una versión abre un reloj de 15 DH y, si vence sin respuesta, queda «provisional» con la fecha, nunca «aprobada»; se aplica la versión aprobada o, si no hay ninguna, la provisional; al aprobarse otra versión, la provisional deja de aplicarse
- Etapa: 1
- Estado: en-curso

### REQ-ACC-003 · Convenio de circulación modelo con silencio de 15 días hábiles

- Fuente: Técnico 2.1.1.8 y 5.4.2.3; contrato 5.2.1 inc. 5; Res. MEC 1984/2026, anexo, art. 4
- Obligación: Presentar a la AR en la transición el convenio de circulación modelo, que regula acceso, estándares de seguridad y mantenimiento, peaje y resolución de conflictos; la AR se expide en 15 DH y, si no lo hace, se puede firmar con el modelo presentado; los convenios firmados antes de la aprobación se ajustan después al modelo que se apruebe. El modelo tiene como mínimo: (a) las rutas contratadas, con tramos, horarios y capacidades; (b) las condiciones técnicas y operativas; (c) los acuerdos complementarios; (d) la resolución de controversias; (e) la indemnidad del Estado Nacional; (f) las condiciones para suspender la circulación y para rescindir; (g) las pautas del régimen sancionatorio, una vez aprobadas; (h) el aviso inmediato de todo accidente o incidencia al centro de control de tráfico
- Plazo y multa: Etapa de transición; 15 DH para la AR desde la presentación; 1.000 UP por día de atraso en las condiciones para la TdP (anexo IV 5.5)
- Criterio de aceptación: Presentar una versión del modelo abre un reloj de 15 DH, sin contar feriados nacionales; si vence sin respuesta, la versión queda «utilizable por silencio» con la fecha; un convenio firmado con una versión no aprobada queda marcado «a ajustar» cuando se aprueba un modelo distinto, y el listado de convenios a ajustar muestra cada uno con la diferencia de versión hasta registrar la adenda; presentar una versión exige indicar dónde trata cada contenido de a) a h), y los que faltan salen juntos; el g) figura «pendiente», no «falta», hasta que se registre la aprobación de las pautas; las versiones ya presentadas no se invalidan: se listan con lo que les falta
- Etapa: 1
- Estado: en-curso

### REQ-ACC-004 · Contenido mínimo de la solicitud, estructurado y comparable

- Fuente: Técnico 5.4.1.1 y 2.1.1.20; circular 5, consulta 83 y aclaración de oficio; Res. MEC 1984/2026, anexo, arts. 3 y 7; contrato 7.2.4.1 inc. 1; Ley 25.326 (nómina de conducción)
- Obligación: Que las solicitudes de acceso tengan el contenido mínimo que fija el procedimiento, porque la similitud entre solicitudes, base del indicador de neutralidad, se evalúa con sus datos del tráfico. El procedimiento exige como mínimo: (a) inscripción vigente en el registro de operadores; (b) origen, destino, recorrido, tipo y volumen estimado de carga y frecuencia; (c) constancia de los seguros, con responsabilidad civil y daños a la infraestructura; (d) plan de carga con origen, destino, recorrido, tipo y cantidad de producto y material rodante; (e) nómina del personal de conducción con sus habilitaciones; (f) medios para atender contingencias, emergencias o incidentes
- Plazo y multa: Cada solicitud; sin multa propia. Para comparar solicitudes y asignar capacidad se piden además el recorrido por ramal y km, la franja horaria, el período, el tipo de tren y las toneladas brutas («Interpretación: validar con el asesor»: la norma los admite como información objetiva y necesaria del procedimiento, pero no los enumera)
- Criterio de aceptación: Los campos obligatorios salen de la versión del procedimiento que se aplica, la aprobada o, si no hay ninguna, la provisional (REQ-ACC-002), y cambian con ella sin tocar código; toda solicitud guarda la fecha y hora en que se presentó, que no se pueden modificar, aunque esté incompleta, porque desde ahí corre el plazo de REQ-ACC-033; una incompleta no se admite hasta completarla y el operador recibe la lista de todos los faltantes, que es informativa: no suspende el plazo ni cuenta como el requerimiento único de REQ-ACC-033 («Interpretación: validar con el asesor»); la nómina de conducción y sus habilitaciones se guardan aparte, con acceso reservado, y no salen en los eventos, en el log ni en la comparación; para comparar se usan solo los datos del tráfico (REQ-ACC-013); dos solicitudes se pueden comparar campo por campo con la regla de similitud vigente
- Etapa: 2
- Estado: pendiente

### REQ-ACC-005 · Convenios firmados antes de la TdP y en 60 días desde aprobada la solicitud

- Fuente: Contrato 5.2.2 inc. 4, 5.2.4 y 7.2.5.1; técnico 2.1.1.8 y 5.4.2.1; Res. MEC 1984/2026, anexo, art. 4
- Obligación: Firmar los convenios de circulación con los operadores antes de la TdP, que rigen desde ella, y después firmar cada convenio dentro de los 60 días desde que se aprueba la solicitud de acceso. Si el modelo no está aprobado, cada convenio deja constancia de que se firmó con un modelo provisional y de que se adecuará al que se apruebe y, si hace falta, al procedimiento definitivo
- Plazo y multa: Antes de la TdP; luego 60 días desde la aprobación de la solicitud. Sin multa propia; si vencen los 120 días de la transición sin cumplir la cl. 5.2.2 por causa del concesionario, el plazo de la concesión corre igual, con penalidades del anexo IV o resolución (5.2.4)
- Criterio de aceptación: Aprobar una solicitud abre un reloj de 60 días corridos que se cumple al registrar el convenio firmado por las dos partes con su fecha; el convenio no se registra sin las cláusulas de acceso, estándares de seguridad y mantenimiento, peaje y resolución de conflictos, ni sin la versión del modelo que usa (REQ-ACC-003); si esa versión es provisional, tampoco se registra sin la constancia; los convenios ya registrados sin ella no se invalidan: se listan con lo que les falta; un convenio firmado en la transición queda con vigencia desde la fecha de la TdP
- Etapa: 1
- Estado: en-curso

### REQ-ACC-006 · Convenios vigentes y continuidad de los servicios de pasajeros

- Fuente: Técnico 5.2.3; circular 5, consultas 98 y 116; anexo 4 de los PBCP (Belgrano: acuerdo marco SOFSE 2014 y su adenda 2017, Córdoba 2014, Salta y Chaco 2025; San Martín: acuerdo marco, Cabred–Rufino y Retiro–Rufino; Urquiza: acuerdo marco y Garupá–Encarnación, que caduca con el traspaso a ADIF por la Res. ME 153/2026); acuerdo marco art. 8 y Retiro–Rufino cl. 11 (operador tercero)
- Obligación: Respetar la continuidad de los servicios de pasajeros que operan con convenio hasta que venza cada uno; los convenios vigentes son los firmados para la TdP y los de pasajeros del anexo 4, que el concesionario continúa con todas sus obligaciones
- Plazo y multa: Hasta el vencimiento de cada convenio (acuerdo marco: 24 meses con renovación automática, aviso de no renovación con 60 días y rescisión con 30 días de aviso); sin multa propia
- Criterio de aceptación: El registro de convenios carga los de pasajeros del anexo 4 con partes, tramos por ramal y km, plazo, renovación y causales de caducidad; avisa 60 días antes de cada fecha de renovación; una asignación que desplace un servicio de pasajeros con convenio vigente se rechaza salvo fundamento; si un convenio de pasajeros lo opera un tercero, ese operador se registra con los datos que exige el convenio y entra en la fiscalización de REQ-ACC-020
- Etapa: 2
- Estado: pendiente

### REQ-ACC-007 · Contratación anual anticipada de capacidad

- Fuente: Técnico 5.4.2.2 y 3.1 inc. 5; contrato 1.1.1.68
- Obligación: Contratar la capacidad con los operadores por períodos anuales y por adelantado, según la capacidad disponible de cada sector
- Plazo y multa: Anual, antes del período; sin multa propia
- Criterio de aceptación: Cada contrato de capacidad registra operador, año, tramos por ramal y km, franjas y trenes por día; no se puede contratar más que la capacidad disponible del sector que informa TRA para ese año, y el rechazo por falta de capacidad se funda (REQ-ACC-011); un contrato registrado después de iniciado su período queda marcado «fuera de término»; la capacidad contratada y la disponible por tramo se consultan a una fecha
- Etapa: 2
- Estado: pendiente

### REQ-ACC-008 · Planes de carga anuales y mensuales de los operadores

- Fuente: Técnico 5.4.4.2 y 2.1.1.20; circular 5, consulta 99
- Obligación: Asignar las ventanas sobre la base de los planes de carga anuales y mensuales que presentan los operadores, con origen, destino, recorrido, tipo y cantidad de producto y material rodante; en tramos congestionados se puede pedir que el plan se escalone; lo declarado en la solicitud y en el plan de carga es la base del peaje
- Plazo y multa: Anual y mensual; sin multa propia
- Criterio de aceptación: Un plan sin origen, destino, recorrido, producto, cantidad o material rodante no se admite; falta de plan mensual de un operador con convenio genera una alerta al empezar el mes; el pedido de escalonar un plan registra el tramo congestionado y su fundamento; al aprobarse un plan se publica el evento con las toneladas brutas y los km declarados por operador, tramo y período que usa PEA
- Etapa: 2
- Estado: pendiente

### REQ-ACC-009 · Asignar ventanas con criterios objetivos publicados antes de aplicarlos

- Fuente: Contrato 7.2.3.3 y 1.1.1.68; técnico 5.4.1.4, 5.4.4.1 y 5.4.4.2; anexo IV 5.2; Res. MEC 1984/2026, anexo, arts. 5 inc. h y 6 inc. c
- Obligación: Asignar las ventanas con factores objetivos y comprobables y, si falta capacidad, con criterios objetivos, equitativos, transparentes, verificables y no discriminatorios previamente publicados: seguridad operacional, eficiencia, continuidad, mínimo conflicto y uso efectivo histórico de la capacidad asignada; si el concesionario opera trenes propios, trata igual a los terceros
- Plazo y multa: Cada asignación; 5.000 UP por infracción por inobservancia del procedimiento de asignación o restricciones indebidas al acceso (anexo IV 5.2). Se aplica la versión de los criterios publicada antes de la recepción de la solicitud («Interpretación: validar con el asesor»: el pliego dice «previamente publicados» sin fijar respecto de qué)
- Criterio de aceptación: Los criterios tienen versiones con fecha y hora de publicación, y la vigente se publica con lo demás de REQ-ACC-018; una asignación no puede usar una versión publicada después de la recepción de la solicitud; cuando las solicitudes superan la capacidad de un tramo y franja, cada una recibe un puntaje por factor con los pesos de la versión aplicada y la asignación queda con el puntaje, la versión y el orden resultante; antes de denegar por falta de capacidad queda registrado que se evaluó compatibilizar la solicitud con las demás y con las ventanas ya asignadas
- Etapa: 2
- Estado: pendiente

### REQ-ACC-010 · Asignación reproducible y antecedentes conservados toda la concesión

- Fuente: Contrato 7.2.9.1 y 7.2.9.2; técnico 9.2.5
- Obligación: Conservar durante todo el plazo de la concesión la documentación, los registros electrónicos, las comunicaciones, los algoritmos de programación y los antecedentes usados para asignar capacidad y ventanas, y darle acceso a la CNRT en cualquier momento
- Plazo y multa: Todo el plazo de vigencia (50 años); a demanda de la CNRT; sin multa propia (la falta de prueba hace perder la defensa de REQ-ACC-016)
- Criterio de aceptación: Cada asignación guarda las entradas, la versión del algoritmo (huella del código y de los parámetros) y el resultado; volver a ejecutar esa versión con las mismas entradas da el mismo resultado; los antecedentes no se pueden modificar ni borrar (la base lo rechaza y queda en la auditoría); un usuario con rol de la CNRT consulta y exporta los antecedentes completos de cualquier asignación sin pedirlos
- Etapa: 2
- Estado: pendiente

### REQ-ACC-011 · Fundar toda denegatoria, limitación o modificación

- Fuente: Contrato 7.2.3.5; técnico 5.1.2; anexo IV 5.2; Res. MEC 1984/2026, anexo, art. 6
- Obligación: Fundar toda denegatoria, limitación o modificación de una solicitud de acceso; están prohibidas las prácticas que discriminen entre operadores o restrinjan el acceso sin justificación. Una solicitud solo se deniega, en todo o en parte, por: (a) incumplir la normativa, la resolución o el procedimiento; (b) incumplir los requisitos técnicos, operativos o de seguridad del operador o del material rodante; (c) falta de capacidad disponible, después de evaluar si se la puede compatibilizar; (d) condiciones que comprometan la seguridad ferroviaria o sean un riesgo inaceptable para la infraestructura
- Plazo y multa: Cada decisión; 5.000 UP por infracción por restricciones indebidas al acceso (anexo IV 5.2)
- Criterio de aceptación: Denegar una solicitud, en todo o en parte, exige elegir una de las cuatro causales e indicar las circunstancias técnicas, operativas o regulatorias; no hay causal «otra»; el rechazo por un tramo no operativo va por la causal c) y el de una solicitud riesgosa en clase 1, por la d) (REQ-ACC-017; «Interpretación: validar con el asesor»); rechazar, limitar o modificar una solicitud sin fundamento que cite el factor, el criterio o la condición que lo motiva se rechaza; la decisión se notifica al operador con el fundamento, la hora y la constancia (huella del texto); las decisiones con su fundamento se listan por operador y período para el informe de REQ-ACC-028
- Etapa: 2
- Estado: pendiente

### REQ-ACC-012 · Preferir a un operador vinculado solo con fundamento

- Fuente: Contrato 7.2.3.4; técnico 5.4.1.4; anexo IV 5.2; Res. MEC 1984/2026, anexo, art. 7
- Obligación: Dar preferencia a un operador vinculado exige una decisión debidamente fundamentada en criterios objetivos, técnicos, operativos o de seguridad. Si el concesionario opera trenes o tiene operadores vinculados, registra la capacidad asignada o reservada para la operación propia y la de ellos, y su uso efectivo. Si esa capacidad se subutiliza y deja sin lugar a terceros, la Secretaría de Transporte puede limitarla. Fuera de alcance: la información económico-financiera desagregada (art. 7, inc. a de las previsiones para vinculados) es del sistema contable
- Plazo y multa: Cada asignación en conflicto; 5.000 UP por infracción (anexo IV 5.2)
- Criterio de aceptación: Cuando una solicitud de un vinculado y una de un tercero compiten por la misma capacidad y gana la del vinculado sin mejor puntaje según REQ-ACC-009, la asignación exige un fundamento propio que queda en la auditoría; esas asignaciones salen marcadas en el indicador de REQ-ACC-013 y en el legajo de REQ-ACC-016; por línea, tramo y período se ve la capacidad asignada o reservada para la operación propia y la de cada vinculado, la usada y la diferencia, con el uso real que informa TRA; un límite de la Secretaría se registra con su acto y su vigencia, y una asignación que lo supere se rechaza
- Etapa: 2
- Estado: pendiente

### REQ-ACC-013 · Indicador trimestral de neutralidad en las ventanas de alta demanda

- Fuente: Contrato 7.2.4.1 inc. 1 y 7.2.4.2; circular 5, consulta 83; Res. MEC 1984/2026, anexo, arts. 2 inc. d y 7 inc. a; anexo IV 5.2
- Obligación: Se presume que el concesionario incumple si, en tramos con infraestructura saturada, en un trimestre la asignación de ventanas de alta demanda a favor de vinculados muestra una desviación estadística superior al 15 % frente a solicitudes similares de terceros; la carga de la prueba es del concesionario
- Plazo y multa: Trimestral; 5.000 UP por infracción (anexo IV 5.2). Infraestructura saturada: la capacidad disponible no alcanza para atender, total o parcialmente, las solicitudes (art. 2 inc. d). Alta demanda: tramo y franja con infraestructura saturada en el trimestre; similares: solicitudes que coinciden en los datos del tráfico (incisos b y d del contenido mínimo de REQ-ACC-004, más tramo, franja, período y tipo de tren), sin mirar la nómina, los seguros ni las contingencias; desviación: diferencia entre la tasa de asignación de los vinculados y la de los terceros, en puntos porcentuales («Interpretación: validar con el asesor»: la norma no define alta demanda, similares ni cómo se calcula la desviación). Para este indicador, vinculado es el controlante, el controlado o el que está bajo control común, además de los trenes propios; los ex integrantes del oferente entran por el contrato y se muestran aparte
- Criterio de aceptación: Al cerrar cada trimestre, por línea, el indicador calcula la tasa de asignación de vinculados y de terceros sobre las solicitudes similares en ventanas de alta demanda, con y sin los ex integrantes del oferente; si alguna de las dos diferencias supera 15 puntos marca «presunción de incumplimiento» con la lista de solicitudes que lo explican; recalcular un trimestre cerrado da el mismo resultado; las definiciones de alta demanda, similitud y desviación son parámetros versionados
- Etapa: 2
- Estado: pendiente

### REQ-ACC-014 · Comparar el peaje de cada operador con el de los vinculados

- Fuente: Contrato 7.2.4.1 inc. 2, 7.2.4.2, 4.1.1 inc. 23 y 13.4.2; anexo IV 5.2; Res. MEC 1984/2026, anexo, art. 7 inc. b
- Obligación: Se presume que el concesionario incumple si el peaje que paga un operador difiere en más del 10 % del que paga un vinculado, salvo factores objetivos, tales como: (i) clase de vía; (ii) tipo de carga; (iii) extensión del recorrido; (iv) volumen y plazo de capacidad comprometidos y firmeza de la contratación; (v) regímenes especiales de peaje del contrato; (vi) recupero de inversiones en obras adicionales autorizado por la autoridad concedente
- Plazo y multa: Continuo; 5.000 UP por infracción (anexo IV 5.2). La comparación se hace en US$ por tonelada-km bruta, entre servicios con la misma clase de vía, tipo de carga y rango de extensión («Interpretación: validar con el asesor»: el contrato no dice cómo normalizar)
- Criterio de aceptación: Con el peaje por operador que publica PEA, el sistema compara cada tercero con los vinculados en servicios comparables; una diferencia de más del 10 % sin un factor objetivo registrado genera una alerta con los datos de ambos; registrar el factor exige su fundamento y queda en la auditoría
- Etapa: 2
- Estado: pendiente

### REQ-ACC-015 · Requisitos y restricciones a los operadores con justificación documentada

- Fuente: Contrato 7.2.4.1 inc. 3 y 7.2.4.2; técnico 5.6.4 y 6.1.2; anexo IV 5.2
- Obligación: Se presume que el concesionario incumple si usa recursos técnicos, operativos o legales (capacidad, programación, horarios, requisitos adicionales) que discriminen sin una justificación objetiva, razonable y documentada; es discriminatorio exigir a terceros condiciones que no se piden al material rodante propio
- Plazo y multa: Cada requisito o restricción; 5.000 UP por infracción (anexo IV 5.2)
- Criterio de aceptación: Todo requisito adicional, restricción o condición aplicada a un operador se registra con su justificación y su alcance; no se puede aplicar a un tercero un requisito que no se aplica a los vinculados sin un fundamento propio; el listado de requisitos por operador muestra las diferencias entre terceros y vinculados
- Etapa: 2
- Estado: pendiente

### REQ-ACC-016 · Legajo de prueba del trato no discriminatorio

- Fuente: Contrato 7.2.4.2 y 7.2.9; circular 5, consulta 83
- Obligación: Acreditar ante la CNRT que toda diferencia de trato obedeció solo a razones objetivas, técnicas, operativas o de seguridad debidamente documentadas
- Plazo y multa: A pedido de la CNRT; penalidades del anexo IV si no se acredita
- Criterio de aceptación: Dado un operador y un período, el sistema emite el legajo con sus solicitudes, las similares de vinculados y terceros, las asignaciones, los fundamentos, las versiones de criterios y de algoritmo y los requisitos aplicados, con su huella; emitirlo de nuevo con el mismo corte da la misma huella
- Etapa: 2
- Estado: pendiente

### REQ-ACC-017 · Condiciones especiales en vías clase 1 con aprobación previa del Concedente

- Fuente: Técnico 5.2.2 y 5.3.1 inc. 1 a 3; contrato 7.2.2.1 a 7.2.2.4; Res. MEC 1984/2026, anexo, art. 6
- Obligación: En vías clase 1 se pueden exigir condiciones especiales (peaje adicional, indemnidades, acuerdos de inversión, medios operativos o material rodante especiales, rechazo de solicitudes riesgosas), notificadas y aprobadas antes por el Concedente con intervención de la ARC y la AC; en clase 2 o superior rige el acceso en condiciones normales; en vías no operativas a la TdP no hay obligación de reabrir
- Plazo y multa: Antes de aplicar la condición; 5.000 UP por infracción si se restringe el acceso indebidamente (anexo IV 5.2)
- Criterio de aceptación: Con la aptitud por tramo de REQ-RED-028, una condición especial solo se puede aplicar a una solicitud sobre tramos clase 1 y con la constancia de notificación y el acto de aprobación del Concedente registrados; en un tramo apto no se admiten condiciones especiales; el rechazo por un tramo no operativo cita la situación del tramo a la fecha y va por la causal c) de REQ-ACC-011, falta de capacidad disponible; el de una solicitud riesgosa en clase 1 va por la causal d), riesgo para la seguridad o la infraestructura («Interpretación: validar con el asesor»)
- Etapa: 2
- Estado: pendiente

### REQ-ACC-018 · Información para pedir acceso, simultánea, completa y gratuita

- Fuente: Contrato 7.2.10.1; técnico 5.5.1 inc. 2 a 6; anexo IV 5.2; Res. MEC 1984/2026, anexo, art. 5
- Obligación: Poner a disposición de todos los operadores, en forma simultánea, completa, gratuita y no discriminatoria, toda la información comercial, técnica u operativa necesaria para pedir acceso. El art. 5 de la norma enumera lo que se publica en la web, se mantiene actualizado y se remite a la CNRT y a la Secretaría de Transporte: (a) clasificación de vías; (b) capacidad disponible y comprometida, con las ventanas asignadas y el porcentaje por sector y período; (c) restricciones operativas; (d) restricciones temporales y programas de mantenimiento; (e) peaje, su cálculo y sus actualizaciones; (f) reglamento operativo; (g) procedimiento de solicitud; (h) criterios de asignación; (i) cuadros de estación, inmuebles aledaños y patios disponibles; (j) desvíos particulares habilitados; (k) estaciones de servicio, sus servicios y el valor del combustible por surtidor; (l) requisitos especiales del material rodante; (m) convenio modelo; (n) características generales de la red
- Plazo y multa: Permanente; 5.000 UP por infracción (anexo IV 5.2)
- Criterio de aceptación: Cada publicación (procedimiento, criterios, convenio modelo, capacidad disponible, restricciones y programación) tiene una sola fecha y hora de publicación y queda disponible para todos los operadores registrados en ese mismo instante, con constancia; no tiene costo ni requiere convenio; una lista muestra, para cada rubro del art. 5, su última publicación, su última remisión a la CNRT y a la Secretaría con la constancia, o que falta; cada rubro lo da el módulo que tiene el dato; la publicación en la web es de WEB
- Etapa: 2
- Estado: pendiente

### REQ-ACC-019 · Sin información privilegiada para los operadores vinculados

- Fuente: Contrato 7.2.10.2 y 7.2.4.2
- Obligación: Ningún operador vinculado puede recibir información privilegiada sobre capacidad, programación o futuras restricciones antes de su publicación oficial
- Plazo y multa: Permanente; 5.000 UP por infracción (anexo IV 5.2). Se trata como vinculado todo usuario que actúe por un operador vinculado, incluido el personal del concesionario asignado a su operación propia («Interpretación: validar con el asesor»)
- Criterio de aceptación: Un usuario de un operador vinculado no puede leer capacidad, programación ni restricciones no publicadas: el intento se rechaza y queda en la auditoría; el registro de accesos a información no publicada dice quién la vio y cuándo, y el informe de accesos de usuarios vinculados antes de cada publicación sale vacío o con alerta
- Etapa: 2
- Estado: pendiente

### REQ-ACC-020 · Fiscalización continua de los operadores

- Fuente: Técnico 3.1 inc. 3, 5.6.1 a 5.6.4; contrato 7.2.6.1 a 7.2.6.3; anexo IV 5.2
- Obligación: Verificar en forma sistemática y continua que cada operador cumpla los requisitos técnicos, operativos y regulatorios: inscripción en el RNOF; cumplimiento del reglamento operativo; seguro de responsabilidad civil vigente y suficiente; material rodante habilitado y en condiciones; licencias, habilitaciones y certificaciones de conductores y personal; material rodante con sistemas de control de tráfico compatibles con los del concesionario. La lista es enunciativa y se puede exigir cualquier otra acreditación razonable
- Plazo y multa: Continuo; 10.000 UP por formación que circule incumpliendo el marco regulatorio (anexo IV 5.2). La alerta de vencimiento se da 30 días antes («Interpretación: validar con el asesor»: el pliego no fija anticipación)
- Criterio de aceptación: Cada operador tiene las seis condiciones, más las acreditaciones adicionales configuradas, con evidencia, fecha de vencimiento y responsable; avisa 30 días antes de cada vencimiento; un operador con una condición vencida o sin evidencia pasa a «no apto» y se publica el evento que TRA usa para no autorizar sus trenes; volver a «apto» exige la evidencia nueva
- Etapa: 2
- Estado: pendiente

### REQ-ACC-021 · Material rodante de los operadores habilitado y compatible

- Fuente: Técnico 5.4.3.1, 5.6.3 inc. 4 y 6 y 27.8.2 (diámetro mínimo de rueda); convenios del anexo 4: Retiro–Rufino cl. 2 y 5, Salta cl. 2 y 6, Córdoba art. 8 y 10, Garupá–Encarnación cl. 3.4
- Obligación: Exigir que el material rodante de cada operador cumpla el reglamento operativo y esté habilitado, con certificación técnica de un profesional matriculado, diámetro de rueda no menor al mínimo, equipos de comunicación compatibles con el sistema de AUV y de posicionamiento del concesionario y registrador de eventos; el concesionario puede inspeccionarlo y rechazarlo
- Plazo y multa: Antes de circular; 10.000 UP por formación que circule incumpliendo el marco regulatorio (anexo IV 5.2)
- Criterio de aceptación: Cada unidad de un operador tiene habilitación con vencimiento, certificación técnica, equipos compatibles y la última medición de rueda; una formación con una unidad no habilitada, sin equipo compatible o con rueda bajo el mínimo no puede declararse apta; el rechazo de una unidad sale por comunicación fehaciente con constancia
- Etapa: 2
- Estado: pendiente

### REQ-ACC-022 · Verificación previa a la marcha, constancia e inmovilización preventiva

- Fuente: Contrato 7.2.6.4; técnico 5.6.5
- Obligación: Si en la verificación previa a la salida la formación no cumple, dejar constancia escrita, notificar al operador y darle plazo para corregir; si hay riesgo inmediato, inmovilizar preventivamente la unidad e informar de inmediato a la CNRT
- Plazo y multa: Inmediato; 10.000 UP por formación que circule incumpliendo el marco regulatorio (anexo IV 5.2)
- Criterio de aceptación: Cada verificación registra formación, operador, lugar por ramal y km, hora y resultado; un incumplimiento genera la constancia con su huella y la notificación al operador con un plazo que abre un reloj; una inmovilización bloquea la formación (evento para TRA) y emite el informe a la CNRT con hora y constancia, y la demora entre la inmovilización y el informe queda medida; levantarla exige registrar la corrección
- Etapa: 2
- Estado: pendiente

### REQ-ACC-023 · Respeto de las ventanas asignadas y uso efectivo de la capacidad

- Fuente: Contrato 7.2.6.2 y 7.2.3.3 (uso efectivo histórico); técnico 5.6.2
- Obligación: Fiscalizar que los operadores usen la vía en forma segura y eficiente y respeten el convenio y las ventanas asignadas; el uso efectivo histórico de la capacidad asignada es criterio de asignación
- Plazo y multa: Permanente; sin multa propia. Una ventana se da por usada si el tren circuló dentro de una tolerancia configurable sobre su horario («Interpretación: validar con el asesor»: el pliego no fija tolerancia)
- Criterio de aceptación: Con la circulación real que publica TRA, cada ventana asignada queda «usada», «usada con desvío» o «no usada»; un desvío o una ventana no usada genera un incidente con el operador (REQ-ACC-026); el uso efectivo por operador, tramo y período se calcula a una fecha y alimenta el factor de REQ-ACC-009
- Etapa: 2
- Estado: pendiente

### REQ-ACC-024 · Servicios obligatorios incluidos en el peaje

- Fuente: Técnico 6.1.1, 6.1.3 y 5.4.3.2; anexo IV 5.2
- Obligación: Prestar a todos los operadores con convenio, en condiciones equitativas y sin cobro adicional, los servicios incluidos en el peaje: acceso a patios, armado de rutas, revisión de formaciones, alistamiento, estacionamiento de hasta 72 horas para material rodante en tránsito y gestión de la circulación según el plan de carga
- Plazo y multa: Cada tren; 1.500 UP por infracción por incumplir servicios obligatorios (anexo IV 5.2). Las 72 horas se cuentan desde la entrada de la unidad al patio («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada servicio prestado queda registrado por tren y operador; el estacionamiento calcula la permanencia de cada unidad en tránsito y avisa al llegar a las 72 h; un cargo por un servicio incluido se rechaza antes de llegar a PEA; un servicio pedido y no prestado queda como incidente con el operador
- Etapa: 2
- Estado: pendiente

### REQ-ACC-025 · Suspensión fundada de servicios y prácticas discriminatorias

- Fuente: Técnico 6.1.2, 6.1.4 y 6.1.5; anexo IV 5.2
- Obligación: Los servicios obligatorios solo se suspenden por seguridad, caso fortuito o fuerza mayor, mantenimiento programado o incumplimiento grave del operador, con fundamento; es discriminatorio negar servicios o impedir que terceros usen los patios para maniobras, reparaciones menores o carga de combustible por su cuenta; ante la duda prima asegurar la circulación
- Plazo y multa: Cada suspensión; 1.500 UP por infracción (anexo IV 5.2)
- Criterio de aceptación: Una suspensión o negativa de servicio no se registra sin una de las cuatro causas y su fundamento; se notifica al operador con constancia y queda como incidente; el listado de suspensiones por operador y período muestra causa, duración y fundamento
- Etapa: 2
- Estado: pendiente

### REQ-ACC-026 · Registro de incidentes con los operadores

- Fuente: Contrato 7.2.8.1 inc. v y 21.2.4.2 inc. 2 v
- Obligación: Llevar el registro de incidentes con los operadores, que integra el informe mensual de gestión de acceso
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Cada incidente tiene tipo (desvío de ventana, constancia de verificación, inmovilización, suspensión de servicio, incumplimiento de convenio, conflicto, suceso con un tren del operador recibido como evento de SUC), operador, fecha y hora, ramal y km, descripción y estado hasta el cierre; se consulta por operador, línea y período
- Etapa: 2
- Estado: pendiente

### REQ-ACC-027 · Conflictos y denuncias de los operadores

- Fuente: Contrato 7.2.7.1 a 7.2.7.4; técnico 5.7.1
- Obligación: Los conflictos con los operadores se resuelven según el convenio y, si no hay estipulación, los resuelve la CNRT en 30 DH, prorrogables con fundamento; un reclamo no suspende el régimen de acceso. Un operador puede denunciar ante la AC prácticas anticompetitivas en ventanas, servicios o peaje
- Plazo y multa: 30 DH para la CNRT, prorrogables; la AC puede aplicar multas o exigir cambios ante una denuncia
- Criterio de aceptación: Un reclamo registra el mecanismo del convenio que aplica; elevado a la CNRT abre un reloj de 30 DH, sin contar feriados nacionales, que se puede prorrogar con fundamento y nueva fecha; mientras el reclamo está abierto, las solicitudes y el convenio del operador siguen su trámite; una denuncia ante la AC abre un expediente con el vínculo a las solicitudes y asignaciones que menciona y publica el evento para REG
- Etapa: 2
- Estado: pendiente

### REQ-ACC-028 · Informe mensual de gestión de acceso a 5 días hábiles

- Fuente: Contrato 7.2.8.1 y 24.1.2.1 inc. 1; anexo IV 5.5; Res. MEC 1984/2026, anexo, art. 7
- Obligación: Presentar cada mes a la CNRT el informe de gestión de acceso con: (i) solicitudes de capacidad recibidas; (ii) ventanas asignadas y solicitudes rechazadas con su justificación; (iii) valor del peaje; (iv) nivel de carga transportada; (v) registro de incidentes con operadores; (vi) porcentaje de uso de la capacidad de transporte. El rubro (iii) detalla los peajes percibidos en el mes por operador ferroviario y los criterios objetivos con que se determinaron
- Plazo y multa: Dentro de los 5 DH posteriores al fin de cada mes; 100 UP por día de demora y el informe incompleto cuenta como no presentado hasta subsanarlo (anexo IV 5.5)
- Criterio de aceptación: El informe de un mes y una línea reúne los seis rubros (el peaje sale de PEA y la carga y el uso de capacidad de TRA); vence al final del quinto día hábil del mes siguiente; no se emite si a un rubro le faltan datos, salvo que se declare «sin movimientos»; la emisión queda con huella y regenerarlo con el mismo corte da el mismo documento; REG lo incorpora al informe de la cláusula 24
- Etapa: 2
- Estado: pendiente

### REQ-ACC-029 · Demanda verificada de los últimos 12 meses

- Fuente: Contrato 24.1.2.1 inc. 2; anexo IV 5.5
- Obligación: Informar cada mes la demanda de servicio verificada de los últimos 12 meses: volumen de carga con reserva concretada en la línea y contratos de transporte de largo plazo de terceros en ejecución
- Plazo y multa: Mensual, dentro de los 5 DH; 100 UP por día de demora (anexo IV 5.5)
- Criterio de aceptación: Con los contratos de capacidad (REQ-ACC-007), los planes de carga aprobados (REQ-ACC-008) y los contratos de largo plazo registrados, el sistema da por línea la ventana móvil de 12 meses hasta la fecha de corte; el mismo corte da el mismo resultado; REG lo incorpora al informe mensual
- Etapa: 2
- Estado: pendiente

### REQ-ACC-030 · Subcontratista de ramal: procedimiento propio de acceso e informe mensual

- Fuente: Contrato 21.2.4.2 inc. 1 y 2, 21.2.6 y 21.4.2 a 21.4.4
- Obligación: El subcontratista de administración de un ramal usa el procedimiento de solicitud de acceso del concesionario aprobado por la AR (puede pedir modificaciones), presenta cada mes a la AC, con copia al concesionario, su informe de gestión de acceso (solicitudes, ventanas y rechazos justificados, peaje, carga, incidentes con operadores, y km, frecuencia y pasajeros de los trenes de pasajeros) y entrega sus informes de la cl. 24.1.2 al concesionario, que los presenta; el concesionario lo supervisa y responde por él
- Plazo y multa: Mensual; sin multa propia del subcontratista (los incumplimientos son del concesionario, 21.4)
- Criterio de aceptación: Un subcontratista opera como empresa propia sobre sus ramales: tramita solicitudes con la versión aprobada del procedimiento, o con una modificación aprobada para su ramal; emite su informe mensual con los seis rubros y la constancia de copia al concesionario; sus datos no los ve otro subcontratista; el informe consolidado de la línea incluye los de cada subcontratista
- Etapa: 2
- Estado: pendiente

### REQ-ACC-031 · Convenios de pasajeros: prioridad, cambios de diagrama y servicios de excepción

- Fuente: Convenios del anexo 4 de los PBCP: Retiro–Rufino cl. 2, 14 y 15; Córdoba art. 2, 5, 12 y 13; Salta cl. 2 y 13; Garupá–Encarnación cl. 3.6
- Obligación: Los trenes de pasajeros tienen prioridad sobre los de carga en los tramos del convenio; los cambios de diagrama necesitan acuerdo escrito con 30 días de anticipación (Córdoba, Retiro–Rufino) o 1 semana (Salta) y compatibilidad con el estado de la vía; los servicios de excepción, locomotoras solas y trenes de trabajo se piden por escrito 48 horas antes
- Plazo y multa: 30 días o 1 semana según el convenio; 48 horas; sin multa del anexo IV. El art. 13 de Córdoba dice «dentro de las 48 horas de su realización» y se lee como previas, igual que Salta y Retiro–Rufino («Interpretación: validar con el asesor»)
- Criterio de aceptación: El diagrama de cada convenio tiene versiones con fecha de vigencia; un cambio sin acuerdo escrito o pedido con menos anticipación que la de su convenio queda marcado «fuera de término»; un servicio de excepción pedido con menos de 48 horas queda igual marcado; en un conflicto de capacidad en un tramo del convenio, la asignación a un tren de carga sobre uno de pasajeros exige fundamento
- Etapa: 2
- Estado: pendiente

### REQ-ACC-032 · Registro mensual de servicios a SOFSE y certificación trimestral

- Fuente: Primera adenda 2017 al acuerdo marco SOFSE–BCyL, cl. 1.1 (nuevo art. 4); acuerdo de Salta, cl. 4 (acta conjunta a mes vencido)
- Obligación: Registrar cada mes el detalle de los servicios operativos prestados al operador de pasajeros para su reembolso, labrar el acta conjunta mensual de combustible y arena, revisar y certificar los registros en forma conjunta cada trimestre, y enviar el detalle de costos de cada servicio antes de firmar cada acuerdo específico
- Plazo y multa: Mensual y trimestral; sin multa del anexo IV
- Criterio de aceptación: Los servicios prestados al operador de pasajeros quedan registrados por mes; el acta conjunta del mes se genera con los consumos y se firma por las dos partes; un trimestre no se puede certificar si falta el acta de alguno de sus meses, y la certificación queda con las dos firmas y su huella; la valorización y el cobro son de PEA y FIN
- Etapa: 2
- Estado: pendiente

### REQ-ACC-033 · Resolver cada solicitud de acceso en 30 días hábiles

- Fuente: Res. MEC 1984/2026, anexo, arts. 3 y 6
- Obligación: Resolver cada solicitud de acceso en un plazo máximo de 30 DH contados desde su presentación. El plazo se suspende una sola vez, para pedir al operador que subsane o complete la documentación, con todas las observaciones en ese único requerimiento, y se reanuda cuando el operador lo cumple
- Plazo y multa: 30 DH desde la presentación; la norma no fija una multa propia (el régimen sancionatorio está pendiente: art. 2 de la resolución). «Interpretación: validar con el asesor»: la norma no dice qué pasa si el plazo vence sin respuesta; no se toma como aprobación ni como rechazo
- Criterio de aceptación: Presentar una solicitud, aunque esté incompleta, abre un reloj de 30 DH sin contar feriados nacionales; solo lo suspende el requerimiento formal, que hace una persona con la lista completa de observaciones y su constancia, y un segundo requerimiento se rechaza; la lista automática de faltantes de REQ-ACC-004 es informativa: ni suspende ni cuenta («Interpretación: validar con el asesor»); al cumplirse, el reloj sigue con los días que quedaban y no empieza de nuevo; el sistema avisa antes del vencimiento y marca «vencido» la solicitud sin resolver, que nunca se aprueba ni se rechaza sola; una solicitud vencida todavía se puede resolver y queda registrado el atraso
- Etapa: 2
- Estado: pendiente
