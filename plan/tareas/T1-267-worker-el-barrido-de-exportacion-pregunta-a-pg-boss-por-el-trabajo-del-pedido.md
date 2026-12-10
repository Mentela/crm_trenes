---
id: T1-267
titulo: Worker: el barrido de vencimiento de exportación pregunta a pg-boss por el trabajo del pedido
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-263, T1-248, T1-249]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #261 (T1-222), decidido por la sesión de revisión del 2026-12-10 por delegación de Lorenzo, separado de T1-263 por la regla «un solo módulo por tarea».

T1-263 define en `modulos/exportacion` el puerto que, dado un `pedidoId`, devuelve el estado de su trabajo `exportacion.completa`, y deja la tarea de vencimiento armada con un puerto transitorio que responde siempre «sin trabajo». Esta tarea implementa el puerto con pg-boss en `apps/worker` y lo inyecta en la composición (ADR 0009 §2), con lo que el barrido deja de pasar a `fallido` un pedido cuyo trabajo sigue en la cola.

## Criterio de aceptación

- **Adaptador** en `apps/worker`: implementa el puerto de T1-263 leyendo el estado del trabajo con pg-boss (por ejemplo `boss.findJobs(TRABAJO_DE_EXPORTACION_COMPLETA, { key: pedidoId })`, pg-boss 12.38.1, `dist/index.js` línea 458, `dist/manager.js` líneas 2741 a 2760, que consulta la tabla de la cola filtrando por `singleton_key`, `dist/plans.js` línea 4605). Devuelve el estado de **todas** las filas que da `findJobs`, sin quedarse con la primera ni elegir una: la regla de T1-263 no pasa el pedido a `fallido` si alguna está `created`, `retry` o `active`. Importa de `@crm/exportacion` solo lo que el módulo exporta para la composición; no lee tablas de otros esquemas fuera de pg-boss.
- **Composición:** en `apps/worker/src/registro.ts`, la entrada `exportacion` (líneas 99 a 107 en `origin/desarrollo`) arma `crearTareaDeVencimiento` con ese adaptador desde `Puertos`, en lugar del puerto «sin trabajo», sin registrar `exportacion.vencer-pedidos` dos veces (`apps/worker/src/composicion.test.ts`, líneas 38 y 64, la sigue encontrando una sola vez).
- **Permisos:** el adaptador corre como `crm_worker` (ADR 0018; T1-249) y lee solo con lo que T1-248 le otorga en `pgboss`. T1-248 da a `crm_worker` «el DML y el EXECUTE que pg-boss usa» tabla por tabla, en lista cerrada; el `fetchNextJob` de pg-boss ya lee la tabla de la cola (`dist/plans.js`, línea 2364; `job_common` para las colas sin `partition`, línea 105), así que el SELECT necesario debería estar en esa lista. Un test lo comprueba con la base migrada (`has_table_privilege('crm_worker', …, 'SELECT')` sobre la tabla que lee el adaptador). Si T1-248 no lo otorga, esta tarea **no** suma el grant (es una migración de `plataforma/eventos`, otro módulo): pasa a `bloqueada` y lo anota para que el orquestador abra la tarea de `plataforma/eventos` y la sume a `depende`. Nada de grants a `crm_app` en `pgboss`.
- **Tests** (REQ-PLA-011 en el título), contra PostgreSQL y pg-boss reales, con el adaptador como `crm_worker` contra una base migrada por `crm_migrador`:
  - con un trabajo encolado en `exportacion.completa` con `singletonKey` igual al pedido, el adaptador devuelve una lista con su estado (`created`; y `retry`, `active`, `completed`, `failed` o `cancelled` según lo que se le haga al trabajo);
  - **varias filas:** con dos trabajos del mismo pedido en la cola (uno `completed` y uno nuevo `created`, que la política `exclusive` admite), el adaptador devuelve los dos estados, y la tarea registrada no pasa a `fallido` al pedido `en-curso` vencido;
  - sin trabajo para ese pedido, o con un trabajo de otro pedido (u otra cola) con ese mismo `singletonKey`, devuelve la lista vacía;
  - la tarea `exportacion.vencer-pedidos` que registra la composición usa el adaptador y no el puerto «sin trabajo»: un pedido `en-curso` vencido con su trabajo en `retry` no pasa a `fallido` al correr la tarea registrada.
- REQ-PLA-011 no cambia de estado acá (lo cierra T1-261).
- Nada más cambia en `apps/worker`; nada cambia fuera de `apps/worker`.
- `pnpm verificar` pasa.

## Fuentes

- Revisión del 2026-12-10 de la PR #261 (T1-222) y de la PR de T1-264; regla de delegación de Lorenzo (`plan/decisiones.md`).
- REQ-PLA-011; técnico 9.2.6; ADR 0003 (pg-boss), ADR 0009 §2 (puertos desde la composición), [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Aceptada, B + ii).
- Verificado contra `origin/desarrollo` (`fee385c`): `apps/worker/src/registro.ts` (`Puertos`, líneas 37 a 46, y la entrada `exportacion`, líneas 99 a 107), `apps/worker/src/tareas.ts` (`ContextoDeTarea`, líneas 15 a 22), `apps/worker/src/exportacion/exportacionCompleta.ts` (líneas 4 y 5: `singletonKey` igual al pedido, política `exclusive`), `apps/worker/src/composicion.test.ts` y la tarea T1-248; pg-boss 12.38.1 (`dist/plans.js`, `dist/manager.js`, `dist/index.js`, en las líneas citadas).

## Notas

- Creada por T1-264 (2026-12-10), al separar de T1-263 la inyección en `apps/worker` (un módulo por tarea), como T1-136 de T1-135 y T1-218 de T1-217.
- **Humana:** depende de T1-263, T1-248 y T1-249, que lo son (T0-30, instrucción 9).
- Depende de T1-249 porque el adaptador corre con la credencial del worker (`crm_worker`), que llega con ella; de T1-248 por el SELECT en `pgboss`, que es su migración (`plataforma/eventos`, opción ii del ADR 0018).
- **Ajuste de T1-264 (2026-12-10, revisión de la PR #265 por delegación de Lorenzo):** el adaptador devuelve los estados de todas las filas de `findJobs` (el puerto de T1-263 es una lista), con un test de dos trabajos del mismo pedido.
