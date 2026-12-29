---
id: T1-581
titulo: API: prioridad alta: un error no controlado no deja datos de personas en el log
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-580]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Cuando algo falla y la respuesta es un 500, `apps/api/src/app.ts` escribe el error entero en el log («error no controlado»). Si viene de la base, el mensaje o el `detail` pueden citar el nombre de una persona. Pasa en todos los módulos. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Del error quedan la clase, el código, el nombre de la restricción y de la tabla y las líneas de la pila sin su encabezado, con la función de [T1-580](T1-580-nucleo-prioridad-alta-lo-que-queda-de-un-error-en-el-log-sin-datos-de-personas.md). Se suman la plantilla de la ruta y el `traceId`. Nada de `message`, `detail`, `where`, `hint` ni las causas enteras.
- Vale para cualquier error que no sea de dominio, no solo los de la base.
- La nota lista los demás lugares de `apps/api` que escriben un error en el log (el pool, el arranque, el apagado, la salud, los ganchos) y qué se hizo con cada uno.
- Tests por ruta con errores reales de PostgreSQL que citen un nombre: no aparece ni en el log ni en la respuesta, y con lo que queda se encuentra la falla.
- La respuesta no cambia: el mismo 500, con el mismo cuerpo.
- Los asserts existentes no se aflojan: si uno exige el mensaje en el log, la nota dice qué exigía y por qué cambia. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #591, 2026-12-29, por delegación.
- Lo que un módulo escribe por su cuenta en el log queda en la tarea de cada módulo.

### Qué se hizo (2026-12-29)

- **«error no controlado»** (`app.ts`) escribe `falla`, el resumen entero de `resumenDelError` (con `causa` y `errores`), y `ruta`, la plantilla. El `traceId` ya lo pone Fastify en cada línea del pedido. La respuesta no cambia.
- **Una red en el log de la API** (`src/sinErroresEnteros.ts`, montada en `crearLog`): si alguien le pasa un error entero, se escribe su resumen. Alcanza a Fastify y a los módulos, porque los logs de cada pedido son hijos de ese. Cambia `log.error(error)` y la clave `err` por `falla`, los errores en cualquier otra clave o en una lista, y los que van como dato del texto. Si la línea no trae texto, o su texto es el mensaje del error, dice «error sin descripción»: pino usaba el mensaje.
- **La clave es `falla`, no `err`.** Conviene que T1-582 use la misma.

- **Si además falló la auditoría del intento**, la línea suma `falloDeLaAuditoria`, también resumido. Conformidades y constataciones lo cuelgan del error del pedido para que se vea (T1-258), y con solo el resumen del error se perdía sin aviso. Ahora también sale cuando el pedido se rechaza con un error de dominio, que antes no lo mostraba. Lo encontró la revisión independiente.

### Los lugares de `apps/api` que escriben un error

| Lugar | Qué se hizo |
| --- | --- |
| `app.ts`, error no controlado | `falla` y `ruta` |
| `arranque.ts`, conexión ociosa del pool (`pool.on("error")`) | `falla` |
| `arranque.ts`, error al cerrar el pool | `falla` |
| `servidor.ts`, la API no pudo arrancar | `falla`, y `motivo` solo en cinco errores propios (ver abajo) |
| `servidor.ts`, `console.error` de la configuración inválida | Queda: es texto de la API con los nombres de las variables; todavía no hay log |
| `apagado.ts`, el apagado no terminó prolijo | `falla` |
| `salud.ts`, la base no responde | `falla` |
| `modoDegradado.ts`, cuatro líneas (evaluar el STC; auditar, con error permanente, transitorio e inesperado) | `falla`; el contenido de los cambios pendientes sigue entero, porque es el respaldo de la auditoría y no lleva datos de personas |
| `marcaDeProduccion.ts`, `pool.on("error")` | No escribe nada; no cambia |
| `modoDegradado.ts` y `topesAntesDeParsear.ts`, los demás `log.warn` y `log.error` | No llevan un error; no cambian |
| `uncaughtException` y `unhandledRejection` | No había nada y Node escribía el error entero en la salida de error. `src/fallasDelProceso.ts` escribe `falla` y `origen`, y el proceso sale con 1, como antes |
| `log.error(err)` y `log.warn({ err })` sueltos | En `apps/api` no quedan; si aparece uno, lo cubre la red |
| pg-boss | La API no lo usa: no lo tiene de dependencia ni lo arranca. Sus errores son del worker (T1-582) |

