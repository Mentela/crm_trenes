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

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #599, 2026-12-29, por delegación.

### Qué se hizo (2026-12-29)

- **La respuesta fija** (`apps/api/src/respuestaFija.ts`): un 500 `error-interno` en problem+json con el `traceId`, sin el mensaje ni la dirección del pedido. Sale cuando falla el envío de la respuesta de error, por un gancho `onSend` o porque Node rechaza un encabezado. Antes salía el mensaje y, si lo lanzado no era un `Error`, el objeto entero con su `detail`.
- **En el log** queda «la respuesta de error no se pudo enviar», con `falla` (el resumen), `ruta` y el mismo `traceId`. La primera falla deja además su línea de siempre.
- **Dónde se monta.** Al manejador por omisión de Fastify no se lo puede cambiar. Un segundo `setErrorHandler` en el mismo contexto lo desaconseja su documentación y escribe un aviso cada vez que se arma la app. Se reemplaza la línea de log que Fastify escribe justo antes de responder (`defaultErrorLog` de `LogController`): ahí se responde. Depende de ese orden, que Fastify 5.12.8 cumple; si una versión lo cambia, fallan los tests.
- **Qué se conserva de la respuesta que no salió:** solo `connection`, que pone quien deja el cuerpo del pedido sin leer. El nombre de un archivo, su largo o la compresión se sacan.
- **La red del log** es la de `@crm/nucleo/errores-en-registros`, con los tres arreglos de T1-592. Se borró `apps/api/src/sinErroresEnteros.ts`.

### Los casos que se cuidaron

| Caso | Qué pasa |
| --- | --- |
| Respuesta ya empezada | Se corta la conexión sin agregarle nada: el cliente sabe que le falta una parte |
| Descarga que falla antes del primer dato | Sale la fija, sin los encabezados del archivo |
| Descarga que se corta a la mitad | Igual que antes: la corta Fastify y no llega acá |
| Respuesta que ya se mandó entera | No se corta, aunque todavía esté viajando |
| HEAD | Los encabezados de la fija, sin cuerpo; la conexión sirve para el pedido siguiente |
| `topesAntesDeParsear.ts` | El lugar se libera: con la fija, con la conexión cortada y si el cliente cortó antes. No se tocó |
| `modoDegradado.ts` | La lectura que iba a cortar con 503 sale con la fija, sin los datos. No se tocó |
| Error con `headers: null` | Fastify fallaba al copiarlos y mandaba el mensaje: `tolerarEncabezadosNulos` lo evita |

### Límites

- La fija es siempre 500, aunque lo que no se pudo enviar fuera un rechazo (un 409, por ejemplo) o el error trajera su propio estado. Antes se conservaba ese estado.
- Una dirección mal escrita (`/%zz`) la rechaza Fastify antes de llegar a los ganchos, con un JSON propio que repite el camino pedido. Es anterior y no es una respuesta que falla: no se tocó.
- En `docs/arquitectura.md` se agregó una línea. La de T1-581 todavía enlaza `apps/api/src/sinErroresEnteros.ts`, que ya no existe: hay que corregirla aparte, porque en esta tarea a ese archivo solo se le agregan líneas.

### Verificación

- **En rojo antes del cambio:** 13 de los 16 primeros tests de `respuestaQueFalla.test.ts`, 8 de ellos con el nombre en la respuesta. Los otros tres cuidan lo que no tenía que cambiar. El de `headers: null` se sumó después, también en rojo.
- Los tests van por ruta, con errores de PostgreSQL (22P02) de consultas hechas con `crm_app`. Los de HEAD, la respuesta empezada, la que ya salió y los topes usan una conexión real.
- Sacando de a una cada parte de `respuestaFija.ts` (limpiar los encabezados, el texto del estado, `connection`, no cortar la que ya salió, `hijack`) falla algún test.
- **No cambió ningún assert existente:** `fallasEnElLog.test.ts` y `log.test.ts` siguen iguales.
- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `apps/api` y `apps/worker`. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** si algo falla en la API y además falla el envío del aviso de error, el usuario recibe un mensaje fijo con un número de seguimiento. Antes recibía el texto del error.
- **Por qué es sensible:** el texto de un error de la base puede citar el nombre o el documento de una persona, y lo vería quien hizo el pedido (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** en `respuestaQueFalla.test.ts`, ¿falta alguna forma de que falle una respuesta? Y con el número de seguimiento, ¿alcanza lo que queda en el log para encontrar la causa?
- **Si está mal:** se corrige en `apps/api/src/respuestaFija.ts`. Lo que un usuario ya haya visto no se puede retirar; hoy ningún gancho provoca esta falla.
