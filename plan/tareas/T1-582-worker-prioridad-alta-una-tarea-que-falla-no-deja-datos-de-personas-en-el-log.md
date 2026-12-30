---
id: T1-582
titulo: Worker: prioridad alta: una tarea que falla no deja datos de personas en el log
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-580, T1-592]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Desde [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md) la cola guarda solo la clase y el código de una falla, pero el error de la base queda entero en el log del worker, con el mensaje y el `detail`, que pueden citar el nombre de una persona. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Del error quedan la clase, el código, el nombre de la restricción y de la tabla y las líneas de la pila sin su encabezado, con la función de [T1-580](T1-580-nucleo-prioridad-alta-lo-que-queda-de-un-error-en-el-log-sin-datos-de-personas.md). Se suman la cola y el id del trabajo. Nada de `message`, `detail`, `where`, `hint` ni las causas enteras.
- Vale para todo lo que pasa por `paraElLog` y `dejarEnElLog` (`src/fallas.ts`) y para los lugares que escriben el error sin pasar por ahí, como `src/exportacion/restos.ts`. La nota los lista.
- El resumen va en la clave `falla`, la misma que usa la API ([T1-581](T1-581-api-prioridad-alta-un-error-no-controlado-no-deja-datos-de-personas-en-el-log.md)), y el log del worker pasa por la red compartida de [T1-592](T1-592-nucleo-prioridad-alta-la-red-que-resume-los-errores-del-log-la-comparten-la-api-y-el-worker.md): alcanza también a lo que escriben pg-boss y los módulos.
- pg-boss guarda el error de un trabajo fallido en su tabla (`output`). La nota dice qué queda ahí y si sale en alguna exportación. Si puede citar a una persona, se corrige acá, con test.
- De un error del almacén quedan, como hoy, el código, el estado y el número del pedido.
- Lo que hoy dice que el mensaje quedó en el log (`DONDE_QUEDO_EL_MENSAJE`) dice lo que queda de verdad.
- Lo que escribe el despachador de eventos por su cuenta es de `plataforma/eventos`: si también deja el mensaje de la base, la nota lo dice y propone su tarea. Acá no se toca.
- Tests con un error real de PostgreSQL que cite un nombre, en una tarea programada y en un suscriptor: no aparece ni en el log ni en la cola, y con lo que queda se encuentra la falla.
- Los asserts existentes no se aflojan: si uno exige el mensaje en el log, la nota dice qué exigía y por qué cambia. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #591, 2026-12-29, por delegación.

### Qué se hizo (2026-12-30)

