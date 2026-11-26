# 10 · PBCP Línea Belgrano (PLIEG-2026-79596208-APN-ST#MEC): relevamiento para software

**Fuente:** `lectura/10_PBCP_LB_cuerpo_inmuebles_material_obras.txt`. El documento tiene 436 páginas más la hoja de firmas (p. 437).
**Tramos leídos:** p. 1 a 24, 97 a 108, 251 y 252, y 361 a 437. Leí el cuerpo y los textos de los anexos completos y de punta a punta. En los listados (ramales, activos lineales, inmuebles, vehículos, material rodante y vagones) relevé la estructura, los campos y las cantidades. Los conteos los hice con scripts sobre el texto extraído.
**Fuera del paquete:** p. 25 a 96 (cruces y obras de arte), p. 109 a 250 (escaneadas) y p. 253 a 360 (convenios colectivos).

Códigos de módulo: M1 sucesos · M2 boletines · M3 tráfico · M4 acceso abierto · M5 peaje y facturación · M6 mantenimiento de vía · M7 obras · M8 bienes e inmuebles · M9 SGSO · M10 regulatorio · M11 web · M12 personal · M13 finanzas, garantías y fideicomiso · M14 ambiente · M15 material rodante · M16 TI · M17 normativa externa · M18 oferta.

> Observación general: el cuerpo del PBCP ocupa solo 6 páginas (arts. 1 a 16). Casi todo son montos y remisiones al PBCG, al Contrato de Concesión y al PET. En mi paquete **no aparece ninguna penalidad, multa, informe periódico ni plazo con días contados**. Esas obligaciones están en el PBCG, en el contrato y en el PET. El aporte más fuerte de este pliego para el software son los **datos maestros**: red, vía, inmuebles, flota, material rodante y obras con cómputos. También el **cálculo del RIGI (anexo 10)**, que exige medir las TKU de forma auditable y repartir ingresos y egresos.

---

## 1. Cuerpo del PBCP (p. 1 a 6)

