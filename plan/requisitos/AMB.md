# Requisitos de Ambiente y social (AMB)

Obligaciones del pliego sobre la gestión ambiental y social de la concesión: línea de base ambiental de la transición, sistema de gestión ambiental y social (SGAS), pasivos ambientales, estudios y seguro antes de cada obra, reporte mensual, acciones correctivas y cierre de la concesión. Fuentes: contrato cláusula 19 (y 1.1.1.151, 4.1.1, 8.9.3, 10.3, 21.4, 22.1.1, 23.7, 24, 30.2.1 y anexo IV); circular 5, consulta 68; técnico 17.1.2, 19.2.4, 21.4, 23.2, 25.2.10, 25.3.14, 25.3.26 y 25.4.1.4.1.1; Disposiciones de Seguridad Operativa X.3. Las filas de la matriz por artículo están en [docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt) («Ambiente y social») y el detalle en [docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/) (03, 04, 05, 06, 08 y 14).

Abreviaturas: UP, unidad de penalización del anexo IV (100 × peaje máximo vigente); DH, días hábiles administrativos con feriados nacionales; AC, Autoridad de Contralor (CNRT); TdP, toma de posesión; SGAS, sistema de gestión ambiental y social; EIA, estudio de impacto ambiental; DIA, declaración de impacto ambiental. La multa de la cláusula 19 es la del anexo IV 5.5: 5.000 UP por infracción comprobada a las obligaciones de gestión ambiental y 1.000 UP por día de atraso en subsanarla.

### REQ-AMB-001 · Relevamiento de la línea de base con fotos

- Fuente: Contrato 19.4.1; circular 5, consulta 68
- Obligación: En la etapa de transición, hacer un relevamiento inicial (línea de base ambiental) que describa y registre con fotos el estado de la zona de la concesión antes de la TdP
- Plazo y multa: Etapa de transición (hasta la TdP); 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5)
- Criterio de aceptación: Cada punto de la línea de base tiene línea, ramal y km (y sus coordenadas en POSGAR 07), descripción y al menos una foto guardada con su huella SHA-256; la fecha, hora y posición de captura salen del archivo o del dispositivo, no de la hora de carga; un punto sin foto no entra a la línea de base, y una foto tomada después de la TdP no puede respaldar el estado previo (queda rechazada para ese uso)
- Etapa: 1
- Estado: pendiente

### REQ-AMB-002 · Pasivos ambientales preexistentes en la línea de base

- Fuente: Contrato 19.4.1 a 19.4.3; circular 5, consulta 68
- Obligación: La línea de base indica los pasivos ambientales preexistentes a la TdP, como basurales, rezago de infraestructura y derrames
- Plazo y multa: Etapa de transición; 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5). Lo que no quede registrado es responsabilidad del concesionario (consulta 68)
- Criterio de aceptación: Cada pasivo de la línea de base tiene un tipo de un catálogo cerrado (basural, rezago de infraestructura, derrame, otro con descripción obligatoria), ubicación por ramal y km de inicio y fin, extensión estimada y fotos con huella; el listado de pasivos de la línea de base por línea y ramal se exporta con sus fotos y coordenadas
- Etapa: 1
- Estado: pendiente

### REQ-AMB-003 · Presentación y aprobación de la línea de base

- Fuente: Contrato 19.4.1 a 19.4.3 y anexo IV 5.5; circular 5, consulta 68
- Obligación: Presentar la línea de base ambiental a la AC para su aprobación durante la etapa de transición
- Plazo y multa: Etapa de transición (120 días como máximo, contrato 5.1.3 y circular 2, consulta 67); 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5)
- Criterio de aceptación: Presentar la línea de base la congela como una versión con la huella de su contenido (puntos, pasivos y fotos); un cambio posterior crea una versión nueva y conserva la presentada; la presentación queda con fecha y constancia, y la versión pasa a «aprobada» u «observada» solo al registrar el acto de la AC con su fecha; un reloj vence en la fecha de TdP configurada y avisa antes si no hay versión presentada
- Etapa: 1
- Estado: pendiente

