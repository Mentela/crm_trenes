---
id: T0-43
titulo: API: dejar de migrar al arrancar con la credencial de la aplicación
etapa: 1
modulo: apps/api
estado: hecha
depende: [T0-40]
requisitos: [REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Parte del [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md) que dice «el worker y la API dejan de migrar»: hoy `apps/api/src/arranque.ts` llama a `migrarMonorepo` con `DATABASE_URL`.

## Criterio de aceptación

- En producción la API no migra: comprueba con `migracionesPendientes` (de `@crm/db`, T0-40) que el esquema esté al día y, si no, no arranca y lo dice claro.
- En desarrollo `pnpm dev` (que levanta API y web, no el worker) sigue funcionando sin pasos extra: si no hay `DATABASE_URL_MIGRACION` y `NODE_ENV` no es `production`, migra con la credencial de desarrollo y avisa; si la hay, migra con ella.
- Tests del arranque en los dos modos, con y sin migraciones pendientes.

## Fuentes

- [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md); revisión del commit que aceptó el ADR.

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de la aceptación del ADR 0011.
- Plan (TDD, solo `apps/api`): 1) tests de configuración (`DATABASE_URL_MIGRACION` opcional, validada sin mostrar su valor) y del arranque en los dos modos, con y sin migraciones pendientes; 2) `configuracion.ts` lee `DATABASE_URL_MIGRACION`; 3) `arranque.ts` deja de llamar a `migrarMonorepo(pool, …)` con `DATABASE_URL`; 4) `pnpm verificar`.
- Hecho: `apps/api/src/arranque.ts` reemplaza la migración por `prepararEsquema`. En producción (`NODE_ENV=production`) solo llama a `migracionesPendientes(pool, raiz)` con el pool de la aplicación y, si falta alguna, lanza `BaseDesactualizada` (nombra hasta 5 pendientes, cuenta el resto y dice que se corra `pnpm --filter @crm/db db:migrar` con `DATABASE_URL_MIGRACION`); no migra aunque `DATABASE_URL_MIGRACION` esté definida. En desarrollo migra con `migrarMonorepo(raiz, { entorno, avisar })`: con `DATABASE_URL_MIGRACION` si está, y si no con `DATABASE_URL` y un aviso (`log.warn`) que nombra la variable que falta. `apps/api/src/configuracion.ts` suma `databaseUrlMigracion` (opcional, misma validación que `DATABASE_URL`).
- Tests (REQ-PLA-003) en `apps/api/src/arranque.test.ts`: producción al día (arranca como `crm_app`, sin migrar), producción con una pendiente (no arranca, no la aplica aunque tenga la credencial del migrador, el mensaje la nombra), producción con la base vacía (no crea nada) también como proceso real (`servidor.ts` sale con 1 y explica cómo migrar), desarrollo con `DATABASE_URL_MIGRACION` (los esquemas quedan de `crm_migrador`, sin aviso), desarrollo sin ella (migra y avisa) y desarrollo con la base al día (no aplica nada). En `configuracion.test.ts`, la lectura y la validación de la variable.
- Verificación: `pnpm verificar` en verde (108 archivos, 947 tests; límites y trazabilidad ok) contra la base `crm_t0_43`.
- Fuera del alcance (archivos de control, los hace una persona): documentar `DATABASE_URL_MIGRACION` de la API en `.env.example` y en el despliegue (correr `db:migrar` antes de levantar la API). `apps/api/src/pruebas.test-utils.ts` (`baseMigrada`) sigue migrando con el rol administrador de los tests; se puede pasar a `base.migrar(...)` cuando haga falta probar la API como `crm_app`.
