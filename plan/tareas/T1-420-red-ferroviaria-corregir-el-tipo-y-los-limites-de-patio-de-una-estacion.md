---
id: T1-420
titulo: Red ferroviaria: corregir el tipo y los límites de patio de una estación
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-379]
requisitos: [REQ-RED-012, REQ-RED-033]
requiere_humano: true
---

## Objetivo

[T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md) corrige el nombre y el km de una estación. El tipo (estación, apeadero, puerto o patio) y los km de inicio y fin de un patio no guardan versiones y no se pueden corregir. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442).

## Criterio de aceptación

- Se pueden corregir el tipo y los límites de patio. Un patio tiene los dos límites, distintos; los demás tipos, ninguno (reglamento operativo art. 14).
- El km del patio queda entre sus límites. Si hay que mover las dos cosas, van en el mismo pedido.
- La corrección distingue dos casos. «Estaba mal cargado»: con motivo, vale desde el principio de la versión equivocada. «Cambió tal día»: con fecha, vale desde ese día.
- Nada se pisa ni se borra. Queda registrado qué decía antes, quién lo cambió, cuándo y por qué. La lectura a una fecha anterior a un cambio sigue dando lo que regía ese día, con test.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; la AC, la CNRT y los demás roles solo leen (403). Motivo obligatorio (422 si falta). No hay ruta `DELETE`.
- Si dos estaciones se cargaron con los nombres cruzados y el anexo 2 ya se importó, corregir los nombres deja las coordenadas cruzadas: hay cómo corregir la posición de una estación, con las mismas reglas.
- El inventario congelado con el acta no cambia, con test.
- El 409 `tramo-con-elementos-encima` al sacar un tramo mal cargado, si lo que frena es una asignación de responsable, nombra `/red/carga-inicial/anulaciones-de-responsables` y no manda a `bajas-de-*`.
- Con el acta confirmada, el 409 `carga-inicial-cerrada` de las situaciones, los responsables, los ejes y las anulaciones nombra la ruta de `/red/cambios/` que corresponde (para una asignación mal cargada, `bajas-de-responsables`). Lo que sigue necesitando un acto no cambia. Un test por ruta de cada mensaje, y de que la ruta que nombra existe.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Reglamento operativo art. 14 y 310; contrato 5.4.2; REQ-RED-012 y REQ-RED-033.

## Notas

- **Sensible:** cambia el inventario de la concesión. Prioridad media.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24. El criterio de las coordenadas se sumó el mismo día. Si T1-419 ya se integró, usa su mismo modelo de versiones.
- Los dos criterios de los mensajes 409 los sumó la sesión de revisión en la PR #613, 2026-12-29.

### Qué se hizo

- **Ruta nueva:** `POST /red/correcciones/datos-de-estaciones`, para el tipo, los límites de patio, la posición y el km de una estación, uno o varios en el mismo pedido. Usa el modelo de T1-419: `caso` `mal-cargado` o `cambio`, y lo cargado no se toca.
- **Migración `0031`:** dos tablas de solo agregar, `correcciones_de_puntos` y `correcciones_de_posiciones`. No toca ninguna fila; `crm_app` recibe leer y agregar. La base rechaza un patio sin sus dos límites distintos y otro tipo con límites.
- **El km de un patio queda entre sus límites todos los días** desde el que se corrige, también por `km-de-estaciones`, que ahora mira los límites corregidos. Si no, 422 con el día.
- **Mover el km y los límites juntos** se acepta también desde un día en que ya se corrigieron el tipo o los límites: es otra fila encima, sin tocar la anterior. Lo encontró la segunda revisión: antes cada error mandaba a un pedido que fallaba, y se salía solo con un valor falso en el medio. Ahora, cuando los dos se pueden mover juntos, el 422 nombra la primera fecha que sirve; si la fecha no es posterior al inicio del km que rige, también lo dice.
- **Un patio y los límites de la concesión** (tercera revisión): no empieza a ocupar un lado que no ocupaba, en ningún sentido, ni ocupa más del lado de afuera. Antes no se controlaba nada si ya tenía un límite más allá. De afuera es el lado sin tramos, así vale también con los dos extremos cargados.
- **Mandar el km que ya rige** no cuenta como moverlo: un `cambio` desde el inicio de lo equivocado es `mal-cargado` también así. Con `mal-cargado`, el 422 dice que el pedido va sin ese km.
- **Anexo 2:** a una estación a la que se le sacó la posición la sigue rechazando como `duplicado`, y ahora dice que se sacó y en qué ruta se carga.
- **Lecturas:** la red a una fecha, las estaciones cercanas, la ficha, la calibración del eje y la baja de una estación leen lo corregido. Una posición corregida sale con `origen: null`.
- **Correr un tramo** frena también si un límite de un patio que estaba en el tramo queda fuera de todos. Un patio sobre la unión con otro tramo que todavía no se corrió no frena por eso: se corren los dos y el patio se corrige una sola vez. Lo encontró la revisión de la PR: antes el primer tramo frenaba y, siguiendo el mensaje, la estación quedaba trabada.
- **Acta de TdP:** una corrección cambia la huella de un acta pendiente (409 `red-cambiada`). La clave nueva entra en la huella solo si hay correcciones, para que un acta registrada antes de esta tarea se pueda confirmar.
- **Evento** `red-ferroviaria.datos-de-estacion-corregidos`, sin el motivo (Ley 25.326). Si cambia el km sale además el que ya existía, con el fundamento «[reservado]».
- **Los dos mensajes 409** que pidió la revisión.