### REQ-AMB-004 · SGAS conforme a la Ley 25.675 y la IFC, presentado en la transición

- Fuente: Contrato 19.1.1, 19.1.2 y 19.6.1; contrato 1.1.1.151 (normas del Banco Mundial, marco del BID y normas de desempeño de la IFC)
- Obligación: Implementar un SGAS conforme a la Ley General del Ambiente 25.675 y a las normas de desempeño sobre sostenibilidad ambiental y social de la IFC (y concordante con las del Banco Mundial y el BID), y presentarlo a la AC en la etapa de transición
- Plazo y multa: Etapa de transición; 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5)
- Criterio de aceptación: El sistema registra cada versión del SGAS con fecha, responsable, normas de referencia y documento con huella; la presentación a la AC queda con fecha y constancia; sin versión presentada, un reloj que vence en la fecha de TdP configurada avisa antes; una versión nueva no borra las anteriores y se sabe cuál regía en cada fecha
- Etapa: 1
- Estado: pendiente

### REQ-AMB-005 · Licencias y permisos ambientales vigentes

- Fuente: Contrato 19.1.2, 19.3.2 y 4.1.1 inc. 24; contrato 11.4 y anexo IV 5.5
- Obligación: Obtener, actualizar y mantener vigentes las licencias y permisos ambientales que exija la ley para obras, gestión del tráfico y mantenimiento
- Plazo y multa: Permanente; 3.000 UP por incidente de no obtención de permisos o licencias (anexo IV 5.5, cl. 11.4)
- Criterio de aceptación: Cada licencia o permiso tiene autoridad emisora, número, alcance (obra, instalación, línea o ramal), fecha de emisión y vencimiento y documento con huella; un reloj avisa antes del vencimiento con anticipación configurable; una obra o actividad vinculada a un permiso vencido o faltante figura como «sin permiso vigente» en el tablero del módulo
- Etapa: 1
- Estado: pendiente

### REQ-AMB-006 · Clasificar cada pasivo detectado contra la línea de base

- Fuente: Contrato 19.5.1 a 19.5.3, 23.7 y 30.2.1; circular 5, consulta 68
- Obligación: El concesionario no responde por los pasivos ambientales anteriores a la TdP que estén en la línea de base; sí por los preexistentes que no informe a tiempo y por los que generen sus obras o servicios
- Plazo y multa: —; la clasificación decide quién carga con la remediación. El sistema propone la coincidencia con la línea de base por ramal y una tolerancia de km configurable, y una persona la confirma («Interpretación: validar con el asesor» qué tolerancia vale como «el mismo pasivo»)
- Criterio de aceptación: Al registrar un pasivo detectado después de la TdP, el sistema muestra los pasivos de la línea de base aprobada del mismo ramal dentro de la tolerancia; la clasificación es una de tres («incluido en la línea de base», con el pasivo vinculado; «preexistente no conocido»; «generado por obras o servicios»), exige fundamento y queda en la auditoría; sin línea de base aprobada, nada se puede clasificar como «incluido en la línea de base»
- Etapa: 1
- Estado: pendiente

### REQ-AMB-007 · Informar el pasivo preexistente no conocido en 20 días hábiles

- Fuente: Contrato 19.5.1
- Obligación: Informar a la AC todo pasivo ambiental preexistente no conocido dentro de los 20 DH de detectado, como condición para eximirse de responsabilidad
- Plazo y multa: 20 DH desde la detección; sin el aviso a tiempo se pierde la eximición
- Criterio de aceptación: Clasificar un pasivo como «preexistente no conocido» abre un reloj que vence al final del vigésimo día hábil posterior a la fecha de detección, sin contar feriados nacionales; se cumple con la comunicación a la AC con hora y constancia (huella del texto y de las fotos enviadas); un aviso después del vencimiento queda «cumplido tarde» y el pasivo, marcado «eximición en riesgo»
- Etapa: 1
- Estado: pendiente

### REQ-AMB-008 · Remediación de los pasivos a cargo del concesionario