- **`paraElLog`** (`src/fallas.ts`) devuelve el resumen de `resumenDelError`, y va en la clave `falla`. `dejarEnElLog` suma `cola` y `trabajoId`. Ya no hay `err` ni `causas`: las causas eran objetos armados con `stdSerializers.err`, que la red compartida no reconoce como errores; ahora van resumidas adentro de `falla`.
- **Del almacén** se agrega `falla.almacen`, una lista con `codigo`, `estado` y `pedido`, esté en el error, en una causa o en un `AggregateError`. Los pone quien contesta, así que cada uno queda solo si tiene la forma de uno (las de T1-558). Antes, algo con la forma de una clave de acceso pasaba como código.
- **Un certificado rechazado deja su código** (`DEPTH_ZERO_SELF_SIGNED_CERT`), del almacén y de un webhook. `src/codigosDeConexion.ts` tiene la misma lista cerrada que `errorDelAlmacen.ts` de bienes (T1-557), copiada porque el worker no importa de un módulo por dentro. Con ella salen `falla.almacen` y el `codigo` de cada error que el resumen del núcleo deja sin código. En la cola sigue solo la clase, porque ese texto lo arma el núcleo.
- **La red** (`src/log.ts`): `crearLog` monta `sinErroresEnteros` en el gancho `logMethod` y `err: resumenDelError` en los serializadores, para `child({ err })`. Alcanza a los módulos y a los loggers hijos.
- **Si el log falla**, por la consola sale el mismo resumen, también del error del log. Antes salía el error entero.
- **pg-boss avisa sus errores con una copia sin clase** (`{ ...error, message, stack, queue }`). `fallaDePgBoss` le devuelve la clase a los de PostgreSQL; sin eso se perdían el SQLSTATE, la tabla y la restricción. Suma la cola.
- **`src/fallasDelProceso.ts`**: un error que nadie atiende lo escribía Node entero en la salida de error. Ahora queda `falla` y `origen`, y el proceso sale con 1, como antes. Es lo mismo que hizo T1-581 en la API. Si la salida estándar no se puede escribir (disco lleno, nadie que la lea), el resumen va a la salida de error, también sin el mensaje. En ese caso se sacan los avisos de salida del proceso: pino reintenta sin fin lo que le quedó por escribir, y el worker no terminaba nunca.
- **Un registro mal hecho dice cuál fue:** `RegistroInvalido` (`src/registroInvalido.ts`) es la clase de los errores de tarea o trabajo repetido, cron ilegible y zona inexistente, y de los demás de las mismas validaciones (nombre, reintentos, vencimiento, espera, suscriptor repetido, y el nombre o el filtro de un suscriptor). `principal.ts` compone los módulos y crea el worker adentro del `try`: antes esos errores salían como «error sin atender», sin decir qué tarea era.
- **`DONDE_QUEDO_EL_MENSAJE` pasó a `QUE_QUEDO_EN_EL_LOG`**: «En el log del worker quedó dónde falló, sin el mensaje del error». Sale en `pgboss.job.output` y en el motivo de una exportación fallida. Los motivos ya guardados no cambian.

### Los lugares del worker que escriben un error

| Lugar | Qué queda |
| --- | --- |
| `tareas.ts`, un intento de una tarea | `falla`, `cola`, `trabajoId`, `tarea` |
| `trabajos.ts`, un intento de un trabajo y un payload inválido | `falla`, `cola`, `trabajoId`, `trabajo` |
| `mantenimiento.ts`, la vuelta que falla y su registro | `falla`, `cola`, `mantenimiento`; no hay un trabajo |
| `exportacionCompleta.ts`, cuatro líneas con `dejarEnElLog` | `falla`, `cola`, `trabajoId`, `pedidoId` |
| `exportacionCompleta.ts` y `worker.ts`, conexión ociosa del pool | `falla` |
| `worker.ts`, evento `error` de pg-boss | `falla` y `cola` |
| `worker.ts`, trabajo fallido del despachador | `falla`, `cola`, `trabajoId` |
| `worker.ts`, falla del barrido del outbox | `falla` |
| `apagado.ts`, el apagado falló | `falla` |
| `exportacion/restos.ts`, dos líneas que pasaban `err` entero | `falla` y la carpeta |
| `principal.ts`, el worker no pudo arrancar | `falla`; el mensaje solo en cinco errores propios (ver abajo) |
| `principal.ts`, `console.error` de la configuración inválida | No cambia: son textos propios con los nombres de las variables |
| `uncaughtException` y `unhandledRejection` | `falla` y `origen`; por la salida de error si la estándar no se puede escribir |
| Los módulos, con el log que reciben | Los cubre la red |

**Mensajes que siguen enteros**, porque los arma el sistema y no citan otro error:

- Al arrancar: `EsquemaDesactualizado`, `PgBossDesactualizado`, `MarcaNoAdmitida` y `PoliticaDeColaDistinta`, que ahora se nombra ahí porque dice qué cola hay que cambiar.
- También al arrancar, `RegistroInvalido`: nombres, un cron, una zona o un número escritos en el código. El del cron suma lo que dijo el intérprete de pg-boss, que solo lee esa expresión.
- **El de una migración que falla no va entero** (`ErrorDeMigracion`, en desarrollo): cita el motivo de la base. Quedan su clase y el código de PostgreSQL.
- `RestosSinBorrar`, en la cola: rutas de la carpeta temporal y códigos del sistema.
- Los dos avisos que el despachador manda como un `Error` (los webhooks no salen por la marca de la base, y una suscripción pide un tipo que no es externo). Todo lo que dicen está en su texto, y con el resumen se perdían. `avisoDelDespachador` los reconoce enteros, de punta a punta.

