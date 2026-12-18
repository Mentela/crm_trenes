---
id: T1-249
titulo: Worker: pg-boss sin migrar al arrancar en producción y arranque de punta a punta con la credencial del worker
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-248, T1-250]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Parte de `apps/worker` del pedido de la sesión de revisión del 2026-12-09 (`plan/decisiones.md`, «Aceptadas por delegación», fila «Permisos del despachador y de pg-boss para el worker»): un módulo por tarea, así que lo que toca la composición del worker sale de T1-248 (`plataforma/eventos`).

Hoy `arrancar` (`apps/worker/src/worker.ts`, líneas 84 a 99) crea pg-boss con las opciones por omisión, que instalan o migran el esquema `pgboss` al arrancar (`migrate: true`, `createSchema: true`: pg-boss 12.38.1, `dist/attorney.js`, líneas 414 y 415), y el rol que atiende no tiene CREATE (ADR 0011). Por eso el test de arranque en producción con el esquema al día usa la credencial de administración de la base de prueba (Notas de T0-41). El [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Aceptada, B + ii, por delegación de Lorenzo, revisar al cierre) fija que el worker atiende con un rol propio, `crm_worker`, con su credencial en `DATABASE_URL_WORKER`, y que el esquema de pg-boss lo instala el migrador.

## Criterio de aceptación

- En producción (`NODE_ENV=production`), pg-boss arranca con `migrate: false` (la instalación y las actualizaciones las hace el migrador, T1-248, opción ii del [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md)). Si el esquema de pg-boss falta o no está en la versión que espera la librería, el worker no arranca y el mensaje dice que hay que correr `pnpm --filter @crm/db db:migrar` con `DATABASE_URL_MIGRACION`, como `EsquemaDesactualizado` (T0-41). Fuera de producción sigue arrancando sin pasos extra (la migración de desarrollo de T0-41 ya instala pg-boss con la de T1-248).
- **Credencial del worker** (ADR 0018, opción B): `leerConfiguracion` (`apps/worker/src/configuracion.ts`, donde hoy se lee `DATABASE_URL`; no `configuracionDeLosModulos.ts`, que lee las variables `CONCESION_*` de los módulos) lee `DATABASE_URL_WORKER`, la credencial de `crm_worker`, con la que el worker arma su único pool y pg-boss (`worker.ts`, `arrancar`) y comprueba el esquema (`esquema.ts`):
  - en producción es **obligatoria**: si falta, el worker no arranca con `DATABASE_URL_WORKER: obligatoria en producción`, junto con los demás problemas y sin mostrar valores, como `DATABASE_URL_EXPORTACION` (`configuracionDeExportacion.ts`, ADR 0015); en producción el worker **no** usa `DATABASE_URL` (la de `crm_app`, que comparte con la API) ni cae en ella;
  - fuera de producción, si falta, usa `DATABASE_URL` como hoy (T0-41), y si tampoco está, `BASE_DE_DESARROLLO`;
  - una `DATABASE_URL_WORKER` que no es `postgres://` o `postgresql://` se rechaza sin mostrar su valor, como `DATABASE_URL_MIGRACION`.
  Nunca la de administración ni la del migrador.
- Tests (REQ-PLA-004 y REQ-PLA-003 en el título, según cubran):
  - `configuracion.test.ts`: `DATABASE_URL_WORKER` obligatoria en producción (aunque esté `DATABASE_URL`), el respaldo en `DATABASE_URL` fuera de producción y el rechazo sin mostrar el valor; los casos existentes de `DATABASE_URL` siguen pasando sin aflojarse;
  - `worker.test.ts`: el arranque completo en producción con el esquema migrado por `crm_migrador` y `DATABASE_URL_WORKER` = la URL de `crm_worker` de `@crm/db/pruebas` (T1-250) (reemplaza el uso de la credencial de administración que anotó T0-41, con el motivo en Notas: cambia la premisa, no se afloja lo que afirma); un evento publicado como `crm_app` llega a un suscriptor registrado y a un trabajo de `trabajos.ts`; el apagado no deja conexiones;
  - producción con pg-boss sin instalar: no arranca, con el mensaje de arriba, y no crea el esquema `pgboss`;
  - las tareas programadas y las colas de trabajos (`tareas.ts`, `trabajos.ts`: `createQueue` sin `partition`) se registran como `crm_worker`.
- Los tests existentes de `apps/worker` siguen pasando sin aflojarse.
- `pnpm verificar` pasa.

## Fuentes