### Asserts existentes que cambian

- `cargaInicial.test.ts`: exigía la lista exacta de rutas que escriben; exige la misma más `datos-de-estaciones`.
- Se agregaron asserts, sin sacar ninguno, en `cambiosDeLaRed.test.ts` y `elementosMalCargados.test.ts`. En `entorno.test-utils.ts` la ruta nueva entra en las que mandan la `numeracion`.

### Qué queda sin cumplir o sin probar

- **El km no se corrige como `mal-cargado`** (422). Sus versiones son de `plataforma/red`, que no reescribe una que ya rigió, y esta tarea no toca otro módulo. Un patio con el km y los límites mal cargados desde el principio se corrige con `cambio` desde el día siguiente al inicio de su km: los primeros días siguen con lo cargado. Antes del acta también se puede dar de baja y cargar de nuevo con otro nombre. La alternativa mínima es una tarea en `plataforma/red` que reemplace una versión de km sin borrarla.
- Los límites de un patio no salen en ninguna lectura por HTTP, tampoco antes de esta tarea: la ficha da el tipo y las coordenadas. La respuesta de la corrección trae los anteriores.
- Al invertir un tramo en el lugar, un patio no frena si sus km siguen dentro: hay que corregirlo después, como las demás estaciones (límite de T1-434). Tampoco frena un patio entero dentro de un tramo que se corre si el límite sale por el lado de la unión con otro tramo pegado y su km sigue adentro: no se distingue de uno ya corregido. Al sacar un tramo no se miran los límites de un patio, solo su km.
- **Un patio que cruza un hueco entre dos tramos** (10 a 19,9 y 20 a 30, límites 18 y 22) sigue frenando después de corregirlo, porque los tramos no se tocan. La regla no cambió. Se sale con límites provisorios (`mal-cargado` con `enFecha`), se corren los dos tramos y se ponen los definitivos: está en `SPEC.md` y tiene su test por la ruta. Las correcciones provisorias quedan en la historia.
- **Lo que un patio ocupa fuera de la concesión no vuelve a crecer**, tampoco para deshacer una corrección que lo achicó de más ni si correr un tramo lo acerca al límite: da 422 `cambio-de-extension`. El tramo se corre igual, con el patio hasta donde llegaba; está probado por la ruta. Una estación que ya estaba afuera y pasa a ser patio no tiene un tamaño anterior con que comparar: solo se mira que quede de su lado.
- **El inventario congelado con el acta no lleva las estaciones** (solo tramos, segmentos de capa, pasos a nivel y obras de arte). Una corrección `mal-cargado` posterior cambia lo que se lee a la fecha del acta. Lo que decía se conserva en lo cargado, las correcciones y la auditoría. Congelarlas es otra decisión: va como pregunta para la revisión final.
- **Un tipo equivocado en un patio a caballo de un límite de la concesión no se puede deshacer:** con el fin en el km 10, un patio de 8 a 10,2 que pasa a `apeadero` no vuelve a patio de 8 a 10,2 (422 `cambio-de-extension`). Antes del acta se sale con la baja y la recarga; después no hay cómo.
- **Límites conocidos de la misma regla,** que encontró la sesión de revisión en la PR #616. Van en una tarea aparte, antes de la primera toma de posesión:
  - Un patio que está entero afuera puede crecer en dos pasos, si antes pasa a `estacion`.
  - Los límites de la concesión y los tramos se miran sin el día en que terminan. Uno que empezó después frena una corrección de días anteriores (422), y con un tramo desafectado una corrección desde la víspera agranda el patio afuera (201). Hoy ninguna ruta desafecta: tiene que estar resuelto antes de que exista.
  - Si el km del patio está en otro tramo que ya se corrió, el último no frena y un límite puede quedar fuera de la red sin aviso (tramos 0 a 1 y 1 a 10, patio de 0 a 2 con el km en 1,6, los dos corridos 0,5).
  - Con el límite de la concesión al principio del ramal, el km y los límites del patio entienden «afuera» al revés. Es anterior a esta tarea.
  - Repetir desde un día anterior el km que ya rige da 422 con una fecha que termina en 409.