- Fuente: Contrato 19.5.2, 19.5.3 y 19.5.4; circular 5, consulta 68
- Obligación: Los pasivos generados por las obras o servicios del concesionario, y los atribuibles a él que no estén en la línea de base, son a su exclusivo cargo y se remedian antes del acta de reversión
- Plazo y multa: Antes del acta de reversión; si no, ejecución de la garantía de la segunda fase (19.5.4)
- Criterio de aceptación: Un pasivo a cargo del concesionario tiene responsable, plan de remediación con fecha comprometida y estado; no pasa a «remediado» sin evidencia de cierre (fotos con huella y, si corresponde, informe o análisis); una fecha comprometida vencida sin remediar genera una alerta; el listado de pasivos abiertos a cargo del concesionario se emite por línea con fecha de corte
- Etapa: 1
- Estado: pendiente

### REQ-AMB-009 · Seguimiento y monitoreo ambiental y social

- Fuente: Contrato 19.3.1 y 19.3.2; técnico 17.1.2 (inspecciones de seguridad, higiene y ambiente en los libros), 19.2.4 (obradores) y 25.4.1.4.1.1 (Sección 4B de ADIF)
- Obligación: Gestionar los aspectos ambientales y sociales de las obras, la gestión del tráfico y el mantenimiento con prevención, mitigación, control de accidentes y seguimiento y monitoreo ambiental y social y de higiene, seguridad y salud, también en los obradores
- Plazo y multa: Permanente; 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5)
- Criterio de aceptación: Cada inspección o monitoreo registra fecha, responsable, ubicación (ramal y km, obra u obrador), ámbito (obra, tráfico o mantenimiento), aspecto de un catálogo versionado (residuos, derrames, emisiones, ruido, agua, suelo, fauna y flora, comunidad, higiene y seguridad), resultado y evidencias con huella; un resultado «no conforme» abre un desvío (REQ-AMB-013); la inspección de una obra queda disponible para su libro de obra (módulo OBR) como evento
- Etapa: 1
- Estado: pendiente

### REQ-AMB-010 · Incidentes ambientales a partir de los sucesos

- Fuente: Técnico 2.1.1.1 (tipo v, incendios y derrames); SO-001 III.1.3 (el accidente grave puede incluir daño ambiental grave); Disposiciones de Seguridad Operativa X.3.5 (aviso inmediato de derrames a Seguridad del Trabajo); contrato 8.9.3 inc. 7 (incidentes ambientales en el informe mensual de obra)
- Obligación: Registrar y gestionar los incidentes con impacto ambiental (incendios, derrames, daño ambiental grave) y avisar de inmediato los derrames a Seguridad del Trabajo
- Plazo y multa: Aviso inmediato; 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5). Que el incidente ambiental nazca del evento del suceso es un diseño propio, no del pliego («Interpretación: validar con el asesor»)
- Criterio de aceptación: Un suceso de tipo incendio o derrame, o marcado con daño ambiental (evento del módulo SUC), abre un incidente ambiental vinculado, con evaluación del impacto, medidas de contención y cierre con evidencia; un derrame registrado deja el aviso a Seguridad del Trabajo con hora y constancia; el incidente no se cierra sin la evidencia de las medidas o el fundamento de que no hacían falta
- Etapa: 1
- Estado: pendiente

### REQ-AMB-011 · Residuos y materiales peligrosos con disposición final

