---
id: T1-556
titulo: Red ferroviaria: prioridad alta: ninguna corrección cambia o deja atrás otra versión sin avisar
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-517]
requisitos: [REQ-RED-010, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Después de [T1-517](T1-517-red-ferroviaria-prioridad-alta-despues-de-correr-un-tramo-los-km-se-comparan-en-una-misma-numeracion.md) quedan casos en que corregir un extremo de un segmento, con un tramo invertido en el medio, cambia otra versión o la deja como estaba, responde 201 y no lo dice. El acta que se registre después congela el error. **Tiene que estar antes de la primera toma de posesión y antes de cargar la red real.**

## Criterio de aceptación

- **Queda atrás.** Tramos 10-20 y 20-30, segmento 20 a 30 desde el 01-01. El 20-30 se invierte el 01-05. `cambio` desde el 10-05 con `kmDesde` 10. Después, `mal-cargado` de la primera versión, leída al 05-05, con `kmHasta` 28: hoy da 201 y la última sigue 10 a 30. Al revés da 422. `exigirQueNoLesLlegue` sale sin comparar.
- **Cambia de más.** Tramos 1-7 y 7-14, clase 5 a 7 desde el 01-01. El 1-7 pasa a 7-1 el 10-05. `cambio` desde el 01-06 a 14-7 y, sobre la versión 3 a 1, `cambio` desde el 15-05 con `kmHasta` 7: hoy da 201 y junio queda 14 a 1.
- **Regla:** con una inversión en el medio, si otra versión cambiaría, o si comparte el punto que se corrige y quedaría como estaba, 422 sin guardar nada. El mensaje dice qué versión y qué días. Se sugiere un control final sobre el resultado del ensayo, por punto de la vía y por día, en lugar de otro caso particular.
- **La misma carga se reconoce siempre:** también con dos tramos vecinos invertidos el mismo día y una corrección en el medio (`delEntero`), y con un segmento que abarca un hueco (`enterasEn`).
- **Lo publicado coincide con lo guardado:** `corregidos`, `kmPorNumeracion` y el evento dicen lo que quedó, también en qué extremo cambió con `mal-cargado`. Hoy `faltanDias` mira solo los días.
- Sin tramos corridos, las correcciones dan lo mismo que antes: la nota lo muestra con una comparación al azar. Cuenta también cuántas correcciones válidas se rechazan de más.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo IV 5.2; REQ-RED-010 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Lo congelado en un acta confirmada no cambia en ninguno de estos casos, y con un acta registrada sin confirmar la corrección da 409. El riesgo es registrarla después.
- Decidida por la sesión de revisión en la PR #543, 2026-12-28.
- **Cómo quedó.** Ya decidida la corrección, y antes de devolverla, `lasQueCambianOQuedanAtras` (`src/dominio/versionesQueNoSeCorrigen.ts`) mira cada una de las otras versiones del segmento. Con una inversión en el medio, 422 si cambiaría o si algún día termina en el punto que se corrige y quedaría como estaba. También si cambiaría solo por cómo se lee en la numeración de antes. Y si el día en que las dos se juntan termina en un km que se pidió corregir y lo seguiría teniendo, se corrijan uno o los dos extremos: lo encontró la revisión, porque el control descartaba los días en que cambian más extremos que en otra numeración. Sin una inversión en el medio, solo si es el mismo extremo de las dos. Los controles anteriores quedan: al sacar `exigirQueNoLesLlegue` fallaban 7 tests que ya había.
- **La misma carga.** `delEntero` comparaba números de cambio: al partir en la misma operación en que se corre, el del corrimiento es menor que el de la partición y parecía de antes. Ahora compara cuándo se registró cada uno. `enterasEn` compara la vía sin los km sin tramo; si el segmento termina en un hueco, cada día conserva el km que tenía en esa punta, salvo que sea la que se corrige.
- **Un `cambio` desde el primer día** de una versión se admite también si ese día la de antes termina en el mismo km, aunque en la numeración en que se decide no. Es como se las separa: sin eso, el 422 no tenía pasos en muchos casos más.
- **Lo publicado.** `kmPorNumeracion` sale de comparar cada fila guardada con la que reemplaza, extremo por extremo. Viene también cuando `corregidos`, que va como se pidió, no dice lo mismo que quedó. Quien guarda una copia usa `kmPorNumeracion` si viene, como antes.
- **Visto en rojo.** `src/http/correccionesSinDejarAtras.test.ts`, por ruta y con `crm_app`: contra el código de `desarrollo` fallan 7 de 9. Los otros dos ya daban bien: «al revés» y el hueco partido en su borde. De la revisión, contra `60ba1ab9`: los tres casos que trajo, otro con las dos versiones en dos tramos y el `cambio` que las separa (`extremosDeSegmentos.test.ts`). Los cuatro primeros siguen además los pasos del 422 hasta quedar como se pidió.
- **Dos tests existentes cambiaron, porque la tarea lo pide.** `extremosDespuesDeCorrer.test.ts`, `publicado-invertido`: exigía `kmHasta` 10 → 12 en enero y `kmHasta` 20 → 18 desde mayo. En la base cambiaba el otro extremo: enero queda guardado 12 a 20, y mayo 18 a 10. Exige `kmDesde` 10 → 12 en enero y, desde mayo, `kmDesde` 10 → 18 y `kmHasta` 20 → 10, y además mira lo guardado.
- **El segundo:** `pasa-al-de-al-lado`, en el mismo archivo. Un tramo 0 a 10 invertido, la versión de junio va del 10 al 1 y la de antes del 0 al 10. Exigía 201 al corregir la de junio a 12 y 0, con la de antes igual y sin aviso: es la misma forma que el primer caso de la revisión, porque las dos terminaban en el 10. Exige 422 que nombra a la de antes y, después de seguir los pasos, los mismos km que exigía cada día. En `corregidos` mira los del último paso.
- **Comparación al azar, fuera del repo** (180.000 casos, contra `desarrollo` con las mismas semillas):
  - Otra versión que cambia o queda atrás con una inversión en el medio y sin aviso, mirado donde cambia un solo extremo: de 239 a **0**. Ese criterio no veía lo que encontró la revisión.
  - Agregado por la revisión, por número y por extremo en los km del día en que se juntan: con otras 60.000 historias, que invierten también en fechas de antes, de 58 en `60ba1ab9` a **0** entre los extremos que se pidió corregir.
  - **Lo que sigue sin avisar,** en los 180.000 casos, y está como límite en `SPEC.md`: 34 con una inversión en el medio, en que el extremo que comparten no se pidió corregir o ese número era otro punto de la vía para la otra (tests que ya había exigen que se guarden); unas 1.500 por puntas cruzadas sin una inversión en el medio; y 5 en que los tramos cambiaron de orden sin invertirse.
  - Lo publicado distinto de lo guardado: de 4.634 a **0**, sobre 44.359 correcciones guardadas. Por ruta, contra la base, en 1.177 correcciones guardadas: 0 en la respuesta, la auditoría y el evento (medido antes de la revisión, que no cambió esa parte).
  - Guardadas que difieren de corregir antes y correr después: **4, no cero**; en `desarrollo` también eran 4. En las cuatro, antes se había vuelto a cargar una versión para el otro lado (`kmDesde` y `kmHasta` al revés), y no se invirtió nada de esa vía en el medio. El resultado es el de la regla de siempre con los números de hoy. Queda como límite en `SPEC.md`.
  - Válidas que se rechazan de más, porque corregidas antes no le llegan a ninguna otra: de 3.369 a 3.800 (431 más). En total, 565 que antes se guardaban ahora dan 422, y 12 `cambio` que daban 422 se guardan.
  - Rechazos de la regla sin pasos para seguir: de 1 a 168, de unos 36.000 (eran 304 antes de la revisión). En esas, el sistema no encuentra cómo separar primero la otra versión. Sirve para T1-561.
  - Con huecos (otros 120.000 casos): 1.517 que se rechazaban ahora se guardan y quedan bien. 107 que se guardaban dan 422, y 97 quedan distinto porque ahora llegan a todos los días de la misma carga. Quedan 2 casos del límite ya escrito sobre un hueco en lo que se pide.
  - Sin ningún corrimiento (100.000 casos): idéntico a `desarrollo`, también los errores.
- **La API detenida.** En lo que se decide sin la base, el peor caso medido (30 tramos, 12 versiones y 8 inversiones) baja de 23,9 a 7,9 segundos, y con 12 tramos y 8 versiones, de 11,2 a 4,6. Es porque `traducirSegmento` recuerda lo ya traducido. Sigue siendo mucho para una ruta: es el ensayo de los pasos.
- Sin migración. Lo de `versionId` al invertir un tramo entero es T1-560 y los mensajes, T1-561.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Un segmento puede tener varias versiones, una por período. Si en el medio se invirtió un tramo, corregir el km de una punta podía cambiar otra versión, o dejarla con el km viejo, sin decirlo. Ahora el sistema rechaza esa corrección, no guarda nada y dice qué versión es y en qué días rige. Además, la auditoría y los avisos a los otros módulos dicen el km que quedó guardado cada día y en qué punta.
- **Por qué es sensible:** El Acta de Toma de Posesión congela la clase y el estado de cada km a su fecha (contrato 5.4.2). Esa copia es la defensa del concesionario por el estado en que recibió la vía (contrato 9.6.7), y respalda las velocidades (anexo IV 5.2).
- **Qué mirar:** ¿Está bien rechazar siempre que otra versión termine en el mismo punto y haya una inversión en el medio, aunque alguna de esas correcciones fuera válida? En las pruebas pasa en pocas, y en algunas el sistema no encuentra pasos para seguir. ¿Alcanza con la regla de siempre cuando dos versiones se cargaron para lados opuestos y no se invirtió nada entre ellas? Ahí corregir una no cambia la otra, y no avisa: es lo más frecuente de lo que queda sin aviso (unas 1.500 de 44.000 en las pruebas).
- **Si está mal:** Un período quedaría con km que nadie corrigió y, si después se registra un acta con una fecha de esos días, los congela así. Lo ya congelado no cambia. Las versiones anteriores quedan guardadas, con su motivo y en la auditoría.
