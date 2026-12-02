# Requisitos de Bienes e inmuebles (BIE)

Obligaciones del pliego sobre los bienes concesionados: el inventario inicial de la transición y su actualización durante los 50 años, la ocupación de los inmuebles, la vigilancia, las explotaciones complementarias de los inmuebles aledaños, los alquileres y contratos que se ceden, y el inventario final de la reversión. Fuentes: contrato (anexo 3 del PBCG) cláusulas 1.1.1, 4.1.1, 5, 6, 9.3, 9.5, 9.6.7, 10, 24.1.4, 24.1.6 y 29, y anexo IV; PBCG 3.2.2 y 3.2.3; técnico 12, 18, 20 y 21; PBCP de cada línea, art. 3 y anexos 1 a 4; circulares 2 y 5. Las filas de la matriz por artículo están en [docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt) y el detalle en [docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/) (01, 03, 04, 05, 10, 12 a 14, 17 y 18; en ellos el módulo se llama M8).

Abreviaturas: UP, unidad de penalización del anexo IV (100 × peaje máximo vigente); DH, días hábiles administrativos con feriados nacionales; «días» sin más son corridos (contrato 1.2.1.15); AC, Autoridad de Contralor (CNRT); CON, Concedente; BCyL, Belgrano Cargas y Logística; TdP, toma de posesión; AABE, Agencia de Administración de Bienes del Estado.

Frontera con otros módulos: la red (ramales, tramos, progresivas, estaciones, pasos a nivel y obras de arte) es de RED, y BIE ubica cada bien por ramal y km con ella; el estado de la vía y la clase de vía son de MAN; el seguro sobre los bienes (contrato 22.1.1 inc. 1), el pago de la participación del Concedente (10.7.4.2) y las tasas por inmueble (16) son de FIN; la línea de base ambiental es de AMB; el armado y envío del informe anual y del informe final de la cláusula 24 es de REG, que toma de BIE el inventario y el registro de explotaciones; la publicación de los inmuebles y patios disponibles (técnico 5.5.1) es de WEB.

### REQ-BIE-001 · Maestro de bienes con las clases del contrato

- Fuente: Contrato 1.1.1.20, 1.1.1.21, 1.1.1.73 y 1.1.1.78; PBCG 2.1.1.15, 2.1.1.69, 2.1.1.74 y 3.2.2.1
- Obligación: Llevar el inventario de los bienes concesionados, que son de cinco clases: bienes transferidos; instrumental de medición y control (técnico 18); materiales e insumos para obras (técnico 21); bienes incorporados en adición o reemplazo; bienes resultantes de las obras. El inventario es el listado de los bienes transferidos más el informe de la cláusula 6.1, y se actualiza durante todo el plazo de vigencia
- Plazo y multa: Todo el plazo de vigencia (50 años desde la TdP); —
- Criterio de aceptación: El alta de un bien rechaza uno sin clase (una de las cinco), línea, tipo y ubicación (ramal y km, o coordenadas para los inmuebles; vehículos y máquinas por línea); cada cambio de un bien crea una versión nueva y conserva la anterior con autor y fecha, y el inventario puede reconstruirse tal como estaba en cualquier fecha pasada
- Etapa: 1
- Estado: hecho

### REQ-BIE-002 · Carga inicial desde los anexos 1 a 3 del PBCP

- Fuente: PBCP de cada línea, art. 3.1 y anexos 1, 2 y 3; PBCG 3.2.2.1 inc. 1; contrato 6.1.6; circular 2, consulta 34; circular 5, consulta 111
- Obligación: Cargar los bienes transferidos que listan los anexos de cada PBCP: red y estado preliminar de las vías (anexo 1), inmuebles aledaños con su estado «preliminar y tentativo» (anexo 2: unos 238 en Belgrano, 380 en San Martín y 186 en Urquiza) y vehículos y máquinas viales (anexo 3: 105 y 31 en Belgrano, 122 y 27 en San Martín, 24 y 14 en Urquiza). En San Martín la flota vial del anexo 3 integra los bienes transferidos aunque el art. 3.1 no la nombre (consulta 34)
- Plazo y multa: Al inicio de la transición; —
- Criterio de aceptación: La importación de un anexo deja cada fila como bien con su origen (línea, anexo, página y fila), marca los duplicados (por ejemplo, la misma patente o el mismo nombre y coordenadas) y las filas que no se pueden ubicar sin descartarlas, y convierte las coordenadas de grados, minutos y segundos a decimales; los equipos que no figuran en los anexos (consulta 111: guinche, zorras, vagones vivienda) no se dan de alta como transferidos
- Etapa: 1
- Estado: hecho