- Fuente: Técnico 21.4.1 y 21.4.2 (descarte de materiales y residuos peligrosos), 25.2.10.17 (residuos de soldadura según el plan de gestión ambiental), 25.3.14 (desbosque y limpieza: disposición final según el SGAS, incluidos residuos peligrosos) y 25.3.26.1 (demoliciones); Disposiciones de Seguridad Operativa X.3.3 (orden y limpieza)
- Obligación: Disponer los residuos de obras y mantenimiento (chatarra, postes, durmientes, residuos de soldadura, derivados del petróleo, demoliciones) según el SGAS y la normativa ambiental, incluidos los peligrosos
- Plazo y multa: En cada retiro; 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5). El pliego no cita la ley de residuos peligrosos: el comprobante que cierra un retiro peligroso es lectura propia («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada retiro registra tipo de residuo (catálogo con marca de peligroso), cantidad y unidad, origen (obra, ramal y km), transportista y destino de disposición final; un retiro de residuo peligroso no se cierra sin el certificado de disposición final adjunto con huella; el sistema totaliza por tipo, origen y período
- Etapa: 1
- Estado: pendiente

### REQ-AMB-012 · Gestión social: comunidades, convenios, permisos de paso y reclamos

- Fuente: Contrato 19.1.1 (impactos sociales), 19.3.1 (seguimiento social) y 19.6.8 (convenios, permisos de paso, actas de reuniones, minutas); contrato 1.1.1.151 (normas de desempeño de la IFC)
- Obligación: Gestionar los impactos sociales de la concesión y documentar la relación con las comunidades y terceros: reuniones, convenios y permisos de paso
- Plazo y multa: Permanente; 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5). El registro de reclamos de la comunidad con respuesta sale de las normas de desempeño de la IFC, que el contrato adopta sin detallar («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada reunión, convenio o permiso de paso queda con fecha, ubicación (ramal y km), partes y documento (acta, minuta o convenio) con huella; un convenio o permiso de paso con vencimiento abre un reloj que avisa antes; cada reclamo de la comunidad tiene fecha de recepción, ubicación, estado y respuesta fechada, y un reclamo sin respuesta pasado el plazo configurado genera una alerta
- Etapa: 1
- Estado: pendiente

### REQ-AMB-013 · Desvíos y acciones correctivas con verificación de eficacia

- Fuente: Contrato 19.6.3 y 19.6.4
- Obligación: Detectar y corregir los desvíos del SGAS con acciones correctivas que tengan análisis de causa, responsable, plazo de implementación y verificación de eficacia
- Plazo y multa: El que fije cada acción; la matriz no le asigna multa propia y se toma la general de la cláusula 19: 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5) («Interpretación: validar con el asesor»)
- Criterio de aceptación: Una acción correctiva no se crea sin desvío de origen, análisis de causa, responsable y fecha de implementación; no pasa a «implementada» sin evidencia adjunta ni a «cerrada» sin una verificación de eficacia con fecha, autor y resultado; una verificación «no eficaz» la reabre; una acción vencida sin implementar genera una alerta
- Etapa: 1
- Estado: pendiente

### REQ-AMB-014 · Obligaciones ambientales de contratistas, proveedores y explotadores

- Fuente: Contrato 19.6.6, 21.4.1 a 21.4.5 y 10.3.1 a 10.3.4; técnico 25.4.1.4.1.1 (Sección 4B de ADIF)
- Obligación: Asegurar que contratistas, subcontratistas, proveedores y terceros explotadores de inmuebles cumplan las obligaciones ambientales y sociales y tengan sus permisos y seguros; el concesionario los supervisa en forma permanente y responde por sus incumplimientos, incluido el daño ambiental de terceros
- Plazo y multa: Permanente; 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5)
- Criterio de aceptación: Cada contratista, subcontratista, proveedor o explotador con actividad en la red tiene un legajo ambiental con sus permisos, seguros y plan de gestión ambiental, cada uno con vencimiento; con algún documento vencido o faltante figura «no habilitado ambientalmente» y asignarlo a una obra, actividad o inmueble genera una alerta; las inspecciones de REQ-AMB-009 se pueden filtrar por contratista
- Etapa: 1
- Estado: pendiente

### REQ-AMB-015 · Reporte mensual de calidad, seguridad e higiene y medio ambiente

