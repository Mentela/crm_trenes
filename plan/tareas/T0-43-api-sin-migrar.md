---
id: T0-43
titulo: API: dejar de migrar al arrancar con la credencial de la aplicación
etapa: 1
modulo: apps/api
estado: lista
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
