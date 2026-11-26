# Requisitos de Peaje y servicios (PEA)

Obligaciones del pliego sobre la remuneración del concesionario: el peaje máximo y su historial, el precio del peaje en cada convenio de circulación y su tope, la base de cálculo en toneladas-km brutas declaradas, la liquidación mensual a todo operador con convenio, el peaje de los servicios de pasajeros, la actualización anual y la suba del 15 %, el ramal C-14, el informe mensual de peajes, el peaje que cobra un subcontratista de ramal, el peaje teórico de los trenes propios, los servicios adicionales y el combustible a operadores, los reembolsos de los convenios de pasajeros, el recupero de las obras adicionales por peaje y las toneladas-km útiles del RIGI. Fuentes: contrato (anexo 3 del PBCG) cláusulas 1.1.1.52, 1.1.1.118, 1.1.1.119, 4.1.1 inc. 23, 7.2.4.1 inc. 2, 7.4.4 a 7.4.8, 13, 15.3, 21.2.4.2, 21.2.6, 24.1.2.1 inc. 3, 24.1.4.1 inc. 1 y anexos III y IV; PBCG 2.1.1.46, 2.1.1.68, 2.1.1.107 a 2.1.1.110, 3.2.6, 10.4.1, 10.4.3 y 10.4.4; técnico 5.2.3, 5.3.1 inc. 1, 5.4.1.1, 5.4.4.2, 6.1, 6.2, 9.3.1 y anexo III (ramales sin tarifa regulada); PBCP de cada línea, art. 7 (piso y tope) y anexo 10 (X en San Martín y Urquiza: RIGI); circulares 3 (consulta 51) y 5 (consulta 99); convenios de pasajeros del anexo 4 de los PBCP. Las filas de la matriz por artículo están en [docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt) (sección «Peaje y servicios») y el detalle en [docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/) (01 a 05, 10, 12 a 14, 17 a 19; en ellos el módulo se llama M5).

Abreviaturas: UP, unidad de penalización del anexo IV (100 × peaje máximo vigente); DH, días hábiles administrativos con feriados nacionales; DC o «días» sin más, días corridos (contrato 1.2.1.15); AC, Autoridad de Contralor (CNRT); CON, Concedente; OF, operador ferroviario; CNS, concesionario; TdP, toma de posesión; OO, obras obligatorias; TKM, tonelada-kilómetro bruta (peso total de la formación por km recorrido); TKU, tonelada-kilómetro útil (carga transportada por km, sin tara); SOFSE, Operadora Ferroviaria S. E.; BCyL, Belgrano Cargas y Logística; RIGI, Régimen de Incentivo para Grandes Inversiones (Ley 27.742 y Dto. 749/2024). Un operador **vinculado** se define en ACC (contrato 7.2.3.4).

Frontera con otros módulos: las solicitudes de acceso, los planes de carga, los convenios y su registro, la comparación del peaje de cada operador con el de los vinculados (REQ-ACC-014) y los servicios obligatorios incluidos en el peaje (REQ-ACC-024) son de ACC, que publica lo declarado por cada OF (REQ-ACC-008) y lee de PEA el precio y la liquidación; lo circulado de verdad (trenes, km, toneladas brutas y netas por tramo) lo provee TRA (REQ-TRA-035); los km sobre la red y el régimen tarifario de cada tramo son de RED (REQ-RED-026 y REQ-RED-027); la habilitación de las obras obligatorias y adicionales es de OBR; la contabilidad, la factura electrónica, la cobranza, la contabilidad separada y el porcentaje de apropiación del RIGI son de FIN y del ERP; el armado y envío del informe mensual de la cláusula 24 y los expedientes sancionatorios son de REG, que toma de PEA el informe de peajes; la publicación del peaje máximo en la web (técnico 5.5.1 inc. 1) es de WEB, que lo lee de PEA. Los relojes usan la plataforma de plazos y todo cambio queda en la auditoría de la plataforma.

Puntos del pliego sin resolver que afectan a este módulo: la circular 5 (consulta 99) no contestó si los movimientos vacíos pagan peaje; la extracción del anexo III del contrato rompió la fracción de la fórmula de actualización y no se sabe si el término del tipo de cambio multiplica o divide (está entre los pendientes de revisar contra el PDF); la fórmula del porcentaje de apropiación del RIGI es una imagen en el anexo 10. Los requisitos que dependen de ellos (REQ-PEA-003, REQ-PEA-008 y REQ-PEA-020) se escriben con lo que dice el texto disponible y hay que revisarlos cuando se aclaren.

### REQ-PEA-001 · Peaje máximo vigente por línea, con su historial y su causa

