# Requisitos de Red ferroviaria (RED)

Obligaciones del pliego sobre la red concesionada como dato maestro: alcance territorial, ramales y tramos con sus progresivas, estado y responsable de cada tramo, clase de vía, velocidad y carga por eje, superestructura, estaciones y patios, pasos a nivel, obras de arte y demás activos ubicados por ramal y km, georreferencia y versiones en el tiempo. Fuentes: técnico anexo III (estándar mínimo de conservación por tramo), 2.1.1, 5.3, 5.5.1, 24.1.3, 25.2.14, 25.3.7.10, 25.3.10, 26 y 27.9 a 27.10; PBCP de cada línea, art. 3.1 y anexos 1 (mapa, ramales, activos lineales, estaciones, obras de arte y pasos a nivel) y 2 (inmuebles y estaciones con coordenadas); PBCG 2.1.1.21, 2.1.1.85 a 2.1.1.87 y 3.2.2.1; contrato 5.2.7, 6, 9.2, 9.6.7, 21, 24.1.4 y 24.1.6 y anexo IV; circulares 2 (C63) y 5 (C62, C100, C112, C121, C124, C125 y C127). Las filas de la matriz por artículo están en [docs/fuentes/cobertura_pliegos.txt](../../docs/fuentes/cobertura_pliegos.txt) y el detalle en [docs/fuentes/hallazgos/](../../docs/fuentes/hallazgos/) (01, 03 a 06, 09, 10, 12 a 14, 17 y 19).

Este módulo guarda la red y sus atributos; no cumple por sí mismo las obligaciones de mantenimiento (MAN), obras (OBR), tráfico (TRA), boletines (BOL), peaje (PEA), acceso abierto (ACC), bienes (BIE) ni publicación (WEB), que leen estos datos. La ubicación por ramal y km y su conversión a coordenadas son de la plataforma (REQ-PLA-007); acá se exige sobre la red real de las tres líneas.

Abreviaturas: UP, unidad de penalización del anexo IV (100 × peaje máximo vigente); DH, días hábiles administrativos con feriados nacionales; AC, Autoridad de Contralor (CNRT); TdP, toma de posesión; BCyL, Belgrano Cargas y Logística; PBCP, pliego de bases y condiciones particulares de cada línea (Belgrano, San Martín y Urquiza); PaN, paso a nivel; OdA, obra de arte; ADV, aparato de vía; OO y OP, obras obligatorias y optativas; RTV, Responsable Técnico de Vía.

### REQ-RED-001 · Alcance: solo los ramales del anexo I

- Fuente: PBCG 3.2.2.1 inc. 1 ap. a) y 2.1.1.85 a 2.1.1.87; circular 5, C62; contrato 6.2.1; PBCP de cada línea, art. 3.1 y anexo 1 («Ramales objeto de la Concesión»)
- Obligación: La concesión abarca los ramales y tramos del mapa y del listado de ramales del anexo I del PBCP de cada línea; los tramos que no figuran allí no forman parte de la concesión, salvo que el Concedente afecte otros bienes a pedido del concesionario
- Plazo y multa: Desde la firma; sin multa propia
- Criterio de aceptación: Cada tramo cargado guarda su origen (línea, página y fila del anexo I, o el acto de afectación posterior con fecha) y la carga rechaza un tramo sin origen; una ubicación por ramal y km que no cae en un tramo concesionado vigente a esa fecha se marca «fuera de la concesión» y los módulos que la reciben lo ven
- Etapa: 1
- Estado: pendiente

### REQ-RED-002 · Catálogo de ramales y tramos con progresivas

- Fuente: PBCP Belgrano anexo 1, p. 22; PBCP San Martín anexo 1, p. 24; PBCP Urquiza anexo 1, p. 21–22; técnico 25.3.7.10 («progresivas globales del ramal»)
- Obligación: Llevar por línea cada ramal y cada tramo entre estaciones con km desde, km hasta, longitud, número de vías, km-vía y su clasificación en operación o sin operación, referidos a las progresivas globales del ramal
- Plazo y multa: Transición (la red real tiene que estar cargada para la TdP); sin multa propia
- Criterio de aceptación: Importar los listados de ramales de las tres líneas deja un tramo por fila con todos sus campos; la longitud de cada tramo es la diferencia de sus progresivas en valor absoluto, y si difiere de la impresa en más de 1 m el tramo queda observado con las dos cifras; los tramos de un mismo ramal no se superponen y los huecos entre ellos se listan; los totales por línea (en operación, sin operación, km de ramal y km-vía) se calculan y se muestran junto a los impresos
- Etapa: 1
- Estado: pendiente

### REQ-RED-003 · Progresivas referenciales con versión

