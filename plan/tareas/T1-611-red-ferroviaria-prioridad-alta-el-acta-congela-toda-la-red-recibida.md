---
id: T1-611
titulo: Red ferroviaria: prioridad alta: el acta congela toda la red recibida
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-420, T2-01]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

El inventario que congela el Acta de Toma de Posesión lleva tramos, capas de la vía, pasos a nivel y obras de arte. No lleva estaciones, límites de la concesión ni responsables, y le faltan datos de los tramos, de su situación y de la calificación de las obras. Esos datos están en la huella que compara el registro con la confirmación, pero la huella no dice después qué decían. El inventario es la defensa del concesionario en los dos primeros años (contrato 9.6.7). **Tiene que estar antes de la primera toma de posesión: después no se puede agregar.**

## Criterio de aceptación

- **Textos, decidido por la sesión de revisión:** va en claro lo que describe el estado recibido y su respaldo: causas, fundamentos sin su autor, observaciones, actos, fuentes y descripciones. El inspector va solo con el id de la calificación, ni su nombre ni una huella de él. No se congelan quién cargó cada dato ni el nombre del archivo. No se usa «[reservado]».
- Los textos nuevos van fuera de `atributos`, porque `registrarDiscrepancia` copia al evento cualquier clave de ahí. Con test: la causa de un tramo no sale en ningún evento de discrepancia.
- **Un dato corregido antes del acta lleva lo anterior, lo corregido y el id de la corrección:** nombres, estaciones, posición, filas del listado y calificaciones. Con test: una calificación corregida de «malo» a «bueno» congela los dos valores y el id. Lo original de una fila se llama «lo cargado de la planilla» y va completo, con ramal y km. La longitud que trae la planilla va ahí adentro. La columna `longitud`, que es calculada, no se congela.
- Cada referencia lleva el id que nombra la auditoría: `situacionId`, `responsableId`, `limiteId` o `filaId`.
- **Omitir un texto anterior.** Quien registra el acta puede omitir, caso por caso, el texto libre anterior a una corrección. Queda dentro del contenido y de su huella, con el motivo y el id de la corrección, sin la huella ni el largo de lo omitido. La respuesta del acta pendiente ya trae la lista de lo omitido, con el motivo y el id de la corrección, con test: quien confirma la ve por la API aunque [T1-625](T1-625-red-ferroviaria-prioridad-alta-revisar-los-textos-antes-de-registrar-el-acta.md) se demore y, si no está de acuerdo, descarta el acta. Por omisión van los dos valores. Omitir un valor de estado (calificación, situación, km, clase o tipo) responde 422, con test.
- **Alcance:** las estaciones de los tramos concesionados, con la que está justo en el límite. Un patio que cruza el límite entra entero, con el límite indicado. Los límites que rigen van todos. Una estación que no se puede ubicar va en una lista aparte, nunca se omite en silencio, con test.
- Donde no hay un responsable cargado dice «concesionario (por defecto)», distinto de «sin dato».
- El inventario suma, tal como rige ese día y dentro de la misma huella:
  - cada estación: identificación, nombre, tipo, ramal, km, posición y límites de patio;
  - los límites de la concesión y los responsables, sin los anulados;
  - de cada tramo, los nombres de la línea y del ramal, las vías, los km de vía, «entre», la longitud de la planilla y las observaciones: lo cargado de la planilla y, si se corrigió antes del acta, lo corregido;
  - de la situación, la causa, el acto, la habilitación y desde cuándo;
  - de la calificación de una obra, la fecha, el origen, el valor original y el inspector solo por referencia, nunca por su nombre (Ley 25.326, art. 4).
- Lo que no se sabe figura como «sin dato» y no se omite.
- Una corrección `mal-cargado` posterior no cambia lo congelado, con test.
- Comparar no es sancionar: un límite, un responsable, una causa o un nombre distinto es una diferencia, nunca «empeoró». `compararConElInventarioDeInicio` da lo mismo que hoy sobre los atributos de hoy, con test.
- Un acta registrada antes de este cambio y confirmada después da un resultado definido y explicado, no un 409 sin motivo, con test.
- La versión del formato va dentro de lo que se firma con la huella. Los inventarios anteriores se leen y se verifican con la suya, sin recalcular, con test.
- El `SPEC.md` dice qué queda afuera y por qué: la intervención, lo que está más allá del límite de la concesión, el eje y los puntos fijos (se confirma que sus versiones no se pisan), los inmuebles y vehículos (los congela bienes), las acciones legales, que no son estado de lo recibido, y las jurisdicciones, las zonas, los desvíos particulares y los otros activos, que hoy no tienen ruta de carga. El día que alguno la tenga, esa misma tarea lo suma a la huella y al inventario; antes de la primera toma de posesión es obligatorio.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-022; contrato 6.1.4 a 6.1.6 y 9.6.7; técnico 26.2.6; Ley 25.326, art. 4.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Qué se congela es una interpretación: hay que validarla con el asesor contra el texto literal del 6.1.6 y las columnas de los anexos. Va en «Qué mirar».
- Para el asesor: si estos textos en claro cumplen la Ley 25.326, arts. 4 y 9, y si se puede omitir el texto anterior a una corrección porque contenía un nombre.
- La pantalla que muestra los textos antes de registrar es [T1-625](T1-625-red-ferroviaria-prioridad-alta-revisar-los-textos-antes-de-registrar-el-acta.md).
- Al desplegarla no puede haber un acta pendiente. Se descarta antes.
- Decidida por la sesión de revisión en la PR #616, 2026-12-29, por delegación.