**Lo que escribe Fastify solo**, cubierto por la red. Con test y un error real de la base: «request errored» (un gancho `onResponse` que falla), la respuesta que se corta a la mitad, el manejador que falla después de responder y el gancho `onListen`. Sin test propio, por el mismo camino: el manejador de errores por omisión, `writeHead`, el serializador, `onRequestAbort`, un segundo `reply.send` y el error de un cliente, que además traía los bytes recibidos.

**En otros paquetes**, sin tocar: `plataforma/identidad/src/plugin.ts` («no se pudo derivar el alcance de la red») y `modulos/bienes/src/aplicacion/inventarioInicial.ts` («No se pudo auditar lo visto en el almacén…») pasan `err` entero. En la API los cubre la red; con otro log, no.

### El arranque

- `motivo` es el mensaje de `BaseDesactualizada`, `BaseSinMarcaDeProduccion`, `BaseDeProduccionFueraDeProduccion`, `MarcaIlegibleFueraDeProduccion` y `MarcaSinRespuesta`. Son las instrucciones para quien despliega, escritas por la API, y ninguno repite el mensaje de otro error.
- **De cualquier otra falla del arranque ya no se ve el mensaje.** Una ruta sin permiso o una migración que falla en desarrollo dejan la clase, el código y las líneas de la pila.

### Límites

- La red no busca un error más adentro que una clave o una lista del objeto, ni en un texto armado con el mensaje (`` `falló: ${error.message}` ``). Eso queda en la tarea de cada módulo.
- De un logger hijo, la red cubre el error que se pasa en cada línea y el de la clave `err` de sus datos (`child({ err })`), no el de otra clave de sus datos. Hoy ningún código llama a `child` con un error.
- **Si falla también el envío de la respuesta de error, Fastify manda el mensaje al cliente.** Pasa cuando un gancho `onSend` falla las dos veces: se comprobó con uno de prueba. Es anterior a esta tarea y hoy ningún gancho lo provoca, porque los dos `onSend` del repo no hacen nada que falle en una respuesta de error. En el log, en cambio, queda solo el resumen. No se tocó porque cambia la respuesta: conviene una tarea aparte.

### Asserts existentes que cambiaron

- `modoDegradado.test.ts`, tres: exigían `err: { code: "23514" }`, `err: { code: "23505" }` y `err: { codigo: "auditoria-fuera-de-limite" }`. Exigen los mismos códigos en `falla: { codigo }`. La línea ya no lleva `err`.
- `arranque.test.ts`, la ayuda `noArranca`: leía el texto en `err.message` y lo lee en `motivo`; además exige que no haya `err`. Los textos exigidos son los mismos.

### Verificación

- **En rojo antes del cambio:** 13 de los tests de `fallasEnElLog.test.ts`, y los dos que se sumaron después de la revisión (la auditoría que falla y el log hijo). Uno de esos, el de «request errored» con la conexión rota a mano, no llegaba a esa línea: se cambió por el gancho `onResponse` que falla.
- Los dos del proceso real, escritos con el código ya hecho, fallan si se saca `instalarFallasDelProceso` de `servidor.ts`.
- Los tests leen la línea ya escrita. Las rutas atienden con `crm_app` y los errores son de PostgreSQL (22P02, 23505 y 23514). Los de `uncaughtException` y `unhandledRejection` corren además sobre el proceso real y miran sus dos salidas.
- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `apps/api`. `apps/worker` no usa nada de lo que cambió. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando algo falla en la API, el log ya no guarda el error entero. Queda qué clase de error fue, su código, la restricción y la tabla de la base, en qué archivo y línea pasó, la ruta y el número de seguimiento que recibe el usuario. Vale también para lo que escriben Fastify y los módulos, y para un error que corta el proceso.
- **Por qué es sensible:** el mensaje de un error de la base puede citar el nombre o el documento de una persona, y el log lo lee gente que no tiene por qué verlo (Ley 25.326, arts. 4 y 9). También quita información a quien investiga una falla.
- **Qué mirar:** con el número de seguimiento de un error 500, ¿alcanza lo que queda en el log para encontrar la causa? Y si la API no arranca por algo que no sea la marca de la base o las migraciones pendientes, ahora se ve la clase y el lugar, no el mensaje: ¿alcanza para quien despliega?
- **Si está mal:** si falta una pista, se agrega al resumen en `plataforma/nucleo` o a la lista de errores del arranque que muestran su motivo. Lo que no se escribió no se recupera; hay que repetir la falla.