| ID | Art. | p. | Qué exige o contiene | Cita (máx. 30 palabras) | Plazo o frecuencia · destinatario | Penalidad | Módulo | Formato, sistema o norma |
|---|---|---|---|---|---|---|---|---|
| LB-01 | Portada | 1 | Licitación Pública Nacional e Internacional N° 504/2-0004-LPU26: concesión de vías e inmuebles aledaños de las líneas Belgrano, San Martín y Urquiza, más venta de material rodante. Este pliego es el de la Línea Belgrano. | — | — | — | M18 | Documento GDE PLIEG-2026-79596208-APN-ST#MEC |
| LB-02 | Índice | 2 | Índice: arts. 1 a 16 y anexos 1 a 10 (ver §2). | — | — | — | M18 | — |
| LB-03 | 1.1 | 3 | Objeto: concesión de vías e inmuebles aledaños **por peaje** para ejecutar Obras Obligatorias y Optativas, prestar Administración y Mantenimiento y Gestión de Tráfico y, eventualmente, adquirir el Lote de Material Rodante. | "destinada a la ejecución de las Obras Obligatorias y Optativas, así como a la prestación de los servicios de Administración y Mantenimiento y de Gestión de Tráfico" | Toda la concesión | — | M3, M5, M6, M7, M8, M15 | Complementa al PBCG |
| LB-04 | 2.1 y 2.2 | 3 | Los términos definidos y las pautas de interpretación son los de los arts. 2.1 y 2.2 del PBCG. | — | — | — | M17, M18 | Glosario del PBCG, a usar como base del modelo de datos |
| LB-05 | 3.1 | 3 | Bienes Transferidos. Anexo 1: mapa, ramales y estado preliminar de las Vías. Anexo 2: Inmuebles Aledaños del área operativa, afectados o no al uso ferroviario, con estado "preliminar y tentativo". Anexo 3: vehículos y máquinas viales. | "junto con la descripción preliminar y tentativa sobre su estado" | Al transferir | — | M8, M6 | Los datos son preliminares. Implicación: al tomar posesión habrá que relevar el inventario y conciliarlo, con fecha y responsable |
| LB-06 | 3.2 | 3 | Se agrega como anexo 4 el listado de convenios, contratos y acuerdos vigentes sobre los Bienes Concesionados. | — | — | — | M8, M4, M10 | Ver §6: no incluye contratos de software |
| LB-07 | 4.1 | 3 | El anexo 5 trae información preliminar del Personal de la Concesión: cantidad de trabajadores, contribuciones, aportes, servicios asistenciales, fondos compensadores y convenios colectivos. | "cantidad de trabajadores, contribuciones, los aportes, los servicios asistenciales, los fondos compensadores y los convenios colectivos" | — | — | M12 | CCT de La Fraternidad y de Unión Ferroviaria (anexo 4). El contenido del anexo 5 no está en mi paquete |
| LB-08 | 5.1 y 5.2 | 3 | Lote de Material Rodante a la venta: sub-anexo 6.1. Personal del Material Rodante: sub-anexo 6.2. | — | — | — | M15, M12 | — |
| LB-09 | 5.3 | 3 | Precio de venta del material rodante: **US$94.393.200**. | "El precio de venta del Material Rodante será de Dólares noventa y cuatro millones trescientos noventa y tres mil doscientos" | Solo aplica si se compra el lote. El sub-anexo 6.2 lo llama "Oferta B" | — | M15, M13, M18 | Monto en USD |
| LB-10 | 6.1 | 4 | El Adjudicatario puede cobrar del **Fideicomiso hasta US$78.500.000** para financiar en parte las Obras Obligatorias, en los términos del Contrato. | "derecho a percibir del Fideicomiso, para el financiamiento parcial de la ejecución de las Obras Obligatorias, hasta la suma total de Dólares setenta y ocho millones quinientos mil" | Según el Contrato · Fideicomiso | — | M13, M7 | Implicación: seguir los desembolsos por obra con el % de incidencia del anexo 7. Ojo con la discrepancia de §14 |
| LB-11 | 7.1 | 4 | **Peaje Máximo Piso: 0,00755 US$/tn-km.** | "El Peaje Máximo Piso será de Dólares setecientos cincuenta y cinco cienmilésimas por tonelada kilómetro (0,00755 US$/tn-km)" | — | — | M5, M3, M4 | La unidad es la tonelada-kilómetro en USD. Hay que registrar toneladas y km por tren y por operador para facturar |
| LB-12 | 7.2 | 4 | **Peaje Máximo Tope: 0,02163 US$/tn-km.** | "(0,02163 US$/tn-km)" | — | — | M5 | Hacen falta tarifas parametrizables con validación entre piso y tope, y conversión de moneda |
| LB-13 | 8.1 | 4 | Garantía de Mantenimiento de Oferta: US$8.600.000. | — | Con la oferta · Oferentes | — | M18, M13 | — |
| LB-14 | 9.1 | 4 | Garantía de Primera Fase: US$8.600.000 más el puntaje de Obras Optativas multiplicado por 100.000, en USD. Es condición previa a la firma del Contrato. | "Más el equivalente en Dólares al puntaje obtenido por Obras Optativas multiplicado por cien mil (100.000)" | Antes de firmar · Adjudicatario | — | M13, M18 | El monto se calcula con el puntaje del anexo 9 |
| LB-15 | 10.1 | 4 | Garantía de Segunda Fase: US$30.000.000. Hay que integrarla antes de que se devuelva la de Primera Fase. | "como condición previa a la que se restituya la Garantía de la Primera Fase Contractual" | Al pasar de fase · Adjudicatario | — | M13 | Implicación: registro de garantías con su vigencia, la fase, el reemplazo y la devolución |
| LB-16 | 11.1 | 4 | Garantía de Impugnación: US$860.000, condición para que se admita una impugnación al dictamen del Sobre 1 o del Sobre 2. | — | Al impugnar | — | M18 | El texto dice "Adjudicatario", donde por lógica correspondería "Oferente" |
| LB-17 | 12.1 y 12.2 | 4 y 5 | Requisitos financieros para Ofertas A: patrimonio neto de US$86.000.000, índice de solvencia (activo total / pasivo total) ≥ 1 e índice de liquidez (activo corriente / pasivo corriente) ≥ 1, según los estados contables. | "el cociente entre el activo total y el pasivo total que surja de los estados contables" | Con la oferta | — | M18, M13 | Cálculo de índices |
| LB-18 | 12.3 | 5 | Ofertas B: patrimonio neto de US$93.500.000, con los mismos índices. | — | Con la oferta | — | M18 | — |
| LB-19 | 13.1 y 13.2 | 5 | Experiencia en ejecución, rehabilitación, renovación o mantenimiento de obras sobre un **trazado longitudinal continuo**, por un acumulado de al menos US$150.000.000, en una o varias obras dentro de los 10 años del art. 10.3.3 del PBCG. | "experiencia en la ejecución, rehabilitación, renovación o mantenimiento de obras de infraestructura sobre un trazado longitudinal continuo" | Con la oferta | — | M18 | Art. 10.3.3 del PBCG |
| LB-20 | 13.3 | 5 | Los montos en otras monedas se pasan a USD al tipo de cambio vendedor de la fecha de firma del contrato o, si no hay, de la fecha de fin de obra, según el banco central del país de origen. | "tipo de cambio vendedor vigente a la fecha de firma del contrato o, en su defecto, a la fecha de finalización de la obra" | Con la oferta | — | M18, M13 | Fuente: banco central o autoridad monetaria |
| LB-21 | 14.1 | 5 | Capital social mínimo de **$30.000.000**, condición previa a la firma. Si además actúa como Operador Ferroviario, necesita el capital adicional que fije la Ley Aplicable. | "deberá contar con un capital social adicional equivalente al requerido por la Ley Aplicable a esos efectos" | Antes de firmar | — | M13, M10, M4 | "Ley Aplicable", sin norma precisa citada |
| LB-22 | 15.1 | 5 | El anexo 7 lista **todas** las Obras Obligatorias que el Concesionario deberá ejecutar durante la Concesión (art. 3.2.2.1 inc. 5 del PBCG). | "el listado de la totalidad de las Obras Obligatorias que el Concesionario deberá ejecutar durante la Concesión" | Durante la concesión. Los plazos no están en este pliego | — | M7 | El texto trae un error de edición: "anexo 7Error! Reference source not found." |
| LB-23 | 16.1 | 5 | El anexo 8 lista las Obras Optativas a las que el Oferente puede comprometerse (art. 2.1.1.98 del PBCG). | — | En la oferta | — | M7, M18 | — |
| LB-24 | 16.2 | 5 y 6 | **Planilla de Cotización** (anexo 9, Renglón 1, art. 2.1.1.116 del PBCG). Debe indicar las Obras Optativas comprometidas, el plazo para terminarlas y el puntaje resultante. | "(i) las Obras Optativas que se compromete a realizar; (ii) el plazo en que se compromete a culminarlas y (iii) el puntaje resultante" | Con la oferta | — | M18, M7, M13 | Formato: la planilla del anexo 9, que en el paquete no tiene texto. Implicación: los plazos ofertados pasan a ser hitos contractuales a seguir en M7, y el puntaje fija la garantía de LB-14 |

---

## 2. Índice de anexos del PBCP y qué contiene cada uno

