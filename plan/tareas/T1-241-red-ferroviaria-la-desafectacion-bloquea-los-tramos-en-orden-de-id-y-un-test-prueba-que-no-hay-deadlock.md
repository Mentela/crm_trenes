---
id: T1-241
titulo: Red ferroviaria: la desafectación bloquea los tramos en orden de id y un test prueba que no hay deadlock
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-198]
requisitos: [REQ-RED-032]
requiere_humano: false
---

## Objetivo

Nota fuera de alcance de la revisión de la PR #246 (T1-198), sesión del 2026-12-09, decidida por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Orden de bloqueo de los tramos en la desafectación»). Las Notas de T1-198 (`origin/tarea/T1-198`, `a98c9c7`) dicen: «dos pedidos con los mismos tramos en distinto orden (`[A, B]` y `[B, A]`) bloquean en distinto orden y pueden terminar en deadlock de la base; es previo a esta tarea».

Verificado contra el código, **hoy el orden ya es total, pero no lo garantiza el bloqueo**: `pedirDesafectacion` (`src/aplicacion/desafectacion.ts` en `origin/tarea/T1-198`, línea 87) recorre `pedido.tramoIds` y bloquea las versiones de cada tramo con `versionesBloqueadas` (líneas 98 y 99, y 193 a 202, `select … for update`), y `pedido.tramoIds` sale de `validarPedidoDeDesafectacion` (`src/dominio/desafectacion.ts`, línea 205 en la rama y 193 en `origin/desarrollo`, desde T1-70), que los deduplica y los ordena por id numérico. Así, `[B, A]` y `[A, B]` se bloquean los dos como `[A, B]`. La garantía contra el interbloqueo vive en una validación del dominio, lejos del `for update`, sin comentario que la ate al bloqueo y sin test: un cambio en la validación (por ejemplo, conservar el orden en que el usuario cargó los tramos para mostrarlo) reabre el deadlock sin que falle nada. `responderPedidoDeDesafectacion` (línea 257) bloquea el pedido (línea 271) y después desafecta sus tramos (`desafectarEn`, líneas 298 a 303) en el orden de `tramo_ids` (`order by tp.tramo_id`, líneas 224 y 225), que también es por id.

## Criterio de aceptación

- **Orden total fijo donde se bloquea.** Todo caso de uso de `src/aplicacion/desafectacion.ts` que bloquea más de un tramo los bloquea en orden ascendente de id numérico (bigint, no de texto: `"10"` va después de `"9"`), ordenados en el mismo lugar donde se toma el lock (una función que recibe los ids, los ordena y los bloquea, usada por `pedirDesafectacion` y por `responderPedidoDeDesafectacion`), con un comentario que diga por qué: dos transacciones que bloquean los mismos tramos los piden en el mismo orden y no se interbloquean (PostgreSQL, «Deadlocks», sección 13.3.4 de la documentación). No depende de que la validación los haya ordenado; la validación puede seguir ordenándolos.
- **Test que discrimina el orden (el principal)**, sobre la función que arma y ejecuta el bloqueo, con REQ-RED-032 en el título: con los ids en cualquier orden (por ejemplo `["10", "9", "2"]`, con distinta cantidad de dígitos para que un orden de texto falle), el orden en que pide los locks es el ascendente por id numérico. Se comprueba de forma determinista, sin depender del timing: capturando, en el orden en que se emiten, las sentencias `for update` que efectivamente se ejecutan contra la base (un plugin de Kysely o un envoltorio del ejecutor que las registra con sus parámetros), incluida la relectura de `versionesBloqueadas`; no alcanza con mirar el orden de los ids de entrada. Como cada tramo se bloquea al menos dos veces (el bloqueo y la relectura), el test exige sobre la secuencia capturada de ids de tramo de los `for update` que no decrezca (por id numérico) y que, quitando los repetidos consecutivos, sea exactamente `["2", "9", "10"]`. Tiene que fallar si alguien vuelve a recorrer la lista tal como llega o la ordena como texto (anotar en la PR que se corrió con el recorrido sin ordenar y falló).
- **Test con dos conexiones (complementario)**, integración contra la base real, REQ-RED-032 en el título, en `src/aplicacion/desafectacion.test.ts`, con la técnica de T1-198 para fijar el orden: la transacción 1 corre `pedirDesafectacion` con `[A, B]` dentro de una transacción abierta que todavía no confirma; la 2, desde otra conexión, lanza un pedido con `[B, A]` hasta que `pg_blocking_pids` la muestra esperando a la 1; se confirma la 1. La 2 termina con 409 `pedido-en-curso` (los tramos ya están en un pedido sin respuesta), **nunca** con `40P01` (deadlock_detected), y queda un solo pedido. Con ids de distinta cantidad de dígitos (por ejemplo 9 y 10). No basta solo: puede pasar aunque se pierda el orden (según cuándo cada transacción toma cada lock), por eso el que discrimina es el anterior.
- Los tests existentes de la desafectación (de T1-70 y T1-198) siguen pasando sin cambios.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #246 (T1-198), 2026-12-09: Notas de T1-198 en `origin/tarea/T1-198` (`a98c9c7`), punto de revisión «Fuera de alcance».
- REQ-RED-032; contrato 6.3.1 a 6.3.7; documentación de PostgreSQL, «Explicit Locking», «Deadlocks» (sección 13.3.4: la defensa es que todas las transacciones adquieran los locks en el mismo orden).
- Verificado contra `origin/tarea/T1-198` (`a98c9c7`): `modulos/red-ferroviaria/src/aplicacion/desafectacion.ts` (`pedirDesafectacion`, líneas 87 a 175; `versionesBloqueadas`, líneas 193 a 202; `tramo_ids` ordenados, líneas 224 y 225; `responderPedidoDeDesafectacion`, línea 257, con el bloqueo del pedido en la 271 y `desafectarEn` en las 298 a 303) y `src/dominio/desafectacion.ts` (línea 205); contra `origin/desarrollo` (`a43ebf2`): `src/dominio/desafectacion.ts` (línea 193). Ningún test de `modulos/red-ferroviaria` menciona `40P01` ni el orden de bloqueo.

## Notas

- Creada por T1-229 (2026-12-09). Automática: `modulos/red-ferroviaria`, sin datos, permisos ni textos con efecto legal, y no cambia asserts existentes. Depende de T1-198 (automática, PR #246 abierta) porque toca las mismas funciones que esa PR reescribe.
- El hallazgo, tal como lo anotó T1-198, no se reproduce hoy (la validación ya ordena); por eso el test nuevo puede pasar desde el primer intento. Lo que fija es que el orden no se pierda: la prueba de que el test detecta el problema es correrlo con el recorrido sin ordenar (anotarlo en la PR).
- **Ajuste de T1-260 (2026-12-09, revisión de la PR #251, por delegación de Lorenzo).** El test de dos conexiones no detecta por sí solo que se perdió el orden de bloqueo: puede pasar igual por timing. El criterio pasa a exigir como test principal uno determinista sobre la función que bloquea (sentencias capturadas u orden de los ids pedidos), y el de dos conexiones queda como complementario.
- **Ajuste de T1-264 (2026-12-10, revisión por delegación de Lorenzo).** Cada tramo se bloquea al menos dos veces, así que la secuencia capturada de `for update` no puede ser exactamente `["2", "9", "10"]`: el test exige que no decrezca y que, quitando los repetidos consecutivos, sea exactamente `["2", "9", "10"]`.