### REQ-BIE-003 · Informe conjunto de existencia y estado de los bienes

- Fuente: Contrato 5.2.1 inc. 1, 6.1.1, 6.1.4 a 6.1.6 y 5.3.1 inc. 1; PBCG 3.2.2.2
- Obligación: Durante la transición, el concesionario, la CNRT y BCyL hacen juntos el informe sobre la existencia y el estado de los bienes transferidos, incluidos los contratos y gravámenes que pesan sobre ellos; ese informe complementa los anexos 1 a 3 del PBCP y juntos forman el inventario inicial
- Plazo y multa: Dentro de la transición (hasta 120 días desde la firma del contrato); es condición de la TdP, y su incumplimiento puede dar 1.000 UP por día de atraso (anexo IV 5.5, condiciones de la TdP de la cl. 5.2.1) («Interpretación: validar con el asesor»: la matriz no le asigna multa propia)
- Criterio de aceptación: Cada bien transferido tiene en el informe su existencia (verificada, faltante o no relevada), su estado físico y jurídico, los contratos y gravámenes asociados y la fecha y el responsable del relevamiento; el informe no se puede cerrar con bienes «no relevados»; un reloj vence a los 120 días de la firma del contrato y avisa 30 días antes
- Etapa: 1
- Estado: en-curso

### REQ-BIE-004 · Relevamiento de la ocupación de los inmuebles

- Fuente: Contrato 6.1.2; PBCP anexo 2 de cada línea (68 inmuebles con usurpaciones en Belgrano, 46 en San Martín, unos 35 en Urquiza)
- Obligación: El informe inicial incluye el estado de ocupación de los inmuebles: (i) la identificación de la zona; (ii) el carácter de la ocupación; (iii) la identidad de los ocupantes, si se conoce
- Plazo y multa: Durante la transición; —
- Criterio de aceptación: Cada inmueble queda como libre u ocupado; una ocupación no se guarda sin zona (polígono o tramo de ramal y km) y carácter (usurpación, intrusión, ocupación con título, uso por el operador de pasajeros, instalación municipal u otra); la identidad del ocupante es opcional y solo la ven los roles autorizados (dato personal, Ley 25.326), y cada consulta queda en la auditoría
- Etapa: 1
- Estado: hecho

### REQ-BIE-005 · Observaciones y discrepancias, una sola oportunidad

- Fuente: Contrato 6.1.3, 6.1.5 y 6.3.5; circular 5, consulta 63; PBCG 4.2.1.8 y 4.2.1.9; contrato 5.2.7
- Obligación: El concesionario puede observar el estado de los bienes y pedir la desafectación de los que no sirvan solo durante la confección del informe inicial; las discrepancias no impiden firmar, pero se asientan expresamente en el informe y en el inventario. BCyL entrega la información sin garantía de exactitud y lo visto en la visita no se garantiza hasta la TdP
- Plazo y multa: Hasta el cierre del informe inicial; pasada esa oportunidad no se puede pedir la desafectación por disconformidad con el estado (6.3.5)
- Criterio de aceptación: Una observación se guarda por bien con texto, fotos (con huella SHA-256, autor y hora de captura) y dato del anexo que contradice; un bien con observación queda «en discrepancia» y sale así en el inventario firmado; después de cerrar el informe inicial, el sistema rechaza una observación nueva de estado sobre un bien transferido
- Etapa: 1
- Estado: hecho

### REQ-BIE-006 · Inventario firmado en el Acta de TdP

- Fuente: Contrato 5.4.2 y 1.1.1.158; PBCG 2.1.1.1 y 2.1.1.16
- Obligación: El Acta de TdP, que firman el concesionario, el Concedente y BCyL, va acompañada del inventario de la cláusula 6.1 firmado por representantes de las partes
- Plazo y multa: En la TdP; —
- Criterio de aceptación: El inventario inicial se congela en una versión fechada con la huella de su contenido; el acta se firma fuera del sistema por las tres partes con esa huella impresa, y el sistema guarda el PDF del acta firmada con su huella, la constancia de quién firmó según el acta (nunca una firma fabricada por el servidor) y la comunicación fehaciente de la huella a la CNRT y a las partes, encadenada en la auditoría (ADR 0017, A + D; T1-167). Después de congelado no se puede modificar (los cambios posteriores crean versiones nuevas del inventario vivo) y la verificación recalcula la huella y la compara con el registro encadenado, y detecta una alteración
- Etapa: 1
- Estado: hecho