- Notas de T0-41 («Pendiente fuera de `apps/worker`»: pg-boss en producción como `crm_app`); Notas de T1-227 en `origin/tarea/T1-227` (`3a4055a`).
- REQ-PLA-004; ADR 0003, ADR 0011, ADR 0015 (precedente de `DATABASE_URL_EXPORTACION`), [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Aceptada, B + ii).
- Verificado contra `origin/tarea/T1-243` (`49cd8ce`): `apps/worker/src/worker.ts` (`arrancar`, líneas 84 a 99), `apps/worker/src/esquema.ts`, `apps/worker/src/tareas.ts` (línea 87) y `apps/worker/src/trabajos.ts` (línea 165), que crean colas sin `partition`; pg-boss 12.38.1, `dist/index.js` (líneas 211 a 216: con `migrate: false` solo `check()`).

## Notas

- Creada por T1-243 (2026-12-09). **Humana**: depende de T1-248 (humana) y cambia con qué credencial atiende el worker en producción (ADR 0011). Estuvo `bloqueada` por el ADR 0018 hasta el 2026-12-09, cuando la sesión de revisión lo aceptó por delegación de Lorenzo con B + ii; pasó a `lista` con la credencial del worker en `DATABASE_URL_WORKER` y la dependencia de T1-250 (`crm_worker` en las bases de prueba). Sigue esperando a T1-248 por `depende`.
- No toca `infra/`, `docker-compose.yml`, `.env.example`, CI ni el despliegue (archivos de control): crear el rol y su credencial, y pasarle al worker su `DATABASE_URL_WORKER`, lo hace Lorenzo (lista en las Notas de T1-243). Hasta entonces, el worker de producción no arranca sin esa variable: es lo buscado (no sigue en silencio con la de `crm_app`).
- `DATABASE_URL_WORKER` y no `DATABASE_URL` (ADR 0018, «Decisión»): `.env.example`, `docker-compose.yml` y CI comparten `DATABASE_URL` entre la API y el worker.
- Hecha (2026-12-18), solo en `apps/worker`:
  - `configuracion.ts`: `databaseUrl` sale de `DATABASE_URL_WORKER` (crm_worker). En producción es obligatoria (`DATABASE_URL_WORKER: obligatoria en producción`, junto con los demás problemas) y no cae en `DATABASE_URL`, que en producción ni se valida; fuera de producción, si falta, `DATABASE_URL` y después `BASE_DE_DESARROLLO`. Un valor que no es `postgres://`/`postgresql://` se rechaza sin mostrarlo.
  - `worker.ts`: pg-boss con `migrate: !produccion`. En producción el error de `check()` de pg-boss 12.38.1 (`pg-boss is not installed`, `pg-boss database requires migrations`) se traduce a `PgBossDesactualizado` (`esquema.ts`), que dice que hay que correr `pnpm --filter @crm/db db:migrar` con `DATABASE_URL_MIGRACION`; `principal.ts` lo loguea como `EsquemaDesactualizado`. Si una versión nueva de pg-boss cambia esos textos, el worker igual no arranca (sale por «el worker no pudo arrancar») y los tests de `worker.test.ts` lo marcan.
  - Tests: `configuracion.test.ts` (4 casos REQ-PLA-004); `worker.test.ts`: el arranque en producción con el esquema migrado pasa a `base.urlWorker` (antes, credencial de administración por las Notas de T0-41: cambia la premisa, los asserts quedan iguales), uno de punta a punta como crm_worker (evento publicado como crm_app → suscriptor y trabajo de `trabajos.ts`; tarea programada; colas sin `partition`; la única credencial conectada es crm_worker; el apagado deja 0 conexiones), uno sin `pgboss` (no arranca, no lo crea) y uno con otra versión de `pgboss.version` (no arranca ni migra); `principal.test.ts`: producción sin `DATABASE_URL_WORKER` sale con 1 y la nombra sin mostrar la de crm_app.
  - Cambios en tests existentes, por la premisa nueva (ADR 0018) y sin tocar sus asserts: «toma los valores del entorno» (`configuracion.test.ts`) suma `DATABASE_URL_WORKER` y espera esa URL en `databaseUrl` (en producción ya no se usa `DATABASE_URL`); en `principal.test.ts`, `lanzar` también saca `DATABASE_URL_WORKER` heredada, y los casos de producción REQ-PLA-011 y REQ-PLA-003 pasan `DATABASE_URL_WORKER` en lugar de `DATABASE_URL`.
  - Pendiente fuera de `apps/worker` (archivos de control, Lorenzo): crear `crm_worker` en `infra/postgres/01-roles.sh`, la base gestionada y CI, y pasarle `DATABASE_URL_WORKER` al worker en `docker-compose.yml`, `.env.example` y el despliegue. Fuera de producción, con `DATABASE_URL_WORKER` de crm_worker y sin `DATABASE_URL_MIGRACION`, la migración de desarrollo correría como crm_worker y fallaría por falta de CREATE: en desarrollo conviene dejar `DATABASE_URL_WORKER` sin poner o sumar `DATABASE_URL_MIGRACION`.
  - No se tocaron `registro.ts`, `configuracionDeLosModulos.ts` ni sus tests (PR abierta de T1-208).