- Fuente: Contrato 19.6.2
- Obligación: Presentar a la AC un reporte mensual de calidad, seguridad e higiene y medio ambiente que permita verificar la ejecución del SGAS
- Plazo y multa: Mensual; 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5). El contrato no fija el día de presentación: se toma el de los informes mensuales de la cláusula 24 (5 DH tras el mes), configurable («Interpretación: validar con el asesor»)
- Criterio de aceptación: El reporte del mes incluye las inspecciones y monitoreos, incidentes ambientales, residuos, desvíos y acciones correctivas, licencias por vencer o vencidas, pasivos y remediaciones y reclamos sociales con fecha dentro del mes; se emite desde una plantilla versionada con fecha de corte y regenerarlo con la misma versión y corte da el mismo archivo; un reloj avisa antes del día de presentación y se cumple con el envío con constancia
- Etapa: 3
- Estado: pendiente

### REQ-AMB-016 · Datos ambientales para los informes mensuales de la cláusula 24 y de obra

- Fuente: Contrato 24.1.2.1 inc. 5 (medidas ambientales y sociales y estudios ambientales exigidos, hasta la habilitación de cada obra) y 8.9.3 inc. 7 (estado del SGAS e incidentes ambientales o de seguridad en el informe mensual de obra)
- Obligación: Incluir en el informe mensual a la AC y en el informe mensual de avance de obra las medidas ambientales y sociales del mes, los estudios e informes ambientales exigidos, el estado del SGAS y los incidentes ambientales
- Plazo y multa: Mensual, 5 DH tras el mes; 100 UP por día de demora (anexo IV 5.5, informes de la cláusula 24); incompleto cuenta como no presentado. El informe lo arma el módulo regulatorio (REG) y el de obra el módulo OBR: este módulo entrega la sección ambiental
- Criterio de aceptación: Dado un mes y una obra no habilitada, el módulo devuelve sus medidas ambientales y sociales del mes, los estudios exigidos con su estado (EIA, DIA, monitoreos) y los incidentes ambientales vinculados; si falta un estudio exigido, la sección sale marcada «incompleta» con el faltante, para que el informe no se envíe así
- Etapa: 3
- Estado: pendiente

### REQ-AMB-017 · Información adicional que pida la AC

- Fuente: Contrato 19.6.8 y 24.1.5
- Obligación: Entregar la información adicional que pida la AC sobre la gestión ambiental y social: mapas, fotos, convenios, permisos de paso, actas de reuniones, minutas y otros
- Plazo y multa: El plazo que fije la AC; 1.000 UP por día si la información no se presenta (anexo IV 5.5)
- Criterio de aceptación: Cada pedido se registra con fecha, requirente y plazo, y abre un reloj; la respuesta se arma con documentos del repositorio del módulo (mapas, fotos, convenios, permisos, actas, minutas), cada uno con su huella, y sale con hora y constancia; un documento agregado a la respuesta queda vinculado al pedido y no se puede reemplazar después del envío
- Etapa: 1
- Estado: pendiente

### REQ-AMB-018 · EIA, DIA y seguro ambiental antes de cada obra

- Fuente: Contrato 19.2.1 y 19.2.2
- Obligación: Antes de iniciar cada obra, contar con el estudio de impacto ambiental, la declaración de impacto ambiental de la autoridad competente y el seguro ambiental de la Ley 25.675, y acreditarlos ante la AC con copia certificada
- Plazo y multa: Antes del inicio de cada obra; 5.000 UP por infracción y 1.000 UP por día sin subsanar (anexo IV 5.5)
- Criterio de aceptación: Una obra figura «habilitada ambientalmente» solo con la EIA, la DIA (autoridad, número y fecha), la póliza de seguro ambiental vigente y la constancia de acreditación de las copias certificadas ante la AC, cada documento con huella; el módulo de obras (OBR) consulta ese estado y un acta de inicio de una obra no habilitada genera una alerta de infracción
- Etapa: 4
- Estado: pendiente

### REQ-AMB-019 · Monto del seguro ambiental fijado por la autoridad