### REQ-BIE-007 · Línea de base de los dos primeros años

- Fuente: Contrato 9.6.7; técnico 26.2.6; anexo IV 5 (regla general); circular 5, consultas 121 a 125
- Obligación: Durante los primeros 2 años desde la TdP solo se sanciona lo que modifique las condiciones relevadas en los inventarios de inicio; el concesionario conserva las condiciones iniciales de los bienes
- Plazo y multa: 2 años desde la TdP; las sanciones del anexo IV solo por deterioro respecto del inventario inicial
- Criterio de aceptación: Dado un bien y una fecha, el sistema devuelve su estado en el inventario inicial congelado y el estado actual, y marca como «deterioro respecto del inicio» solo un estado peor; un reclamo de la AC dentro de los 2 años sobre un bien sin deterioro respecto del inicio queda señalado como no sancionable con la cita del 9.6.7
- Etapa: 1
- Estado: hecho

### REQ-BIE-008 · Alcance territorial limitado al anexo I

- Fuente: Circular 5, consulta 62; PBCG 3.2.2.1 inc. 1 ap. a; contrato 6.2.1
- Obligación: Los tramos que no están en el mapa y listado de ramales del anexo I de cada PBCP no forman parte de la concesión, salvo que el Concedente afecte otros bienes a pedido del concesionario
- Plazo y multa: Permanente; —
- Criterio de aceptación: El alta de un bien ubicado en un ramal o tramo fuera del anexo I de su línea (según RED) se rechaza, salvo que tenga un acto de afectación del Concedente registrado; la capa geográfica de bienes muestra cada tramo con su estado (en operación, sin operación, fuera de la concesión o en traspaso)
- Etapa: 1
- Estado: hecho

### REQ-BIE-009 · Inventario actualizado y vivo

- Fuente: Contrato 4.1.1 inc. 15 y 1.1.1.78
- Obligación: Mantener el inventario actualizado durante todo el plazo de vigencia
- Plazo y multa: Permanente; la falta del inventario general en el informe anual se multa con 100 UP por día de demora (anexo IV 5.5, ver REQ-BIE-021)
- Criterio de aceptación: Cada alta, baja, reemplazo, cambio de estado, de ubicación o de afectación queda como movimiento con fecha, motivo, documento de respaldo y autor; una baja exige motivo (desafectación aprobada, reemplazo, destrucción o restitución) y nunca borra el bien; un bien de reemplazo queda vinculado al reemplazado
- Etapa: 2
- Estado: pendiente

### REQ-BIE-010 · Alta de bienes afectados por obras

- Fuente: Contrato 6.2.1, 7.4.4.3 y 1.1.1.20 inc. iv y v; PBCG 3.2.2.3
- Obligación: Las obras privadas y adicionales, y los bienes que resulten de las obras, quedan afectados a la concesión; todos los bienes son del Estado y le revierten con sus mejoras
- Plazo y multa: Al habilitar cada obra; —
- Criterio de aceptación: Un bien de clase «resultante de obra» o «incorporado» no se da de alta sin la obra o el acto que lo origina (evento de OBR o documento); su titular dominial queda como el Estado y su origen como la obra; la obra adicional guarda el presupuesto aprobado como valor de referencia para el recupero
- Etapa: 4
- Estado: pendiente

### REQ-BIE-011 · Pedido de desafectación con plazo del Concedente

- Fuente: Contrato 6.3.1 a 6.3.4 y 6.3.6; circular 5, consulta 63
- Obligación: El concesionario puede pedir al Concedente la desafectación de bienes que ya no sirven, incluidos tramos no operativos sin interés, por comunicación con los bienes y las razones, siempre que no haya un pedido de obra adicional en curso sobre ellos; el Concedente responde en 30 días, con intervención previa de la ADIF (muebles) o de la AABE (inmuebles)
- Plazo y multa: 30 días corridos para la respuesta del Concedente; —
- Criterio de aceptación: El pedido se rechaza si alguno de sus bienes tiene un pedido de obra adicional en curso; enviado, abre un reloj de 30 días corridos para la contraparte que avisa al vencer; el bien queda «desafectación pedida» y solo pasa a «desafectado» (baja con motivo) con la respuesta aprobatoria registrada
- Etapa: 2
- Estado: pendiente

