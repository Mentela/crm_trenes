---
id: T1-635
titulo: Worker: con el disco del log lleno, el arranque avisa y termina siempre con código 1
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-582, T1-654]
requisitos: []
requiere_humano: true
---

## Objetivo

Si el arranque falla y el log no se puede escribir, el worker puede no terminar nunca y no decir por qué. [T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md) lo resolvió para un error sin atender; falta el arranque.

## Criterio de aceptación

- Los errores del arranque (`apps/worker/src/principal.ts:55-63`) se escriben con la salida enseguida, `salidaEnElActo` (`apps/worker/src/log.ts:12`). Si la salida estándar falla, van a la de error, con el mismo resumen y sin el mensaje de la base.
- El proceso termina siempre con código 1. Tests con la salida a `/dev/full` y con la salida cerrada, para una base que no contesta y para un aviso de configuración previo (`principal.ts:44`) que quedó sin escribir.
- Usa la salida del log de `@crm/observabilidad` ([T1-654](T1-654-observabilidad-la-salida-del-log-es-una-sola-para-la-api-y-el-worker.md)), también para un error sin atender: hoy, si quien lee el log está atrasado, se pierde lo pendiente (`apps/worker/src/fallasDelProceso.ts:21`).
- Una segunda señal durante el apagado no pierde la causa. Se ve si el worker puede arrancar con `node` directo en lugar de `tsx`.
- Con el disco sano, las líneas del arranque son las mismas que hoy (test).
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- `plan/handoff-cierre.md`, sección e, fila de la PR #621
- `apps/worker/src/principal.test.ts`, los dos tests con `/dev/full`: el modelo

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión en la PR #621, 2026-12-30. La misma falla en la API es T1-636.
- **Por qué pasa:** el log del arranque (`principal.ts:43`) usa la salida por omisión de pino, que al salir reintenta sin fin lo que le quedó sin escribir. Los oyentes de `exit` que la sacan están solo en `fallasDelProceso.ts:21`.
- Ajustada el 2026-12-30 por [T2-107](T2-107-plan-seguimientos-de-las-pr-642-a-649.md): sube de prioridad baja a media y suma la salida común del log y la segunda señal (revisión de la PR #644).

### Qué se hizo (2026-12-31)

- **`src/principal.ts` usa la salida de `@crm/observabilidad`** (`crearSalidaDelLog("Worker")`), creada antes que nada. El manejador de `exit` termina de escribir lo pendiente y, si no puede, dice por la salida de error cuántas líneas se descartaron.
- **Lo último que escribe el worker pasa por `ultimaLinea`:** el error del arranque, un error sin atender, la segunda señal y un apagado que falla. Sale después de lo pendiente; si el log no se puede escribir, va a la salida de error con el resumen y lo que pasó con el log.
- **Se sacó `removeAllListeners("exit")` de `src/fallasDelProceso.ts`, en el mismo cambio.** Es lo que pidió la sesión de revisión en la PR #658 (2026-12-30): si queda, borra el cierre del log. Lo cubre `src/logSinSalida.test.ts`: con un error sin atender y quien lee atrasado llega lo pendiente; si quien lee se va, se dice cuántas líneas se perdieron. Con esa línea puesta de nuevo fallan dos tests.
- Se borró `salidaEnElActo` (`src/log.ts`): ya no la usa nadie. `porLaConsola` se queda para las líneas que se escriben mientras el worker corre.
- **No se tocó `src/worker.ts`:** el orden del apagado, `WORKER_APAGADO_MS` y los 5 s de los trabajos abandonados son los mismos, y una exportación en curso se corta y se limpia igual. El log se termina de escribir recién después.

### Segunda vuelta (acuerdo con la sesión de revisión, 2026-12-31)

- **`tsx` está en las `dependencies` de `apps/worker`**, con la misma versión que en la raíz. El `start` lo carga: si se instala sin las dependencias de desarrollo, el worker no arrancaba. No entra ninguna dependencia nueva; en el lock cambia solo la entrada de `apps/worker`.
- **Las dos señales se prueban con el `start` del paquete**, durante un cierre lento, con el log sano, con quien lo lee atrasado y con quien se va. Miden también que el cierre termine dentro de su plazo.
- **Un arranque que falla cuando el worker ya se está apagando deja su causa y sale con 1.** Antes, con una señal durante ese arranque, salía con 0 y no decía por qué había fallado. Ahora el apagado, después de cerrar todo como siempre, mira cómo terminó el arranque (`src/principal.ts`). No cambian el orden ni los tiempos, ni `src/worker.ts`. Si el arranque termina bien, sigue saliendo con 0.
- Queda un caso, que ya estaba: si además falla el cierre de lo que el arranque abrió, sale con 1 y lo que queda escrito es la falla del cierre, no la del arranque (`iniciar`, en `src/worker.ts`).

### ¿Puede arrancar con `node` directo?

- **Sin `tsx`, no.** Node 24 no saca solo la sintaxis de `plataforma/archivos/src/s3.ts:113` (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`), y `plataforma/observabilidad/src/observabilidad.ts:70` tiene la misma. No se tocan acá. Con `--experimental-transform-types` carga, pero Node avisa que es experimental: no se usó.
- **Se sigue con `tsx`, pero cargado dentro del mismo proceso:** el `start` pasó de `tsx src/principal.ts` a `node --import tsx src/principal.ts`. El comando `tsx` corre el worker como hijo y le pasa las señales; si no le contesta en unos 60 ms, lo mata con `SIGKILL`. Pasa mientras el worker espera para escribir el log: salía con 143, sin la causa. En un solo proceso la señal espera su turno. Hay un test con el `start` del paquete, que falla con el anterior. `dev` no cambió.
- Para T1-655: lo mismo sirve en la API.

### Qué cambia

| Caso, en el proceso real | Antes | Ahora |
| --- | --- | --- |
| Arranque con la base que no contesta, disco lleno o sin nadie que lea | Salía con 1 y no decía nada | El motivo por la salida de error, y sale con 1 |
| Quien lee el log se atrasa y vuelve, con un error sin atender | Se perdía lo pendiente | Llega todo, y al final el error |
| Segunda señal, y quien lee el log se va | **No terminaba nunca** (el test lo cortó a los 45 s) | Sale con 1, y dice que fue la segunda señal y cuántas líneas se perdieron |
| Una señal durante un arranque que después falla | Salía con 0 y no decía por qué falló | Sale con 1, y lo último que queda es por qué falló |
| Con el log sano | Las líneas del arranque | Las mismas (test que ya pasaba antes) |

- **Un disco lleno cierra el worker con 1, como a la API**, con cualquier línea que no se pueda escribir. Una exportación que estaba corriendo no llega a borrar su carpeta: queda en el disco, con datos en claro, hasta que la borra la limpieza de restos ([T1-411](T1-411-worker-prioridad-alta-los-restos-de-la-exportacion-se-borran-tambien-sin-reiniciar.md)) de un worker que vuelva a arrancar en esa máquina. Pasaba lo mismo antes: pino también cerraba el proceso con ese error.
- **Si nadie lee el log, el worker sigue trabajando sin log** y lo dice una vez por la salida de error. Antes no lo decía.
- **La segunda señal ya no es siempre inmediata:** si quien lee el log está atrasado, se lo espera hasta 5 s.
- **En la salida de error, de un error va solo el resumen** (Ley 25.326, arts. 4 y 9). Van enteros, como en el log, solo los cinco textos que escribe el propio worker para quien despliega (`fallaDelArranque`, en `src/principal.ts`): dicen qué hacer y no citan lo que dijo la base.

### Cuánto puede tardar en cerrarse (para el handoff)

El plazo del log es uno solo, de 5 s (`PLAZO_DE_SALIDA_MS`), y se suma al final. Solo se usa si quien lee el log está atrasado.

| Cierre | Como mucho |
| --- | --- |
| Primera señal | `WORKER_APAGADO_MS` + unos 13 s: hasta 3 s de los mínimos de 1 s por paso cuando el tope ya se gastó, 5 s de los trabajos abandonados y 5 s del log. **Con los 30 s por omisión, unos 43 s**, más lo que tarde en cerrarse la conexión con la base, que no tiene tope propio |
| Segunda señal, error sin atender o arranque que falla | 5 s más, desde que se decide salir |

- **El orquestador tiene que esperar más que eso antes de matar el worker: con los valores por omisión, 60 s.** `plan/handoff-cierre.md` (fila de la PR #438) dice hoy más de `WORKER_APAGADO_MS` más 5 s: hay que actualizarla, y también con los mínimos de 1 s, que ya estaban. No se toca acá.
- Una señal durante el arranque espera además a que el arranque termine o falle. Ya era así.

### Condición del despliegue y límites

- **En producción se corre ese comando directo, sin pnpm ni un shell delante:** `node --import tsx src/principal.ts`, desde `apps/worker`, y no `pnpm start`. Probado con pnpm 10.15: `pnpm --filter @crm/worker start` no le pasa el `SIGTERM` al worker, que sigue como si nada. También pasaba con el `start` anterior. Para el handoff.
- Los demás son los de [T1-636](T1-636-api-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md): sin terminal, con una tubería propia y la salida de error por otra; lo pendiente se guarda en memoria sin tope; el apagado prolijo sale con 0 aunque descarte líneas, y lo avisa por la salida de error.
- Con el disco lleno y un aviso previo sin escribir, la última línea puede ser la del disco (`ENOSPC`) o la del arranque, según cuál llegue primero. Las dos dicen por qué se cerró.
- Se respeta `LOG_LEVEL`, como antes: con `fatal` el error del arranque no se escribe en ningún lado, y con `error` tampoco la segunda señal.
- Cargar `@crm/observabilidad` suma unos 0,2 s al arranque (medido en T1-654).

### Verificación

- **Segunda vuelta, en rojo antes:** con el `principal.ts` anterior fallan los dos tests del arranque que falla durante el apagado (salía con 0). Con el `start` anterior (`tsx src/principal.ts`) falla siempre el de una señal mientras espera a quien lee. Los de dos señales con ese `start` no fallan siempre, porque dependen de cuánto tarde el worker en atenderlas: en tres corridas, el del lector atrasado falló en dos, y el del log sano y el de quien se va, en una, siempre con 143 en lugar de 1.
- **Segunda vuelta, asserts:** ninguno cambió. Los dos tests de la segunda señal pasaron al `start` con los mismos, y suman el del plazo. La precarga de los tests corre una sola vez, porque con el comando `tsx` se carga dos veces.
- **Segunda vuelta, en verde con Node 24:** los 571 tests de `apps/worker` enteros, lint, los tipos de `apps/worker`, límites y trazabilidad. `pnpm install --frozen-lockfile --offline` también pasa.
- **En rojo antes, con el proceso real (primera vuelta):** 10 de los 11 tests de `src/logSinSalida.test.ts`; el otro fija que con el log sano las líneas no cambian. También el nuevo de `src/apagado.test.ts` (un apagado que falla con el log roto). El archivo tarda unos 9 s: los procesos corren a la par, y 5 s son lo que el worker espera a una base que no contesta. No mueve muchos MB: alcanza con llenar una tubería.
- **Cada pieza, quitada de a una, hace fallar al menos un test:** el `start` nuevo (1), no sacar los manejadores de `exit` (2), cerrar el log en `exit` (5) y `alSalir` en el apagado (1).
- **Ningún assert existente cambió.** Los tests que usan el `start` se colgaban con la caché de `tsx` vacía, por cómo llenaban la tubería; lo encontró la revisión independiente y está corregido en el test, sin tocar ningún assert.
- En verde, con Node 24: `pnpm lint`, los tipos de `apps/worker`, `pnpm limites`, `pnpm trazabilidad` y los 623 tests de `apps/worker` y `plataforma/observabilidad`. `apps/api` no usa nada de lo que cambió. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** cuando el worker (el programa que hace los trabajos en segundo plano) no puede arrancar, se cierra por un error o recibe la orden de cerrarse ya, y no puede escribir en su log, ahora lo dice por la otra salida, la de error, y siempre termina. Si quien lee el log está atrasado, lo espera hasta 5 segundos para no perder líneas; si no vuelve, dice cuántas se perdieron. Antes podía no decir nada, o quedar trabado sin terminar. Tampoco decía por qué no pudo arrancar si justo le habían pedido cerrarse. Con el log sano, las líneas son las mismas.
- **Por qué es sensible:** la salida de error puede leerla gente que no tiene por qué ver datos de personas. De un error lleva solo un resumen, sin el mensaje ni el detalle (Ley 25.326, arts. 4 y 9). Además, si el servidor mata al worker antes de que termine de cerrarse, una exportación puede dejar en el disco archivos con datos personales sin proteger.
- **Qué mirar:** ¿el servidor espera al menos 60 segundos antes de matar al worker? ¿Lo levanta con `node --import tsx src/principal.ts`, directo, sin `pnpm` ni un shell delante? Con `pnpm start` no le llega el aviso de que tiene que cerrarse. ¿Alguien junta y revisa la salida de error, aparte del log? ¿Se vigila que el disco no se llene? Con el disco lleno el worker se cierra, y hasta que vuelva a arrancar no salen avisos ni exportaciones, y puede quedar en el disco una exportación a medio hacer.
- **Si está mal:** se corrige en `apps/worker/src/principal.ts`, `fallasDelProceso.ts` y `apagado.ts`, sin tocar la base ni ningún dato guardado. Las líneas del log que se hayan perdido no se recuperan.