- Fuente: PBCG 2.1.1.108 a 2.1.1.110, 3.2.6.1 a 3.2.6.3, 10.4.1 inc. 1 (sustituido por la circular 3, consulta 51: US$ por TKM con hasta 5 decimales) y 10.4.3; PBCP de cada línea, art. 7.1 y 7.2 (piso y tope: Belgrano 0,00755 y 0,02163; San Martín 0,00708 y 0,02034; Urquiza 0,00821 y 0,02477 US$/TKM); contrato 1.1.1.119, 13.1.2, 13.2.8, 13.2.9, 13.3, 7.4.4.2 y 15.3.1; anexo IV 3
- Obligación: Llevar el peaje máximo de cada línea, que es el ofertado y aprobado en el acto de adjudicación y cambia solo por la actualización anual, la suba única del 15 % al habilitarse las OO, una recomposición de la ecuación económico-financiera o, para un tramo o ramal, por un incremento temporal o el aumento del ramal C-14; es el tope de todo peaje de cargas y la base de la UP
- Plazo y multa: Desde la adjudicación, porque los convenios que se firman en la transición ya tienen que respetarlo (REQ-ACC-005); sin multa propia
- Criterio de aceptación: El peaje máximo inicial de cada línea se registra con el acto de adjudicación, en US$ por TKM con 5 decimales, y se rechaza si queda fuera del piso y el tope del art. 7 del PBCP de esa línea; cada valor posterior es un registro nuevo con vigencia desde una fecha, causa (actualización anual, suba por OO, recomposición, incremento temporal de tramo, ramal C-14), acto que lo aprueba y, para la recomposición, el componente de recomposición discriminado; para una línea, un tramo y una fecha se obtiene un único peaje máximo vigente; el valor de la UP a una fecha sale de 100 × ese peaje máximo; no se puede borrar ni editar un valor ya vigente; cada cambio publica un evento que leen ACC, WEB, REG y SUC
- Etapa: 1
- Estado: pendiente

### REQ-PEA-002 · Precio del peaje de cada convenio, sin superar el peaje máximo

- Fuente: Contrato 1.1.1.118, 13.1.2 y 1.1.1.42; PBCG 2.1.1.107; circular 3, consulta 51; técnico 5.3.1 inc. 1 (peaje adicional en vías clase 1 con aprobación previa del Concedente) y anexo III, p. 521, 525 y 531 (ramales sin tarifa regulada); contrato 7.4.4.2 y 13.3; anexo IV 5.2
- Obligación: Fijar en cada convenio el peaje de cada OF, que se puede negociar por frecuencia, franja horaria y carga pero nunca puede superar el peaje máximo vigente
- Plazo y multa: Al registrar cada convenio, desde la transición; cobro indebido o excesivo de peajes: 5.000 UP por infracción comprobada (anexo IV 5.2)
- Criterio de aceptación: El tarifario de un convenio guarda, por versión con vigencia, el precio en US$ por TKM con 5 decimales y las variables que lo diferencian (frecuencia, franja horaria, tipo de carga, tramo); un precio mayor que el peaje máximo vigente del tramo a cualquier fecha de su vigencia se rechaza, salvo en un tramo clase 1 con la condición especial aprobada de REQ-ACC-017, en un tramo con incremento temporal o aumento del C-14 vigente (que suben el tope de ese tramo) o en un tramo que RED marca como «tarifa no regulada»; cuando el peaje máximo baja de un precio ya pactado, el convenio queda marcado para revisar y la liquidación usa el menor de los dos. Que los tramos sin tarifa regulada queden fuera del tope es lectura propia del anexo III del técnico («Interpretación: validar con el asesor»)
- Etapa: 2 (pasado desde la etapa 1 el 2026-11-26, por la revisión de la planificación: su excepción de REQ-ACC-017 es de la etapa 2; la etapa 1 no se podría cerrar)
- Estado: pendiente

### REQ-PEA-003 · Base del peaje: toneladas-km brutas declaradas en la solicitud y el plan de carga