### REQ-BIE-012 · Gravámenes y actos que requieren consentimiento

- Fuente: Contrato 4.1.1 inc. 13, 6.1.1 y 29.2.2; PBCG 3.2.2.4; anexo IV 5.5
- Obligación: No gravar ni disponer de los bienes sin consentimiento previo y por escrito del Concedente, salvo las excepciones (bienes propios, no esenciales, garantías a favor de los acreedores); los bienes se restituyen libres de cargas, gravámenes, embargos y medidas cautelares
- Plazo y multa: Permanente; omitir la autorización, 10.000 UP (anexo IV 5.5)
- Criterio de aceptación: Cada gravamen o medida judicial se registra por bien con tipo, origen, fecha y estado; registrar un gravamen o una disposición sobre un bien transferido sin el consentimiento del Concedente adjunto (o una excepción marcada) se rechaza; el listado de bienes con gravámenes vigentes sale por línea y por fecha
- Etapa: 2
- Estado: pendiente

### REQ-BIE-013 · Vigilancia y custodia de todos los bienes

- Fuente: Contrato 9.3.1 y 9.3.2; PBCG 3.2.2.5; técnico 20.1 a 20.4 y 21.1.1
- Obligación: Hacerse cargo, a su costo, de la vigilancia, custodia, seguridad y protección patrimonial de todos los bienes concesionados (vigiladores y serenos, sistemas de control, iluminación, cercos y señalización), también de los materiales acopiados; el Concedente puede poner vigilancia adicional sin reducir esa responsabilidad
- Plazo y multa: Desde la TdP, permanente; vigilancia, seguridad e higiene de obra: 10.000 UP por infracción comprobada (anexo IV)
- Criterio de aceptación: Cada inmueble, obrador o depósito tiene asignada una modalidad de custodia (vigilancia propia, contratada, cerco o sin custodia con fundamento); el listado de bienes sin custodia asignada sale por línea; cada ronda o novedad de vigilancia se registra con bien, hora, autor y fotos, y una novedad de robo o daño publica el evento que usa SUC
- Etapa: 2
- Estado: pendiente

### REQ-BIE-014 · Daños a los bienes y reposición

- Fuente: Contrato 9.3.3 a 9.3.5; anexo IV 5.4 («Bienes concesionados: producción de daños»)
- Obligación: Desde la TdP hasta el Acta de Reversión el concesionario asume el riesgo de pérdida o destrucción de los bienes, incluso por terceros (accidentes de tránsito, vandalismo, protesta social), y los reconstruye o reemplaza; producir daños es un incumplimiento sancionable
- Plazo y multa: Hasta 50.000 UP por daños por los que responde el concesionario (anexo IV)
- Criterio de aceptación: Un daño se registra por bien con fecha, causa (propia, de tercero, fuerza mayor), suceso de SUC vinculado si lo hay y estado de reposición; un daño no se cierra sin la reposición registrada (bien reparado o bien de reemplazo dado de alta); el listado de daños abiertos sale con su antigüedad
- Etapa: 2
- Estado: pendiente

### REQ-BIE-015 · Comunicación fehaciente de la ocupación ilegítima

- Fuente: Contrato 9.5.1 y 9.5.2; anexo IV 5.5
- Obligación: Prevenir la ocupación ilegítima de los bienes y, al identificarla, comunicarla en forma fehaciente al Concedente y a la AC y hacer las gestiones administrativas, judiciales o extrajudiciales para liberarlos
- Plazo y multa: Al identificarla; 1.000 UP por infracción y 200 UP por día de atraso (anexo IV 5.5). El pliego no fija el plazo de la comunicación: se toma 1 DH desde la identificación y cada día corrido posterior cuenta como atraso («Interpretación: validar con el asesor»)
- Criterio de aceptación: Una ocupación nueva registra la hora de identificación y abre un reloj que vence al final del día hábil siguiente; se cumple al registrar la comunicación al Concedente y a la AC con hora, medio fehaciente (carta documento, nota con cargo o correo según 34.3) y constancia; vencido, el sistema cuenta los días de atraso y la exposición en UP; cada gestión de liberación queda con fecha, tipo, expediente y resultado
- Etapa: 2
- Estado: pendiente

### REQ-BIE-016 · Aviso inmediato si la ocupación afecta la seguridad