| Anexo (índice p. 2) | Ubicación en el PDF | Contenido según el texto | ¿Software o sistemas? |
|---|---|---|---|
| 1 · Mapa de la Línea | Portada en p. 7. Contenido en p. 18 a 24, y p. 25 a 96 fuera del paquete | "Mapa de la Red" (p. 19 a 21, imagen), "Ramales Objeto de la Concesión" (p. 22, tabla) y "Listado de Activos Lineales" (p. 23 y 24) | No |
| 2 · Listado de Inmuebles Aledaños | Portada en p. 8. Listado en p. 97 a 101; la p. 97 arranca sin encabezado, así que la lista puede empezar antes | Estaciones e inmuebles con ramal, provincia, estado, coordenadas, superficies, galpones y usurpaciones | No |
| 3 · Vehículos y Maquinaria Viales | Portada en p. 9. Contenido en p. 102 a 105 | 105 vehículos de calle y 31 máquinas viales | No |
| 4 · Convenios y Contratos Vigentes | Portada en p. 10. Índice propio en p. 106 y 107. Contenido en p. 108 a 360 | 7 instrumentos: 4 acuerdos de circulación de trenes de pasajeros, el alquiler de predios colaterales y 2 CCT | **No hay ningún contrato de software, licencias, telecomunicaciones, sistemas, SAP, STC ni servicios informáticos** (ver §6) |
| 5 · Personal de la Concesión | Portada en p. 11 | El contenido no aparece en mi paquete | — |
| 6 · Material Rodante (6.1 Lote; 6.2 Personal del MR) | Portadas en p. 12 y 13. 6.1 en p. 361 a 414; 6.2 en p. 415 y 416 | Vagones (1.532) y locomotoras (41) con estado, ubicación y valor. Personal transferible: 281 | No. Se mencionan cargos de telecomunicaciones (personal), no contratos |
| 7 · Obras Obligatorias | Portada en p. 14. Contenido en p. 417 a 426 | 8 obras (LGB 1 a 8) con su % de incidencia sobre el Fideicomiso y cómputos por tramo | No |
| 8 · Obras Optativas | Portada en p. 15. Contenido en p. 427 a 430 | 50 obras optativas (LGB1 a LGB50) por tramo | No |
| 9 · Planilla de Cotización | p. 16 | **Sin texto**: la página está en blanco o es una imagen | — |
| 10 · Criterio de imputación de los incentivos del RIGI | Portada en p. 17. Contenido en p. 431 a 436 | Línea Base Operativa en TKU, Porción Incremental, Porcentaje de Apropiación RIGI e imputación de ingresos y egresos. Es común a las tres líneas | No hay contratos, pero exige un **sistema de medición y asignación auditable** |

Las portadas de los anexos de contenido usan números romanos (Anexo I, III, IV, VI.2, VII, VIII y X), mientras el índice usa arábigos.

---

## 3. Anexo 1: red, ramales y activos lineales (p. 18 a 24)

| ID | p. | Contenido | Campos y cantidad | Uso posible en el sistema | Módulo |
|---|---|---|---|---|---|
| LB-25 | 18 a 21 | Portada del "Anexo I", "Mapa de la Red" y "Ramales Objeto de la Concesión". Son mapas en imagen; solo se extraen los títulos (la p. 20 no tiene texto). | — | Capa base del mapa: habrá que digitalizar los límites de la red | M8, M11, M3 |
| LB-26 | 22 | Tabla "Ramales objeto de la Concesión", trocha angosta. | Columnas: Ramal, Tramo ("Entre"), De Km, A Km y Longitud, separada en **en operación** o **sin operación**. Unas 62 filas (ramales A, A2, A4, A7, A10, C, C3, C6, C7, C8, C9, C11, C12, C13, C14, C15, C16, C18, C21, C25, C28, C31, C32, CC, CC2, CC3, CC4, CC7, CC12, F, F1, F2, F4, F7, F23, F25, G, G6, Nueva Traza y empalmes). Totales: **4.166,919 km en operación y 2.998,173 km sin operación** (suman 7.165,092), y además figura "7480,563" como total. Nota: "Ramal parcialmente ejecutado. A finalizar como obra obligatoria." | Maestro de ramales y tramos con progresivas (referencia lineal). Base para el peaje en tn-km (km por tramo), la programación de tráfico, el mapa y el estado operativo | M3, M5, M6, M8 |
| LB-27 | 24 | "Tipo de Activo: Listado de Activos Lineales – Línea: General Belgrano". | Columnas: Línea, Vía, Tramo, Prog. Inicio, Prog. Fin, Situación de Circulación, Longitud, Tipo Durm., Fijaciones, Perfil Riel, Long. Barra, Tipo Balasto y Tn/Eje. Unos 63 tramos y unos 104 subsegmentos con superestructura (83 de madera y 21 de hormigón). Situación: Operativo (50), Ramal Clausurado (9), Tramo Clausurado (3), "Clausurado por Intrusiones" (1, acceso a Puerto Rosario). Carga por eje: 14,5; 17; 20 y 22 t. Fijaciones: tirafondo, clavo, Pandrol, Vossloh W14/W21 y Pandrol Fast Clip. Rieles de 25 a 50,6 kg/m y UIC54E1. Balasto: piedra, piedra colmatada, ripio y tierra. Barra: 10 a 50 m o RLS | Línea base de la superestructura para mantenimiento de vía (M6), restricciones de carga por eje y circulación (M3), seguimiento de obras (M7) y parámetros de capacidad del RIGI. Las "intrusiones" se cruzan con las ocupaciones de M8 | M6, M3, M7, M8 |

---

## 4. Anexo 2: Inmuebles Aledaños (p. 97 a 101)