- Fuente: Circular 5, consulta 99 (el valor del peaje se determina con lo que dan los OF en el procedimiento de solicitud de acceso y en el plan de carga); PBCG 10.4.1 inc. 1 (circular 3, consulta 51); técnico 5.4.1.1 y 5.4.4.2; contrato 13.1.2
- Obligación: Calcular el peaje en toneladas-km brutas a partir de lo que cada OF declara en su solicitud y en sus planes de carga
- Plazo y multa: Cada plan de carga; sin multa propia (el cobro excesivo es de REQ-PEA-004)
- Criterio de aceptación: Al recibir el evento de plan aprobado de ACC (REQ-ACC-008), PEA guarda por OF, convenio, mes y tramo las toneladas brutas y los km declarados, con la referencia al plan y su versión; las TKM de un tramo son toneladas brutas × km sobre la red (REQ-RED-026); un plan corregido genera una base nueva sin perder la anterior; un mes sin plan de un OF con convenio queda con la alerta de ACC y su base en cero hasta que llegue. Los movimientos vacíos se cuentan con la tara de la formación como toneladas brutas, porque la unidad es la TKM bruta y la circular no dijo que estén exentos («Interpretación: validar con el asesor»; consulta pendiente de los pendientes de la cobertura)
- Etapa: 2
- Estado: pendiente

### REQ-PEA-004 · Liquidación mensual a todo operador con convenio, transporte o no

- Fuente: Contrato 13.1.1 y 13.1.2; circular 5, consulta 99; anexo IV 5.2
- Obligación: Cobrar el peaje cada mes a todos los OF con convenio de circulación, independientemente de que transporten o no
- Plazo y multa: Mensual; cobro indebido o excesivo de peajes: 5.000 UP por infracción comprobada (anexo IV 5.2)
- Criterio de aceptación: Al cerrar un mes se genera una liquidación por cada convenio vigente en el mes, aunque el OF no haya circulado, con la base declarada de REQ-PEA-003 por el precio vigente de REQ-PEA-002 en cada tramo y fecha; un convenio vigente sin liquidación del mes impide cerrar el período; la liquidación se concilia con lo circulado que da TRA (REQ-TRA-035) y lista por tramo las diferencias con su signo; lo circulado de más sobre lo declarado se liquida como ajuste al mismo precio, y lo circulado de menos no reduce el peaje («Interpretación: validar con el asesor»: la circular manda calcular con lo declarado y el contrato cobra aunque no se transporte); una liquidación emitida no se edita: se corrige con una nota de ajuste que la referencia; ningún renglón supera el peaje máximo vigente de su tramo y fecha salvo las excepciones de REQ-PEA-002
- Etapa: 2
- Estado: pendiente

### REQ-PEA-005 · Cada peaje trazable a sus criterios objetivos y verificable por la CNRT

- Fuente: Contrato 4.1.1 inc. 23 (fijar y cobrar el peaje en forma transparente, objetiva y no discriminatoria y poner a disposición de la AC la información para verificarlo), 13.4.2 (la AC puede pedir aclaraciones y revisar los valores) y 7.2.4.1 inc. 2 (factores objetivos: clase de vía, tipo de carga, extensión del recorrido); anexo IV 3 (criterios verificables y fundados en evidencias)
- Obligación: Poder mostrar, para cada peaje fijado o cobrado, de qué criterios objetivos sale, y dar a la AC la información para verificarlo
- Plazo y multa: Permanente y a demanda de la AC; sin multa propia (la discriminación en el peaje es de REQ-ACC-014)
- Criterio de aceptación: Cada versión de precio de un convenio registra los criterios objetivos que la fundan (frecuencia, franja horaria, tipo de carga, clase de vía de los tramos, extensión del recorrido) y no se guarda sin al menos uno; desde cada renglón de una liquidación se llega al convenio y su versión, al precio, a sus criterios, al peaje máximo vigente usado, al plan de carga declarado y a lo circulado conciliado; un usuario de la AC consulta en solo lectura convenios, precios, criterios y liquidaciones de todas las empresas y cada consulta queda auditada; PEA publica por OF y período el precio por TKM y los criterios que usa ACC para la comparación con los vinculados
- Etapa: 2
- Estado: pendiente

### REQ-PEA-006 · Peaje de pasajeros: metodología propia presentada en 60 días

- Fuente: Contrato 13.2.1 a 13.2.4 y 13.2.6; PBCG 3.2.6.4; técnico 5.2.3
- Obligación: Proponer al Concedente, para cada servicio de pasajeros, una metodología técnico-económica del peaje y su actualización, con criterios objetivos y verificables (uso de capacidad, prioridad, frecuencia, extensión, horarios, ocupación o congestión del tramo, capacidad disponible, costo de oportunidad, peso bruto total, longitud y configuración de la formación, costos incrementales de mantenimiento), razonable, proporcional y no discriminatoria; el Concedente la determina y, aprobada, el peaje puede ser menor, igual o mayor que el peaje máximo de cargas
- Plazo y multa: 60 días desde la aprobación de la solicitud de acceso del servicio de pasajeros; el Concedente se expide en 60 días, suspendidos mientras pide información; sin multa propia en el anexo IV
- Criterio de aceptación: Aprobar en ACC una solicitud de un servicio de pasajeros abre un reloj de 60 días corridos que se cumple al registrar la presentación de la metodología con su fecha y constancia; la metodología no se registra sin el valor o la fórmula de cada criterio del 13.2.2 que use y su mecanismo de actualización; presentada, corre el reloj de 60 días del Concedente, que se suspende al registrar un pedido de información y se reanuda al contestarlo; con el acto de aprobación el servicio pasa al régimen aprobado y el tope de cargas deja de aplicarse a su precio
- Etapa: 2
- Estado: pendiente

