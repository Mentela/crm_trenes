---
id: T1-161
titulo: Web: el e2e de sucesos llega al expediente y al parte diario con clics en los enlaces
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-159, T1-160]
requisitos: []
requiere_humano: false
---

## Objetivo

Que el journey e2e de sucesos recorra la navegación como una persona (revisión de la PR #177): hoy `apps/web/e2e/sucesos.spec.ts` entra al detalle, al expediente y al parte diario con `page.goto`, así que no detecta un enlace roto o ausente.

## Criterio de aceptación

- En `apps/web/e2e/sucesos.spec.ts`, el detalle (`/modulos/sucesos/${SUCESO}`), el expediente (`/modulos/sucesos/${SUCESO}/expediente`) y el parte diario (`/modulos/sucesos/parte-diario`) se alcanzan con clics en los enlaces que agrega T1-159 (tablero → detalle o aviso nuevo → detalle, detalle → expediente, tablero → parte diario), buscados por su rol y nombre accesible. Quedan con `page.goto` solo las entradas al módulo (`/modulos/sucesos` y `/modulos/sucesos/nuevo`).
- En el expediente, la miga incluye el detalle del suceso (T1-160) y, a ancho de teléfono, «Volver» lleva al detalle.
- Ningún assert existente se afloja ni se saltea.
- `pnpm verificar` y `pnpm --filter @crm/web e2e` pasan.

## Fuentes

- Revisión de la PR #177 (T1-66), 2026-12-01.
- Skill `delta4c-dev:e2e`.

## Notas

- Creada por T1-158 (2026-12-01).
