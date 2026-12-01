---
id: T1-176
titulo: UI: el reloj de plazo dice «por vencer» en palabras, no solo con el color de la cinta
etapa: 1
modulo: plataforma/ui
estado: lista
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

En `RelojDePlazo` (`plataforma/ui/src/componentes/RelojDePlazo.tsx`) el estado «por vencer» solo se distingue por el color: `estadoDePlazo` (`src/logica/plazo.ts`) devuelve la misma leyenda «restan» para `corriendo` y para `por-vencer`, y la diferencia queda en la clase `reloj--por-vencer` (el color de la cinta, que además es `aria-hidden`). El propio componente promete que «el estado se lee en palabras, no solo en el color de la cinta». Lo encontró la revisión de la PR #191 (T1-156).

## Criterio de aceptación

- Un reloj `por-vencer` muestra un texto visible que lo dice («por vencer»), que no aparece en un reloj `corriendo`; también lo lee un lector de pantalla dentro del `group` del reloj (WCAG 2.2, 1.4.1 «uso del color» y 1.3.1). El texto entra en la versión compacta sin romper el renglón a 375 px.
- Los tests existentes de `src/logica/plazo.test.ts`, `src/componentes/componentes.test.tsx` y `src/componentes/panel-y-reloj.test.tsx` no se editan para que pasen (CLAUDE.md: los tests no se aflojan): hoy esperan la leyenda «restan» en `por-vencer` con `toEqual` sobre la vista completa. Si la solución cambia `VistaDePlazo` o la leyenda, se explica en Notas por qué esos asserts estaban mal; si no, el texto va en el componente a partir de `vista.estado`, aparte de la leyenda.
- Tests nuevos: el reloj `por-vencer` tiene el texto visible y accesible (por rol y nombre o `getByText` dentro del `group`); uno `corriendo` no lo tiene; `vencido`, `cumplido` y `cumplido-tarde` siguen como están. axe sin violaciones en el test de componentes.
- `pnpm verificar` pasa y el e2e de las pantallas que usan el reloj (`pnpm --filter @crm/web e2e`) sigue en verde.

## Fuentes

- Revisión de la PR #191 (T1-156), tanda del 2026-12-01: hallazgo medio.
- WCAG 2.2: 1.4.1 (uso del color) y 1.3.1 (información y relaciones); estándar de UI de Delta 4C (`delta4c-dev:ui`, estados dichos en palabras).

## Notas

- Creada por T1-174 (2026-12-01).