| ID | p. | Contenido | Campos y cantidad | Uso posible | Módulo |
|---|---|---|---|---|---|
| LB-28 | 97 a 101 | Listado de estaciones e inmuebles. No hay encabezado de columnas en el paquete; la p. 97 empieza directamente con registros. | Campos que se deducen: Nombre (estación o km), Línea (BELGRANO), Ramal, Provincia, Estado (OPERATIVO / NO OPERATIVO), **coordenadas en grados, minutos y segundos (lat S, long W)** y descripción libre. **238 registros** en p. 97 a 101: 126 operativos y 112 no operativos. Por ramal: C 43, C25 34, C14 31, C15 29, CC 21, CC12 20, C8 15, C18 15, C12 14, C13 7, F2 6, C7 2, C16 1. Por provincia: Salta 117, Tucumán 54, Formosa 27, Santiago del Estero 17, Jujuy 16, Santa Fe 6, Chaco 1 | Inventario de inmuebles georreferenciado y mapa (hay que convertir las coordenadas a decimales) | M8, M11 |
| LB-29 | 97 a 101 | Descripción del inmueble. | "SUPERFICIE TOTAL … M2" en unos 77 registros (de 9.200 a 1.670.000 m²). "GALPON … M2" con unas 68 menciones. "PLANTA DE SILOS" (10), "TALLERES" (Güemes, 386.000 m²), "VIVIENDAS" o "VIVIENDAS REFUGIO" (ramal C14 a Socompa). "ZONA DE VIA" o "ZONA DE VIA Y EDIFICIO DE ESTACION" (151). **"USURPACIONES VARIAS" en 68 registros.** "FALTA PLANO" (5, ramal C14). "SIN PRESICIONES" (1, Empalme San Carlos) | Registro de **ocupaciones y usurpaciones** por inmueble, con estado, gestión, denuncias y regularización. Faltantes de planos (relevamiento). Superficies alquilables (cruce con el alquiler de predios del anexo 4). Galpones, silos y talleres como activos | M8, M5, M10 |

---

## 5. Anexo 3: vehículos y máquinas viales (p. 102 a 105)

| ID | p. | Contenido | Campos y cantidad | Uso posible | Módulo |
|---|---|---|---|---|---|
| LB-30 | 103 y 104 | "VEHICULOS DE CALLE". | Campos: Línea, Patente, Marca, Modelo, Año y Tipo. **105 vehículos**: 38 camionetas, 22 camiones, 17 camiones bivíales, 15 autos, 6 camiones con hidrogrúa, 3 camionetas bivíales, 2 semirremolques, 1 camión volcador y 1 utilitario. Marcas: Iveco 44, Volkswagen 32, Chevrolet 12, Toyota 9, Nissan 4 y otras. Años de 1975 (un Fiat 673N) a 2019; la mayoría de 2017 y 2018 | Inventario de flota de apoyo con patente, vencimientos (VTV, seguros, patentes), asignación a cuadrillas y mantenimiento. Los vehículos bivíales también operan sobre la vía y requieren control de circulación | M8, M6, M13, M3 |
| LB-31 | 105 | "MAQUINAS VIALES". | Resumen por modelo, sin número de serie: CAT 140K (2), CAT 320 D2 (3), CAT 966H (9), CAT D6R (5), CAT M317 D2 (10), New Holland B95B (1) y NH L225 (1). **Total: 31** | Inventario de equipos (falta identificar cada unidad) y asignación a obras y mantenimiento | M8, M6, M7 |

---

## 6. Anexo 4: convenios y contratos vigentes (p. 106 a 108; 251 y 252)

| ID | p. | Instrumento | Contenido y uso | Módulo |
|---|---|---|---|---|
| LB-32 | 107 | 1. Acuerdo Marco para la Circulación de Trenes de Pasajeros entre BCyL y SOFSA, del 23/5/2014 (p. 2 del anexo) | Circulación de operadores de pasajeros sobre la red de cargas. Hace falta un registro de operadores, acuerdos y franjas | M4, M3 |
| LB-33 | 107 | 2. Acuerdo específico de circulación de pasajeros en Córdoba: tramos Bv. Los Granaderos (km 648.952) a Alta Córdoba (km 723.805) del Ramal CC, y Bv. Los Granaderos a Córdoba Mitre (km 4.445) del Ramal CC7. Registro de Convenios N° 209 del 20/5/2014 (p. 13) | Acuerdo con tramos y progresivas definidos: se modela como acuerdo de acceso por tramo | M4, M3 |
| LB-34 | 107 | 3. Acuerdo específico de pasajeros regionales de Salta. Registro de Convenios N° 2162 del 18/3/2025 (p. 26) | Ídem | M4, M3 |
| LB-35 | 107 | 4. Acuerdo específico de pasajeros regionales del Chaco. Registro de Convenios N° 2163 del 18/3/2025 (p. 119) | Ídem | M4, M3 |
| LB-36 | 107 | 5. "Alquiler de Predios Colaterales Línea Belgrano" (tabla en la p. 141 del anexo, unas p. 248 del PDF, fuera del paquete) | Contratos de alquiler que se ceden: registro de locaciones, vencimientos, cánones y facturación | M8, M5, M13 |
| LB-37 | 107 | 6. CCT Sindicato La Fraternidad–BCyL, del 26/5/2015 (p. 142). 7. CCT Unión Ferroviaria–Línea de Cargas General Belgrano, del 1/3/2015 (p. 194) | Base de las categorías, funciones y condiciones del personal | M12 |
| LB-38 | 107 | **Conclusión: el anexo 4 no incluye ningún contrato de software, licencias, telecomunicaciones, sistemas, SAP, STC ni servicios informáticos.** Los 7 instrumentos son 4 acuerdos de circulación de pasajeros, 1 de alquiler de predios y 2 CCT | Ningún contrato informático pasa al concesionario por este anexo, así que el sistema propio no compite con contratos cedidos. La tabla de alquileres (p. 141 del anexo) no se pudo leer | M16, M8 |
| LB-39 | 108 | Página sin texto | — | — |
| LB-40 | 251 | Fragmento del CCT de La Fraternidad (texto OCR con errores). **Conductor**: "habilitado por la Autoridad de Aplicación", con condiciones psicofísicas exigidas. Confecciona el **"libro de a bordo"** y el **"informe del conductor"** (art. 30 del convenio) y responde por la veracidad de los datos. Ante fallas pide instrucciones a la "oficina de Control" por el "sistema de comunicación". Cumple el Reglamento Interno Técnico Operativo y los Manuales de Seguridad Operativa | Cita: "Confeccionará el 'libro de a bordo' del cual está provisto la unidad, y el 'informe del conductor' que determine la Empresa". Uso: libro de a bordo e informe del conductor digitales, novedades de material y vía, comunicación con el centro de control y registro de habilitaciones | M12, M15, M3, M1, M9 |
| LB-41 | 252 | **Auxiliar de Conductor**: revisa los libros de a bordo, informa "en forma inmediata" los reportes de seguridad operativa y, ante accidente, fallo técnico o incidencia que afecte el tráfico, transmite los avisos a la oficina que corresponda. Asiste al inspector de conducción en el **"listado de vigencia de los certificados de aptitud física"** y en el seguimiento de las reparaciones pedidas. **Ayudante de Conductor Habilitado**: habilitado por la Autoridad de Aplicación; recibe e informa novedades de circulación y de comportamiento del material; da instrucciones por radio o señales | Cita: "asistir al inspector de conducción en el mantenimiento actualizado del listado de vigencia de los certificados de aptitud física del personal de conducción". Frecuencia: inmediata (reportes de seguridad) y continua (vigencias). Uso: vencimientos de aptitud psicofísica y habilitaciones, reportes inmediatos (alimentan M1 sucesos), seguimiento de reparaciones y capacitación | M12, M1, M9, M15 |