- Fuente: Contrato 9.5.3
- Obligación: Si la ocupación afecta la seguridad, interrumpe el servicio o la integridad de la infraestructura, tomar medidas inmediatas e informar de inmediato a la AC
- Plazo y multa: Inmediato; sin multa propia (cae en «otros incumplimientos no tipificados», 1.000 a 50.000 UP, anexo IV 5.5). «Inmediato» se toma como 2 h desde la identificación («Interpretación: validar con el asesor»)
- Criterio de aceptación: Marcar una ocupación como «afecta la seguridad, el servicio o la infraestructura» abre un reloj de 2 h que avisa a la hora y se cumple con el aviso a la AC registrado con hora y constancia; la marca publica un evento para SUC y BOL con ramal y km
- Etapa: 2
- Estado: pendiente

### REQ-BIE-017 · Ocupaciones preexistentes a cargo del Concedente

- Fuente: Contrato 9.5.4 y 28.4.1.1; circular 5, consulta 63
- Obligación: Las obligaciones de 9.5 no rigen para las ocupaciones anteriores a la fecha de suscripción que estén incluidas en el inventario: su liberación está a cargo del Concedente, con la colaboración del concesionario
- Plazo y multa: —
- Criterio de aceptación: Una ocupación que figura en el inventario inicial congelado queda «preexistente, a cargo del Concedente» y no abre el reloj de REQ-BIE-015; una ocupación no inventariada abre el reloj aunque se alegue que es anterior; registrar una ocupación como preexistente después de congelar el inventario se rechaza
- Etapa: 2
- Estado: pendiente

### REQ-BIE-018 · Contratos y convenios cedidos sobre los bienes

- Fuente: PBCG 3.2.2.4; PBCP art. 3.2 y anexo 4 de cada línea; circular 2, consulta 35; circular 5, consulta 98
- Obligación: La tenencia de los bienes se entrega con los contratos y convenios de BCyL con terceros del anexo 4 del PBCP, que el concesionario continúa con todas sus obligaciones y acreencias
- Plazo y multa: Desde la TdP, durante su vigencia; —
- Criterio de aceptación: Cada contrato del anexo 4 se registra con partes, objeto, bienes o inmuebles afectados, fecha de vencimiento, estado (vigente, vencido, en firma, en negociación, en intervención legal) y documento; el sistema alerta 90 y 30 días antes de cada vencimiento y lista los vencidos; un contrato no se puede vincular a un inmueble que no está en el inventario sin quedar marcado para conciliar
- Etapa: 2
- Estado: pendiente

### REQ-BIE-019 · Alquileres de predios cedidos con canon y vencimiento

- Fuente: PBCP San Martín, anexo 4 (119 contratos, p. 129 y 130); PBCP Urquiza, anexo 4 (17 contratos, p. 100); PBCP Belgrano, anexo 4 («Alquiler de predios colaterales»); PBCG 3.2.3 y 3.2.7.2; contrato 10.7.1
- Obligación: Continuar los alquileres de predios colaterales que se ceden, con su canon, moneda, modalidad de pago y vencimiento, y cobrar el canon; el precio con terceros es libre
- Plazo y multa: Mensual (modalidad de casi todos los contratos); —
- Criterio de aceptación: Cada alquiler tiene estación o inmueble, inquilino, canon con moneda (pesos o dólares) y fecha de valor, modalidad de pago y vencimiento; la importación del anexo 4 marca los alquileres cuya estación no figura en el inventario de la línea (en Urquiza, 10 de 17) para conciliar; cada mes el sistema genera el canon a cobrar de cada alquiler vigente y lista los impagos
- Etapa: 2
- Estado: pendiente

### REQ-BIE-020 · Titularidad de los servicios de los inmuebles

- Fuente: PBCP Belgrano, anexo 4 (facturas de EDESA y Aguas del Norte, p. 158 a 221)
- Obligación: Pasar a nombre del concesionario los servicios de luz y agua de los inmuebles, que hoy están a nombre de BCyL sobre inmuebles cuyo titular dominial es la AABE, la ex Administración General de Ferrocarriles del Estado o el Ferrocarril Central Norte
- Plazo y multa: En la TdP; —
- Criterio de aceptación: Cada suministro se registra por inmueble con prestador, número de suministro (NIS o usuario), titular del servicio, titular dominial y parte que lo usa; el listado de suministros que siguen a nombre de BCyL después de la TdP sale por línea; un inmueble guarda por separado titular dominial, titular del servicio y usuario
- Etapa: 2
- Estado: pendiente

