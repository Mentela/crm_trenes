---
id: T1-247
titulo: UI: el reloj compacto medido en Firefox y WebKit, con el texto y el zoom al 200 %, sin desbordes ni grupos partidos
etapa: 1
modulo: plataforma/ui
estado: lista
depende: [T1-215]
requisitos: []
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09 sobre la PR #245 (T1-215), decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Corte de la cifra del reloj compacto con un span vacío»). T1-215 parte la cifra compacta entre grupos con un `<span class="reloj__corte">` vacío dentro de `<time>` (`plataforma/ui/src/componentes/RelojDePlazo.tsx`, líneas 62 a 71 en `origin/tarea/T1-215`, `e5c7cfe`) y un `<time>` flexible con `flex-wrap: wrap` y `column-gap: var(--cifra-separacion)` (`reloj.css`, líneas 159 a 168). Que cada tramo de texto sea un ítem anónimo de la caja flexible es lo que manda CSS Flexbox, pero T1-215 lo midió solo en Chromium (Notas de T1-215, «Medición en el navegador» y «Revisión»). Falta medirlo en Firefox y WebKit.

## Criterio de aceptación

- Medición con Playwright en Firefox y WebKit (y en Chromium, para comparar), con la misma página que midió T1-215 (`tokens.css`, `base.css` y `reloj.css`; cuatro relojes compactos en una lista de 560 px: por vencer «2 h 15 min», cumplido con atraso «23 h 59 min», vencido «1 d 4 h» y cumplido «15/12 04:00»), a 375 y 1280 px, en tema claro y oscuro, con el texto normal, el texto al 200 % y el zoom al 200 %. En cada caso: ninguna cifra ni leyenda desborda su columna ni pisa la cinta, ningún grupo queda partido (el número con su unidad; la fecha y la hora; cada tramo en un renglón), no hay scroll horizontal y axe (wcag2a, wcag2aa, wcag22aa) no da violaciones (WCAG 2.2, 1.4.4 y 1.4.10). La tabla de resultados va en Notas.
- **Sin tocar archivos de control.** Los proyectos de Playwright se configuran en `apps/web/playwright.config.ts`, que es archivo de control (`docs/automatizacion.md`, paso «Evaluar», línea 40: «configs»), y hoy son todos `browserName: "chromium"`; CI instala solo Chromium (`.github/`, también de control; `plan/decisiones.md`, fila del 2026-12-01 «El job e2e de CI falla de forma intermitente al instalar el navegador»). La medición no agrega proyectos ahí: va en un script dentro de `plataforma/ui` (por ejemplo, `plataforma/ui/medicion/reloj-compacto.mjs`, sin `.test.` en el nombre para que no lo tomen Vitest ni `pnpm verificar`) que lanza cada navegador con la API de Playwright (`firefox.launch()`, `webkit.launch()`) y se corre a mano después de instalar los navegadores (`pnpm --filter @crm/web exec playwright install firefox webkit`). Si el script necesita `@playwright/test` como dependencia de desarrollo de `@crm/ui`, se agrega en `plataforma/ui/package.json` con la versión exacta de `apps/web` (`1.63.0`); el `package.json` de la raíz no se toca. Eso cambia también `pnpm-lock.yaml`, que se sube en la misma PR (CI instala con `pnpm install --frozen-lockfile` y falla si el lock no coincide). Cómo correrlo va en el comentario de cabecera del script. Si ese camino no funciona sin tocar control, se dice en la PR y la medición queda anotada en Notas con el script en la PR.
- Si algún navegador desborda o parte un grupo, la corrección va en `plataforma/ui` (`reloj.css`, `RelojDePlazo.tsx`), con la skill `impeccable` y `/delta4c-dev:ui`, sin espacios duros (`plan/decisiones.md`, fila «Cifra del reloj compacto sin espacios duros») y sin cambiar asserts de `componentes.test.tsx` (líneas 248 y 266) ni de `reloj-compacto.test.tsx`; si no se puede sin tocarlos, la tarea se detiene y lo dice en la PR. Con la corrección se vuelve a medir en los tres navegadores.
- `pnpm verificar` y `pnpm --filter @crm/web e2e` pasan.

## Fuentes

- Revisión de la PR #245 (T1-215), sesión del 2026-12-09; Notas de T1-215 (`origin/tarea/T1-215`, `e5c7cfe`) y de T1-193.
- WCAG 2.2: 1.4.4 (cambio de tamaño del texto) y 1.4.10 (reflujo); CSS Flexible Box Layout, §4 (ítems anónimos de texto); estándar de UI de delta4c-dev.
- Verificado contra `origin/tarea/T1-215` (`e5c7cfe`): `plataforma/ui/src/componentes/RelojDePlazo.tsx` (líneas 62 a 71), `reloj.css` (líneas 159 a 168), `src/estilo/tokens.css` (`--cifra-separacion`) y `src/componentes/componentes.test.tsx` (líneas 248 y 266); contra `origin/desarrollo` (`a43ebf2`): `apps/web/playwright.config.ts`, `apps/web/package.json` (`@playwright/test` `1.63.0`), `plataforma/ui/package.json` (sin Playwright) y `docs/automatizacion.md` (línea 40).

## Notas

- Creada por T1-243 (2026-12-09). Ninguna tarea cubría Firefox ni WebKit: el reloj compacto en `/sistema-de-diseno` con e2e y axe es de T1-191 (`apps/web`, hecha), en Chromium.
- Humana: depende de T1-215 (humana, PR #245 sin integrar), y una automática no puede depender de una humana (ADR 0012, «Contexto», punto 1; T0-30, criterio 9). Si solo agrega la medición, por lo demás sería automática.