### REQ-PEA-007 · Peaje transitorio de pasajeros con tope sobre la tara de la formación

- Fuente: Contrato 13.2.5; anexo 4 del PBCP Belgrano, contrato de Córdoba 2014, art. 4 («la SOFSE no abonará peaje»); circular 5, consulta 98 (el concesionario continúa los convenios del anexo 4)
- Obligación: Mientras no haya metodología aprobada, cobrar a cada servicio de pasajeros el peaje acordado en su convenio, que tiene como tope de referencia el peaje máximo piso de cargas aplicado al peso bruto total (tara) de la formación de pasajeros
- Plazo y multa: Desde la TdP hasta la aprobación de la metodología de REQ-PEA-006; cobro excesivo: 5.000 UP por infracción comprobada (anexo IV 5.2)
- Criterio de aceptación: El tope transitorio de un servicio se calcula como piso del art. 7.1 del PBCP de la línea × tara de la formación declarada × km; un precio transitorio que lo supere se rechaza; la tara y la formación salen del material rodante declarado en ACC; al aprobarse la metodología el régimen transitorio del servicio se cierra con fecha. Un convenio heredado del anexo 4 que dice que no se paga peaje se liquida con peaje cero y queda marcado como excepción a la cl. 13.1.1 con su fuente («Interpretación: validar con el asesor»: el contrato cobra a todo OF con convenio y la circular 5 manda continuar los convenios del anexo 4 con todas sus obligaciones)
- Etapa: 2
- Estado: pendiente

### REQ-PEA-008 · Actualización anual del peaje máximo con la fórmula del anexo III

- Fuente: Contrato 13.2.9 y anexo III (Vi = V0 × FA; ponderadores: materiales 50 %, equipos y máquinas 15 %, mano de obra 30 % con el CCT Unión Ferroviaria categoría B11, transporte 1 %, combustibles y lubricantes 4 %; índices del INDEC; componentes con 4 decimales y redondeo simétrico; sustitución de índices discontinuados con serie de empalme); PBCG 3.2.6.3
- Obligación: Al cumplirse el mes 12 desde la fecha de suscripción o desde la última actualización, calcular el peaje máximo del año siguiente con la fórmula del anexo III y presentarlo a la AC para su aprobación
- Plazo y multa: Anual, al mes 12; sin multa propia (el atraso deja vigente un peaje máximo y una UP desactualizados)
- Criterio de aceptación: Con las series de índices cargadas (cada valor con su fuente, código y mes), el cálculo toma como mes base el del peaje máximo de la adjudicación para la primera actualización y el de la anterior para las siguientes; FM pondera hormigón 5 %, piedras 18 %, hierros y aceros 19 %, hierros redondos 18 % y maderas 40 %; FEM = 0,7 × AE + 0,3 × (0,7 × AE + 0,3 × MO), con AE = 35 % SIPM importado y 65 % IPI de máquinas viales; cada factor se redondea a 4 decimales en forma simétrica; con un juego de índices de prueba el resultado coincide con un cálculo hecho a mano; un índice faltante impide calcular y lo nombra; un índice sustituido exige la serie de empalme; el reloj avisa 30 días antes del mes 12; el valor calculado queda «presentado» con constancia y solo rige, como registro nuevo de REQ-PEA-001, desde el acto de aprobación de la AC («Interpretación: validar con el asesor»: el anexo no dice desde cuándo rige). Cómo entra el término del tipo de cambio (ToCo) en FA se fija al revisar el anexo III contra el PDF, y la fórmula queda versionada para cambiarla sin perder los cálculos anteriores
- Etapa: 3
- Estado: pendiente

### REQ-PEA-009 · Suba única del 15 % al habilitarse las obras obligatorias

