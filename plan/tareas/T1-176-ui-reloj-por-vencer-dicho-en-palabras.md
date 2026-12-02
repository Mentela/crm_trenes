---
id: T1-176
titulo: UI: el reloj de plazo dice «por vencer» en palabras, no solo con el color de la cinta
etapa: 1
modulo: plataforma/ui
estado: hecha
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
- Plan (T1-176, 2026-12-01): sin cambiar `VistaDePlazo` ni la leyenda (los tests de `plazo.test.ts`, `componentes.test.tsx` y `panel-y-reloj.test.tsx` no se tocan), `RelojDePlazo` agrega el estado a partir de `vista.estado`: en `por-vencer` la línea de la leyenda dice «restan · por vencer». TDD: primero `src/componentes/reloj-por-vencer.test.tsx` en rojo, después el componente y su hoja.
- Hecho: en `RelojDePlazo.tsx` la `<small>` del reloj por vencer lleva `<span>restan</span> <span aria-hidden>·</span> <span class="reloj__estado">por vencer</span>`, con los espacios fuera del punto oculto para que el lector no lea «restanpor vencer». `.reloj__estado` va en `--trigo-tinta` y peso medio (tokens del sistema, claro y oscuro). Los demás estados quedan con la leyenda sola, igual que antes. `SPEC.md` lo menciona.
- Tests nuevos (`reloj-por-vencer.test.tsx`): por vencer muestra «por vencer» visible (fuera de todo `aria-hidden`) dentro del `group` y la `<small>` dice «restan · por vencer»; también en compacto; corriendo no lo tiene; vencido, cumplido y cumplido tarde siguen con su leyenda en la `<small>` y sin «por vencer»; axe-core (WCAG 2 A/AA y 2.2 AA) sin violaciones sobre relojes por vencer, corriendo y compacto. El pre-commit avisa de asserts negados: cada `queryByText(...).toBeNull()` va junto a un assert positivo sobre el mismo `group` (clase y leyenda), así que no pasa por un locator vacío.
- Dependencia: `axe-core` 4.14.1 como devDependency de `@crm/ui` (la misma versión que ya está en el lockfile por `@axe-core/playwright` de `apps/web`).
- Medición en Chromium con Geist (página `/sistema-de-diseno`, reloj por vencer clonado a compacto): el texto «restan · por vencer» mide 98,9 px y entra en un renglón (alto 12,6 px) tanto en la celda compacta de escritorio (105 px) como a 375 px (celda `auto`), sin scroll horizontal.
- Revisión: el entorno no ofrece herramienta de subagentes, así que la revisión de código y UI (roles `revisor-codigo` y `revisor-ui` del plugin) se hizo en esta sesión sobre el diff. Hallazgo corregido: el separador oculto pegaba «restan» y «por vencer» para el lector de pantalla. Sin hallazgos críticos ni altos pendientes.
- Seguimiento sugerido (fuera de alcance, `apps/web`): sumar un reloj compacto por vencer a la página `/sistema-de-diseno` para que los e2e con axe lo recorran a 375 y 1280 px.
- Verificación: `pnpm verificar` en verde (lint, tipos, límites ok, trazabilidad ok, 380 archivos y 3693 tests). Una corrida anterior falló solo en `plataforma/db/src/plantilla.test.ts` (REQ-PLA-002, 1,85 s contra 1 s por la carga de la base compartida con otros agentes); pasó sola y en la corrida completa siguiente, sin tocarlo. `pnpm --filter @crm/web e2e`: 146 passed.