### REQ-BIE-021 · Inventario general en el informe anual

- Fuente: Contrato 24.1.4.1 inc. 4 y 6; anexo IV 5.5
- Obligación: El informe anual a la AC lleva el inventario general actualizado y el estado de los bienes concesionados
- Plazo y multa: Dentro de 120 días corridos del cierre de cada ejercicio; 100 UP por día de demora y 1.000 UP por día si la información no se presenta (anexo IV 5.5)
- Criterio de aceptación: Dada la fecha de cierre del ejercicio, el sistema genera el inventario general a esa fecha con altas, bajas y cambios de estado del ejercicio y su huella; el reloj vence 120 días corridos después del cierre y avisa 15 días antes; la entrega a REG queda con hora y huella, y regenerar el inventario a la misma fecha da el mismo contenido
- Etapa: 4
- Estado: pendiente

### REQ-BIE-022 · Estado de los bienes para los informes de la AC

- Fuente: Contrato 9.6.4 inc. 1, 24.1.4.1 inc. 4 y 9.6.1
- Obligación: Informar el estado de las vías y de los demás bienes concesionados en el informe semestral de mantenimiento (firmado por el Responsable Técnico del Área de Vía) y en el informe anual; la AC puede verificar la vigilancia y la conservación en cualquier momento
- Plazo y multa: Semestral y anual; 100 UP por día de demora (anexo IV 5.5)
- Criterio de aceptación: Cada bien que no es vía tiene un estado (bueno, regular, malo, fuera de servicio) con fecha del último relevamiento; el sistema lista los bienes sin relevamiento en el semestre y entrega a MAN y REG el estado de los bienes a una fecha, con su variación respecto del inventario inicial
- Etapa: 4
- Estado: pendiente

### REQ-BIE-023 · Aviso previo de explotación complementaria

- Fuente: Contrato 10.6.1; PBCG 3.2.1.2 inc. 4
- Obligación: Avisar a la AC, con al menos 30 DH de antelación, cada explotación complementaria de un inmueble aledaño, con: 1) descripción de la actividad o proyecto y los medios; 2) ubicación del inmueble; 3) persona a cargo; 4) memoria descriptiva si hay obras privadas
- Plazo y multa: Al menos 30 DH antes del inicio; —
- Criterio de aceptación: Una explotación no pasa a «comunicada» si falta alguno de los cuatro datos (la memoria solo si declara obra privada); una fecha de inicio a menos de 30 DH de la comunicación, contados con el calendario de feriados nacionales, se rechaza; la comunicación queda con hora y constancia
- Etapa: 2
- Estado: pendiente

### REQ-BIE-024 · Observación de la AC y silencio positivo

- Fuente: Contrato 10.6.2 y 10.6.3
- Obligación: La AC puede observar la explotación dentro de los 30 DH de recibida la comunicación completa, solo por requisitos faltantes o por afectar la transitabilidad o la seguridad; vencido el plazo sin observaciones, la explotación puede comenzar
- Plazo y multa: 30 DH desde la comunicación completa; —
- Criterio de aceptación: La comunicación completa abre un reloj de 30 DH para la AC; si vence sin observación registrada, la explotación pasa sola a «habilitada por silencio» con la fecha de vencimiento como constancia; con una observación registrada queda «observada» y no puede pasar a «en curso» hasta subsanarla
- Etapa: 2
- Estado: pendiente

### REQ-BIE-025 · Condiciones de cada explotación y legajo del tercero

- Fuente: Contrato 10.1.1 a 10.1.4, 10.2.1, 10.3.1 a 10.3.4 y 10.4.1; PBCG 3.2.3
- Obligación: Explotar los inmuebles aledaños sin transferir el dominio, conforme a su destino, sin interferir con la operación ferroviaria (que prevalece), sin monopolio ni exclusividad; garantizar que cada actividad tenga todos los permisos nacionales, provinciales y municipales y exigir seguros a los terceros explotadores; todas las explotaciones vencen de pleno derecho en la fecha de terminación efectiva
- Plazo y multa: Permanente; no obtener permisos o habilitaciones, 3.000 UP por incidente (anexo IV 5.5)
- Criterio de aceptación: Una explotación con un tercero no se guarda con vencimiento posterior al fin del plazo de vigencia ni con una cláusula marcada de exclusividad; tiene legajo del tercero con permisos y seguro con sus vencimientos, y el sistema alerta 30 días antes de cada vencimiento y lista las explotaciones con permiso o seguro vencido
- Etapa: 2
- Estado: pendiente

