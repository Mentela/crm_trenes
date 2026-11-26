---
id: T1-63
titulo: Web: montar las páginas de red, habilitar los ramales en el selector de alcance y e2e de la ficha de ubicación
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-16, T1-60]
requisitos: []
requiere_humano: false
---

## Objetivo

Montar en `apps/web/src/modulos.ts` las páginas de red ferroviaria apenas existe su primera pantalla (ADR 0010), y habilitar en el selector de alcance los ramales de `GET /red/ramales`, que T0-33 dejó deshabilitados.

## Criterio de aceptación

- El selector lista los ramales de la línea elegida desde la API, filtrados por el alcance del usuario; sin ramales o con error muestra el motivo, y el alcance elegido es solo un filtro de vista.
- e2e con Playwright a 375 y 1280 px, con axe: elegir línea y ramal, abrir la tira y la ficha de una ubicación.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- `plan/tareas/T0-33-web-selector-alcance.md`
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