- **Un `mal-cargado` de los límites de un patio usa los mismos km todos los días en que rige,** también los de antes de correr o invertir el tramo. Para separarlos va un `cambio` desde ese día.
- Que un acta registrada antes de la `0031` se confirme después no tiene test en el repo. La sesión de revisión lo probó con el código viejo y responde 201.

### Verificación

Node 24, con PostgreSQL y MinIO, sobre el código final:

- Lint, tipos de todos los paquetes, límites y trazabilidad, en verde.
- `modulos/red-ferroviaria` completo (146 archivos, 1692 tests), `apps/api` y `apps/worker` (58 archivos, 778 tests), en verde. `pnpm verificar` entero queda para el CI.
- **Orden de los tests:** el código se escribió antes que sus tests, así que no hubo rojo previo. Por eso se rompieron a propósito, de a una, 15 reglas, y cada una hizo fallar al menos un test: las huellas del acta, el anexo 2, el km entre los límites por las dos rutas, la `numeracion`, el patio al correr un tramo y sus días, el límite de la concesión, el motivo en el evento, la ruta después del acta, no delatar, lo que guarda la baja, el candado de la línea y la calibración.
- **Corrección de la revisión (dos tramos seguidos):** acá sí los tests fueron primero, en rojo por la ruta: cinco casos con un patio sobre la unión, hacia arriba y hacia abajo, y uno que controla que por la otra punta siga frenando.
- **Corrección de la segunda revisión (km y límites desde un mismo día):** tests primero, 13 en rojo por la ruta. Nueve de ellos recorren las combinaciones: los límites y el km empiezan antes, ese día o después; se manda el km, los límites o los dos, con `cambio`, `mal-cargado` y `mal-cargado` con `enFecha`; y cada 422 se sigue hasta el 201. Los tests nuevos y los que cambiaron corrieron cinco veces seguidas en verde.
- **Corrección de la tercera revisión:** tests primero, 7 en rojo por la ruta (el caso de 8 a 9,8 ya daba 422). El de un patio a caballo del fin de la concesión no estuvo en rojo por el código: controla que la regla nueva no trabe correr el tramo. El recorrido de combinaciones suma el km igual al que rige y pasa de 9 a 12 casos. Ningún assert existente cambió.
- La carrera entre dos pedidos se prueba con el candado de la línea tomado y esperando a que los dos lo pidan, sin tiempos fijos.
- La leyeron revisores independientes en cada vuelta, y la sesión de revisión sobre `223d41f9`: el código está bien y pidió corregir solo estos textos.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** El concesionario puede corregir el tipo de una estación, los km de inicio y fin de un patio y su posición en el mapa, con motivo, también después del Acta de Toma de Posesión. Puede decir que estaba mal cargado, y entonces vale desde el principio, o que cambió un día, y entonces antes de ese día se sigue leyendo lo anterior. Nada se borra y queda qué decía, quién lo cambió y por qué. El sistema no deja que el km de un patio quede fuera de sus límites. Además, dos errores ahora mandan a la ruta correcta: el de sacar un tramo con un responsable asignado y el de cargar una situación, un responsable o un eje cuando la línea ya tiene su acta. En los tests que ya estaban cambió un control: `cargaInicial.test.ts` exigía la lista exacta de rutas que escriben y ahora exige la misma más la nueva.
- **Por qué es sensible:** Cambia la red que congela el acta (contrato 5.4.2 y 9.6.7) y lo que el sistema responde sobre fechas pasadas.
- **Qué mirar:** El km de una estación no se puede corregir desde el principio, solo desde un día posterior al primero. Un patio con el km y los límites mal cargados queda con el dato viejo en sus primeros días. ¿Alcanza, o hace falta la tarea que lo permita antes de la primera toma de posesión? Además, el inventario que se congela con el acta no lleva las estaciones: si después se corrige una como mal cargada, cambia lo que se lee a la fecha del acta. ¿Hace falta congelar las estaciones con el acta?
- **Si está mal:** Una estación podría figurar con otro tipo, con límites de patio equivocados o en otro lugar del mapa. Se arregla con otra corrección, que queda registrada. Lo que el acta congeló no cambia, pero no incluye las estaciones: lo que una decía el día del acta se reconstruye con lo cargado, las correcciones y la auditoría.