- Fuente: Contrato 13.2.8; PBCG 3.2.6.2; anexo IV 3 (la UP sube con el peaje máximo)
- Obligación: Desde la habilitación de las OO, el peaje máximo sube por única vez un 15 %
- Plazo y multa: Al habilitarse las OO; sin multa propia
- Criterio de aceptación: Cuando OBR registra el acto de habilitación de la última OO de una línea, PEA crea un registro de REQ-PEA-001 con el peaje máximo vigente × 1,15, vigencia desde la fecha del acto y causa «suba por OO»; la suba no se puede aplicar dos veces a la misma línea; los precios ya pactados en los convenios no cambian solos, solo sube el tope de REQ-PEA-002. Tomar la habilitación de la última OO de la línea como disparador es lectura propia («Interpretación: validar con el asesor»: el contrato dice «la Habilitación de las Obras Obligatorias»)
- Etapa: 4
- Estado: pendiente

### REQ-PEA-010 · Aumento del peaje máximo del ramal C-14 por 5 años

- Fuente: Contrato 13.3.1 a 13.3.4 (solo línea Belgrano: ramal C-14, Cerrillos–San Antonio de los Cobres)
- Obligación: Pedir al Concedente, con el porcentaje de aumento y los costos documentados (materiales, mano de obra, equipos), un aumento del peaje máximo del ramal C-14, que rige 5 años y se renueva acreditando que siguen las condiciones; las actualizaciones del anexo III se le siguen aplicando; si el ramal está subcontratado en forma integral, el derecho es del subcontratista
- Plazo y multa: El Concedente se expide en 15 DH; vigencia de 5 años renovable; sin multa propia
- Criterio de aceptación: El pedido no se registra sin el porcentaje y al menos un comprobante de costo por rubro con su archivo; registrar la presentación abre un reloj de 15 DH para la respuesta del Concedente; aprobado, se crea un peaje máximo de tramo para el C-14 (REQ-PEA-001) con vencimiento a los 5 años, al que se aplican las actualizaciones anuales; el sistema avisa 6 meses antes del vencimiento para pedir la renovación y al vencer sin renovación el tramo vuelve al peaje máximo de la línea; si el C-14 está subcontratado, el pedido solo lo puede registrar el subcontratista (REQ-PEA-012). La anticipación de 6 meses es propia («Interpretación: validar con el asesor»)
- Etapa: 2
- Estado: pendiente

### REQ-PEA-011 · Informe mensual de peajes por operador, con criterios y otras formas de comercialización

- Fuente: Contrato 13.4.1, 24.1.2.1 inc. 3 (carga y volumen transportado, km recorridos, valor del peaje percibido y criterios objetivos de su determinación) y 24.1.1; anexo IV 5.5
- Obligación: Informar cada mes a la AC, dentro del informe de la cláusula 24, los peajes percibidos en el período y toda otra forma de comercialización (por ejemplo, reservas de capacidad), por OF, con los criterios objetivos usados para fijarlos
- Plazo y multa: Mensual, dentro de los 5 DH posteriores al fin del mes; demora en los informes de la cl. 24: 100 UP por día; la información incompleta tiene el mismo régimen que la no presentada hasta subsanarla (anexo IV 5.5)
- Criterio de aceptación: El informe de un mes y una línea lista por OF el peaje liquidado y el percibido, las TKM, los km y las toneladas, el precio, sus criterios (REQ-PEA-005) y, en renglones separados, las reservas de capacidad y demás formas de comercialización (REQ-PEA-018); vence al final del quinto DH del mes siguiente; no se emite si falta la liquidación de algún convenio vigente o el dato de cobranza del ERP, salvo que se declare «sin movimientos»; la emisión queda con huella y regenerarlo con el mismo corte da el mismo documento (REQ-PLA-009); REG lo incorpora al informe de la cl. 24 y ACC toma el valor del peaje para el informe de gestión de acceso (REQ-ACC-028). Tomar «percibido» como lo cobrado en el mes, mostrado junto a lo liquidado, es lectura propia («Interpretación: validar con el asesor»)
- Etapa: 2
- Estado: pendiente

### REQ-PEA-012 · Peaje de los ramales subcontratados, que cobra el subcontratista

- Fuente: Contrato 1.1.1.118 (en los ramales subcontratados el peaje lo cobra el subcontratista), 1.1.1.42, 13.3.4, 21.2.4.2 inc. 2 (informe mensual del subcontratista con el valor del peaje) y 21.2.6 (sus informes de la cl. 24.1.2 se presentan por medio del concesionario)
- Obligación: Llevar por separado los convenios, precios, liquidaciones e informes de peaje de cada subcontratista de ramal, que cobra el peaje en su ramal, y consolidarlos en lo que el concesionario presenta a la AC
- Plazo y multa: Mensual, con el informe de REQ-PEA-011; sin multa propia (el concesionario responde por el subcontratista)
- Criterio de aceptación: Cada convenio, precio y liquidación pertenece a una empresa (concesionario o un subcontratista) y a los ramales que ella administra; un usuario de un subcontratista solo ve y opera lo suyo (REQ-PLA-006); una liquidación por un tramo de un ramal subcontratado no se puede emitir a nombre del concesionario; el informe mensual de una línea tiene una sección por empresa y el total; el tope de REQ-PEA-002 aplica igual a los precios del subcontratista
- Etapa: 2
- Estado: pendiente

