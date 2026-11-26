---
id: T0-41
titulo: Worker: migrar como paso aparte con la credencial del migrador
etapa: 1
modulo: apps/worker
estado: lista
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
