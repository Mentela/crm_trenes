---
id: T0-19
titulo: Web: áreas táctiles de 44 px en el teléfono
etapa: 0
modulo: apps/web
estado: lista
depende: [T0-10]
requisitos: []
requiere_humano: false
---

## Objetivo

Los controles del design system quedan por debajo de 44 px en el teléfono (botón 34 px, botón chico 28 px, campo 36 px, conmutador de tema 34×34). Cumplen el mínimo de WCAG 2.2 (2.5.8, 24 px) pero no el de uso en campo con guantes o en movimiento que piden las cuadrillas. Llevarlos a 44 px en pantallas táctiles sin agrandar la vista de escritorio.

## Criterio de aceptación

- Con `pointer: coarse` (o a 375 px), botón, botón chico, campo, conmutador y enlaces de navegación miden al menos 44 × 44 px de área táctil (puede ser con padding o pseudo-elemento, sin cambiar el tamaño visual en escritorio).
- Test e2e a 375 px que mide el área de cada control base y falla por debajo de 44 px.
- Los tokens nuevos viven en `src/estilo/tokens.css`; el test de tokens sigue en verde.
- Pasada de `impeccable` sobre los componentes tocados.

## Fuentes

- Revisión adversarial de la PR #7.
- WCAG 2.2 (2.5.5 AAA y 2.5.8 AA); `/delta4c-dev:ui`.

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de T0-10.
