---
id: T1-636
titulo: API: con el disco del log lleno, el arranque y un error sin atender avisan y terminan con código 1
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-581]
requisitos: []
requiere_humano: false
---

## Objetivo

La API usa el log por omisión también para sus últimas líneas. Si no se puede escribir, el error se pierde y el proceso puede quedar vivo sin atender. El worker ya lo resolvió para un error sin atender ([T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md)).

## Criterio de aceptación

- El error del arranque (`apps/api/src/servidor.ts:50`) y el de un error sin atender (`apps/api/src/fallasDelProceso.ts:20`) se escriben con la salida enseguida. Si la salida estándar falla, van a la de error, con el resumen y sin el mensaje ni el `detail`.
- El proceso termina siempre con código 1. Tests con la salida a `/dev/full` y con la salida cerrada, para los dos casos.
- Con el disco sano, las líneas son las mismas que hoy (test).
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- `plan/handoff-cierre.md`, sección e, fila de la PR #621
- `apps/worker/src/log.ts:12` y `apps/worker/src/fallasDelProceso.ts`: el modelo

## Notas

- Prioridad baja. Pedida por la sesión de revisión en la PR #621, 2026-12-30. La misma falla en el arranque del worker es T1-635.
- Es lectura del código: `crearLog("fatal")` (`servidor.ts:11`) no recibe otra salida y `fallasDelProceso.ts` no tiene respaldo. Lo primero es verlo fallar en un test.

### Qué se hizo (2026-12-30)

- **`salidaEnElActo`** (`src/log.ts`): la salida estándar escrita con `writeFileSync`, igual que la del worker. Si falla, el error lo recibe quien escribe. El resto del log de la API sigue con la salida de pino.
- **`ultimaLinea`** (`src/fallasDelProceso.ts`): escribe la línea y, si no puede, manda lo mismo a la salida de error, con `falloDelLog` (qué le pasó al log). En ese caso saca los avisos de salida del proceso: pino reintenta sin fin las líneas anteriores que le quedaron, y la API no terminaba nunca.
- La usan los dos casos: el error sin atender y el del arranque (`src/servidor.ts`), que respeta `LOG_LEVEL` como antes.
- **El `motivo` del arranque también va a la salida de error.** Lo llevan solo los errores que escribe la propia API para quien despliega (`fallaDelArranque`, T1-581), que no citan a la base. De cualquier otro, solo el resumen.

### Qué pasaba, visto en el proceso real

| Caso | Antes | Ahora |
| --- | --- | --- |
| Arranque o error sin atender, con `/dev/full` o sin nadie que lea | Salía con 1 y no decía nada | El resumen en la salida de error, y sale con 1 |
| Disco lleno, con líneas anteriores sin escribir | **No terminaba nunca**: el test lo cortó a los 90 s, en los dos casos | Sale con 1 y dice por qué |
| Quien lee el log no lo está leyendo, y la salida ya no acepta más | Salía con 1 y la línea se perdía | La línea va a la salida de error |

### Límites

- **Si una línea anterior ya no se pudo escribir**, puede llegar primero ese aviso (`ENOSPC`) como error sin atender, y el del arranque no queda. Se sabe igual por qué se cerró. Es lo mismo que hace el worker.
- **El orden con las líneas anteriores no está asegurado** en el arranque: la última se escribe en el acto y las otras las escribe pino por su cuenta. No se pierde ninguna y cada una tiene su hora.
- **El apagado prolijo sigue con la salida de pino** (`src/apagado.ts`). Si el disco se llena justo entre el aviso de apagado y el final, pasaría el mismo reintento. Es lectura del código, no se probó, y no lo pide esta tarea.
- **Tarea que se propone, de `plataforma/observabilidad`, prioridad baja, después de T1-635:** llevar ahí `salidaEnElActo` y `ultimaLinea`, que hoy están en la API y en el worker, y usarlas también en los dos apagados.

### Verificación

- **En rojo antes:** 7 de los 12 tests de `src/logSinSalida.test.ts`, que corren el proceso real: los cuatro cruces de arranque y error sin atender con disco lleno y salida cerrada, los dos con líneas sin escribir y el del lector que no lee. Los otros cinco pasaban de entrada: fijan lo que no cambia (las líneas con el log sano y `LOG_LEVEL`) y que con las dos salidas llenas se sale con 1.
- No necesitan la base. Cada proceso tiene 90 s para terminar y se mata aunque el test falle.
- No cambió ningún assert existente.
- En verde, con Node 24: `pnpm lint`, el control de tipos de `apps/api`, `pnpm limites`, `pnpm trazabilidad` y todos los tests de `apps/api`. `apps/worker` no usa nada de lo que cambió. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** cuando la API no puede arrancar, o se cierra por un error que nadie atendió, y no puede escribir en su log (el disco lleno, o nadie que lo lea), ahora lo dice por la otra salida, la de error, y siempre termina. Antes no decía nada y, si tenía otras líneas pendientes, podía quedar trabada sin atender. Con el disco sano, las líneas son las mismas.
- **Por qué es sensible:** toca el arranque de la API. Además, lo que sale por la salida de error puede leerlo gente que no tiene por qué ver datos de personas, así que lleva solo el resumen, sin el mensaje ni el detalle de la base (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** ¿alguien junta y revisa también la salida de error de la API, y no solo el log? Si no, el aviso existe pero nadie lo ve.
- **Si está mal:** se corrige en `apps/api/src/fallasDelProceso.ts` y `servidor.ts`, sin tocar la base ni ningún dato guardado.
