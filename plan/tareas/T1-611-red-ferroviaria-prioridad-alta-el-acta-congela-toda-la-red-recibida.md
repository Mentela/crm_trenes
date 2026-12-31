---
id: T1-611
titulo: Red ferroviaria: prioridad alta: el acta congela toda la red recibida
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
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
- **Qué se hizo:** el inventario pasa al formato 2, que está descrito clave por clave en [SPEC.md](../../modulos/red-ferroviaria/SPEC.md), «Qué se congela». Las reglas están en `src/dominio/redRecibida.ts` y las lecturas en `src/aplicacion/redRecibida.ts`. Registrar, mirar y confirmar el acta arman el contenido con la misma función (`contenidoDelActa`). La migración 0033 agrega a `actas_de_tdp` el formato y los textos omitidos; no toca ninguna fila.
- **El acta de antes de este cambio** no se confirma: 409 `acta-de-un-formato-anterior`, que dice que la red no cambió por eso y que hay que descartarla y registrarla de nuevo. Se prefirió a confirmarla con el formato viejo, que dejaría para siempre un inventario sin estaciones ni límites. También lo rechaza la base, en la función de la 0033: una API anterior que siga atendiendo durante el despliegue tampoco lo puede confirmar. Descartarlo sí se puede, y los ya confirmados no se tocan.
- **Decisiones que el criterio no dice, todas reversibles antes de la primera toma de posesión:**
  - Para omitir un texto hay que conocer el id de su corrección, y ninguna lectura lo daba. Se agregó `GET /red/actas-de-tdp/textos-corregidos?linea&fechaDelActa`, solo para el concesionario con la línea entera. La puede usar [T1-625](T1-625-red-ferroviaria-prioridad-alta-revisar-los-textos-antes-de-registrar-el-acta.md).
  - Texto libre anterior a una corrección hay en dos lugares: los nombres y el «entre» de una fila. Son los únicos que se omiten; cualquier otro campo responde 422.
  - Un texto omitido sale de toda la historia de ese dato, porque lo anterior a una corrección es también lo corregido por la de antes. Si ese texto volvió a ser el que vale, no se puede omitir.
  - El motivo de una omisión lo ven, con el acta pendiente, solo los usuarios del concesionario; los demás ven qué se omitió. La auditoría lleva el id y el campo, sin el motivo.
  - Un cambio «desde un día» de una estación anterior al acta también va con lo anterior, con `caso: "cambio"`.
  - Una estación que está más allá de un límite no es de la concesión ni cuenta como recibida. Va en una lista aparte, `estacionesMasAllaDelLimite`, con el límite que la deja afuera, dentro de la huella; el acta pendiente la muestra. Así, una con el km mal cargado hacia ese lado no falta sin que nadie lo note. La que cae fuera de los tramos sin un límite que lo explique va en `estacionesSinUbicar`.
  - Las columnas `actas_de_tdp.textos_omitidos` e `inventarios_de_inicio.contenido` quedan marcadas `reservado`: la exportación sin los datos reservados no las lleva. Antes el motivo de una omisión, que la API muestra solo al concesionario, salía ahí. Lo encontró la revisión independiente. **Consecuencia:** quien recibe esa exportación tiene la huella del inventario, pero no el contenido para comprobarla.
- **Lo que queda limitado:**
  - **El tope del cuerpo no cuenta las omisiones.** Admite el PDF más grande y 64 KiB para lo demás. Con un PDF cerca del máximo y muchas omisiones, registrar puede responder 413 sin guardar nada. **Un PDF de hasta 45 MB entra siempre,** aun con las 500 omisiones más largas (6,4 MB). Queda así, de acuerdo con la sesión de revisión (2026-12-31): subir el tope exige cambiar a la vez un assert de `apps/api` (`topeDeCuerposGrandes.test.ts`), y el caso es muy angosto. Para el handoff: el acta se escanea ya de hasta 45 MB, porque comprimirla después de firmada cambia el archivo y puede invalidar una firma digital.
  - Una estación mal cargada del otro lado de un límite no se arregla con la corrección del km (422 `cambio-de-extension`, una regla que ya estaba). Hay que cambiarle el nombre para dejarlo libre, darla de baja y cargarla de nuevo. El `SPEC.md` dice los pasos.
  - Lo corregido de un paso a nivel, de un segmento de capa y de los demás datos de una obra va solo como vale el día del acta. El criterio enumera nombres, estaciones, posición, filas y calificaciones, y se siguió esa lista.
  - La capa del régimen tarifario tampoco se congela. El criterio no la nombra; el `SPEC.md` dice por qué no.
  - Omitir un texto no lo borra de la red: sigue en la tabla de correcciones o en la fila del listado, y en lo que la auditoría ya tenía.
  - Solo se omite lo que se corrigió. Si un «entre» o una causa que valen hoy nombran a la misma persona, van.
- **Tamaño y tiempos,** medidos con una red inventada de una línea: 300 tramos, 1.800 segmentos de capa, 3.000 pasos a nivel, 2.000 obras de arte y 500 estaciones, todas con el nombre corregido, y 500 textos omitidos.
  - Auditoría: el registro más grande es el del acta registrada, 26 KB contra un tope de 128 KiB por campo. Sin omisiones pesa menos de 1 KB. El del inventario congelado pesa 336 bytes: lleva la huella y las cantidades, no el contenido.
  - Cabeza de la auditoría: al confirmar se retiene unos 10 ms, lo mismo que antes. El contenido se arma antes de auditar.
  - Confirmar tarda cerca de 1 s (antes, 0,8 s). El contenido pasa de 4,4 a 6,1 MB.
