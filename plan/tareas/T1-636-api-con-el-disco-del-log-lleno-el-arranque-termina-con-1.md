---
id: T1-636
titulo: API: con el disco del log lleno, el arranque y un error sin atender avisan y terminan con código 1
etapa: 1
modulo: apps/api
estado: lista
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
