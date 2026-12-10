---
id: T1-254
titulo: Web: el e2e de la tira exige 24 × 24 px en el escritorio y 44 en el teléfono leyendo los tokens CSS
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-170]
requisitos: []
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión de la PR #255 (T1-170), sesión del 2026-12-09. `tramosTocables` (`apps/web/e2e/red.spec.ts`, integrado en `origin/desarrollo` con `0348382`, líneas 398 a 417) exige el tamaño de los tramos solo en el teléfono y con el número fijo `AREA_TACTIL_PX = 44`. En el proyecto de escritorio (1280 px) no mide nada: un tramo corto podría quedar por debajo del mínimo de WCAG 2.2 (2.5.8, 24 × 24 px) sin que el e2e lo vea, y si el token cambia el número fijo queda desfasado.

## Criterio de aceptación

- En el proyecto `escritorio-1280` cada botón de tramo de la tira mide al menos el mínimo leído del token `--red-tramo-minimo` (`modulos/red-ferroviaria/src/web/red.css`, hoy `var(--esp-6)` = 24 px) con `getComputedStyle(…).getPropertyValue("--red-tramo-minimo")` en la página, en ancho y en alto. El test comprueba además que ese mínimo no baja de 24 px (WCAG 2.2, 2.5.8), para que un token achicado no pase.
- En el teléfono (`movil-375`) el mínimo de 44 × 44 px se lee del token `--area-tactil` (`plataforma/ui/src/estilo/tokens.css`) del mismo modo, en lugar de la constante fija, y no baja de 44 px.
- Ningún assert existente de `red.spec.ts` se afloja: siguen la no superposición de los botones, el foco al cerrar la ficha, los reintentos y axe en los dos anchos.
- `pnpm --filter @crm/web e2e` y `pnpm verificar` pasan.

## Fuentes

- Revisión de la PR #255 (T1-170), 2026-12-09.
- WCAG 2.2: 2.5.8 (tamaño del objetivo, mínimo 24 × 24 px); estándar de UI de Delta 4C (área táctil de 44 px).
- Verificado contra `origin/desarrollo` (`0348382`, con T1-170 integrada): `apps/web/e2e/red.spec.ts` (`AREA_TACTIL_PX`, línea 372; `tramosTocables`, líneas 398 a 417), `modulos/red-ferroviaria/src/web/red.css` (`--red-tramo-minimo`, líneas 56 y 461), `plataforma/ui/src/estilo/tokens.css` (`--esp-6`, línea 146; `--area-tactil`, línea 167) y `apps/web/playwright.config.ts` (proyectos `movil-375` y `escritorio-1280`).

## Notas

- Creada por T1-251 (2026-12-09).
- Solo toca el e2e de `apps/web`; no cambia los tokens ni `red.css`. Si el e2e muestra que un tramo del escritorio no llega a 24 px, el arreglo va en `modulos/red-ferroviaria` en otra tarea.
- Automática: no cambia reglas del dominio ni textos con efecto legal.
- Hecha (2026-12-10). Plan y resultado: (1) `tokenEnPx` en `apps/web/e2e/red.spec.ts` lee con `getComputedStyle(document.documentElement).getPropertyValue(…)` el valor calculado del token y exige que esté en px; (2) `tramosTocables` mide los botones en los dos anchos, en ancho y en alto: en el teléfono contra `--area-tactil` (piso 44 px) y en el escritorio contra `--red-tramo-minimo` (piso 24 px, WCAG 2.2 2.5.8); (3) se quita la constante fija `AREA_TACTIL_PX`. No se aflojó ningún assert: siguen la no superposición, el foco, los reintentos y axe.
- Prueba de mutación (local, revertida): con `--red-tramo-minimo: var(--esp-4)` (16 px) el journey de la tira falla en `escritorio-1280` con «Expected: >= 24, Received: 16».
- Sin requisitos asociados (`requisitos: []`): no cambia ningún `Estado:` en `plan/requisitos/`. No toca tokens ni `red.css`.
