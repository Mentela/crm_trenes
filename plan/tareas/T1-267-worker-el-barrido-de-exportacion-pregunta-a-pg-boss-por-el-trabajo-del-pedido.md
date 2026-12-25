---
id: T1-267
titulo: Worker: el barrido de vencimiento de exportación pregunta a pg-boss por el trabajo del pedido
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-263, T1-248, T1-249]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #261 (T1-222), decidido por la sesión de revisión del 2026-12-10 por delegación de Lorenzo, separado de T1-263 por la regla «un solo módulo por tarea».

T1-263 define en `modulos/exportacion` el puerto que, dado un `pedidoId`, devuelve el estado de su trabajo `exportacion.completa`, y deja la tarea de vencimiento armada con un puerto transitorio que responde siempre «sin trabajo». Esta tarea implementa el puerto con pg-boss en `apps/worker` y lo inyecta en la composición (ADR 0009 §2), con lo que el barrido deja de pasar a `fallido` un pedido cuyo trabajo sigue en la cola.

Ajuste de la revisión de la PR #290 (T1-263, bajo): `findJobs` de pg-boss 12.38.1 devuelve como mucho 1000 filas por omisión (`limit`, `LIST_LIMIT_DEFAULT = 1000`, `dist/attorney.js` línea 575, validado en `dist/manager.js` línea 2744) ordenadas `created_on, id` (las más viejas primero, `dist/plans.js` líneas 4635 y 4636). Un pedido con más de 1000 trabajos en la cola (todos terminados salvo el último) daría al barrido solo los viejos, sin el vivo, y lo pasaría a `fallido`. El adaptador pagina con `after` hasta agotar las filas, y el aviso del límite en el puerto de `modulos/exportacion` queda en la sección e del handoff (otro módulo).

## Criterio de aceptación

- **Adaptador** en `apps/worker`: implementa el puerto de T1-263 leyendo el estado del trabajo con pg-boss (por ejemplo `boss.findJobs(TRABAJO_DE_EXPORTACION_COMPLETA, { key: pedidoId })`, pg-boss 12.38.1, `dist/index.js` línea 458, `dist/manager.js` líneas 2741 a 2760, que consulta la tabla de la cola filtrando por `singleton_key`, `dist/plans.js` línea 4605). Devuelve el estado de **todas** las filas que da `findJobs`, sin quedarse con la primera ni elegir una: la regla de T1-263 no pasa el pedido a `fallido` si alguna está `created`, `retry` o `active`. Importa de `@crm/exportacion` solo lo que el módulo exporta para la composición; no lee tablas de otros esquemas fuera de pg-boss.
- **Composición:** en `apps/worker/src/registro.ts`, la entrada `exportacion` (líneas 99 a 107 en `origin/desarrollo`) arma `crearTareaDeVencimiento` con ese adaptador desde `Puertos`, en lugar del puerto «sin trabajo», sin registrar `exportacion.vencer-pedidos` dos veces (`apps/worker/src/composicion.test.ts`, líneas 38 y 64, la sigue encontrando una sola vez).
- **Permisos:** el adaptador corre como `crm_worker` (ADR 0018; T1-249) y lee solo con lo que T1-248 le otorga en `pgboss`. T1-248 da a `crm_worker` «el DML y el EXECUTE que pg-boss usa» tabla por tabla, en lista cerrada; el `fetchNextJob` de pg-boss ya lee la tabla de la cola (`dist/plans.js`, línea 2364; `job_common` para las colas sin `partition`, línea 105), así que el SELECT necesario debería estar en esa lista. Un test lo comprueba con la base migrada (`has_table_privilege('crm_worker', …, 'SELECT')` sobre la tabla que lee el adaptador). Si T1-248 no lo otorga, esta tarea **no** suma el grant (es una migración de `plataforma/eventos`, otro módulo): pasa a `bloqueada` y lo anota para que el orquestador abra la tarea de `plataforma/eventos` y la sume a `depende`. Nada de grants a `crm_app` en `pgboss`.
- **Tests** (REQ-PLA-011 en el título), contra PostgreSQL y pg-boss reales, con el adaptador como `crm_worker` contra una base migrada por `crm_migrador`:
  - con un trabajo encolado en `exportacion.completa` con `singletonKey` igual al pedido, el adaptador devuelve una lista con su estado (`created`; y `retry`, `active`, `completed`, `failed` o `cancelled` según lo que se le haga al trabajo);
  - **varias filas:** con dos trabajos del mismo pedido en la cola (uno `completed` y uno nuevo `created`, que la política `exclusive` admite), el adaptador devuelve los dos estados, y la tarea registrada no pasa a `fallido` al pedido `en-curso` vencido;
  - sin trabajo para ese pedido, o con un trabajo de otro pedido (u otra cola) con ese mismo `singletonKey`, devuelve la lista vacía;
  - la tarea `exportacion.vencer-pedidos` que registra la composición usa el adaptador y no el puerto «sin trabajo»: un pedido `en-curso` vencido con su trabajo en `retry` no pasa a `fallido` al correr la tarea registrada.