---

## 7. Sub-anexo 6.1: Lote de Material Rodante (p. 361 a 414)

| ID | p. | Contenido | Campos y cantidad | Uso posible | Módulo |
|---|---|---|---|---|---|
| LB-42 | 361 y 362 | Resumen de vagones: **"Cantidad total: 1532 – Valor: US$ 63.913.800"**. | Por familia, con modelo, estado (Bueno o Regular) y cantidad del "Lote 1". Cerealeros 839 (US$43.560.800), Cubiertos 246 (US$4.283.000), Plataformas 149 (US$5.574.000), Tanques 28 (US$439.200), Tolvas 170 (US$5.156.800) y Borde Alto 100 (US$4.900.000). Estado total: 1.229 buenos y 303 regulares. Modelos: X75, 75, X64, X64P, 77, 15, 17, 13, 49, 42, 19, 1, 64, 61, 60, 9, 80, 3, 93, 82, 86, 72, X73, X54B, 51 y 53 | Maestro de flota de vagones por tipo, modelo y estado, con su valuación | M15, M8, M13 |
| LB-43 | 363 | "Lote 1 – Listado de locomotoras por flota". | G22 (13: LO7703 a LO7775), GT22 (8: LO9707 a LO9752) y CRRC (20: LO9780 a LO9799). **Total: 41** | Maestro de locomotoras | M15 |
| LB-44 | 364 a 404 | Una ficha por locomotora (41 fichas, una por página). | Campos: Locomotora N°, Línea, Marca (General Motors o CMEC CRRC), Modelo (G22 CU, GT22 CU, Ziyang CDDR6A1 o CDD6A1), País de origen, Estado/Condición (6 muy buenas, 31 buenas y 4 regulares), **Km recorridos y Fecha para el próximo mantenimiento, ambos VACÍOS en las 41 fichas**, Ubicación (Alta Córdoba, Güemes, Timbúes, General Pinedo, Sorrento, Pampa del Infierno, Retiro Norte, Devoto, Cerana Terminal 6, S.A. de los Cobres y otras) y Posible recuperación (SI en las 41) | El estado de mantenimiento no viene con el lote. El sistema de talleres tendrá que **relevar y cargar el kilometraje y los ciclos de mantenimiento** desde el día cero, además de la ubicación de cada unidad | M15, M3 |
| LB-45 | 405 a 414 | Detalle vagón por vagón de **Cerealeros, Cubiertos y Plataformas**. | Campos: CT (modelo), NRO_VAGON, CONDICION y VALOR. **1.234 filas**, cuyo valor suma US$53.417.800 y coincide con el resumen. Valores unitarios: X75, X64 y X64P en estado bueno, US$82.400. Cerealeros 75 y 77: US$21.400 buenos y 17.600 regulares. Cubiertos: 18.100 y 14.900. Plataformas: 13.200 y 10.800. **Tanques, tolvas y borde alto (298 vagones) no tienen detalle por número en el paquete.** En el texto extraído hay **114 números de vagón X75 repetidos** | Importación del maestro con validación de duplicados. Base de valuación para la compra y la contabilidad del activo | M15, M13, M8 |

Cálculo propio: precio total del lote (US$94.393.200) menos vagones (US$63.913.800) da US$30.479.400, que correspondería a las locomotoras. El pliego no lo explicita.

---

## 8. Sub-anexo 6.2: Personal del Material Rodante (p. 415 y 416)

| ID | p. | Contenido | Campos y cantidad | Uso posible | Módulo |
|---|---|---|---|---|---|
| LB-46 | 416 | "PERSONAL INCLUIDO EN LOTE DE MATERIAL RODANTE (OFERTA B) DE LA LÍNEA BELGRANO". | Campos: Categoría, costo promedio anual (US$), antigüedad promedio y cantidad. **Total: 281 personas**, con costo promedio de US$29.476 y 11 años de antigüedad promedio. Fuera de convenio: 6 (Subgerente Transporte Belgrano, Jefe de CCT BEL, Jefe Base Buenos Aires, Coordinador de Granos y otros). **La Fraternidad: 250** (174 conductores, 59 ayudantes, 2 ayudantes habilitados, 3 inspectores de conducción, 6 inspectores técnicos y 6 instructores técnicos). **Unión Ferroviaria: 25**: 4 "Aux. Operador CCT/CCPT (CLC)", **9 de telecomunicaciones** (B15, B16 y B17 "Telecomunicaciones – TO"), 1 Oficial 1ra TO y 11 administrativos o de almacén | Legajos, categorías CCT, costos y antigüedad. La sigla CCT (centro de control) no está definida en el paquete. Indica que en la Oferta B el comprador recibe personal de conducción, control y telecomunicaciones | M12, M3, M16 |