- **Tests existentes que cambian:**
  - `datosDeEstaciones.test.ts`, «con el acta confirmada se corrige y el inventario congelado no cambia»: exigía que el inventario no dijera «Parada 3», porque no llevaba estaciones. Ahora exige la estación congelada con su nombre, km, tipo, límites de patio y posición como eran el día del acta. Lo demás del test queda igual.
  - `rutas.test.ts`, «cada ruta del módulo aparece…»: la lista exacta de rutas tiene una más, `/red/actas-de-tdp/textos-corregidos`.
  - `actaDeTdP.test.ts`, «antes de confirmar se ve qué se congela…»: la respuesta exacta tiene una clave más, `estacionesMasAllaDelLimite`, vacía.
  - `src/db/actaDeTdP.test.ts`: exige lo mismo. Las actas que inserta son ahora del formato 2, porque la base ya no confirma las del 1.
  - `src/db/textosDeLaAuditoria.test.ts`, «los datos que pueden nombrar a una persona están marcados `reservado`…»: la lista exacta de columnas suma `actas_de_tdp.textos_omitidos` e `inventarios_de_inicio.contenido`.
- **Tests vistos en rojo:** con el código anterior, 20 de los 26 por ruta no pasaban: 14 fallaron y 6 no pudieron empezar porque faltaba la ruta de los textos. Los otros 6 cuidan que algo no pase (que un texto no se filtre, que un inventario viejo se lea igual) y ya se cumplían. Por eso además se rompieron 15 reglas, de a una, y las 15 hicieron fallar algún test. Los de la base y los de la estación más allá del límite también se vieron fallar antes del cambio. El que pedía que esa estación no estuviera en ninguna lista ahora pide que esté solo en la suya.
- **Verificación:** lint, límites, trazabilidad y los tipos de `red-ferroviaria`, `api`, `worker`, `web` y `datos-de-prueba`, en verde. Tests de `modulos/red-ferroviaria` (1863), y los de `apps/api`, `apps/worker` y `apps/datos-de-prueba` que usan la red o el acta (247), en verde. La corrida completa queda para el CI.
- **Revisión independiente:** cuatro lecturas en contexto limpio, sin hallazgos críticos ni altos. Lo que encontraron está corregido en esta misma PR.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Al confirmar el Acta de Toma de Posesión, el sistema congela también las estaciones, los límites de la concesión, los responsables, los nombres, lo que decía la planilla de cada tramo, la causa de su situación y el respaldo de la calificación de cada obra. Si un dato se corrigió antes del acta, quedan el valor anterior, el corregido y el número de la corrección. Quien registra el acta puede dejar afuera un nombre anterior o un «entre» anterior, con un motivo que también queda congelado. Un acta registrada antes de este cambio no se puede confirmar: hay que descartarla y registrarla otra vez. Lo impide la base de datos, así que vale también si durante el despliegue sigue andando la versión anterior del sistema. Las estaciones cargadas más allá de un límite de la concesión no cuentan como recibidas, pero quedan en una lista aparte, que se ve antes de confirmar. En tres tests que ya estaban cambió lo que se exige: uno pedía que el inventario no llevara estaciones y ahora pide la estación tal como era; otro, la lista exacta de rutas, tiene una más; y el tercero, la respuesta exacta del acta pendiente, tiene esa lista nueva.
- **Por qué es sensible:** El inventario es la defensa del concesionario en los dos primeros años (contrato 9.6.7) y después de la primera toma de posesión no se le puede agregar nada. Además deja escritos, para siempre y en claro, textos que cargaron personas.
- **Qué mirar:** Con el asesor: 1) si lo que se congela alcanza, contra el texto literal del 6.1.6 y las columnas de los anexos; lo que queda afuera y por qué está en el `SPEC.md`, «Qué se congela». 2) Si dejar en claro causas, fundamentos y observaciones cumple la Ley 25.326, arts. 4 y 9. 3) Si se puede omitir el texto anterior a una corrección porque nombraba a una persona. 4) Si hace falta congelar también lo anterior de los datos corregidos de pasos a nivel, capas de la vía y obras, que hoy van solo como valen ese día. Antes de confirmar cada acta: que ninguna estación de la lista «más allá de un límite» esté ahí por un km mal cargado; si lo está, se descarta el acta, se le cambia el nombre a esa estación, después se la da de baja y se la carga de nuevo con su km. En ese orden: si se la da de baja antes de cambiarle el nombre, ese nombre no se puede volver a usar en el ramal. Quien tenga que comprobar el inventario necesita la exportación con los datos reservados: la otra lleva solo su huella. Y al desplegar: que no quede ningún acta pendiente.
- **Si está mal:** Si falta un dato, después de la toma de posesión no se puede agregar y habría que probarlo con la auditoría y las tablas del sistema. Si un texto nombra a una persona y nadie lo omitió, queda congelado sin forma de borrarlo. Antes de confirmar todo se arregla descartando el acta y registrándola de nuevo.
