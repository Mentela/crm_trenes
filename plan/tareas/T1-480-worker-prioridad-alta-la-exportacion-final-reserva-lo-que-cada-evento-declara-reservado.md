---
id: T1-480
titulo: Worker: prioridad alta: la exportación final reserva lo que cada evento declara reservado
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-479]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La exportación completa, pedida sin los datos reservados, saca `eventos/outbox.csv` con `datos` entero, también lo que cada evento declara en `reservados`. La entrega a un sistema externo ya lo saca con `quitarReservados`. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Sin los datos reservados, `datos` de `eventos.outbox` sale sin las rutas que la fila declara en `reservados`, con la regla de [T1-479](T1-479-base-prioridad-alta-la-exportacion-puede-reservar-una-parte-de-una-columna.md) y las mismas rutas que usa `quitarReservados` de `@crm/eventos`. Vale para los eventos de todos los módulos.
- Con los datos reservados, sale completo.
- Si `reservados` nombra un campo que el evento no trae, o tiene una forma inesperada, no sale nada en claro: sale «[reservado]» en lugar del objeto entero, y el manifiesto dice que la columna se trató. La regla es sincrónica y no lanza nunca: si lanzara, el pedido fallaría en cada intento (sesión de revisión, PR #491).
- El archivo deja ver que había un dato y cuál era, como «[reservado]» en las demás exportaciones. `quitarReservados` borra la clave: si se usa, se tiene que notar de otra forma.
- Se revisa si los datos del evento se copian en otra tabla que también se exporta: entregas a sistemas externos, trabajos de la cola y tablas de otros módulos. Si hay copias, se tratan igual o se listan en Notas.
- Con test: un evento con `reservados`, por ejemplo `sucesos.arrollamiento-registrado`, exportado de las dos formas, y el valor buscado en todos los archivos del paquete.
- El manifiesto lo dice y el paquete verifica. Si cambia el formato que fija el ADR 0015, va antes un ADR en `Propuesta` y la tarea pasa a `bloqueada`. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** datos personales que salen de la empresa.
- Pedida por la sesión de revisión en la PR #480, 2026-12-25.
- **Hecho (2026-12-25).** El plan fue: tests en rojo, la regla en `apps/worker/src/exportacion/reservadosDeLosEventos.ts`, pasarla en `reglas` solo para el esquema `eventos`, y sacar de a un control para ver fallar su test.
- **Qué sale en `datos` sin los datos reservados:**
  - En cada ruta declarada en `reservados`, «[reservado]» en el lugar del dato, sea un texto, un número, un objeto o una lista. En una lista, en cada elemento. El arrollamiento sale con `"conductor": "[reservado]"`.
  - Un dato nulo sigue nulo, como en la exportación de sucesos: no había nada. Una lista vacía sigue vacía si la ruta apunta a un dato de adentro; si apunta a la lista misma, sale «[reservado]».
  - «[reservado]» en lugar del objeto entero si una sola de las rutas no está en los datos, no es válida para `rutaReservadaValida`, o si `reservados` o `datos` tienen otra forma. También si la ruta pasa por un dato nulo: `victima.dni` con `victima` nula.
  - Un evento que no declara nada sale con el texto de la base, sin cambios.
- **No usa `quitarReservados`,** que borra la clave. Usa `rutaPresente` y `rutaReservadaValida` de `@crm/eventos`, y un test comprueba que, sacando las rutas de las dos partes, lo que sale es lo mismo que recibe un sistema externo.
- **Nunca lanza:** todo lo que puede fallar está adentro de un `try` que devuelve el objeto entero reservado, sin guardar ni escribir el error.
- **Formato y ADR 0015:** no cambia. El manifiesto de `eventos` lista `outbox.datos` en `columnasTratadas`, el campo que sumó T1-479. La indicación de la tarea lo nombra como si fuera la función; la función va en la opción `reglas`.
- **Copias de los datos de los eventos que también se exportan: ninguna lleva lo reservado.** Miré todo lo que lee `datos` del outbox:
  - Entregas a sistemas externos: `eventos.entregas` guarda ids, estado, código y un motivo de error sin datos (`plataforma/eventos/src/despachador.ts:195`, `:307` y `:552`).
  - Recepciones: `eventos.recepciones` guarda el suscriptor y el id del evento (`plataforma/eventos/src/despachador.ts:338`).
  - Trabajos de pg-boss: los del despachador llevan solo ids (`plataforma/eventos/src/despachador.ts:33` y `:35`). El de la exportación lleva `pedidoId` (`apps/worker/src/trabajos.ts:160`). Además, el esquema `pgboss` no se exporta: no es el de ningún paquete (`descubrirFuentes`).
  - Ambiente: `ambiente.incidentes_ambientales` copia el id, el número, la empresa, el lugar y la hora del suceso (`modulos/ambiente/src/aplicacion/incidentes.ts:397`, `:403`). Esos eventos no declaran reservados.
  - Red ferroviaria: `bajas_por_cierre_de_cruce` y `mensajes_rechazados` copian datos del cierre de un cruce o el error al leerlo (`modulos/red-ferroviaria/src/aplicacion/cierreDeCruce.ts:70`, `:168`, `:206`). Ese evento no declara reservados.
- **De dónde sale el legajo del arrollamiento:** de `sucesos.personas_del_suceso`, que está marcada como reservada y no sale (`modulos/sucesos/db/migraciones/0002-suceso.sql:95`). La auditoría del arrollamiento no lo lleva (`modulos/sucesos/src/aplicacion/arrollamientos.ts`, `registrarArrollamientoSiCorresponde`).
- **Hoy un solo evento declara reservados:** `sucesos.arrollamiento-registrado`. La regla mira cada fila, no el tipo, así que vale para los de los demás módulos sin tocar el worker.
- **Tests:** 32 nuevos de la regla y 3 de la exportación completa, contra PostgreSQL y el almacén de prueba. Los 3 buscan el valor en todos los archivos del paquete ya desempaquetado; el tar no va comprimido. Con la regla vacía fallaban todos salvo los que fijan lo que ya salía bien: un evento sin reservados, un dato nulo, una lista vacía y la exportación con los reservados. Los casos que se agregaron o corrigieron después se vieron en rojo sacando el control de cada uno. Sacar la regla del trabajo hace fallar dos de los tres de la exportación.
- **No cambió ningún assert de tests que ya existían.**
- **Sin cumplir o sin probar:**
  - Si un evento lleva un dato personal y no lo declara en `reservados`, sale completo. También los de la versión 1 de los ocho que cambió T1-456, si ya estaban guardados.
  - El manifiesto dice qué columna se trató, no en qué filas ni cuándo salió reservado el objeto entero, y el log tampoco. En el archivo se ve: `datos` es el texto «[reservado]».
  - De una lista se ve cuántos elementos tenía si la ruta apunta a un dato de adentro.
  - Los demás textos personales que saca la exportación sin reservados son de T1-469, que no se adelantó.
- **Verificación local:** `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites` y `pnpm trazabilidad` con código de salida 0. Vitest con `--maxWorkers=2` en `apps/worker` completo, `modulos/exportacion` y `apps/api/src/exportacionDePuntaAPunta.test.ts`: 491 tests en verde, 39 archivos. La corrida completa con cobertura (`pnpm verificar` entero) queda para el CI: el equipo es compartido.
- **Revisión:** dos revisores en contexto limpio, de código y de seguridad, sobre el commit 295250e, sin hallazgos críticos, altos ni medios. De dos bajos salieron precisiones de esta nota.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** alta
- **Qué cambió:** la exportación completa pedida sin los datos reservados ya no saca los datos que cada evento declara reservados: en su lugar dice «[reservado]», y el resto del evento sale igual. Hoy el único evento que declara alguno es el de un arrollamiento, con el legajo del conductor. Si un evento declara mal qué es reservado, sale «[reservado]» en lugar de todos sus datos. Con los datos reservados sale completo, como antes. No cambió ningún assert de tests que ya existían.
- **Por qué es sensible:** son datos personales que salen de la empresa en la entrega final de la concesión (Ley 25.326, arts. 4 y 10; técnico 9.2.6).
- **Qué mirar:** si un evento declara mal qué es reservado, la exportación termina bien y sus datos se ven tapados en el archivo, pero ni el manifiesto ni el log avisan de esa fila. ¿Alcanza con eso, o quien exporta tiene que enterarse?
- **Si está mal:** la regla se cambia en `apps/worker/src/exportacion/reservadosDeLosEventos.ts`, sin migración: los eventos guardados en la base no cambian y se puede pedir otra exportación. Si la regla deja pasar un dato, sale en el paquete, y una copia ya descargada no se puede retirar. Un dato personal que un evento lleva sin declararlo reservado sigue saliendo completo.
