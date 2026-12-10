---
id: T1-263
titulo: Exportación: el barrido de vencimiento no pasa a fallido un pedido en curso cuyo trabajo sigue en la cola de pg-boss
etapa: 1
modulo: modulos/exportacion
estado: lista
depende: [T1-222, T1-248, T1-249]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #261 (T1-222), decidido por la sesión de revisión del 2026-12-10 por delegación de Lorenzo.

En `origin/tarea/T1-222` (`5b302bc`), `fallarPedidosSinTerminar` (`modulos/exportacion/src/aplicacion/avance.ts`, líneas 368 a 405) pasa a `fallido` todo pedido `en-curso` cuyo último intento (`en_curso_en`) es anterior a `ahora - tiempoMaximo`, con `fallarPedidoSinTerminar` (líneas 327 a 366), sin mirar si el trabajo `exportacion.completa` del pedido sigue en la cola. El tiempo mínimo de 13 h (`TIEMPO_MINIMO_EN_CURSO_MS`) cubre un trabajo de otro pedido adelante, pero la espera en cola no tiene cota: con dos o más trabajos adelante (tres, con las 24 h por omisión), el barrido puede pasar a `fallido` un pedido al que le quedaba un reintento. Es el límite conocido que dejaron escrito las Notas de T1-222 (segunda revisión de la PR #261) y su fila del 2026-12-10 en `plan/decisiones.md` («un mínimo que acote cualquier cola (no existe: la cola no tiene cota)»).

Esta tarea cierra ese caso: antes de fallar un pedido, el barrido pregunta el estado de su trabajo en pg-boss y no lo falla si el trabajo sigue vivo.

## Criterio de aceptación

- **Puerto en el módulo** (ADR 0009 §2: el módulo define el puerto y la composición lo implementa): `modulos/exportacion` define un puerto que, dado un `pedidoId`, devuelve el estado del trabajo `exportacion.completa` (`TRABAJO_DE_EXPORTACION_COMPLETA`, `src/dominio/eventos.ts`, línea 12) con `singletonKey` igual al pedido: `created`, `retry`, `active`, `completed`, `failed`, `cancelled` o ninguno (los estados de pg-boss 12.38.1, `JOB_STATES` en `dist/plans.js`, líneas 35 a 41). El módulo no lee el esquema `pgboss` (ninguna tabla de otro esquema; lo verifica `pnpm limites`).
- `fallarPedidosSinTerminar` recibe el puerto y, por cada pedido candidato, **no** lo pasa a `fallido` si su trabajo está `created`, `retry` o `active` (sigue en la cola o corriendo); con `completed`, `failed`, `cancelled` o sin trabajo, lo falla como hoy. `crearTareaDeVencimiento` (`src/worker.ts` en `origin/tarea/T1-222`, líneas 62 a 78) pide el puerto como opción obligatoria: una tarea sin él no se puede armar (para que la composición no lo olvide en silencio), y `tareas` (línea 80) deja de armarla con las opciones por omisión.
- **Inyección en `apps/worker`, solo eso** (ver Notas): un adaptador del puerto en `apps/worker` que lee el estado del trabajo con pg-boss (por ejemplo `boss.findJobs(TRABAJO_DE_EXPORTACION_COMPLETA, { key: pedidoId })`, pg-boss 12.38.1, `dist/index.js` línea 458, `dist/manager.js` líneas 2741 a 2760, que consulta la tabla de la cola filtrando por `singleton_key`, `dist/plans.js` línea 4605), y en `apps/worker/src/registro.ts` la entrada `exportacion` (líneas 99 a 107 en `origin/desarrollo`) arma `crearTareaDeVencimiento` con ese adaptador desde `Puertos`, sin registrar `exportacion.vencer-pedidos` dos veces (`apps/worker/src/composicion.test.ts`, líneas 38 y 64, la sigue encontrando). Nada más cambia en `apps/worker`.
- **Permisos:** el adaptador corre como `crm_worker` (ADR 0018; T1-249) y lee solo con lo que T1-248 le otorga en `pgboss`. T1-248 da a `crm_worker` «el DML y el EXECUTE que pg-boss usa» tabla por tabla, en lista cerrada; el `fetchNextJob` de pg-boss ya lee la tabla de la cola (`dist/plans.js`, línea 2364; `job_common` para las colas sin `partition`, línea 105), así que el SELECT necesario debería estar en esa lista. Un test lo comprueba con la base migrada (`has_table_privilege('crm_worker', …, 'SELECT')` sobre la tabla que lee el adaptador). Si T1-248, ya integrada, no lo otorga, esta tarea **no** suma el grant (es una migración de `plataforma/eventos`, otro módulo): pasa a `bloqueada` y lo anota para que el orquestador abra la tarea de `plataforma/eventos` y la sume a `depende`. Nada de grants a `crm_app` en `pgboss`.
- **Tests** (REQ-PLA-011 en el título), contra PostgreSQL y pg-boss reales:
  - un pedido `en-curso` vencido (último intento más viejo que el tiempo máximo) con su trabajo en `retry` **no** pasa a `fallido` y no se audita nada; lo mismo con `created` y con `active`;
  - con el trabajo `completed`, `failed` o `cancelled`, o sin trabajo para ese pedido, sí pasa a `fallido` con `MOTIVO_EN_CURSO_SIN_TERMINAR`, auditado como hoy;
  - un trabajo de otro pedido en `retry` no protege al pedido sin trabajo (el puerto filtra por `singletonKey` y por la cola);
  - del lado de `apps/worker`, el adaptador como `crm_worker` contra una base migrada por `crm_migrador`, con un trabajo encolado en `exportacion.completa` con `singletonKey`;
  - los tests de T1-222 (`src/aplicacion/barridoEnCurso.test.ts`) siguen pasando sin aflojarse; solo cambia cómo se arma el barrido (le pasan un puerto que responde «sin trabajo», que reproduce el comportamiento de hoy).
- **Carrera documentada** (en el comentario de `fallarPedidosSinTerminar` y en `SPEC.md`): la lectura del estado del trabajo no está en la misma transacción que el `update` del pedido. Si entre las dos el trabajo pasa de `retry` a `active` y `marcarEnCurso` suma un intento, el `update` condicional de `fallarPedidoSinTerminar` sobre `intentos` y `en_curso_en` (líneas 338 a 345) no lo falla; un test lo muestra. Lo que queda sin cubrir (por ejemplo, un trabajo que pg-boss crea después de leer «sin trabajo») se escribe con su consecuencia.
- `SPEC.md` del módulo y el comentario de `src/dominio/avance.ts` dejan de decir que la espera en cola no tiene solución: el tiempo máximo queda como respaldo para el proceso muerto sin trabajo vivo.
- `pnpm verificar` pasa.

## Fuentes

- Revisión del 2026-12-10 de la PR #261 (T1-222); regla de delegación de Lorenzo (`plan/decisiones.md`; fila del 2026-12-10 «Exportación: tiempo mínimo en curso 13 h» en `origin/tarea/T1-222`).
- REQ-PLA-011; técnico 9.2.6; ADR 0003 (pg-boss), ADR 0009 §2 (puertos desde la composición), ADR 0016, [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Aceptada, B + ii).
- Verificado contra `origin/tarea/T1-222` (`5b302bc`): `modulos/exportacion/src/aplicacion/avance.ts` (líneas 327 a 404), `src/worker.ts` (líneas 50 a 80) y las Notas de la tarea T1-222; contra `origin/desarrollo` (`fee385c`): `apps/worker/src/registro.ts` (`Puertos`, líneas 37 a 46, y la entrada `exportacion`, líneas 99 a 107), `apps/worker/src/tareas.ts` (`ContextoDeTarea`, líneas 15 a 22), `apps/worker/src/exportacion/exportacionCompleta.ts` (líneas 4 y 5: `singletonKey` igual al pedido, política `exclusive`), `apps/worker/src/composicion.test.ts`, `modulos/exportacion/src/dominio/eventos.ts` y la tarea T1-248; pg-boss 12.38.1 (`dist/plans.js`, `dist/manager.js`, `dist/index.js`, en las líneas citadas).

## Notas

- Creada por T1-264 (2026-12-10).
- **Humana:** depende de T1-222, T1-248 y T1-249, que lo son, y decide cuándo un pedido de exportación de datos reservados de toda la concesión queda `fallido`.
- **Un módulo por tarea y la inyección en `apps/worker`:** el puerto, la regla y sus tests son de `modulos/exportacion`. Los precedentes separan la implementación del puerto en la app en otra tarea: T1-135 (`modulos/bienes`) y T1-136 (`apps/api`), T1-217 (`modulos/bienes`) y T1-218 (`apps/worker`), y T1-27, que dejó «sumarla a `apps/worker/src/registro.ts`» como tarea de `apps/worker` aparte. Acá la sesión de revisión del 2026-12-10 decidió dejar la inyección dentro de esta tarea, acotada al adaptador y a la entrada `exportacion` de `registro.ts`, porque el puerto es obligatorio en `crearTareaDeVencimiento`: separarlo dejaría el worker sin `exportacion.vencer-pedidos` entre una PR y la otra (`composicion.test.ts` la exige), o pediría un puerto opcional que en producción reproduce el caso que se quiere cerrar. Si la revisión prefiere separarlo, el corte es ese: el adaptador y `registro.ts` a una tarea de `apps/worker` que dependa de esta.
- Depende también de T1-249 porque el adaptador corre con la credencial del worker (`crm_worker`), que llega con ella.
- El grant de SELECT en `pgboss` no va acá: es una migración de `plataforma/eventos` (la de T1-248, opción ii del ADR 0018), así que queda como prerequisito explícito (criterio «Permisos»).
