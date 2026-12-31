---
id: T1-655
titulo: API: una segunda señal no corta el apagado sin dejar la causa
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-636, T1-654]
requisitos: []
requiere_humano: true
---

## Objetivo

El `start` de la API usa `tsx`. Si llega una segunda señal, o un SIGTERM mientras la API espera para escribir una falla, `tsx` la mata: se pierde lo pendiente del log y no queda ni la causa. Con `node` directo no pasa. **Va antes de producción.**

## Criterio de aceptación

Tests con el proceso real, vistos en rojo antes.

- Se ve si la API puede arrancar con `node` directo. Si se puede, el `start` cambia y la nota dice qué se comprobó. Si no, la nota dice por qué, y se le pregunta a la sesión de revisión antes de seguir.
- Una segunda señal durante el apagado, y una señal mientras espera para escribir una falla, no pierden la causa.
- Usa la salida del log de `@crm/observabilidad` y borra la propia. Con el log sano, las líneas son las mismas.
- El test del log de T1-636 se queda en `apps/api` y sigue probando el proceso real: no se borra ni se afloja al mover el código.
- No toca el `package.json` de la raíz ni `infra/`, que son de control: si hiciera falta, lo dice la nota.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- `apps/api/package.json` (`start`) y `apps/api/src/servidor.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión en la PR #644, 2026-12-30. Lo mismo en el worker es parte de [T1-635](T1-635-worker-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md).
- Ajustada el 2026-12-30 por [T2-109](T2-109-plan-seguimientos-de-las-pr-649-a-660.md): va antes de producción. Hasta que esté, ninguna otra tarea cambia sola `apps/api/src/salidaDelLog.ts`, que tiene una copia en `@crm/observabilidad`. Hoy la API no arranca con `node` directo: `plataforma/archivos/src/s3.ts` y `plataforma/observabilidad/src/observabilidad.ts` usan una sintaxis de TypeScript que Node no saca solo, y arreglarla es de esos paquetes (revisión de la PR #658).
- Ajustada el 2026-12-31 por [T2-112](T2-112-plan-seguimientos-de-las-pr-641-a-667.md): en producción la API corre con `node --import tsx src/servidor.ts`, sin pnpm ni shell delante y sin `--experimental-transform-types`, como el worker en [T1-635](T1-635-worker-con-el-disco-del-log-lleno-el-arranque-termina-con-1.md). Reemplaza lo que la nota anterior dice de `node` directo: no hace falta cambiar esos paquetes. `tsx` va en `dependencies` de `apps/api`. El test usa ese mismo comando, con dos señales seguidas durante un cierre lento, y se ve en rojo antes (acordado con la sesión de revisión, 2026-12-31).