- Fuente: Contrato 22.1.1 inc. 4 (seguro ambiental del art. 22 de la Ley 25.675, todo el plazo, monto según la autoridad ambiental, revisable anualmente)
- Obligación: Mantener durante toda la concesión el seguro ambiental por el monto que fije la autoridad ambiental, que se revisa cada año
- Plazo y multa: Toda la concesión, revisión anual; 20.000 UP por día de atraso en renovar la póliza (anexo IV 5.5, cl. 22). La póliza y su renovación las lleva el módulo de finanzas (FIN); este módulo lleva el monto exigido
- Criterio de aceptación: El módulo registra cada monto exigido por la autoridad ambiental con su acto, fecha y vigencia; un reloj vence a los 12 meses del último monto y avisa antes de la revisión; si la suma asegurada de la póliza ambiental vigente (dato de FIN) es menor que el monto exigido vigente, se genera una alerta
- Etapa: 3
- Estado: pendiente

### REQ-AMB-020 · Informe de seguridad, higiene y ambiente al terminar cada obra

- Fuente: Técnico 23.2.2 y 23.2.3
- Obligación: La documentación final de cada obra que se entrega a la Inspección de Obra incluye el informe de seguridad, higiene y ambiente
- Plazo y multa: Al terminar la obra; —
- Criterio de aceptación: El informe de una obra se genera con sus inspecciones, incidentes, residuos, desvíos y acciones correctivas, y con el estado de sus permisos; no se emite con una acción correctiva de la obra sin cerrar ni un residuo peligroso sin certificado, salvo con fundamento que queda en la auditoría; el informe emitido queda con huella y se publica como evento para el expediente final de la obra (módulo OBR)
- Etapa: 4
- Estado: pendiente

### REQ-AMB-021 · Conservar los antecedentes ambientales durante la concesión y 10 años más

- Fuente: Contrato 24.3.3
- Obligación: Conservar durante toda la concesión y no menos de 10 años desde su terminación los antecedentes ambientales
- Plazo y multa: Plazo de vigencia (50 años) más 10 años; —
- Criterio de aceptación: Línea de base con sus fotos, versiones del SGAS, licencias, EIA y DIA, inspecciones, incidentes, pasivos, reportes y auditorías no se pueden borrar: la base rechaza el DELETE; cada registro lleva su fecha de conservación (fin de la concesión más 10 años) y la exportación completa en formato abierto los incluye con sus huellas verificables
- Etapa: 1
- Estado: pendiente

### REQ-AMB-022 · Auditoría ambiental de cierre 12 meses antes de la reversión

- Fuente: Contrato 19.5.4
- Obligación: Hacer una auditoría ambiental de cierre 12 meses antes de la reversión que compare los pasivos existentes con la línea de base, y remediar los que correspondan antes del acta de reversión
- Plazo y multa: 12 meses antes de la reversión; sin remediación, ejecución de la garantía de la segunda fase
- Criterio de aceptación: Un reloj vence 12 meses antes de la fecha de fin de la concesión configurada y avisa antes; la auditoría lista los pasivos vigentes y, para cada uno, si está en la línea de base aprobada o es a cargo del concesionario, con el estado de su remediación; un pasivo a cargo del concesionario sin remediación cerrada figura como riesgo de ejecución de la garantía
- Etapa: 5
- Estado: pendiente

### REQ-AMB-023 · Informe final socioambiental comparado con la línea de base

- Fuente: Contrato 19.6.7 y 24.1.6.1 inc. 4
- Obligación: Con el informe final, presentar el detalle de las principales acciones y eventos de gestión socioambiental de todo el plazo de vigencia y un comparativo con la línea de base ambiental
- Plazo y multa: Con el informe final: 30 DH antes del fin del plazo de vigencia, o dentro de los 60 DH si termina por otra causa (24.1.6.1). El inc. 4 de 24.1.6.1 remite a la cl. 19.6.5, que trata de costos de remediación; se toma como remisión a 19.6.7 («Interpretación: validar con el asesor»)
- Criterio de aceptación: El informe se genera con toda la historia del módulo con fecha de corte: acciones y eventos socioambientales por año y, por cada punto y pasivo de la línea de base, su estado al cierre (sin cambios, remediado, agravado), más los pasivos nuevos y su remediación; regenerarlo con la misma versión y corte da el mismo archivo
- Etapa: 5
- Estado: pendiente
