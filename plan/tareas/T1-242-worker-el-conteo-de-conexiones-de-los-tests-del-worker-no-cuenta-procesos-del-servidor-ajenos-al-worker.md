---
id: T1-242
titulo: Worker: el conteo de conexiones de los tests del worker no cuenta procesos del servidor ajenos al worker
etapa: 1
modulo: apps/worker
estado: lista
depende: []
requisitos: [REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Conteo de conexiones en los tests del worker»): `apps/worker/src/worker.test.ts` falla cuando el PostgreSQL compartido tiene carga de otros procesos, y corrido solo pasa (3 de 3).

Dos tests cuentan las conexiones que quedan en la base efímera del test para probar que el worker no deja ninguna abierta:

- «una señal en medio del arranque espera a que termine y cierra todo lo que abrió» (líneas 277 a 290): `select count(*)::int as conexiones from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()` y `expect(rows).toEqual([{ conexiones: 0 }])`;
- «REQ-PLA-003: con migraciones pendientes no arranca, lo dice y no migra ni deja nada abierto» (líneas 299 a 314): la misma consulta y `expect(conexiones.rows).toEqual([{ n: 0 }])`.

La consulta ya filtra por la base del test (`datname = current_database()`; cada test crea la suya con `crearBaseDePrueba`), pero cuenta **todo proceso** del servidor conectado a esa base, no solo las conexiones de clientes: `pg_stat_activity` también lista los procesos de fondo con `datname`, como el autovacuum worker que el servidor lanza sobre una base recién clonada de la plantilla, o los procesos paralelos de otra consulta. La causa probable (hipótesis, que el primer criterio confirma o descarta) es que, con el servidor cargado, alguno coincide con el conteo y el test ve 1 en vez de 0, aunque el worker no haya dejado nada abierto.

## Criterio de aceptación

- **Primero, la causa.** Antes de cambiar la consulta, el test que falla muestra qué filas contó (`pid`, `backend_type`, `application_name`, `usename`, `state`, `query`) en el mensaje del fallo, y la tarea anota en Notas qué encontró con carga (por ejemplo, corriendo el archivo en paralelo con otra suite o con `pnpm test` completo).
- **El filtro, no el assert.** La consulta auxiliar de los dos tests suma `backend_type = 'client backend'` (excluye autovacuum, procesos paralelos y demás procesos de fondo, que no son conexiones del worker) y conserva `datname = current_database()` y `pid <> pg_backend_pid()`. Si la causa resultara ser otra conexión de cliente ajena al worker, el worker se identifica con un `application_name` propio en su pool y en pg-boss (por ejemplo `crm-worker`, en `apps/worker/src/`) y el conteo filtra por ese nombre; en ese caso, también tiene que contar toda conexión del worker, incluidas las de pg-boss. Las líneas con `expect(...)` de los dos tests **no cambian** (siguen esperando 0).
- **Lo que mide sigue igual.** Test nuevo con REQ-PLA-003 en el título que prueba que el filtro no esconde una fuga: con una conexión abierta a propósito a la base del test como la abriría el worker (un `pg.Client` con `base.url` y, si se usa, su `application_name`), la misma consulta auxiliar cuenta 1; cerrada, 0. Si el filtro es por `application_name`, otro test comprueba que con el worker iniciado la consulta cuenta sus conexiones (más de 0) y que al detenerlo vuelve a 0.
- Corrido con carga (como en el primer punto), `worker.test.ts` pasa de forma estable; los demás tests de `apps/worker` siguen pasando sin cambios.
- `pnpm verificar` pasa.

## Fuentes

- Sesión de revisión del 2026-12-09: el archivo falla con la base compartida cargada y pasa solo.
- REQ-PLA-003 (el worker de producción no migra ni deja nada abierto: T0-41); documentación de PostgreSQL, «The Cumulative Statistics System», `pg_stat_activity.backend_type` (`client backend`, `autovacuum worker`, `parallel worker`, `background worker`…).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `apps/worker/src/worker.test.ts` (líneas 277 a 290 y 299 a 314; `configuracionDe`, líneas 28 a 39, con `databaseUrl: base.url`). Ningún archivo de `apps/worker/src/` ni de `plataforma/db/src/` fija `application_name`.

## Notas

- Creada por T1-229 (2026-12-09). **Automática** (decisión de esta tarea, con la de T1-228 como regla: cambiar asserts existentes es humano): solo cambia el filtro de la consulta auxiliar con la que los tests cuentan, sin tocar ningún `expect`, y suma un test que prueba que el filtro no oculta una conexión del worker, así que no se afloja lo que se mide (que el worker no deja conexiones de más). Si para estabilizarlo hiciera falta cambiar un `expect` existente (por ejemplo, tolerar 1), la tarea pasa a `bloqueada` y a humana.
- Sin dependencias: no toca permisos de base ni el despachador del worker.
