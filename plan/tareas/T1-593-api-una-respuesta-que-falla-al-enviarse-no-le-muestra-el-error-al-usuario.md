---
id: T1-593
titulo: API: una respuesta que falla al enviarse no le muestra el error al usuario
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-581, T1-592]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Si un gancho `onSend` falla, y falla otra vez al enviar la respuesta de error, Fastify le manda al cliente el mensaje del error. Se leyó en su código al revisar [T1-581](T1-581-api-prioridad-alta-un-error-no-controlado-no-deja-datos-de-personas-en-el-log.md). Hoy ningún gancho lo provoca, pero uno nuevo lo haría sin que nadie lo note, y el mensaje de la base puede citar a una persona. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- La respuesta sale siempre como un `problem+json` fijo, sin el mensaje, con el mismo `traceId` que queda en el log.
- Test visto en rojo antes: un gancho que falla las dos veces con un error de PostgreSQL que cita a una persona. El nombre no está en la respuesta ni en el log, y con el `traceId` se encuentra la falla.
- `apps/api` usa `sinErroresEnteros` de `@crm/nucleo/errores-en-registros` y borra su copia. Los tests de `fallasEnElLog.test.ts` y `log.test.ts` siguen iguales.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; RFC 9457; REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** La tarea decía media; `apps/api/src/app.ts` toca la operación y `pr.mjs` pide alta. Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #599, 2026-12-29, por delegación.

### Qué se hizo (2026-12-29)

- **La respuesta fija** (`apps/api/src/respuestaFija.ts`): un 500 `error-interno` en problem+json con el `traceId`, sin el mensaje ni la dirección del pedido. Sale cuando falla el envío de la respuesta de error, por un gancho `onSend` o porque Node rechaza un encabezado. Antes salía el mensaje y, si lo lanzado no era un `Error`, el objeto entero con su `detail`.
- **En el log** queda «la respuesta de error no se pudo enviar», con `falla` (el resumen), `ruta` y el mismo `traceId`. La primera falla deja además su línea de siempre.
- **Dónde se monta.** Al manejador por omisión de Fastify no se lo puede cambiar. Un segundo `setErrorHandler` en el mismo contexto lo desaconseja su documentación y escribe un aviso cada vez que se arma la app. Se reemplaza la línea de log que Fastify escribe justo antes de responder (`defaultErrorLog` de `LogController`): ahí se responde. Depende de ese orden, que Fastify 5.12.8 cumple; si una versión lo cambia, fallan los tests.
- **Qué se conserva de la respuesta que no salió:** solo `connection: close`, que pone quien deja el cuerpo del pedido sin leer. Otro valor no, porque lo puede traer el error. El nombre de un archivo, su largo o la compresión se sacan.
- **La red del log** es la de `@crm/nucleo/errores-en-registros`, con los tres arreglos de T1-592. Se borró `apps/api/src/sinErroresEnteros.ts`.

### Los casos que se cuidaron

| Caso | Qué pasa |
| --- | --- |
| Respuesta ya empezada | Se corta la conexión sin agregarle nada: el cliente sabe que le falta una parte. En los cortes no corre `onResponse` |
| Descarga que falla antes del primer dato | Sale la fija, sin los encabezados del archivo |
| Descarga que se corta a la mitad | Igual que antes: la corta Fastify y no llega acá |
| Respuesta que ya se mandó entera | No se corta, aunque todavía esté viajando |
| HEAD | Los encabezados de la fija, sin cuerpo; la conexión sirve para el pedido siguiente |
| `topesAntesDeParsear.ts` | El lugar se libera: con la fija, con la conexión cortada y si el cliente cortó antes. No se tocó |
| `modoDegradado.ts` | La lectura que iba a cortar con 503 sale con la fija, sin los datos. No se tocó |
| Un 204, un 304 o un 1xx con un encabezado que Node rechaza | Se corta la conexión: Node ya anotó que no lleva cuerpo, y cualquier respuesta de error anunciaría uno que no manda. El cliente tomaría por él la respuesta siguiente, que detrás de un proxy puede ser de otra persona. Vale también con `content-type` o `content-length` inválidos, que Fastify saca antes de responder. Se mira `_hasBody` de Node, que no es público: si cambia, fallan los tests |
| Respuesta en trozos (`transfer-encoding: chunked`) con un encabezado que Node rechaza | Sale la fija entera, sin trozos. Si el inválido es `content-type`, Fastify lo saca y sale la respuesta de error de siempre |
| Otro error después de la fija: un gancho que avisa dos veces, o una ruta asíncrona que responde y además termina | Queda en el log («otro error después de responder»). La primera versión de esta PR dejaba a Fastify sin manejador y el proceso se cerraba, con los pedidos de todos. Se cambia una propiedad de Fastify que no es pública: si cambia, fallan los tests |
| Error con `headers: null` | Fastify fallaba al copiarlos y mandaba el mensaje: `tolerarEncabezadosNulos` lo evita |