- Fuente: Técnico 24.1.3 (las progresivas son referenciales y la AC puede cambiarlas con la Inspección de Obra) y 25.3.7.10; técnico anexo III (progresivas descendentes en el ramal F1 de Belgrano)
- Obligación: Toda la documentación se refiere a las progresivas globales del ramal, que pueden cambiar durante la concesión por decisión de la AC
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Un cambio de progresivas de un tramo exige el acto que lo ordena y su fecha, y conserva la versión anterior; una ubicación guardada antes del cambio se sigue leyendo con la versión vigente a su fecha y se puede traducir a la nueva; un ramal con progresivas descendentes (km desde mayor que km hasta) se acepta con su sentido y da las mismas longitudes y búsquedas que uno ascendente; los km con separador de miles con punto o coma decimal se normalizan sin perder precisión (milésimas de km)
- Etapa: 1
- Estado: pendiente

### REQ-RED-004 · Control de la carga de los listados del pliego

- Fuente: Contrato 5.2.7 (información de BCyL «completa, verificable y utilizable», sin garantía de exactitud); hallazgos 09, 10, 12 y 13 (inconsistencias de los anexos)
- Obligación: Cargar los listados de la red que entrega el pliego sin dar por buenos sus errores: los totales de Belgrano (7.165,092 km frente a 7.480,563 km impresos) y de Urquiza (2.348,145 km frente a 2.739,934 km) no cierran, hay filas sin ramal, de longitud cero, con celdas vacías o desalineadas, y números repetidos
- Plazo y multa: Transición; sin multa propia
- Criterio de aceptación: La importación nunca corrige en silencio: cada fila rechazada u observada queda en un informe con el archivo, la página, la fila, el motivo (sin ramal, longitud cero, progresiva inválida, duplicado, superposición, celda vacía obligatoria) y el texto original; volver a importar el mismo archivo da el mismo resultado y no duplica tramos ni elementos
- Etapa: 1
- Estado: pendiente

### REQ-RED-005 · Estado operativo y situación de cada tramo

- Fuente: PBCP Belgrano anexo 1, p. 24 (operativo, ramal clausurado, tramo clausurado, clausurado por intrusiones); PBCP San Martín anexo 1, p. 22 y 26 (divisiones «en proceso de traspaso»); técnico anexo III, p. 521, 525 y 531 (sin circulación, sin operación, a la demanda), 2.3 («Vía Clausurada Transitoriamente») y 5.3.1 inc. 3; contrato 7.4; circular 5, C112
- Obligación: Registrar la situación de cada tramo y sus cambios: en operación, sin operación, sin circulación, a la demanda, clausurado (transitoria o definitivamente, con su causa) o en traspaso; los tramos no operativos a la TdP no tienen obligación de reabrirse salvo OO u OP, y rehabilitarlos es una Obra Adicional
- Plazo y multa: Permanente; sin multa propia (la suspensión de un ramal por 30 días seguidos o 60 alternos en un año la controla TRA)
- Criterio de aceptación: Cada tramo tiene una situación vigente con fecha desde, causa y acto; un tramo no operativo solo pasa a «en operación» con la habilitación de la obra que lo rehabilita registrada; la consulta de la situación a una fecha pasada devuelve la que regía ese día; cada cambio publica un evento con el tramo, la situación anterior y la nueva
- Etapa: 1
- Estado: pendiente

### REQ-RED-006 · Quién mantiene y quién gestiona la circulación en cada tramo

- Fuente: PBCP San Martín anexo 1, p. 24, notas 1 a 6 (Pilar–Cabred a cargo de SOFSA; Wheelwright–Melincué de NCA en traspaso; Albardón–Jáchal bajo ADIFSA; tramos de otras líneas); técnico anexo III, p. 523 («Según Mant. SOFSA»); PBCP Belgrano anexo 4 (acuerdos con SOFSE en Córdoba y Salta); contrato 21.1 y 21.2 (subcontratista de ramal)
- Obligación: Saber en cada tramo quién lo mantiene y quién gestiona la circulación: el concesionario, un subcontratista de ramal autorizado, el operador de pasajeros (SOFSE), otra concesión (NCA), ADIF u otra línea de BCyL
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Cada km de la red concesionada tiene exactamente un responsable de mantenimiento y uno de circulación vigentes (por defecto, el concesionario de la línea), con el instrumento que lo respalda y su vigencia; la consulta por ramal y km los devuelve; un tramo asignado a un subcontratista exige la autorización del Concedente registrada (REQ-RED-031); la autorización por recurso de la plataforma usa este dato para que un subcontratista vea solo sus ramales
- Etapa: 1
- Estado: pendiente

### REQ-RED-007 · Límites de la concesión y puntos de frontera

