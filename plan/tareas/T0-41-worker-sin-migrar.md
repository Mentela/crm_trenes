---
id: T0-41
titulo: Worker: migrar como paso aparte con la credencial del migrador
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T0-40]
requisitos: [REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Segunda parte del [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md): ningún proceso que atiende pedidos migra con la credencial de la aplicación.

## Criterio de aceptación

- El worker deja de correr `migrarMonorepo` al arrancar con `DATABASE_URL`. La migración es un comando aparte (`pnpm --filter @crm/db db:migrar`) con `DATABASE_URL_MIGRACION`, que corre el despliegue antes de levantar API y worker.
- En desarrollo el worker sigue arrancando sin pasos extra: si `NODE_ENV` no es `production` y no hay `DATABASE_URL_MIGRACION`, migra con la credencial de desarrollo y avisa.
- En producción, al arrancar, el worker comprueba con `migracionesPendientes` (de `@crm/db`, T0-40) que el esquema esté al día y, si no, falla con un mensaje claro en lugar de migrar.
- Tests del arranque con y sin migraciones pendientes.

## Fuentes

- [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md).

## Notas

- Creada por la sesión principal el 2026-11-26 al aceptar el ADR 0011.

### Plan (agente T0-41, 2026-11-27)

Todo en `apps/worker`, con TDD contra bases efímeras reales (`@crm/db/pruebas`):

1. `configuracion.ts`: leer `DATABASE_URL_MIGRACION` (opcional; si viene, URL postgres válida, sin mostrar su valor).
2. `esquema.ts` (nuevo): `prepararEsquema({ configuracion, pool, raiz, log })`. En producción no migra: `migracionesPendientes(pool, raiz)` con la credencial de la aplicación y, si falta alguna, `EsquemaDesactualizado` con la lista y el comando `pnpm --filter @crm/db db:migrar`; si el entorno trae `DATABASE_URL_MIGRACION`, avisa que el worker no la usa. Fuera de producción, `migrarMonorepo(raiz, { entorno, avisar })`: con `DATABASE_URL_MIGRACION` si está; si no, con `DATABASE_URL` y el aviso de `urlDeMigracion` en el log.
3. `worker.ts` usa `prepararEsquema` en lugar de `migrarMonorepo(pool, raiz)`; `principal.ts` muestra el mensaje de `EsquemaDesactualizado` tal cual y sale con 1.
4. Tests (REQ-PLA-003): producción con y sin migraciones pendientes (la comprobación como `crm_app`), producción con `DATABASE_URL_MIGRACION` (avisa y no migra), desarrollo sin y con `DATABASE_URL_MIGRACION` (dueño del esquema), configuración y el proceso real en producción con migraciones pendientes.
5. `pnpm verificar` con `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_41`.

### Hecho (agente T0-41, 2026-11-27)

- `apps/worker/src/esquema.ts` (nuevo): `prepararEsquema` y `EsquemaDesactualizado`. En producción el worker ya no migra: comprueba con `migracionesPendientes` y su propio pool (`DATABASE_URL`, la credencial de la aplicación) que no falte ninguna migración; si falta, no arranca y el error lista las pendientes y dice que hay que correr `pnpm --filter @crm/db db:migrar` con `DATABASE_URL_MIGRACION` antes de levantarlo. Si en producción le llega `DATABASE_URL_MIGRACION`, no la usa y avisa que la saquen de su entorno. Fuera de producción migra con `migrarMonorepo(raiz, { entorno, avisar })`: con `DATABASE_URL_MIGRACION` si está y, si no, con `DATABASE_URL` y el aviso de `urlDeMigracion` en el log (warn).
- `configuracion.ts` lee `DATABASE_URL_MIGRACION` (opcional, URL postgres, sin mostrar su valor si es inválida). `worker.ts` llama a `prepararEsquema` en lugar de `migrarMonorepo(pool, raiz)` y exporta `RAIZ_DEL_MONOREPO`. `principal.ts` muestra el mensaje de `EsquemaDesactualizado` tal cual (level 50) y sale con 1.
- Tests (REQ-PLA-003): `esquema.test.ts` (producción con y sin pendientes, la comprobación como `crm_app`; producción con `DATABASE_URL_MIGRACION`, que avisa y no migra; desarrollo sin ella, que migra con `DATABASE_URL` y avisa; desarrollo con ella, que deja el esquema con dueño `crm_migrador`), `worker.test.ts` (arranque completo en producción con migraciones pendientes, sin dejar esquemas ni conexiones, y con el esquema ya migrado por `crm_migrador`, sin aplicar nada), `principal.test.ts` (el proceso real en producción con pendientes sale con 1 y dice cómo migrar; `lanzar` ya no hereda `DATABASE_URL_MIGRACION` de quien corre los tests) y `configuracion.test.ts`.
- `pnpm verificar` en verde con `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_41`. El test de tiempo de `plataforma/db/src/plantilla.test.ts` («menos de 1 s», que pide máquina sin carga) falló dos veces con el PostgreSQL compartido cargado por otros agentes; corrido solo pasa, y la tercera corrida completa salió entera en verde.
- Revisión: en esta corrida no había subagentes para revisores en contexto limpio; el mismo agente revisó el diff contra esta spec y el ADR 0011. Conviene una revisión humana o independiente.

Pendiente fuera de `apps/worker` (para la sesión principal):

- **pg-boss en producción como `crm_app`.** Al arrancar, pg-boss crea e instala su esquema `pgboss` (`migrate: true` por defecto), y `crm_app` no tiene CREATE en la base; tampoco hay todavía grants a `crm_app` sobre `eventos` (outbox). Con `DATABASE_URL` = `crm_app` el worker de producción pasaría la comprobación del esquema y fallaría en `boss.start()`. Hace falta decidir quién instala y actualiza el esquema de pg-boss (por ejemplo, el paso de despliegue con la credencial del migrador y `migrate: false` en el worker, más grants a `crm_app`) y los grants de `eventos`: no lo decidí acá; propongo una tarea (o ADR) aparte. Por eso el test de arranque en producción con el esquema al día usa la credencial de administración de la base de prueba.
- Despliegue (archivo de control): el paso `pnpm --filter @crm/db db:migrar` con `DATABASE_URL_MIGRACION` tiene que correr antes de levantar API y worker; en desarrollo, `pnpm --filter @crm/worker dev` sigue sin pasos extra.
