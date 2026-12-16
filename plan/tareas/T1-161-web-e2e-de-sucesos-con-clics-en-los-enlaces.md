---
id: T1-161
titulo: Web: el e2e de sucesos llega al expediente y al parte diario con clics en los enlaces
etapa: 1
modulo: apps/web
estado: hecha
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
- Plan (T1-161, 2026-12-16): T1-159 (#351) y T1-160 (#217) ya están en `desarrollo`. En `apps/web/e2e/sucesos.spec.ts` se cambian los `page.goto` al detalle, al expediente y al parte diario por clics en los enlaces, buscados por rol y nombre accesible; los `goto` que quedan son solo a `/modulos/sucesos` y `/modulos/sucesos/nuevo`. No cambia ningún assert existente.
- Hecho: en el journey de un suceso, el detalle se alcanza con «Ver el detalle del suceso» de la confirmación del aviso; el expediente con «Ver el expediente» del panel «Expediente» del detalle; el parte diario con «Parte diario» de la navegación «Consultas del módulo» del tablero (se vuelve al tablero desde el detalle por la miga «Sucesos y emergencias», o «Volver a Sucesos y emergencias» en el teléfono). En el expediente, además de verificar la miga de cuatro tramos y el `href` del tramo del detalle, ahora se hace clic en él (en el teléfono, «Volver a Detalle del suceso») y se comprueba que lleva al detalle. El test de REQ-SUC-024 sin el rol entraba al detalle por dirección: ahora entra por el tablero y la tarjeta del suceso. Se agregó el helper `enlaceDeLaMiga` (enlace de la miga en escritorio, flecha «Volver» en el teléfono). La tarea no tiene requisitos asociados.
- Revisión: hecha en la misma sesión con el rol de `revisor-codigo` (no había herramienta de subagentes disponible); sin hallazgos. Ningún assert se aflojó ni se salteó; `tactil.spec.ts` no se tocó.
- Verificación (2026-12-16): `pnpm verificar` en verde (lint, tipos, límites, trazabilidad; Vitest 465 archivos, 5061 tests). E2E de sucesos a 375 y 1280 px: 10/10 en verde en cuatro corridas seguidas. `pnpm --filter @crm/web e2e` completo: 162 passed.
