---
id: T1-193
titulo: UI: la leyenda del reloj compacto no desborda su columna de 105 px
etapa: 1
modulo: plataforma/ui
estado: lista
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