---

## 9. Anexo 7: Obras Obligatorias (p. 417 a 426)

**LB-47 (p. 418).** "Listado de Obras Obligatorias Línea General Belgrano", con su "Incidencia sobre el Monto del Fideicomiso" (suma 100,00%):

| Obra | Descripción | Incidencia |
|---|---|---|
| LGB 1 | Ramal CC: mejoramiento liviano de vías, pasos a nivel y ADV, San Francisco a El Tío | 6,02% |
| LGB 2 | Ramal CC: ídem, El Tío a Río Primero | 0,99% |
| LGB 3 | Ramal CC: ídem, Deán Funes a Recreo | 3,11% |
| LGB 4 | Ramal CC: ídem, Recreo a Frías | 1,23% |
| LGB 5 | Ramal C: mejoramiento liviano del km 973,140 al 976,203 (Rosario de la Frontera a Metán) | 0,29% |
| LGB 6 | Ramal C: mejoramiento liviano, pasos a nivel y ADV, km 976,203 a 1057,200 (Metán a Güemes), y terminación de vía nueva en el Nodo Güemes | 7,68% |
| LGB 7 | Mejoramiento liviano del F1 (km 11,630 a 0,211), del F23 (km 2,440 a 3,668) y del C (km 0 a 38,5), Santa Fe a San Justo | 4,85% |
| LGB 8 | Circunvalar Santa Fe: traza nueva, renovación, puente sobre el río Salado y alto nivel sobre las rutas 4, 11 y 70 | 75,83% |

**LB-48 (p. 419 a 426). Cómputos por obra** ("TRATAMIENTO DE VÍA PRINCIPAL – TRABAJOS A EJECUTAR"). Cada obra trae una tabla con N°, Descripción, Unidad y Cantidad. Los ítems estándar son: mejoramiento liviano (km), mejoramiento pesado (km), renovación total (km), mejoramiento liviano de 2da (km), mejoramiento de pasos a nivel pavimentados y de tierra (unidades), mejoramiento de ADV manual y automático (unidades) e instalación de barreras automáticas (unidades). Los ítems de mejoramiento pesado, renovación total, liviano de 2da, ADV automático y barreras aparecen **sin cantidad** en todas las obras.

| Obra | p. | Mej. liviano (km y PK) | PAN pavim. | PAN tierra | ADV manual | Otros |
|---|---|---|---|---|---|---|
| LGB1 | 419 | 52,050 (PK 537,5 a 589,550) | 11 | 23 | 3 | — |
| LGB2 | 420 | 10,450 (PK 589,55 a 600) | 1 | 4 | — | — |
| LGB3 | 421 | 32,769 (PK 906 a 920 y 969 a 987,769) | — | 3 | 4 | — |
| LGB4 | 422 | 13,000 (PK 1052 a 1065) | 4 | 1 | 3 | Tratamiento de pila en la progresiva 1224,183 (global, sin cantidad) |
| LGB5 | 423 | 3,063 (PK 973,14 a 976,203) | 1 | 2 | 1 | Protección de taludes en la progresiva 954 (global, 1) |
| LGB6 | 424 | 80,997 (PK 976,203 a 1057,2) | 6 | 9 | 9 | Terminación del Nodo Güemes: 7 ADV dobles Tg 1:10 Monoblok, 1,617 km |
| LGB7 | 425 | 51,147 (F1, F23 y C) | 4 | 0 | 4 | — |
| LGB8 | 426 | — | — | — | — | Renglón 1: renovación integral y vía nueva PK 0+216 Santo Tomé a PK 17+589,15 Empalme San Carlos (global, 1). Renglón 2: infraestructura nueva PK 17+589,15 a 33+100 Gob. Candioti Oeste, puente carretero, puente ferroviario sobre el río Salado y terraplén (global, 1). Renglón 3: PK 33+100 a 60+625 Talleres Laguna Paiva, puentes carreteros en la RN11 y la RP4 (global, 1). Ítems 4 a 11 sin texto |

Totales calculados por mí: 243,476 km de mejoramiento liviano, 27 pasos a nivel pavimentados, 42 de tierra y 24 ADV manuales.
Uso: WBS de obras con avance físico por ítem, progresivas y unidades, y su vínculo con el % de incidencia para pedir fondos al Fideicomiso. Módulos M7, M13 y M6. **Ni plazos ni penalidades figuran en este anexo.**

---

## 10. Anexo 8: Obras Optativas (p. 427 a 430)

**LB-49.** "Listado de Obras Optativas Línea General Belgrano": **50 obras (LGB1 a LGB50)**. Cada una trae tramo, tipo de intervención y estaciones con su progresiva en km entre paréntesis. No hay cantidades, montos, puntajes ni plazos.
- Villa Rosa a Rosario: LGB1 a 5, mejoramiento pesado (km 54 a 285).
- Rosario a Córdoba: LGB6 a 15, renovación o mejoramiento pesado (km 306 a 723).
- Córdoba a Tucumán: LGB16 a 33 (km 723 a 1265).
- Metán a Güemes: LGB34 a 38 (km 976 a 1086).
- Tostado a Bandera: LGB39 y 40 (km 338 a 393).
- Avia Terai a Barranqueras: LGB41 a 48 (km 781 a 985).
- Campo Quijano a Socompa: LGB49 y 50, mejoramiento liviano o pesado con cambio de rieles "por Desgaste/ Corrosion / Perfil".

