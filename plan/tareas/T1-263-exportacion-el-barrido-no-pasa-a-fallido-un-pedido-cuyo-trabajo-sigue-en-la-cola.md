---
id: T1-263
titulo: Exportación: el barrido de vencimiento no pasa a fallido un pedido en curso cuyo trabajo sigue en la cola de pg-boss
etapa: 1
modulo: modulos/exportacion
estado: hecha
depende: [T1-222]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #261 (T1-222), decidido por la sesión de revisión del 2026-12-10 por delegación de Lorenzo.

En `origin/tarea/T1-222` (`5b302bc`), `fallarPedidosSinTerminar` (`modulos/exportacion/src/aplicacion/avance.ts`, líneas 368 a 405) pasa a `fallido` todo pedido `en-curso` cuyo último intento (`en_curso_en`) es anterior a `ahora - tiempoMaximo`, con `fallarPedidoSinTerminar` (líneas 327 a 366), sin mirar si el trabajo `exportacion.completa` del pedido sigue en la cola. El tiempo mínimo de 13 h (`TIEMPO_MINIMO_EN_CURSO_MS`) cubre un trabajo de otro pedido adelante, pero la espera en cola no tiene cota: con dos o más trabajos adelante (tres, con las 24 h por omisión), el barrido puede pasar a `fallido` un pedido al que le quedaba un reintento. Es el límite conocido que dejaron escrito las Notas de T1-222 (segunda revisión de la PR #261) y su fila del 2026-12-10 en `plan/decisiones.md` («un mínimo que acote cualquier cola (no existe: la cola no tiene cota)»).

Esta tarea cierra ese caso del lado del módulo: antes de fallar un pedido, el barrido pregunta por un puerto el estado de su trabajo y no lo falla si el trabajo sigue vivo. El adaptador del puerto con pg-boss y su inyección en `apps/worker` son T1-267, que depende de esta (un módulo por tarea).

## Criterio de aceptación

- **Puerto en el módulo** (ADR 0009 §2: el módulo define el puerto y la composición lo implementa): `modulos/exportacion` define un puerto que, dado un `pedidoId`, devuelve los estados de **todos** los trabajos `exportacion.completa` (`TRABAJO_DE_EXPORTACION_COMPLETA`, `src/dominio/eventos.ts`, línea 12) con `singletonKey` igual al pedido, como una lista (vacía si no hay ninguno). Cada estado es `created`, `retry`, `active`, `completed`, `failed` o `cancelled` (los estados de pg-boss 12.38.1, `JOB_STATES` en `dist/plans.js`, líneas 35 a 41). Puede haber más de uno: la política `exclusive` solo impide dos vivos a la vez, y un trabajo terminado convive con uno nuevo del mismo pedido. El módulo no lee el esquema `pgboss` (ninguna tabla de otro esquema; lo verifica `pnpm limites`).
- `fallarPedidosSinTerminar` recibe el puerto y, por cada pedido candidato, **no** lo pasa a `fallido` si **alguno** de sus trabajos está `created`, `retry` o `active` (sigue en la cola o corriendo). Si todos están `completed`, `failed` o `cancelled`, o no hay ninguno, lo falla como hoy. La regla mira la lista entera, nunca solo el primer elemento. `crearTareaDeVencimiento` (`src/worker.ts` en `origin/tarea/T1-222`, líneas 62 a 78) pide el puerto como opción obligatoria: una tarea sin él no se puede armar.
- **Sin tocar `apps/worker`:** el módulo exporta un puerto con nombre propio que responde siempre «sin trabajo» (la lista vacía, el comportamiento de hoy) y `tareas` (línea 80) arma la tarea de vencimiento con él, explícito, para que `apps/worker/src/registro.ts` (entrada `exportacion`, líneas 99 a 107 en `origin/desarrollo`) y `apps/worker/src/composicion.test.ts` (líneas 38 y 64) sigan funcionando sin cambios. El comentario de ese puerto dice que es transitorio, que T1-267 lo reemplaza en la composición por el adaptador de pg-boss y que, mientras la composición lo use, el barrido sigue sin protección frente a la espera en cola. Ninguna línea de `apps/worker` cambia en esta tarea.
- **Tests** (REQ-PLA-011 en el título), contra PostgreSQL y pg-boss reales:
  - un pedido `en-curso` vencido (último intento más viejo que el tiempo máximo) con su trabajo en `retry` **no** pasa a `fallido` y no se audita nada; lo mismo con `created` y con `active`;
  - con el trabajo `completed`, `failed` o `cancelled`, o sin trabajo para ese pedido, sí pasa a `fallido` con `MOTIVO_EN_CURSO_SIN_TERMINAR`, auditado como hoy;
  - **varias filas:** con un puerto que devuelve más de un estado para el pedido, alcanza uno vivo para protegerlo, esté donde esté en la lista. Por ejemplo, `["completed", "retry"]` y `["retry", "completed"]` no lo pasan a `fallido`, y `["completed", "failed"]` sí;
  - un trabajo de otro pedido en `retry` no protege al pedido sin trabajo (el puerto filtra por `singletonKey` y por la cola);
  - el puerto «sin trabajo» que exporta el módulo deja fallar al pedido vencido, como hoy;
  - los tests de T1-222 (`src/aplicacion/barridoEnCurso.test.ts`) siguen pasando sin aflojarse; solo cambia cómo se arma el barrido (le pasan un puerto que responde «sin trabajo», que reproduce el comportamiento de hoy).
- **Carrera documentada** (en el comentario de `fallarPedidosSinTerminar` y en `SPEC.md`): la lectura del estado del trabajo no está en la misma transacción que el `update` del pedido. Si entre las dos el trabajo pasa de `retry` a `active` y `marcarEnCurso` suma un intento, el `update` condicional de `fallarPedidoSinTerminar` sobre `intentos` y `en_curso_en` (líneas 338 a 345) no lo falla; un test lo muestra. Lo que queda sin cubrir (por ejemplo, un trabajo que pg-boss crea después de leer «sin trabajo») se escribe con su consecuencia.
- `SPEC.md` del módulo y el comentario de `src/dominio/avance.ts` dejan de decir que la espera en cola no tiene solución: la solución es el puerto, y el tiempo máximo queda como respaldo para el proceso muerto sin trabajo vivo. `SPEC.md` y el comentario de `fallarPedidosSinTerminar` (`src/aplicacion/avance.ts`) dicen además, explícitamente, que con el puerto transitorio «sin trabajo» el barrido sigue sin protección frente a la espera en cola hasta T1-267, que inyecta el adaptador de pg-boss.
- `pnpm verificar` pasa.

## Fuentes

- Revisión del 2026-12-10 de la PR #261 (T1-222); regla de delegación de Lorenzo (`plan/decisiones.md`; fila del 2026-12-10 «Exportación: tiempo mínimo en curso 13 h» en `origin/tarea/T1-222`).
- REQ-PLA-011; técnico 9.2.6; ADR 0003 (pg-boss), ADR 0009 §2 (puertos desde la composición), ADR 0016, [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Aceptada, B + ii).
- Verificado contra `origin/tarea/T1-222` (`5b302bc`): `modulos/exportacion/src/aplicacion/avance.ts` (líneas 327 a 404), `src/worker.ts` (líneas 50 a 80) y las Notas de la tarea T1-222; contra `origin/desarrollo` (`fee385c`): `apps/worker/src/registro.ts` (`Puertos`, líneas 37 a 46, y la entrada `exportacion`, líneas 99 a 107), `apps/worker/src/tareas.ts` (`ContextoDeTarea`, líneas 15 a 22), `apps/worker/src/exportacion/exportacionCompleta.ts` (líneas 4 y 5: `singletonKey` igual al pedido, política `exclusive`), `apps/worker/src/composicion.test.ts`, `modulos/exportacion/src/dominio/eventos.ts` y la tarea T1-248; pg-boss 12.38.1 (`dist/plans.js`, `dist/manager.js`, `dist/index.js`, en las líneas citadas).

## Notas

- Creada por T1-264 (2026-12-10).
- **Humana:** depende de T1-222, que lo es, y decide cuándo un pedido de exportación de datos reservados de toda la concesión queda `fallido`.
- **Un módulo por tarea:** el puerto, la regla y sus tests son de `modulos/exportacion`. El adaptador con pg-boss, el cambio de `apps/worker/src/registro.ts`, el test como `crm_worker` y el SELECT en `pgboss` como prerequisito de T1-248 van en T1-267 (`apps/worker`), que depende de esta. Sigue los precedentes que separan la implementación del puerto en la app: T1-135 (`modulos/bienes`) y T1-136 (`apps/api`), T1-217 (`modulos/bienes`) y T1-218 (`apps/worker`), y T1-27, que dejó «sumarla a `apps/worker/src/registro.ts`» como tarea de `apps/worker` aparte.
- **Entre esta PR y T1-267** el worker sigue registrando `exportacion.vencer-pedidos` con el puerto «sin trabajo», que reproduce el comportamiento de hoy: el caso sigue abierto hasta T1-267, pero no empeora. Que la composición no se quede con ese puerto lo comprueba T1-267 con un test de `apps/worker`.
- **Ajuste de T1-264 (2026-12-10, revisión de la PR #265 por delegación de Lorenzo):** el puerto devuelve los estados de todos los trabajos del pedido, no uno (`findJobs` puede devolver varias filas con el mismo `singletonKey`), y alcanza uno vivo para no pasarlo a `fallido`, con un test de varias filas. `SPEC.md` y el comentario de `fallarPedidosSinTerminar` dicen explícitamente que con el puerto transitorio el barrido sigue sin protección hasta T1-267.
- **Hecho (2026-12-12):**
  - Plan: (1) regla pura `algunTrabajoVivo` y `ESTADOS_DEL_TRABAJO` en `src/dominio/avance.ts`, con tests unitarios; (2) puerto `TrabajosDeExportacion` (`estadosDelPedido(pedidoId)` → lista de estados) y puerto transitorio `SIN_TRABAJOS_EN_LA_COLA` en `src/aplicacion/avance.ts`; (3) `fallarPedidosSinTerminar` y `crearTareaDeVencimiento` exigen `trabajos` (`puerto-de-trabajos-faltante` si falta) y no fallan un pedido con algún trabajo `created`, `retry` o `active`; (4) `tareas` arma la tarea con el puerto transitorio, explícito; (5) `SPEC.md` y comentarios.
  - Tests nuevos en `src/aplicacion/barridoConCola.test.ts`, contra PostgreSQL y pg-boss 12.38.1 reales (cola `exclusive`, trabajos llevados a cada estado con la API de pg-boss y leídos con `findJobs`, sin SQL sobre `pgboss`): cada estado vivo protege, cada terminado y «sin trabajo» fallan auditado, varias filas reales (`completed` + `retry`) y listas en ambos órdenes, filtro por `singletonKey` y por cola, puerto transitorio, carrera con `marcarEnCurso` entre la lectura y el `update`, puerto que falla y tarea sin puerto. Se comprobó que con una regla que mira solo el primer elemento los tests de varias filas fallan.
  - Los tests de T1-222 (`barridoEnCurso.test.ts`) y los de `ordenDeFechas.test.ts` y `avance.test.ts` solo cambian cómo se arma el barrido o la tarea: reciben `trabajos: SIN_TRABAJOS_EN_LA_COLA`. Ningún assert cambió.
  - `pg-boss` 12.38.1 (la misma versión del lockfile) pasa a `devDependencies` del módulo para esos tests; el código del módulo no lo importa.
  - Decisión: si el puerto lanza, el barrido falla sin tocar ese pedido (no se falla a ciegas) y la próxima corrida reintenta; un estado desconocido cuenta como vivo.
  - Para T1-267: `findJobs` tiene un límite por omisión de filas; el adaptador debería pedir las suficientes (o paginar) para no perder un trabajo vivo detrás de muchos terminados.
  - REQ-PLA-011 sigue `en-curso` (lo cierran otras tareas).
  - Revisión: el entorno de esta corrida no tenía la herramienta para lanzar subagentes; la revisión con el rol `revisor-codigo` se hizo en el mismo contexto (ver la PR).
  - Verificación: `pnpm verificar` en verde (444 archivos, 4582 tests; límites y trazabilidad ok).