- **Paginación de `findJobs`** (revisión de la PR #290, bajo): el adaptador pide las páginas con `after` (`dist/manager.js`, líneas 2745 y 2764 a 2765: el ancla es el último `id` de la página anterior) hasta que una página vuelve con menos filas que el `limit`, y devuelve los estados de todas. Si el ancla se borró entre dos páginas, pg-boss lanza «findJobs: after names a row that no longer exists» (línea 2765): el adaptador deja pasar el error (o vuelve a empezar, lo elige la tarea), nunca devuelve una lista parcial; con el error, el barrido no toca el pedido (regla de T1-263). Test con REQ-PLA-011 en el título: con un `limit` chico inyectable en el adaptador (por ejemplo 2) y más trabajos del pedido que el `limit`, el último `created` aparece en la lista y la tarea no pasa el pedido a `fallido`. El aviso de ese límite en el JSDoc de `TrabajosDeExportacion` (`modulos/exportacion/src/aplicacion/avance.ts`, líneas 368 a 378 en `origin/tarea/T1-263`: la implementación tiene que devolver todas las filas aunque la fuente pagine) y en el `SPEC.md` de `modulos/exportacion` es de otro módulo y no entra acá (un solo módulo por tarea): va como fila de la sección e de `plan/handoff-cierre.md` (T1-280).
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
- **Ajuste de T1-280 (2026-12-12, revisión de la PR #290, T1-263, bajo):** `findJobs` corta en 1000 filas, las más viejas primero; el adaptador pagina con `after` (criterio «Paginación de `findJobs`»), y el aviso en el JSDoc de `TrabajosDeExportacion` y en `SPEC.md` de `modulos/exportacion` queda como fila de la sección e del handoff (otro módulo). Líneas de pg-boss verificadas en `node_modules/.pnpm/pg-boss@12.38.1_@opentelemetry+api@1.10.0/node_modules/pg-boss/dist/`; las de `avance.ts`, en `origin/tarea/T1-263` (`754f4bb`). Estado, `depende` y `requiere_humano` sin cambios.
- **Plan:** (1) tests del adaptador y de la tarea compuesta, como `crm_worker` contra una base migrada; (2) `apps/worker/src/exportacion/trabajosDelPedido.ts`, con la paginación; (3) el adaptador en `Puertos` y en la entrada `exportacion` de `registro.ts`; (4) el párrafo de `docs/arquitectura.md`.
- **Hecho (2026-12-24).** `crearTrabajosDelPedido` devuelve los estados de todos los trabajos `exportacion.completa` del pedido, con `findJobs` de pg-boss 12.38.1 (la versión instalada) paginado con `after`. La composición arma con él `exportacion.vencer-pedidos`, en lugar de la tarea del módulo con el puerto «sin trabajo», y la registra una sola vez.
- **El pg-boss del worker:** arranca después de componer. `componerModulos` devuelve `alIniciarPgBoss` y `crearWorker` lo llama al iniciar pg-boss, antes de atender ninguna cola. Por eso cambian también `composicion.ts`, `worker.ts` y `principal.ts`. Si nadie lo pasa, la tarea falla y no toca el pedido.
- **Ancla borrada entre dos páginas:** el adaptador deja pasar el error de pg-boss. La corrida falla y ese pedido no se toca.
- **Sin la cola:** si `exportacion.completa` no existe (fuera de producción, sin la configuración de la exportación), el adaptador devuelve la lista vacía. `findJobs` lanzaría y la tarea fallaría en cada corrida.
- **Permisos:** no hizo falta ningún `grant`. La migración `0004-pg-boss.sql` de `plataforma/eventos` ya da a `crm_worker` el SELECT en `pgboss.queue` y `pgboss.job_common`. Un test lo comprueba, y también que `crm_app` no entra en `pgboss`.
- **Cuánto puede esperar un pedido:** pg-boss borra a los 14 días un trabajo que nadie tomó (`retention_seconds` por omisión). Hasta entonces el pedido vencido con ese trabajo sigue `en-curso`; después, el barrido lo pasa a `fallido`. Sale de leer `dist/plans.js`; no hay un test de esos 14 días.
- **Tests:** 16 nuevos en `trabajosDelPedido.test.ts`. Ningún test existente cambió. Con el puerto «sin trabajo», sin paginar o sin mirar si existe la cola, fallan los que corresponden.
- **Verificación:** lint, tipos, límites y trazabilidad en verde; vitest en `apps/worker` y `apps/api/src/exportacionDePuntaAPunta.test.ts`, 207 tests en verde. La corrida completa con cobertura queda para el CI.
- **Revisión:** la hizo el mismo agente que implementó, con los roles de código y de seguridad del plugin, porque en la sesión no se podían lanzar subagentes. Sin hallazgos. Falta una revisión independiente.
- **Queda para `modulos/exportacion`** (otro módulo, no se tocó): los comentarios de `src/worker.ts` y `src/aplicacion/avance.ts`, y `SPEC.md`, dicen que el barrido usa el puerto «sin trabajo» hasta T1-267, y ya no es así. `tareas` todavía exporta la tarea con ese puerto: se puede sacar junto con `SIN_TRABAJOS_EN_LA_COLA` y el test que la nombra. También falta el aviso de la paginación en el JSDoc de `TrabajosDeExportacion`.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** el barrido diario que pasa a `fallido` los pedidos de exportación con más de 24 horas en curso ahora consulta antes la cola de trabajos. Si el pedido tiene un trabajo esperando, por reintentarse o corriendo, no lo toca. Si no puede leer la cola, la corrida falla y el pedido queda como estaba. No se agregaron permisos en la base y no cambió ningún assert existente.
- **Por qué es sensible:** decide cuándo se da por fallida la exportación completa de los datos (REQ-PLA-011, técnico 9.2.6). Antes podía dar por fallido un pedido que todavía tenía un intento por delante, y había que pedirlo y aprobarlo de nuevo.
- **Qué mirar:** ¿está bien que un pedido cuyo trabajo nadie toma siga `en-curso` hasta 14 días, que es cuando pg-boss borra ese trabajo, en lugar de pasar a `fallido` a las 24 horas?
- **Si está mal:** se puede acortar la retención de los trabajos de esa cola en `apps/worker`; el barrido siguiente al borrado pasa el pedido a `fallido`. Mientras tanto el pedido se ve `en-curso`.