### REQ-BIE-026 · Registro de explotaciones complementarias

- Fuente: Contrato 10.8.1 a 10.8.3 y 24.1.4.1 inc. 5; anexo IV 5.5
- Obligación: Llevar actualizado el registro de explotaciones complementarias, aprobadas y en trámite, con: (i) inmueble; (ii) tipo de actividad; (iii) persona a cargo si hay subcontratación; (iv) plazo de explotación; (v) ingresos del concesionario. Presentarlo a la AC dentro de los 30 días de terminado cada año calendario, y también en el informe anual
- Plazo y multa: 30 días corridos tras cada año calendario, y 120 días tras el cierre del ejercicio en el informe anual (dos plazos distintos para el mismo registro: se controlan los dos, «Interpretación: validar con el asesor»); 100 UP por día de demora y 1.000 UP por día si no se presenta (anexo IV 5.5)
- Criterio de aceptación: El registro de un año sale con las cinco columnas para cada explotación aprobada o en trámite en ese año, con los ingresos percibidos; el reloj vence el 30 de enero siguiente (30 días desde el 31 de diciembre) y avisa 10 días antes; la presentación queda con hora y huella del registro enviado
- Etapa: 4
- Estado: pendiente

### REQ-BIE-027 · Ingresos por explotación de inmuebles

- Fuente: Contrato 1.1.1.74, 1.1.1.75, 10.7.1.2 y 21.2.5
- Obligación: Los ingresos por explotación de inmuebles abarcan cánones, alquileres, regalías, participaciones y pagos en especie, efectivamente percibidos por ejercicio fiscal, sin IVA ni retenciones, incluidos los de los subcontratistas de ramal, que se computan unificados con los del concesionario
- Plazo y multa: Por ejercicio fiscal; —
- Criterio de aceptación: Cada ingreso se registra por inmueble, explotación, tipo (canon, alquiler, regalía, participación, especie), fecha de cobro, moneda, importe sin IVA ni retenciones y empresa que lo percibe (concesionario o subcontratista); un ingreso devengado sin fecha de cobro no suma al ejercicio
- Etapa: 2
- Estado: pendiente

### REQ-BIE-028 · Liquidación anual de ingresos por inmuebles

- Fuente: Contrato 10.7.2.1, 10.7.3.1 y 10.7.4.1
- Obligación: Presentar a la AC, en pesos, dentro de los 60 DH del cierre de cada ejercicio, la liquidación anual con los ingresos por inmueble y tipo de actividad, los ingresos totales del ejercicio, el cálculo del umbral mínimo, el excedente y la participación del Concedente. Hay ingresos extraordinarios cuando los de inmuebles superan el 20 % de los ingresos; sobre el excedente, el Concedente recibe 30 % del tramo entre 20 y 30 %, 40 % del tramo entre 30 y 40 % y 50 % de lo que pase del 40 % («Interpretación: validar con el asesor»: se toman los escalones como tramos marginales). Los ingresos en dólares se pasan a pesos con el tipo de cambio BCRA Comunicación «A» 3500 del último día hábil del ejercicio. La AC aprueba o rechaza en 20 DH; el silencio es aprobación
- Plazo y multa: 60 DH desde el cierre del ejercicio; 20 DH de la AC con silencio positivo; —
- Criterio de aceptación: Con ingresos de inmuebles iguales al 20 % de los ingresos la participación es cero; con 35 % sobre un total de 100, la participación es 30 % de 10 más 40 % de 5 = 5; los ingresos en dólares usan el tipo de cambio cargado para el último día hábil del ejercicio y la liquidación no se genera si falta; el reloj vence a los 60 DH del cierre, y presentada, abre uno de 20 DH que la deja «aprobada por silencio» al vencer
- Etapa: 4
- Estado: pendiente

### REQ-BIE-029 · Bienes de valor histórico