### REQ-PEA-013 · Peaje teórico de los trenes propios y separación de la operación

- Fuente: Contrato 1.1.1.52 (si el concesionario también opera trenes, en la ecuación económico-financiera se computan los peajes que le hubieran correspondido al peaje máximo vigente y se excluyen los ingresos de la operación) y 24.1.4.1 inc. 1 (contabilidad independiente de las actividades de concesionario y de operador); PBCG 2.1.1.46 y 10.4.4 (peaje virtual de la operación propia en el modelo económico-financiero)
- Obligación: Si el concesionario opera trenes, calcular el peaje que le habría correspondido pagar por cada uno al peaje máximo vigente, separado de los peajes cobrados a terceros
- Plazo y multa: Mensual, con resumen anual para el informe de la cl. 24.1.4 a 120 días del cierre del ejercicio; sin multa propia
- Criterio de aceptación: Los trenes del concesionario como OF (marca de ACC) se liquidan cada mes como «peaje teórico» con sus TKM por el peaje máximo vigente de cada tramo y fecha, sin precio de convenio; el peaje teórico nunca suma a los peajes percibidos de REQ-PEA-011 ni genera comprobante en el ERP; hay un resumen anual por línea del peaje teórico y de los peajes de terceros que FIN usa para la ecuación económico-financiera y la contabilidad separada
- Etapa: 2
- Estado: pendiente

### REQ-PEA-014 · Servicios adicionales a precio pactado y sin discriminar

- Fuente: Técnico 6.2.1 (servicios adicionales a precio libre pactado en el convenio, sin discriminar), 6.2.3 y 6.2.4 (carga de combustible propio o del OF, reparaciones menores, con los estándares de seguridad), 6.1.2 (es discriminatorio cobrar sumas adicionales o subir el peaje por servicios obligatorios, o cobrar precios irrazonables por reparaciones menores) y 6.1.3; anexo IV 5.2
- Obligación: Cobrar los servicios adicionales al precio pactado en cada convenio, sin discriminar entre operadores, y no cobrar nada por los servicios incluidos en el peaje
- Plazo y multa: Cada prestación; cobro indebido o excesivo de precios: 5.000 UP por infracción comprobada (anexo IV 5.2)
- Criterio de aceptación: Solo se liquida un servicio que figure en el catálogo de servicios adicionales y en el tarifario del convenio del OF, con la prestación registrada por tren y fecha; un renglón por un servicio incluido en el peaje (REQ-ACC-024) se rechaza; si el mismo servicio tiene precios distintos para dos OF en el mismo período, el sistema exige registrar el factor objetivo de la diferencia y, si falta, genera una alerta con los dos precios; el precio de una reparación menor guarda su detalle de costos
- Etapa: 2
- Estado: pendiente

### REQ-PEA-015 · Combustible a operadores hasta el precio de surtidor de YPF más 10 %

- Fuente: Técnico 6.2.2 (es discriminatorio cobrar el combustible a un precio que supere en un 10 % el precio de surtidor informado por YPF S.A. para el gasoil, o el valor de mercado o el mecanismo que fije la Autoridad Regulatoria); anexo IV 5.2
- Obligación: No cobrar el gasoil que se vende a un OF por encima del precio de surtidor de YPF más un 10 %, o del valor o mecanismo que fije la Autoridad Regulatoria
- Plazo y multa: Cada venta de combustible; cobro indebido o excesivo de precios: 5.000 UP por infracción comprobada (anexo IV 5.2)
- Criterio de aceptación: Cada venta registra OF, fecha, lugar, litros y precio por litro; el precio de referencia es el de surtidor de YPF para el gasoil vigente a esa fecha, cargado con su fuente, o el que fije la Autoridad Regulatoria si hay uno vigente, que prevalece; una venta a más del 110 % de la referencia no se puede liquidar; una venta sin referencia cargada para su fecha queda retenida con alerta. Tomar el precio de surtidor de la localidad o provincia de la carga es lectura propia («Interpretación: validar con el asesor»)
- Etapa: 2
- Estado: pendiente