- Fuente: PBCP Urquiza anexo 1, p. 22, 28, 33, 34 y 45 (Concordia–Salto Grande, Paso de los Libres–Puente Internacional, troncal hasta Garupá km 582,400 y activos listados hasta Posadas km 598,199); PBCP Belgrano anexo 1, mapa (límite de concesión y de jurisdicción; ramal C14 a Socompa); circular 5, C62
- Obligación: Fijar dónde termina la concesión en cada ramal, incluidos los empalmes con otras redes y los pasos de frontera con Chile, Uruguay, Brasil y Paraguay
- Plazo y multa: Transición; sin multa propia. Los listados de Urquiza incluyen obras de arte y estaciones más allá de Garupá km 582,400, donde corta la tabla de ramales; se toma ese km como límite y lo que queda después como fuera de la concesión («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada límite es un punto ramal + km con su tipo (fin de concesión, empalme con otra red, frontera) y su fuente; un elemento importado más allá de un límite se carga marcado «fuera de la concesión» y aparece en el informe de la carga (REQ-RED-004); ningún tramo concesionado cruza un límite
- Etapa: 1
- Estado: pendiente

### REQ-RED-008 · Atributos por segmento con su propia partición

- Fuente: Técnico anexo III (≈427 filas en Belgrano, ≈104 en San Martín, ≈125 en Urquiza, con cortes propios); PBCP de cada línea, anexo 1 (activos lineales con otros cortes); técnico 25.3.7.9 (velocidades y carga por eje máximas por tramo)
- Obligación: Los atributos de la vía vienen con particiones distintas según el anexo (tramos de ramales, segmentos del anexo III, activos lineales); cada uno vale en su segmento ramal + km desde + km hasta
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Cada atributo (clase, velocidad, carga por eje, superestructura, intervención, régimen) se guarda como capa de segmentos independiente; dos segmentos vigentes de la misma capa no se superponen en un ramal; la consulta por ramal y km devuelve el valor de cada capa y «sin dato» donde la capa tiene un hueco; el listado de huecos por capa y por línea sale con sus km
- Etapa: 1
- Estado: pendiente

### REQ-RED-009 · Clase de vía por tramo: recibida, actual y exigida

- Fuente: Técnico anexo III, p. 511 a 531 (columnas «Clase de Vía Actual» y «Clase de Vía Concesionario» en Belgrano o «Clase de Vía Mínima de la Concesión» en San Martín y Urquiza; intervención Mant., ML, MP, Renov. y Vía Renovada), 26.2.6 y 26.4.5; PBCG 2.1.1.21 (Res. ex SGT 87/2019); contrato 9.2.1.1, 9.6.7 y 28.3.1.1 inc. 10; circular 5, C121, C124, C125 y C127
- Obligación: La clase que hay que alcanzar y mantener en cada tramo es la de la columna del anexo III que corresponde a la línea, cualquiera sea la recibida, con 2 años desde la TdP para alcanzarla; hasta entonces, y en los tramos con OO u OP comprometidas hasta su habilitación, se mantiene la clase recibida del inventario inicial; la clase actual del anexo III es la que corresponde a la velocidad del sector según la Res. 87/2019
- Plazo y multa: 2 años desde la TdP; penalidades del anexo IV por no alcanzar la clase y causal de resolución (28.3.1.1 inc. 10). Donde la clase exigida es menor que la actual (≈542 km en Belgrano y tres sectores de Urquiza), llegar a la exigida no se trata como degradación de la cláusula 9.2.3 («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada segmento guarda la clase recibida (inventario inicial), la actual por velocidad y la exigida, más el tipo de intervención; la clase exigida se toma de la columna que corresponde a la línea y no se puede editar sin un acto de la AC; dada una fecha, el sistema devuelve la clase meta del segmento (recibida antes de TdP + 2 años o mientras haya OO u OP comprometida sin habilitar; exigida después) y la brecha en km por línea; el segmento sin velocidad ni clase actual (por ejemplo, Circunvalar Santa Fe en obra) queda «sin dato» y no se cuenta como cumplido
- Etapa: 1
- Estado: pendiente

### REQ-RED-010 · Velocidad máxima y carga por eje vigentes por tramo

- Fuente: Técnico anexo III (velocidad del sector; toneladas por eje en San Martín y Urquiza), 25.3.7.9 y 26.5.2 (el RTV fija las prestaciones máximas de circulación); PBCP de cada línea, anexo 1 (tn/eje en activos lineales); anexo IV 5.2 («Aumento de carga y/o velocidad sin cumplir requisitos»)
- Obligación: Mantener la velocidad máxima y la carga por eje permanentes de cada tramo; subirlas exige cumplir los requisitos y contar con la decisión del RTV y la autorización que corresponda
- Plazo y multa: Desde la TdP; 10.000 UP por aumentar carga o velocidad sin cumplir los requisitos (anexo IV 5.2)
- Criterio de aceptación: Cada cambio de velocidad máxima o carga por eje de un segmento queda con fecha desde, el RTV que lo decide y su fundamento; un aumento sin la autorización registrada se rechaza; la consulta a una fecha devuelve el valor vigente ese día; las precauciones temporales no cambian este valor (son de BOL), pero la consulta devuelve las dos
- Etapa: 2
- Estado: pendiente

### REQ-RED-011 · Superestructura de la vía como línea de base

- Fuente: PBCP Belgrano anexo 1, p. 24; PBCP San Martín anexo 1, p. 26; PBCP Urquiza anexo 1, p. 24–25 («Listado de Activos Lineales»); técnico 26.2.6
- Obligación: Registrar por segmento el tipo de durmiente, las fijaciones, el perfil de riel, el largo de barra, el balasto, la carga por eje, los durmientes por km y la conservación declarada, que forman la línea de base de mantenimiento
- Plazo y multa: Transición; sin multa propia
- Criterio de aceptación: La importación conserva todos los campos de los activos lineales de cada línea; un valor no reconocido («No Informa», celda vacía) queda «sin dato» con el texto original; el listado de segmentos operativos con superestructura sin dato sale por línea con sus km, para relevarlos en la transición
- Etapa: 1
- Estado: pendiente

### REQ-RED-012 · Estaciones, apeaderos, puertos, patios y desvíos particulares

- Fuente: PBCP Urquiza anexo 1, p. 27–28 (estaciones, puertos y apeaderos con km); PBCP de cada línea, anexo 2 (estaciones con coordenadas); técnico 2.1.1.19 (patio ferroviario) y 5.5.1 inc. 7 y 8; reglamento operativo art. 14 y 310 (límites de patio)
- Obligación: Ubicar cada estación, apeadero, puerto y patio por ramal y km, con los límites de patio sobre la vía principal y los desvíos particulares con su estado de habilitación
- Plazo y multa: Transición; sin multa propia (la publicación de los desvíos habilitados es de WEB)
- Criterio de aceptación: Cada punto tiene tipo, nombre, ramal y km, y los patios sus km de inicio y fin de límite; un desvío particular tiene empalme (ramal y km), titular y fechas de habilitación y baja; la consulta «desvíos particulares habilitados a una fecha» devuelve solo los vigentes ese día; las coordenadas en grados, minutos y segundos del anexo 2 se convierten a decimales y se guardan junto a las originales
- Etapa: 1
- Estado: pendiente

### REQ-RED-013 · Inventario de pasos a nivel

- Fuente: PBCP Belgrano anexo 1, p. 25 y ss. («Listado de cruces ferroviales oficiales»); PBCP San Martín anexo 1, p. 35–77 (≈1.500, con tipo de protección); PBCP Urquiza anexo 1, p. 40–53 (≈576, sin tipo de protección); técnico 2.1.1.18, 27.10.1 y 27.10.4; anexo IV 5.3.3
- Obligación: Registrar cada paso a nivel con su ubicación, denominación, provincia, tipo (vehicular o peatonal, público o particular), protección (señalización pasiva, barrera manual, barrera automática, fonoluminosa), si está en zona urbana y las señales P.1 y P.3 que exige el pliego
- Plazo y multa: Transición; 1.000 a 15.000 UP según la falla (anexo IV 5.3.3), que controla MAN; las infracciones de barreras automáticas solo rigen en zona urbana
- Criterio de aceptación: Cada PaN tiene ramal, km, denominación, provincia, tipo, protección, zona urbana sí o no y presencia de P.1 y P.3; los datos que el anexo no trae (por ejemplo, la protección en Urquiza) quedan «sin dato» y salen en un listado para relevar; el listado de PaN de un tramo devuelve los que caen entre dos km; la protección y la zona se versionan con fecha para que MAN sepa qué régimen de multa aplica a cada día
- Etapa: 1
- Estado: pendiente

### REQ-RED-014 · Pasos no autorizados y acciones legales

- Fuente: Anexo IV 5.3.3 («Paso vehicular no autorizado: existencia sin haber iniciado acciones legales»); SO-PE-001 V.3.3.4 (cruce irregular); técnico 25.3.10.4 (antecedentes de habilitación y vigencia del cruce)
- Obligación: Distinguir los cruces autorizados de los no autorizados y, para cada paso vehicular no autorizado, iniciar y acreditar acciones legales
- Plazo y multa: Desde que se conoce el paso; 10.000 UP por paso vehicular no autorizado sin acciones legales iniciadas (anexo IV 5.3.3). Se trata el «cruce irregular» del SO-PE-001 como un paso no autorizado («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada cruce tiene condición legal (autorizado con su antecedente, no autorizado o sin dato); un paso vehicular no autorizado sin acción legal registrada (fecha, tipo y constancia) aparece en el listado de exposición con 10.000 UP; registrar la acción lo saca del listado; el cierre de un cruce irregular (REQ-SUC-032) lo da de baja con fecha y conserva su historia
- Etapa: 1
- Estado: pendiente

### REQ-RED-015 · Autoridad vial de cada paso a nivel

- Fuente: Técnico 27.10.3 y 27.10.4 (Dto. 747/1988: el ferrocarril mantiene la calzada hasta el borde de los durmientes y coloca las señales P.1 y P.3; puede reclamar el pago a cada autoridad vial) y 27.10.5–6 (coordinar con la autoridad vial local el cierre del paso)
- Obligación: Saber qué autoridad vial (nacional, provincial o municipal) corresponde a cada paso a nivel, para coordinar cierres y reclamar el pago de las señales
- Plazo y multa: Permanente; falta de la señal P.3: 2.500 UP (anexo IV 5.3.3, que también la muestra con 15.000 UP en pasos peatonales)
- Criterio de aceptación: Cada PaN vehicular tiene su autoridad vial o «sin dato»; el listado por autoridad vial devuelve los PaN con las señales P.1 y P.3 colocadas por el concesionario y la fecha de colocación, que es la base del reclamo de pago
- Etapa: 1
- Estado: pendiente

### REQ-RED-016 · Registro, relevamiento e inspección de los pasos a nivel en obra

- Fuente: Técnico 25.3.10.4 a 25.3.10.6 (Res. ex SETOP 7/1981, art. 10); proyecto ejecutivo en 1 año desde la TdP (técnico 2.1.1.26)
- Obligación: Para cada paso a nivel de los tramos de obra, generar el registro, relevamiento e inspección del art. 10 de la Res. 7/1981, buscar los antecedentes de habilitación y vigencia del cruce y reunir memoria de estado, relevamiento fotográfico, planillas, análisis normativo y tareas a realizar
- Plazo y multa: Con el proyecto ejecutivo, a 1 año de la TdP; sin multa propia (la omisión del proyecto ejecutivo es de OBR). Se exige en los PaN de los tramos con OO u OP; para el resto queda como ficha opcional («Interpretación: validar con el asesor»)
- Criterio de aceptación: Un PaN en un tramo con OO u OP no puede quedar «relevado» sin el registro, la planilla de inspección, al menos una foto con fecha y ubicación, los antecedentes de habilitación o la constancia de que no existen y la memoria de estado; cada documento queda con su huella (REQ-PLA-008)
- Etapa: 4
- Estado: pendiente

### REQ-RED-017 · Inventario de obras de arte

- Fuente: PBCP Belgrano anexo 1, p. 57–88; PBCP San Martín anexo 1, p. 28–33 (≈430); PBCP Urquiza anexo 1, p. 30–38 (≈297); técnico 2.1.1.15 y 25.3.12.1; anexo IV 5.3.1.1 (× 1,5 en obras de arte de tablero abierto) y 5.3.1.2
- Obligación: Registrar cada obra de arte (puente metálico o de hormigón, de tablero abierto o cerrado, alcantarilla, viaducto, túnel, puente a desnivel) con su km, luz o longitud, material, estado por componente (tramo, pilares, alas y estribos) y observaciones
- Plazo y multa: Transición; deficiencias estructurales sin medidas de prevención: 2.500 a 10.000 UP por obra de arte, × 1,5 si el tablero es abierto (anexo IV 5.3.1), que controla MAN
- Criterio de aceptación: Cada OdA tiene ramal, km, tipo, longitud o luz y material; un puente sin el dato de tablero abierto o cerrado sale en el listado para relevar, porque cambia la multa; los códigos de estado de los anexos (B, R, M, MB y los de Belgrano: EA, CB, FB, CR, ES) se guardan con su significado; las filas de «eje de estación» de Urquiza se usan como referencia y no se cargan como OdA
- Etapa: 1
- Estado: pendiente

### REQ-RED-018 · Calificación de cada obra de arte con fecha

- Fuente: Técnico 27.9.1 (calificación bueno, regular o malo según la NT-GVO-OA-001) y 26.2.6; PBCP San Martín anexo 1 (estados B, R, M y MB)
- Obligación: Cada obra de arte lleva una calificación de bueno, regular o malo que surge de la inspección y cambia con el tiempo
- Plazo y multa: Según la norma y lo que pida la AC; multa del anexo IV 5.3.1.2 (ver REQ-RED-017)
- Criterio de aceptación: La calificación se guarda con fecha, origen (inventario inicial o inspección) e inspector; la vigente a una fecha es la última anterior a ese día; la calificación del inventario inicial no se pisa; «MB» del anexo de San Martín se toma como «bueno» («Interpretación: validar con el asesor»: el pliego solo usa tres niveles) y se conserva el valor original
- Etapa: 1
- Estado: pendiente

### REQ-RED-019 · Otros activos de la infraestructura ubicados por ramal y km

- Fuente: Técnico 26.1.1 (superestructura, subestructura y terraplenes, obras de arte, pasos a nivel y pasos elevados, señalamiento, telecomunicaciones y energía, drenajes, instalaciones de apoyo a la operación), 25.4.1.2.11 y 27.10.9 (barreras automáticas en sincronismo con el señalamiento); PBCP de cada línea, anexo 7 (ADV, barreras automáticas)
- Obligación: El mantenimiento abarca toda la infraestructura; cada activo tiene que poder ubicarse en la red aunque el pliego no traiga su listado (aparatos de vía, señales, barreras, enclavamientos, pasos elevados, drenajes)
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Un activo se registra con su clase (de la taxonomía del 26.1.1), ramal y km (puntual) o km desde y hasta (lineal), y opcionalmente vinculado a otro (la barrera a su PaN, el ADV a su patio); una clase sin listado en el pliego aparece en el tablero de la carga con cero elementos y la marca «pendiente de relevamiento»
- Etapa: 1
- Estado: pendiente

### REQ-RED-020 · Jurisdicción de cada tramo

- Fuente: PBCP de cada línea, anexo 1 (mapa con «Límite jurisdicción»; provincia de estaciones, OdA y PaN en Urquiza) y anexo 2 (provincia de cada inmueble); SO-PE-001 V.1.2 y V.2.3 (avisos a las áreas de la jurisdicción, que usa SUC)
- Obligación: Saber en qué provincia, y cuando el dato exista en qué departamento o municipio, cae cada km de la red, para derivar avisos y coordinar con autoridades
- Plazo y multa: Transición; sin multa propia
- Criterio de aceptación: Cada km de la red concesionada cae en exactamente una provincia; la consulta por ramal y km devuelve la provincia (y el municipio si está cargado); un PaN u OdA cuya provincia en el anexo no coincide con la del tramo sale en el informe de la carga
- Etapa: 1
- Estado: pendiente

### REQ-RED-021 · Zonas de vía para el registro de inspecciones

- Fuente: Anexo IV 5.3.1 («Registro por zona» inexistente: 3.000 UP por mes; deficiente: 2.000 UP por mes); técnico anexo III y PBCP San Martín y Urquiza (divisiones)
- Obligación: Dividir la red en zonas sobre las que se lleva el registro de inspecciones de vía
- Plazo y multa: 3.000 UP por mes sin registro por zona y 2.000 UP por mes con registro deficiente (anexo IV 5.3.1), que controla MAN. El pliego no define la zona: se toma la división de cada línea como zona por defecto («Interpretación: validar con el asesor»)
- Criterio de aceptación: Cada km de la red operativa pertenece a exactamente una zona vigente; cambiar los límites de una zona deja la versión anterior con su fecha; un km operativo sin zona impide cerrar la carga y sale listado
- Etapa: 1
- Estado: pendiente

### REQ-RED-022 · Inventario de inicio congelado como línea de base

- Fuente: Contrato 6.1.4 a 6.1.6 (el informe inicial y los anexos 1, 2 y 3 del PBCP forman el inventario inicial), 9.6.7 y 1.1.1.78; técnico 26.2.6; circular 5, C125 (a) y (b)
- Obligación: En los 2 primeros años desde la TdP solo se sanciona lo que modifique las condiciones relevadas en los inventarios de inicio, por lo que el estado de la red a la TdP es la defensa del concesionario
- Plazo y multa: Al labrar el acta de TdP; sin multa propia (el escudo de los 2 primeros años depende de este registro)
- Criterio de aceptación: Al registrar el acta de TdP se congela una versión de toda la red (tramos, situación, clases, velocidades, superestructura, PaN, OdA y sus calificaciones) con su huella; ningún cambio posterior la modifica y un intento de editarla falla; la comparación entre el inventario de inicio y la red vigente a una fecha lista, por elemento, qué atributo empeoró y desde cuándo
- Etapa: 1
- Estado: pendiente

### REQ-RED-023 · Discrepancias para el informe inicial

- Fuente: Contrato 6.1.1, 6.1.3, 6.1.4 a 6.1.6 y 6.3.5; circular 2, C63; circular 5, C112
- Obligación: Durante la transición, el concesionario releva la red junto con BCyL y la CNRT y asienta en el informe inicial cada diferencia con lo informado y sus observaciones de estado; después de esa oportunidad no puede observar el estado de los bienes ni pedir su desafectación por disconformidad
- Plazo y multa: Transición (120 días); sin multa, pero lo que no se asiente se pierde
- Criterio de aceptación: Corregir un dato que vino del pliego deja el valor original, el nuevo, la fuente del relevamiento (acta, fotos con fecha y ubicación) y quién lo cargó; el listado de discrepancias por línea sale para el informe inicial; registrado el cierre del informe inicial, una nueva observación de estado sobre un elemento del inventario inicial se rechaza como fuera de término
- Etapa: 1
- Estado: pendiente

### REQ-RED-024 · Eje georreferenciado de la red real

- Fuente: Técnico 25.2.14.2 (planimetría en Gauss-Krüger POSGAR 07); PBCG 2.1.1.85 a 2.1.1.87 (mapa de la red); circular 5, C62 (capa geográfica a partir del anexo I); REQ-PLA-007
- Obligación: Contar con el trazado de cada ramal concesionado, limitado al anexo I, para expresar toda ubicación en coordenadas oficiales
- Plazo y multa: Transición; sin multa propia
- Criterio de aceptación: Cada tramo en operación tiene geometría del eje; la capa geográfica de la concesión se genera solo con los tramos del alcance vigente (REQ-RED-001); para cada estación con coordenadas del anexo 2 se calcula la distancia entre su posición y la que da su km sobre el eje, y las que superan el umbral configurado salen listadas para calibrar; las coordenadas se pueden pedir en POSGAR 07 (faja que corresponda) y en WGS 84
- Etapa: 1
- Estado: pendiente

### REQ-RED-025 · Puntos fijos cada 500 metros

- Fuente: Técnico 25.2.14.1 a 25.2.14.3 (marcas cada 50 m y progresiva cada 100 m; puntos fijos cada 500 m en POSGAR 07 y altimetría al cero del IGM, apoyados en los puntos fijos del IGN más cercanos)
- Obligación: En las obras, colocar puntos fijos inalterables cada 500 m referidos a POSGAR 07 y al cero del IGM
- Plazo y multa: Durante cada obra; sin multa propia (las penalidades de obra son de OBR)
- Criterio de aceptación: Un punto fijo exige ramal, km, coordenadas POSGAR 07 con su faja, cota y el punto del IGN de apoyo; en un tramo de obra se listan los intervalos de más de 500 m sin punto fijo; los puntos fijos se usan para calibrar el eje y la diferencia entre su km y su posición sobre el eje queda registrada
- Etapa: 4
- Estado: pendiente

### REQ-RED-026 · Empalmes y distancia sobre la red

- Fuente: PBCP de cada línea, anexo 1 (mapa con empalmes entre ramales y con otras redes; corredores del técnico anexo III); PBCP de cada línea, art. 7 (peaje en US$ por tonelada-km); circular 3, C51 (tonelada-km bruta); PBCP anexo 10 (toneladas-km útiles del RIGI)
- Obligación: El peaje y las TKU del RIGI se calculan con los km recorridos sobre la red, que cruzan ramales en sus empalmes
- Plazo y multa: Desde la TdP; sin multa propia (el cobro indebido o excesivo es de PEA)
- Criterio de aceptación: Cada empalme une dos ramales con el km de cada uno; la distancia entre dos ubicaciones (ramal y km) se calcula por el camino más corto sobre tramos en operación y devuelve los tramos que recorre y la suma de longitudes; con la red vigente a una fecha, la misma consulta da el mismo resultado aunque después cambien las progresivas
- Etapa: 2
- Estado: pendiente

### REQ-RED-027 · Régimen tarifario y de operación de cada tramo

- Fuente: Técnico anexo III, p. 521, 525 y 531 («Tarifa no Regulada por Operación Especial», «por limitación en la operación», «A la Demanda», «Sin circulación», «Sin operación»); contrato 13.3 (ramal C-14)
- Obligación: Registrar el régimen tarifario o de operación que el anexo III asigna a ciertos ramales, que PEA usa para cobrar
- Plazo y multa: Desde la TdP; sin multa propia
- Criterio de aceptación: Cada segmento tiene un régimen vigente (regulado por defecto) con fecha y fuente; la consulta por ramal y km lo devuelve; un segmento que figura a la vez con clase exigida y con «sin circulación» sale en el informe de la carga para revisar
- Etapa: 2
- Estado: pendiente

### REQ-RED-028 · Aptitud de cada tramo para el acceso abierto según su clase

- Fuente: Técnico 5.3.1 inc. 1 a 3 (clase 1: condiciones adicionales con aprobación previa del Concedente; clase 2 o superior: apta; no operativa a la TdP: sin obligación de reabrir); contrato 13.2.7
- Obligación: Las condiciones de acceso de un tramo dependen de su clase de vía y de si estaba operativo a la TdP
- Plazo y multa: Desde la TdP; sin multa propia (las restricciones indebidas al acceso son de ACC). Se usa la clase actual vigente a la fecha de la solicitud, no la exigida («Interpretación: validar con el asesor»)
- Criterio de aceptación: Dado un recorrido y una fecha, el sistema devuelve por tramo «apto», «con condiciones adicionales (requiere aprobación del Concedente)» o «no operativo, sin obligación de reabrir», con la clase y la situación que lo fundan
- Etapa: 2
- Estado: pendiente

### REQ-RED-029 · Condiciones de vía declaradas

- Fuente: Técnico 5.5.1 inc. 6 (declaración del estado de la red, restricciones temporales y programas de mantenimiento) y 5.5.2; anexo IV 5.2 («Incumplimiento a las condiciones de Vía declarada»)
- Obligación: Declarar el estado de la red (velocidad, carga por eje, clase, situación y restricciones vigentes) y cumplir lo declarado
- Plazo y multa: Desde la TdP; 500 UP por día de incumplimiento (anexo IV 5.2). Se compara lo declarado con lo vigente por tramo y por día («Interpretación: validar con el asesor»: el anexo no dice si la multa es por tramo)
- Criterio de aceptación: La declaración se genera desde la red vigente a una fecha de corte, con versión y huella, y regenerarla con el mismo corte da el mismo documento; si después cambia la velocidad, la carga o la situación de un tramo sin una declaración nueva, el tramo sale en el listado de diferencias con los días transcurridos y la exposición de 500 UP por día; la publicación en la web es de WEB
- Etapa: 2
- Estado: pendiente

### REQ-RED-030 · Secciones de bloqueo y puntos del itinerario de servicio

- Fuente: Anexo del STC, boletín de servicio 38 (el itinerario lista los sectores STC, sus secciones de bloqueo georreferenciadas, los puntos singulares y sus límites kilométricos); reglamento operativo art. 14, 116 y 310 (límites de patio; sectores sin cobertura de radio con los puntos que tienen teléfono al puesto de control)
- Obligación: Mantener los elementos del itinerario de servicio que usan el control de trenes y el centro de control: sectores, secciones de bloqueo, puntos singulares y sectores sin cobertura de radio
- Plazo y multa: Desde la TdP; sin multa propia
- Criterio de aceptación: Cada sección de bloqueo tiene sector, ramal, km desde y hasta y vigencia; dentro de un sector las secciones no se superponen ni dejan huecos, y una ubicación cae en exactamente una sección; los sectores sin cobertura tienen sus km extremos y los puntos con teléfono; cada cambio publica un evento para TRA y STC
- Etapa: 2
- Estado: pendiente

### REQ-RED-031 · Tope de subcontratación de ramales

- Fuente: Contrato 21.1.1 (subcontratar requiere autorización previa del Concedente; tope del 30 % de la red operativa a la TdP para administración, mantenimiento y gestión de tráfico; sin tope en red no operativa) y 21.1.4; anexo IV 5.5
- Obligación: No subcontratar ramales sin autorización ni por encima del 30 % de la red operativa a la TdP
- Plazo y multa: Desde la TdP; 20.000 UP por subcontratar sin autorización (anexo IV 5.5) y causal de resolución (28.3.1.1 inc. 14). El porcentaje se calcula en km de ramal, no en km-vía («Interpretación: validar con el asesor»)
- Criterio de aceptación: Los km operativos de cada línea a la TdP salen del inventario de inicio (REQ-RED-022); registrar un subcontrato de un ramal sin la autorización del Concedente lo deja como «no vigente»; uno que lleva los km subcontratados de red operativa por encima del 30 % se rechaza; los tramos no operativos a la TdP no suman al tope
- Etapa: 2
- Estado: pendiente

### REQ-RED-032 · Desafectación y afectación de tramos

- Fuente: Contrato 6.2.1 (el Concedente puede afectar otros bienes a pedido del concesionario), 6.3.1 a 6.3.7 (pedido de desafectación de bienes que no sirven, incluidos tramos no operativos sin interés, siempre que no haya pedido de Obra Adicional en curso; respuesta del Concedente en 30 días con intervención de ADIF o la AABE) y 7.4.1; circular 5, C62
- Obligación: Pedir la desafectación de los tramos que no sirven y registrar las afectaciones y desafectaciones que resuelva el Concedente
- Plazo y multa: Respuesta del Concedente en 30 días corridos (6.3.4); sin multa propia
- Criterio de aceptación: Un pedido de desafectación de un tramo con un pedido de Obra Adicional en curso se rechaza; el pedido abre un reloj de 30 días corridos para la respuesta del Concedente; una desafectación o afectación aprobada cambia el alcance (REQ-RED-001) desde la fecha del acto y conserva la historia; un tramo desafectado ya no se cuenta en los totales ni en la capa de la concesión desde esa fecha
- Etapa: 1
- Estado: pendiente

### REQ-RED-033 · La red a una fecha

- Fuente: Contrato 1.1.1.78 (el inventario se actualiza durante todo el plazo) y 4.1.1 inc. 15; anexo IV 5 (cada infracción se juzga con el estado de la red del día en que ocurre)
- Obligación: Mantener la red actualizada durante toda la concesión sin perder cómo era en cada momento
- Plazo y multa: Toda la concesión; sin multa propia
- Criterio de aceptación: Todo cambio de un tramo, segmento o elemento deja fecha de vigencia, acto o fundamento y autor, y queda en la auditoría de la plataforma; la consulta de la red a una fecha pasada devuelve exactamente lo que regía ese día; un cambio con vigencia retroactiva exige fundamento y queda marcado como tal
- Etapa: 1
- Estado: pendiente

### REQ-RED-034 · La red en el inventario anual y en el final

- Fuente: Contrato 24.1.4.1 inc. 4 y 6 (informe de estado de las vías e inventario general actualizado, dentro de los 120 días del cierre de cada ejercicio) y 24.1.6.1 inc. 3 y 6 (estado de vías y bienes e inventario final)
- Obligación: Incluir la red, con su estado, en el inventario general anual y en el final
- Plazo y multa: 120 días tras el cierre de cada ejercicio; 100 UP por día de demora y 1.000 UP por día si no se presenta (anexo IV 5.5); incompleto cuenta como no presentado
- Criterio de aceptación: La parte de red del inventario se genera desde la red vigente al cierre del ejercicio, con plantilla versionada y fecha de corte (REQ-PLA-009); trae por línea los totales de km por situación y por clase, la cantidad de PaN y OdA por calificación y los cambios del ejercicio con su acto; regenerarla con el mismo corte da el mismo resultado
- Etapa: 4
- Estado: pendiente

### REQ-RED-035 · Ficha de una ubicación por ramal y km

- Fuente: Técnico 9.2.1 inc. 2 (visualización consolidada) y 25.3.7.10; REQ-PLA-007
- Obligación: Que cualquier módulo pueda saber qué hay y qué rige en un punto de la red
- Plazo y multa: Permanente; sin multa propia
- Criterio de aceptación: Dados un ramal, un km y una fecha (o una coordenada, que se proyecta al eje), la consulta devuelve el tramo, si está dentro de la concesión, la situación, los responsables de mantenimiento y circulación, la clase (recibida, actual, exigida y meta), la velocidad y la carga por eje, la provincia, la zona y los PaN, OdA y estaciones a menos de la distancia pedida, con sus km
- Etapa: 1
- Estado: pendiente
