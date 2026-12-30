---
id: T1-635
titulo: Worker: con el disco del log lleno, el arranque avisa y termina siempre con código 1
etapa: 1
modulo: apps/worker
estado: lista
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
