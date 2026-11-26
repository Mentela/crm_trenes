---
id: T0-19
titulo: Web: áreas táctiles de 44 px en el teléfono
etapa: 0
modulo: apps/web
estado: hecha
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
- 2026-11-26, agente autónomo. Plan: (1) e2e que mide el área de cada control base a 375 px y el tamaño visual a 1280 px (rojo primero: 17 controles por debajo de 44 px); (2) token `--area-tactil: 44px` y un bloque `@media (pointer: coarse), (max-width: 959px)` en `src/estilo/tokens.css` que lleva `--alto-control`, `--alto-control-chico` y `--alto-campo` a ese valor; (3) los enlaces que no son botones (marca de la banda, enlace del pie) toman el mínimo en `shell.css`; (4) DESIGN.md al día.
- Hecho: los botones (también los enlaces con forma de botón y los de solo ícono de la banda), el botón chico, el campo y los ítems de navegación miden 44 px de alto en pantallas táctiles o angostas; el botón nunca es más angosto que alto (`min-width`). El campo pasa a 16 px de texto en táctil (`--texto-campo`), para que iOS no acerque la vista al enfocarlo. En escritorio con mouse no cambia nada (34, 28, 36 y 34 px; lo verifica el mismo e2e). Se eligió tamaño real y no pseudo-elemento: con guantes, el control que se ve es el que se toca, y el área se puede medir con `getBoundingClientRect`.
- Tests: `apps/web/e2e/tactil.spec.ts` (sistema de diseño, banda, pie, menú de módulos y acceso, a 375 y 1280 px) y un caso nuevo en `src/estilo/tokens.test.ts` que exige el bloque táctil.
- Pasada de impeccable (adapt): capturas a 375 y 1280 px revisadas; la banda entra a 375 px con los botones de 44 px y no hay desplazamiento horizontal (`shell.spec.ts`).
- Revisión: no había herramienta de subagentes en esta corrida, así que la revisión fue en el mismo contexto (código y UI) y no independiente. Corrigió que el e2e redondeaba las medidas antes de compararlas. Conviene una revisión independiente en la PR.
- Fuera de alcance, para otra tarea si hace falta: a 320 px no se midió la banda; `Saltar al contenido` (solo visible con teclado) no se agrandó.