### REQ-PEA-016 · Valorización de los servicios a los operadores de pasajeros según sus convenios

- Fuente: Anexo 4 de los PBCP: primera adenda 2017 al acuerdo marco SOFSE–BCyL, cl. 1.1 y anexo I (servicios de conducción, mecánica, alistamiento e inspección por hora de jornal más viáticos; combustible al precio por litro facturado por YPF a BCyL por los litros efectivamente cargados, revisable cada trimestre; en San Martín y Urquiza, anexo I punto 1.5); acuerdo de Salta 2025, cl. 3 y 4 (combustible y arena a mes vencido, arena a precio de mercado, prorrateo de energía, gas y agua; los auxilios y reparaciones corren por cuenta de SOFSE)
- Obligación: Valorizar y liquidar los servicios operativos y consumos prestados a los operadores de pasajeros con las tarifas y reglas de cada convenio, a partir del registro mensual y el acta conjunta que lleva ACC
- Plazo y multa: Mensual, a mes vencido; sin multa propia
- Criterio de aceptación: Con el registro mensual de servicios de REQ-ACC-032, la liquidación de un mes aplica la tarifa por hora de jornal vigente de cada servicio, el precio del combustible de la factura de YPF del período por los litros del acta y el porcentaje de prorrateo de cada suministro de energía, gas y agua sobre la factura del prestador; no se liquida un mes sin su acta conjunta firmada; un cambio de tarifa o del precio del combustible exige registrar la revisión trimestral que lo funda; la liquidación queda vinculada al acta y a las facturas que la respaldan
- Etapa: 2
- Estado: pendiente

### REQ-PEA-017 · Recupero de obras adicionales por peaje: porcentaje, descuento e incremento temporal

- Fuente: Contrato 7.4.4.1 (modalidades: porcentaje del peaje de todos los OF del tramo, eximición o descuento del peaje del inversor, prioridad de uso de hasta el 90 % de la capacidad incremental, o una combinación, desde la habilitación), 7.4.4.2 (incremento temporal del peaje máximo del tramo, proporcional, con un procedimiento de máxima transparencia y participación de terceros), 7.4.4.4 (el recupero se calcula sobre el presupuesto aprobado), 7.4.7.5 y 7.4.8.5
- Obligación: Aplicar en la liquidación del peaje la modalidad de recupero aprobada para cada obra adicional y llevar la cuenta de lo recuperado por cada inversor hasta cubrir el presupuesto aprobado
- Plazo y multa: Desde la habilitación de cada obra adicional hasta completar el recupero; cobro indebido: 5.000 UP por infracción comprobada (anexo IV 5.2)
- Criterio de aceptación: Cada acuerdo de recupero registra obra, inversor, tramo por ramal y km, presupuesto aprobado, modalidad y acto de aprobación; sin el acto de habilitación de OBR no se aplica; con modalidad «porcentaje», cada liquidación de los OF del tramo separa el porcentaje que se acredita al inversor; con «descuento», el peaje del inversor en ese tramo se liquida con el descuento; un incremento temporal se registra como peaje máximo de tramo de REQ-PEA-001 con su vigencia; la cuenta del inversor muestra presupuesto, recuperado acumulado y saldo, y al llegar el saldo a cero la modalidad se cierra sola con fecha
- Etapa: 4
- Estado: pendiente

### REQ-PEA-018 · Reservas de capacidad de los inversores: cesión y comercialización de lo no usado

- Fuente: Contrato 7.4.5.1 (prioridad proporcional a la inversión y nunca exclusiva), 7.4.5.2 (el inversor puede ceder su reserva avisando con al menos 10 DH quién la recibe, por qué período y qué volumen; solo cabe oponerse con fundamento y el silencio es aprobación), 7.4.5.3 (la reserva no usada se comercializa en acceso abierto y los ingresos netos se acreditan al inversor), 7.4.7.4 y 7.4.8.5 (venta anticipada de hasta el 90 % de la capacidad incremental); contrato 13.4.1 (otras formas de comercialización en el informe de peajes)
- Obligación: Registrar las reservas de capacidad de los inversores y sus cesiones, comercializar la capacidad reservada no usada y acreditar al inversor los ingresos netos
- Plazo y multa: Cesión: aviso con 10 DH de anticipación y silencio positivo; liquidación mensual; sin multa propia
- Criterio de aceptación: Una reserva registra inversor, tramo, volumen, período y obra; la suma de reservas vendidas de un tramo no puede superar el 90 % de su capacidad incremental; registrar el aviso de una cesión abre un reloj de 10 DH, y si vence sin una oposición fundada registrada la cesión queda aprobada por silencio; cada mes se compara la capacidad reservada con la usada que da TRA, la no usada que se vendió en acceso abierto se liquida aparte y sus ingresos netos se acreditan al inversor; reservas, cesiones y ventas salen en el informe de REQ-PEA-011. La asignación de la prioridad en las ventanas es de ACC y TRA
- Etapa: 4
- Estado: pendiente