### El log con la respuesta ya empezada

Si una ruta escribe directo en la respuesta y después falla o devuelve otra, o responde dos veces, Fastify avisa en el log con un texto que copia la dirección entera, con su consulta. `log.ts` deja el aviso sin la dirección: el `traceId` dice qué pedido es. Era anterior a esta tarea y ninguna ruta de los módulos lo provoca.

### Límites

- Un error con un `headers` que falla al leerlo, o con un `statusCode` que no se puede comparar, hace fallar a Fastify antes de llegar a la fija, y sale su mensaje. Solo pasa con un error armado a propósito: no hay código del repo ni de sus dependencias que lo haga.
- La fija es siempre 500, aunque lo que no se pudo enviar fuera un rechazo (un 409, por ejemplo) o el error trajera su propio estado. Antes se conservaba ese estado.
- Un gancho `onSend` con `callback` que avisa un error y más tarde avisa que salió bien, o que avisa dos veces que salió bien, todavía cierra el proceso (`ERR_HTTP_HEADERS_SENT` sin atender). Con Fastify sin cambios pasa lo mismo. Hoy ningún gancho `onSend` del repo usa `callback`: se escriben con `async`.
- Una dirección mal escrita (`/%zz`) la rechaza Fastify antes de llegar a los ganchos, con un JSON propio que repite el camino pedido. Es anterior y no es una respuesta que falla: no se tocó.
- En `docs/arquitectura.md` se agregó una línea. La de T1-581 todavía enlaza `apps/api/src/sinErroresEnteros.ts`, que ya no existe: hay que corregirla aparte, porque en esta tarea a ese archivo solo se le agregan líneas.

### Verificación

- **Dos revisiones independientes**, sin nada crítico, alto ni medio. Encontraron cuatro bajas: se corrigieron tres (la dirección en el log, el 204 y el 304, y los trozos), con cinco tests en rojo antes, y la otra es el primer límite. Una tercera lectura, de esos arreglos, encontró que el corte del 204 y el 304 no cubría todas las variantes (el texto del estado puesto por la ruta, los 1xx y los encabezados que saca Fastify): se corrigió, con cuatro casos más en rojo antes. La sesión de revisión encontró que otro error después de la fija cerraba el proceso, y que la fija copiaba cualquier `connection` del error: se corrigieron, con cuatro tests en rojo antes. Una cuarta lectura encontró que uno de esos tests fallaba a veces con la máquina cargada (ahora espera la línea del log y no un tiempo fijo) y que ninguno cuidaba `hijack` ni que se reponga `send`: se sumaron dos.
- **En rojo antes del cambio:** 13 de los 16 primeros tests de `respuestaQueFalla.test.ts`, 8 de ellos con el nombre en la respuesta. Los otros tres cuidan lo que no tenía que cambiar. El de `headers: null` se sumó después, también en rojo.
- Los tests van por ruta, con errores de PostgreSQL (22P02) de consultas hechas con `crm_app`. Los de HEAD, la respuesta empezada, la que ya salió y los topes usan una conexión real.
- Sacando de a una cada parte de `respuestaFija.ts` (limpiar los encabezados, el texto del estado, `connection`, no cortar la que ya salió, `hijack`, el manejador que solo anota, reponer `send`) falla algún test.
- **No cambió ningún assert existente:** `fallasEnElLog.test.ts` y `log.test.ts` siguen iguales.
- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `apps/api` y `apps/worker`. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** si algo falla en la API y además falla el envío del aviso de error, el usuario recibe un mensaje fijo con un número de seguimiento. Antes recibía el texto del error.
- **Por qué es sensible:** el texto de un error de la base puede citar el nombre o el documento de una persona, y lo vería quien hizo el pedido (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** en `respuestaQueFalla.test.ts`, ¿falta alguna forma de que falle una respuesta? Y con el número de seguimiento, ¿alcanza lo que queda en el log para encontrar la causa?
- **Si está mal:** se corrige en `apps/api/src/respuestaFija.ts`. Lo que un usuario ya haya visto no se puede retirar; hoy ningún gancho provoca esta falla.