Varias obras son **alternativas sobre el mismo tramo**: mejoramiento pesado o renovación, por ejemplo LGB11 y LGB12, LGB17 y LGB18, LGB20 y LGB21.
Uso: catálogo para armar la oferta y simular puntajes (M18). Una vez comprometidas, pasan a M7 con su plazo. Módulos M7 y M18.

---

## 11. Anexo 10: criterio de imputación de los incentivos del RIGI (p. 431 a 436, común a las tres líneas)

| ID | p. | Qué exige o contiene | Cita | Frecuencia · destinatario | Módulo | Norma, formato o fuente |
|---|---|---|---|---|---|---|
| LB-50 | 432 | Quien pida la adhesión al RIGI debe presentar un plan que demuestre que los incentivos se aplican **solo a la Ampliación** y nunca al Proyecto Preexistente. Hay que repartir costos e ingresos del uso compartido entre la **Sucursal Dedicada** y el Concesionario no adherido. | "distribuir entre la Sucursal Dedicada y el Concesionario titular del proyecto preexistente no adherido al RIGI, lo costos e ingresos resultantes del uso compartido de la infraestructura" | Al adherir y durante todo el proyecto | M13, M10 | **Decreto 749/24, Anexo, art. 60 bis inc. b)** y sus modificatorios |
| LB-51 | 432 y 433 | La **Porción Incremental** es el excedente de TKU (toneladas-kilómetro útiles) sobre la Línea Base Operativa, generado por las obras que amplían la capacidad. Enumera los parámetros de capacidad: vías, carga por eje, longitud útil, velocidades, señalamiento y bloqueo, intervalos y estaciones. | "La Porción Incremental será el excedente de carga en Toneladas-Kilómetro Útiles (TKU) transportadas que pase a tener cada Línea por sobre su Línea Base Operativa" | — | M3, M5, M13 | — |
| LB-52 | 433 | La **Línea Base Operativa** es el máximo histórico de TKU del período 2013 a 2025 según las estadísticas de la CNRT. **Belgrano: 2.140.036.573 tn-km (2024)**; San Martín: 3.033.702.619 (2022); Urquiza: 347.751.076 (2022). | "al máximo histórico de TKU transportadas en el período 2013–2025 … según la información oficial publicada por la Comisión Nacional de Regulación del Transporte" | Valor fijo | M13, M10, M3 | Fuente: CNRT, https://www.argentina.gob.ar/transporte/cnrt/estadisticas-ferroviarias, archivo "FFCC CARGAS 2026 TON TONKM E ING 2026_JUNIO2026.xlsx" |
| LB-53 | 433 y 434 | Fórmula: Porción Incremental = TKU totales − Línea Base Operativa. Si da negativo, vale 0. **Se calcula cada año al cierre del año calendario y rige para el cálculo de incentivos de todo el año siguiente.** | "La Porción Incremental será determinada anualmente, al cierre de cada año calendario, y se tomará como referencia … durante todo el año subsiguiente" | **Anual**, al cierre del año calendario | M3, M5, M13, M10 | Exige **medir las TKU de forma completa y auditable** (por tren, operador y tramo) |
| LB-54 | 434 | **Porcentaje de Apropiación RIGI** = inversión privada en obras computables (neta del Fideicomiso) / CAPEX total (obligatorias más optativas, Fideicomiso incluido). El Oferente detalla en la oferta (1) el CAPEX Comprometido total y (2) el CAPEX en obras computables para el RIGI. (3) El CAPEX Total es el comprometido más el aporte del Fideicomiso. | "en función del cociente entre el monto total de inversión privada en obras computables (neto de los aportes provenientes del Fideicomiso) y el CAPEX total comprometido" | En la oferta, y su seguimiento durante el proyecto | M18, M7, M13 | Clasificación de cada obra o inversión como computable o no computable |
| LB-55 | 434 y 435 | (4) El aporte del Fideicomiso a obras obligatorias computables se calcula con el % de incidencia de cada obra elegible (**Anexo IV del PET**). Belgrano: solo LGB08, 75,83%, con aporte de **US$59.147.400**. San Martín: LSM03 13,73%, LSM11 18,25%, LSM12 26,64% y LSM15 10,88%, total 69,50%. Urquiza: LU03 50,13% y LU04 27,56%, total 77,69%. En SM y Urquiza el monto en US$ aparece vacío. | — | — | M13, M7 | Anexo IV del PET. Ver la discrepancia de §14 |
| LB-56 | 435 | (5) El texto anuncia la fórmula del Porcentaje de Apropiación, pero la fórmula **no se extrae** (probable imagen). Solo aparecen dos cifras sueltas sin rótulo: "26.589.868,64" y "268.270.000,00". | — | — | M13 | Hay que consultar el PDF original |
| LB-57 | 436 | Imputación entre el Proyecto Preexistente y el VPU: los ingresos y egresos comunes se reparten según el % de Porción Incremental sobre las TKU totales, multiplicado por el % de Apropiación RIGI. Criterio "objetivo, sistemático y verificable, basado en medidas físicas de producción", aplicado de forma constante durante todo el proyecto y sin subsidios cruzados. | "bajo un criterio objetivo, sistemático y verificable, basado en medidas físicas de producción (en el caso presente, las TKU transportadas)" | Todo el proyecto, con cierre anual | M13, M10, M3 | Exige contabilidad separada de la Sucursal Dedicada o VPU y un **motor de prorrateo** trazable |

---

## 12. Hoja adicional de firmas (p. 437)

| ID | p. | Contenido | Módulo |
|---|---|---|---|
| LB-58 | 437 | "El documento fue importado por el sistema GEDO con un total de 436 pagina/s." Firma digital de "GESTION DOCUMENTAL ELECTRONICA – GDE" del 18/08/2026, del Secretario de Transporte del Ministerio de Economía (Mariano Ignacio Plencovich). | M17, M10. Las comunicaciones con el Estado pasan por GDE y firma digital, y conviene guardar el número GDE de cada documento |

---