### REQ-PEA-019 · Cargo por monitoreo de obra al inversor

- Fuente: Contrato 7.4.6.4 (la CNRT aprueba y supervisa técnicamente y el inversor paga al concesionario un cargo por el monitoreo de la obra) y 7.4.6.5
- Obligación: Liquidar al inversor de una obra adicional el cargo por monitoreo de su ejecución
- Plazo y multa: Durante la ejecución de cada obra adicional; sin multa propia
- Criterio de aceptación: El acuerdo de una obra adicional ejecutada por un inversor guarda el cargo pactado y su periodicidad; el cargo se liquida en cada período mientras la obra esté en ejecución según OBR y deja de liquidarse con su habilitación; cada liquidación referencia el acuerdo y el período
- Etapa: 4
- Estado: pendiente

### REQ-PEA-020 · Toneladas-km útiles auditables y porción incremental del RIGI

- Fuente: PBCP Belgrano anexo 10 y PBCP San Martín y Urquiza anexo X (común a las tres líneas): Línea Base Operativa = máximo histórico de TKU 2013–2025 según la CNRT (Belgrano 2.140.036.573 de 2024; San Martín 3.033.702.619 de 2022; Urquiza 347.751.076 de 2022); Porción Incremental = TKU totales − Línea Base, cero si es negativa, determinada al cierre de cada año calendario y aplicada todo el año siguiente; criterio «objetivo, sistemático y verificable, basado en medidas físicas de producción»; PBCG 2.1.1.68; Dto. 749/2024, anexo, art. 60 bis inc. b)
- Obligación: Si el concesionario adhiere al RIGI, medir en forma completa y auditable las TKU transportadas en cada línea y calcular cada año la porción incremental que reparte ingresos y egresos comunes con la sucursal dedicada
- Plazo y multa: Anual, al cierre del año calendario, durante toda la vigencia del RIGI; sin multa en el anexo IV (la pérdida de los incentivos es del régimen del RIGI)
- Criterio de aceptación: Las TKU de una línea y un año se calculan con las toneladas netas y los km de cada tren circulado que da TRA, de todos los OF y del concesionario, y se pueden abrir por tren, OF, tramo y mes; la Línea Base de cada línea es un dato fijo con su fuente; al cerrar el año se calcula la porción incremental (cero si es negativa) y el cociente porción incremental / TKU totales, que quedan firmes con huella y rigen para el año siguiente; regenerar el cálculo de un año cerrado da el mismo resultado (REQ-PLA-009) y una corrección posterior de un tren queda como ajuste con fecha que no cambia el año cerrado; FIN toma el cociente para aplicarle el porcentaje de apropiación. Tomar las TKU como toneladas netas de carga, igual que las estadísticas de la CNRT de donde sale la Línea Base, es lectura propia («Interpretación: validar con el asesor»)
- Etapa: 2
- Estado: pendiente

### REQ-PEA-021 · Liquidaciones al ERP para facturar y cobranza de vuelta

- Fuente: Técnico 9.3.1 (integración del sistema de tráfico con SAP PM y SD u otro sistema de gestión empresarial); contrato 4.1.1 inc. 23; cobertura de pliegos, normas: factura electrónica del peaje en dólares ante ARCA
- Obligación: Pasar cada liquidación aprobada (peaje, servicios adicionales, combustible, reembolsos, cargos al inversor) al ERP que emite la factura electrónica y lleva la cobranza, y recibir de él el comprobante y lo cobrado
- Plazo y multa: Cada liquidación; sin multa propia (el cobro indebido es de REQ-PEA-004 y REQ-PEA-014)
- Criterio de aceptación: Aprobar una liquidación publica un evento con empresa, OF, período, renglones, moneda US$ y la referencia a la liquidación; el adaptador del ERP lo procesa una sola vez aunque llegue repetido; el número de comprobante y su fecha vuelven y quedan en la liquidación; los cobros que informa el ERP se imputan a liquidaciones y alimentan el peaje percibido de REQ-PEA-011; una liquidación sin comprobante a las 48 h de aprobada genera una alerta. Que la factura del peaje se emita en dólares ante ARCA es lectura de la cobertura, no una cláusula del pliego («Interpretación: validar con el asesor»)
- Etapa: 2
- Estado: pendiente
