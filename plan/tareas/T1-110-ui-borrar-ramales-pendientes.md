---
id: T1-110
titulo: UI: borrar `ramalesPendientes` del contexto de alcance, ya reemplazado por el estado de los ramales
etapa: 1
modulo: plataforma/ui
estado: lista
depende: [T1-63]
requisitos: []
requiere_humano: false
---

## Objetivo

Quitar el campo `ramalesPendientes`, marcado `@deprecated` por T1-98, de `ValorDeAlcance` y de `OpcionesDeAlcance`, una vez que T1-63 migre `apps/web/src/shell/SelectorDeAlcance.tsx` al estado de los ramales (`ramales.estado`).

## Criterio de aceptación

- No queda ningún uso de `ramalesPendientes` en el repo. Los tests de `src/alcance` que lo afirmaban pasan a afirmar `ramales.estado`, sin aflojar lo que fijan.
- Si T1-63 no migró el selector, la tarea queda bloqueada y lo anota.

## Fuentes

- T1-98 (Notas); ADR 0014; revisión de la PR #123.

## Notas

- Creada por T1-104 (2026-11-30).