## 13. Normas y documentos citados en el paquete

- **Pliego de Bases y Condiciones Generales (PBCG)**: arts. 2.1, 2.2, 2.1.1.98, 2.1.1.116, 3.2.2.1 inc. 5 y 10.3.3.
- **Contrato de Concesión**, para los términos del Fideicomiso.
- **"Ley Aplicable"**, para el capital social adicional del Operador Ferroviario. No se cita la norma concreta.
- **Decreto 749/24**, Anexo, art. 60 bis inc. b), y sus modificatorios (RIGI).
- **Anexo IV del PET**, para los % de incidencia de las obras.
- **CNRT, estadísticas ferroviarias de cargas** (URL y archivo .xlsx de junio de 2026).
- **CCT La Fraternidad–BCyL** (26/5/2015), con referencia a su art. 30 (informe del conductor), y **CCT Unión Ferroviaria–Línea de Cargas General Belgrano** (1/3/2015).
- **Reglamento Interno Técnico Operativo**, **Manuales de Seguridad Operativa** y **Reglamento Operativo**, citados en el CCT.
- **Autoridad de Aplicación**, que habilita a conductores y ayudantes habilitados.
- **Registro de Convenios** N° 209 (20/5/2014), N° 2162 y N° 2163 (18/3/2025). **Acuerdo Marco BCyL–SOFSA** (23/5/2014).
- **Sistema GEDO / GDE**, con firma digital.

## 14. Inconsistencias y faltantes que conviene consultar

1. **Monto del Fideicomiso.** El art. 6.1 dice US$78.500.000. Pero 75,83% × 78.500.000 = US$59.526.550, y el anexo 10 informa US$59.147.400, que equivale a 75,83% × US$78.000.000.
2. **Art. 15.1:** error de edición ("anexo 7Error! Reference source not found.").
3. **Art. 11.1:** la garantía de impugnación la "deberá integrar el Adjudicatario", donde debería decir Oferente.
4. **Ramales (p. 22):** los totales son 4.166,919 km en operación y 2.998,173 km sin operación (suman 7.165,092), pero también figura "7480,563" sin explicación.
5. **Locomotoras:** "Km recorridos" y "Fecha para el próximo mantenimiento" están vacíos en las 41 fichas. País de origen escrito "CHINO" y "CHINA". Modelo escrito "CDDR6A1" y "CDD6A1".
6. **Vagones:** 114 números X75 repetidos en el detalle. Sin detalle por número para tanques, tolvas y borde alto (298 unidades).
7. **Anexo 9 (Planilla de Cotización):** la página no tiene texto. **Anexo 5 (Personal de la Concesión):** su contenido no está en mi paquete.
8. **Anexo 10:** la fórmula del Porcentaje de Apropiación no tiene texto. En SM y Urquiza los montos del aporte computable están vacíos. Las cifras 26.589.868,64 y 268.270.000,00 aparecen sin rótulo.
9. **Inmuebles:** la lista de la p. 97 empieza sin encabezado, así que puede empezar en páginas anteriores. Hay 5 registros con "FALTA PLANO" y uno con "SIN PRESICIONES".

## 15. Páginas sin texto o que no se pudieron leer bien

- **Solo título o portada:** p. 7 a 15 y 17 (portadas de anexos del índice), p. 18, 23, 102, 106, 415, 417, 427 y 431.
- **Sin texto:** p. 16 (anexo 9) y p. 20 (mapa).
- **Mapas en imagen:** p. 19 a 21.
- **Vacía:** p. 108.
- **OCR con errores de caracteres pero legible:** p. 251 y 252.
- **Fórmula como imagen:** p. 435.

## 16. Síntesis: qué software exige o necesita este tramo

- **M5 y M3 (peaje y tráfico):** tarifa en US$/tn-km con piso de 0,00755 y tope de 0,02163. Medición de toneladas y km por tren, operador y tramo, que además alimenta las TKU del RIGI.
- **M13 (finanzas):** registro de garantías (mantenimiento de oferta, 1ª fase calculada con el puntaje, 2ª fase e impugnación) con sus condiciones de devolución. Desembolsos del Fideicomiso (hasta US$78,5 M) por obra según el % de incidencia. Contabilidad separada de la Sucursal Dedicada y prorrateo RIGI anual y auditable.
- **M6 y M8 (vía e inventario):** referencia lineal por progresiva con ramales (unos 62 tramos) y superestructura (unos 104 subsegmentos con durmiente, fijación, riel, balasto y carga por eje).
- **M8 y M11 (inmuebles y mapa):** inmuebles georreferenciados (238 en el paquete) con gestión de usurpaciones (68), planos faltantes y alquiler de predios colaterales.
- **M8 (flota de apoyo):** 105 vehículos y 31 máquinas viales.
- **M15 (material rodante):** 1.532 vagones y 41 locomotoras con estado, ubicación y valor. Hay que **cargar desde cero el kilometraje y el plan de mantenimiento**, y validar números duplicados.
- **M12 (personal):** 281 personas en la Oferta B, con categorías CCT, costo y antigüedad. Habilitaciones de la Autoridad de Aplicación y vencimientos de aptitud psicofísica. Libro de a bordo e informe del conductor digitales.
- **M1 y M9 (sucesos y SGSO):** reportes inmediatos de seguridad operativa por parte del personal de conducción.
- **M4 (acceso abierto):** acuerdos de circulación de pasajeros con SOFSA, Córdoba, Salta y Chaco, con tramos y progresivas.
- **M7 y M18 (obras y oferta):** 8 obras obligatorias con cómputos y avance físico, y 50 optativas (algunas alternativas) con puntaje y plazo comprometidos en la planilla. CAPEX dividido en computable y no computable.
- **M16 (TI):** no se ceden contratos de software ni de telecomunicaciones (anexo 4). Sí se transfiere personal de telecomunicaciones y de centro de control con la Oferta B.
