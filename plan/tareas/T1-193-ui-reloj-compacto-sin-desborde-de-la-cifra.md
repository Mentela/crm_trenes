---
id: T1-193
titulo: UI: la leyenda del reloj compacto no desborda su columna de 105 px
etapa: 1
modulo: plataforma/ui
estado: hecha
depende: [T1-176]
requisitos: []
requiere_humano: false
---

## Objetivo

Seguimiento bajo de la tanda whst5yb5d (#204, T1-176). En `plataforma/ui/src/componentes/reloj.css`, `.reloj__cifra` lleva `white-space: nowrap` y lo hereda la `<small>` de la leyenda. En el reloj compacto la columna de la cifra mide `calc(var(--cifra-ancho) * 0.7)` (105 px en escritorio). T1-176 midió «restan · por vencer» en 98,9 px con Geist: entra justo, pero con la fuente de respaldo, con el texto agrandado al 200 % o con otra leyenda más larga, desborda la columna o se superpone a la cinta.

## Criterio de aceptación

- La leyenda del reloj compacto parte en renglones en vez de desbordar (`white-space: normal` en la `<small>`, o una columna con `minmax`), sin cambiar el reloj normal ni el orden de lectura.
- Test del componente (`// @vitest-environment jsdom`) o de estilos que fije la regla, y verificación en el navegador a 375 y 1280 px con el texto al 200 % (WCAG 2.2, 1.4.4 y 1.4.10), en los dos temas. axe sin violaciones. Ningún test existente se afloja.

## Fuentes

- Revisión de la tanda whst5yb5d (#204, T1-176), seguimientos del 2026-12-01; notas de T1-176 (medición en `/sistema-de-diseno`).
- WCAG 2.2: 1.4.4 Cambio de tamaño del texto y 1.4.10 Reflujo; estándar de UI de delta4c-dev.
- Código en `origin/desarrollo` (`f0c899d`): `plataforma/ui/src/componentes/reloj.css` (`.reloj__cifra`, `.reloj--compacto`). La leyenda «por vencer», en `origin/tarea/T1-176`.

## Notas

- Creada por T1-186 (2026-12-01). Automática: depende de T1-176 (automática, PR #204 abierta).
- El reloj compacto por vencer en `/sistema-de-diseno`, para que el e2e lo mida, es de `apps/web` (T1-191).
- Plan (T1-193, cambio chico de estilo en `plataforma/ui`): 1) test de estilos en jsdom que falle; 2) regla mínima en `reloj.css`; 3) medición en Chromium a 375 y 1280 px, dos temas, texto al 200 %, antes y después; 4) `pnpm verificar` y e2e.
- Hecho: `.reloj--compacto .reloj__cifra small { white-space: normal; overflow-wrap: anywhere; }` en `plataforma/ui/src/componentes/reloj.css`. La leyenda del reloj compacto parte en renglones dentro de su columna de `calc(var(--cifra-ancho) * 0.7)`; la cifra (`<time>`) sigue en un renglón, el reloj normal no cambia (su leyenda hereda `nowrap`) y el orden de lectura es el mismo. Se eligió esto y no una columna `minmax(…, max-content)` porque una columna que crece con el contenido desalinea las cintas entre renglones de una lista.
- Test: `plataforma/ui/src/componentes/reloj-compacto.test.tsx` (jsdom con `reloj.css` cargado en un `<style>`, `getComputedStyle`): leyenda compacta `normal`/`anywhere`, cifra compacta `nowrap`, reloj normal sin cambio, orden de lectura y axe. Rojo antes de la regla («expected 'nowrap' to be 'normal'»), verde después. No hay requisitos asociados (`requisitos: []`).
- Medición en el navegador (Chromium de Playwright, página con `tokens.css`, `base.css` y `reloj.css` y tres relojes compactos: por vencer, cumplido con atraso y vencido; sin Geist cargada, o sea con la fuente de respaldo, el peor caso): 375 y 1280 px × claro y oscuro × texto normal, texto al 200 % (tokens `--texto-*` duplicados) y zoom del navegador al 200 %. Antes: a 1280 px «cumplido con atraso» (110 px) ya desbordaba la columna de 105 px con el texto normal, y con el texto al 200 % desbordaban las tres leyendas. Después: ninguna leyenda desborda ni pisa la cinta en ningún caso; axe (wcag2a, wcag2aa, wcag22aa) sin violaciones en todos. A 375 px el reloj usa la columna `auto` del teléfono y no cambia.
- Pendiente (fuera del criterio, para otra tarea): con solo el texto al 200 % a 1280 px la cifra misma («2 h 15 min», ~160 px en mono) es más ancha que la columna de 105 px y, como sigue en `nowrap`, se sale a la derecha y da scroll horizontal. Con el zoom del navegador al 200 % (como se prueba 1.4.4 con tamaños en px) no pasa: 1280 px pasan a 640 px de CSS. Arreglarlo pide decidir cómo parte la cifra («2 h» / «15 min», con espacios duros en `formatearDuracion`) o si la columna compacta crece.
- Revisión: no había herramienta de subagentes en esta sesión; se hizo la revisión con los criterios de `revisor-codigo` y `revisor-ui` en el mismo contexto (tokens, estados, responsive, axe, alcance). Sin problemas críticos ni altos.
- El e2e del reloj compacto en `/sistema-de-diseno` es de `apps/web` (T1-191): no se tocó acá.
- Verificación: `pnpm verificar` en verde (397 archivos, 3878 tests; trazabilidad ok). `pnpm --filter @crm/web e2e`: 142 pasaron y 6 fallaron por tiempo con la máquina cargada (load average ~50, otros agentes); los 6 pasaron al repetirlos (3 con `--last-failed`, los otros 3 con `--workers=1`). Ninguno toca el reloj compacto.