### Lo que guarda pg-boss (`pgboss.job.output`)

- De una tarea, un trabajo o el mantenimiento que falla: el mensaje de `TrabajoFallido` o `TareaFallida`, con la clase y el código, más `name` y la pila de ese error propio. De un suscriptor o un webhook, lo mismo con `IntentoFallido` y `ErrorDeEntrega`. Lo demás son textos fijos de pg-boss (`job timed out`). Ninguno puede citar a una persona: no hubo nada que corregir. Los tests buscan el nombre en todas las tablas, con las de pg-boss.
- **No hay trabajos archivados:** la versión 12 no tiene tabla de archivo; un trabajo terminado sigue en `pgboss.job`.
- **Cuánto quedan:** 7 días desde que terminan (`deletion_seconds`, el valor por omisión, que ninguna cola cambia), y los borra el mantenimiento de pg-boss, que corre una vez por día: hasta unos 8. Uno que nadie tomó, 14 días. Comprobado con el rol `crm_worker`: con 8 días se borra y con 6 queda.
- **No sale en ninguna exportación:** la completa recorre los esquemas de las migraciones, y `pgboss` no es uno; `crm_exportacion` tampoco tiene permiso sobre él. Sí sale el motivo de una exportación fallida (`exportacion.pedidos`), que lleva el código y el texto fijo.

### Qué se pierde y qué queda fuera

- **El mensaje de un error de una tarea ya no se ve en ningún lado.** Queda la clase, el código, la restricción, la tabla y los archivos y líneas. Se revisó que las conciliaciones de bienes, cuyos errores llevan cuentas y ids en el mensaje, ya dejan esas cuentas en una línea propia.
- La red no busca un error más adentro que una clave o una lista, ni en un texto armado con su mensaje, ni en los datos fijos de un logger hijo en otra clave que `err`.
- **Con el disco lleno, un error del arranque puede no quedar en ningún lado y el proceso no terminar**, por el mismo reintento de pino: acá se corrigió solo para un error sin atender. Ya pasaba antes de esta tarea. Se propone una tarea de `apps/worker`, prioridad baja; la API usa el mismo log y conviene mirarla.
- **El despachador, por su cuenta** (`plataforma/eventos`, sin tocar): si `alFallar` lanza, `registrarFalla` y `avisarNoExternos` escriben el error entero en la consola. Con el worker no pasa, porque su `alFallar` ya no lanza (hay test con el log caído). `IntentoFallido` sigue diciendo en la cola «El mensaje del error quedó en el log del worker», que ya no es cierto.
- **Tarea que se propone, de `plataforma/eventos`, sensible, prioridad media:** que la consola lleve el resumen, que `IntentoFallido` diga lo que queda de verdad, y que los dos avisos del despachador tengan su propia clase, así el worker deja de reconocerlos por el texto.

### Asserts existentes que cambiaron

Todos porque la tarea pide que el mensaje no quede en el log. Donde se exigía el mensaje, ahora se exigen la clase y el código, y además que el dato no esté.