- Fuente: Técnico 12.1 y 12.2; Ley 12.665
- Obligación: Cumplir el régimen de patrimonio cultural: antes de cada obra, relevar y documentar el estado e informar los elementos de valor histórico de la concesión, y obtener las autorizaciones de la Comisión Nacional de Monumentos, de Lugares y de Bienes Históricos
- Plazo y multa: Antes de cada obra; —
- Criterio de aceptación: Un bien puede marcarse «de valor histórico» con fundamento y fotos; una obra de OBR que afecta un bien marcado no puede pasar a «iniciada» sin la autorización de la Comisión adjunta (BIE la expone por su contrato para OBR) y sin un relevamiento del bien de fecha anterior al inicio
- Etapa: 4
- Estado: pendiente

### REQ-BIE-030 · Instrumental de medición en cada lugar de obra

- Fuente: Técnico 18.1.1, 18.1.2, 18.2.1 y 18.3.1; contrato 8.7.1 y 1.1.1.20 inc. ii
- Obligación: Tener en cada lugar de obra el instrumental mínimo de medición y control para uso de la Inspección de Obra (reglas de trocha y peralte, termómetros de riel, plantillas, cintas, niveletas o nivel óptico, odómetro, sondas, calibres); forma parte de los bienes concesionados y los equipos alternativos requieren aprobación expresa de la Inspección
- Plazo y multa: Durante cada obra; —
- Criterio de aceptación: Cada instrumento es un bien de clase «instrumental» con ubicación (obra u obrador) y estado; para una obra, el sistema lista los instrumentos mínimos que faltan en su lugar; un equipo alternativo no cuenta como el mínimo sin la aprobación de la Inspección adjunta
- Etapa: 4
- Estado: pendiente

### REQ-BIE-031 · Inventario final en el informe final

- Fuente: Contrato 24.1.6.1 inc. 3 y 6; anexo IV 5.5
- Obligación: El informe final lleva el estado de las vías y los bienes y el inventario final; se presenta 30 DH antes del fin del plazo de vigencia, o dentro de los 60 DH posteriores si la concesión termina por otra causa
- Plazo y multa: 30 DH antes del fin, o 60 DH después de una terminación anticipada; 100 UP por día de demora (anexo IV 5.5)
- Criterio de aceptación: Dada la fecha de terminación, el sistema genera el inventario final con la conciliación contra el inventario inicial congelado (bienes recibidos, incorporados, reemplazados, desafectados y faltantes), cada diferencia con su movimiento de respaldo; un bien inicial sin bien actual ni baja justificada sale como «faltante sin respaldo»
- Etapa: 4
- Estado: pendiente

### REQ-BIE-032 · Restitución de los bienes en el Acta de Reversión

- Fuente: Contrato 1.1.1.4, 4.1.1 inc. 11 y 19, 29.2.1 a 29.2.4 y 9.1.1 a 9.1.3; PBCG 3.2.2.3 y 3.2.2.5; Ley 26.352, art. 3 inc. a
- Obligación: Restituir los bienes en la fecha de terminación efectiva, en el estado del anexo 3 del técnico y libres de cargas, gravámenes, embargos o medidas cautelares, en un Acta de Reversión que labra la AC con intervención de la ADIF y que deja constancia de los bienes entregados y su estado
- Plazo y multa: En la fecha de terminación efectiva; —
- Criterio de aceptación: El sistema genera el listado de bienes a restituir con su estado y lista los que tienen gravámenes, medidas judiciales, ocupaciones no liberadas o explotaciones vigentes a esa fecha; con alguno en esa lista, el listado queda «con impedimentos» y no se puede marcar como listo para el acta
- Etapa: 4
- Estado: pendiente

### REQ-BIE-033 · Exposición a multas de bienes e inmuebles

- Fuente: Anexo IV 5.4 y 5.5 (ocupación ilegítima, daños a los bienes, demora de los informes de la cl. 24)
- Obligación: Conocer la exposición a penalidades del módulo: 1.000 UP por infracción y 200 UP por día de atraso en ocupaciones (9.5.2), hasta 50.000 UP por daños a los bienes, 100 UP por día de demora del inventario y del registro de explotaciones en los informes de la cláusula 24 y 1.000 UP por día si no se presentan
- Plazo y multa: Continuo; las del anexo IV citadas. Es una referencia para gestionar el riesgo, no una liquidación de multas («Interpretación: validar con el asesor»)
- Criterio de aceptación: Para una fecha, el tablero suma por línea las UP potenciales de cada reloj vencido del módulo (ocupaciones, informes, explotaciones) con la regla de cálculo y el artículo, y lista las ocupaciones y daños abiertos; un reloj cumplido a tiempo no suma
- Etapa: 4
- Estado: pendiente