| Test | Exigía | Exige |
| --- | --- | --- |
| `fallas.test.ts`, el almacén | El texto «El almacén contestó AccessDenied (HTTP 403)», `pedido-1` y el archivo en la línea | `falla.almacen` igual a `{ codigo, estado, pedido }` y el archivo en la pila. El número de pedido de la prueba tiene ahora la forma de uno real |
| `fallas.test.ts`, un código que no parece de S3 | `name: "sin código"` y su mensaje | Que no haya `codigo` y sí `estado` y `pedido`; suma una clave de acceso |
| `fallas.test.ts`, los demás errores | Que `paraElLog` devolviera el mismo error, una causa en `causas`, y `err: "error ilegible"` | El resumen exacto, la causa resumida y `clase: "ilegible"` |
| `fallasSinMensaje.test.ts`, tarea, trabajo, payload inválido, mantenimiento y suscriptor | `err.message` con el nombre, y `causas` con el `detail` | `falla` con la clase o el código, y que el nombre no esté en el log |
| `fallasSinMensaje.test.ts`, el log caído (dos) | El mensaje en la consola | El código en la consola, y que el nombre no esté |
| `fallasSinMensaje.test.ts`, el almacén (cuatro) | `$metadata` definido, o el texto con el código | `falla.almacen` exacto |
| `motivoDeLaFalla.test.ts`, cinco líneas | `err.message` con el valor | `falla` con la clase y el código, y que el valor no esté |
| `fallasSinMensaje.test.ts`, el barrido | Solo el texto «falló el despacho de los eventos» | Además `falla` con la clase y el código, y que el mensaje de la base no esté |
| `EN_EL_LOG`, `motivoDeLaFalla.test.ts` y `exportacionCompleta.test.ts` | «El mensaje del error quedó en el log del worker» | El texto nuevo |

En dos tests el error de prueba pasó de `Error` a `RangeError`, para distinguir por la clase lo que antes se distinguía por el mensaje.

### Verificación

- **En rojo antes del cambio:** 52 de los 80 tests de los archivos tocados. Cinco de esos fallaban por arrastre de otro test, no por lo suyo: el error del almacén en un suscriptor, el del barrido y los tres del almacén que devuelve lo que recibe. El del evento `error` de pg-boss y los de `avisoDelDespachador` se escribieron después del código: el primero falla si se saca `fallaDePgBoss`.
- Errores reales de PostgreSQL que citan un nombre (22P02 y 23505), en una tarea programada y en un suscriptor, con el worker en modo producción como `crm_worker`: el nombre no está en el log, en la consola ni en ninguna tabla, y la pila señala el archivo que falló. Los de un error sin atender y los del arranque corren sobre el proceso real.
- **Los cambios que pidió la revisión de la PR #621**, en rojo antes: los del certificado con el cliente S3 y un pedido HTTPS reales contra un servidor con certificado propio, y los de cada código; la salida estándar llena y cerrada, y el proceso que no terminaba; y los cuatro registros mal hechos, todos sobre el proceso real. El webhook se prueba con el mismo pedido que arma el despachador, sin pasar por él: el worker no deja enviar a una dirección local. Los del `code` ajeno y del barrido cubren lo que ya andaba: se vieron en rojo sacando la lista y poniendo el mensaje. El de la migración pasó de entrada.
- En verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `apps/worker`, con Node 24. `apps/api` no usa nada de lo que cambió. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando falla una tarea automática, el log ya no guarda el error entero. Queda qué clase de error fue, su código, la restricción y la tabla de la base, en qué archivo y línea pasó, y qué trabajo de qué cola era. Del almacén de archivos quedan el código, el estado y el número del pedido, y si se rechazó un certificado, por qué. Vale también para lo que escriben los módulos y para un error que corta el proceso.
- **Por qué es sensible:** el mensaje de un error de la base puede citar el nombre o el documento de una persona, y el log lo lee gente que no tiene por qué verlo (Ley 25.326, arts. 4 y 9). También quita información a quien investiga una falla.
- **Qué mirar:** con lo que queda de una tarea fallida, ¿alcanza para encontrar la causa? Y los mensajes que siguen enteros, los cinco del arranque y los dos avisos del despachador, ¿son todos textos del sistema?
- **Si está mal:** se corrige en `apps/worker/src/fallas.ts` y `log.ts`, sin tocar la base. Lo que ya se escribió en un log con datos de una persona hay que borrarlo aparte. Un mensaje que no se guardó no se recupera: hay que repetir la falla.
