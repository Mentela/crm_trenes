---
id: T1-101
titulo: Red ferroviaria: tira en lote, accesibilidad y estados de error de las pantallas de red
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-17]
requisitos: []
requiere_humano: false
---

## Objetivo

Dejar las pantallas de red (T1-16 y T1-17) listas para usar con ramales reales y con WCAG 2.2 AA, como pide el estándar de UI del repo.

## Criterio de aceptación

- La tira del ramal pide la situación de todos sus tramos en un solo pedido (ruta o parámetro que usa `situacionesALaFecha` en lote), no una ficha por tramo; si falla, la tira lo dice sin caerse entera.
- Cada situación de la tira se distingue por algo más que el color (patrón o borde propio). «Sin operación» y «sin circulación» no comparten estilo, y la leyenda usa las mismas muestras (WCAG 1.4.1).
- Al cerrar la ficha, el foco vuelve al elemento que la abrió (WCAG 2.4.3). La ficha se cierra o se recarga cuando cambian la fecha o el ramal.
- Los botones de tramo y de km tienen el área táctil del design system (`--area-tactil`) en pantallas táctiles. Los tramos cortos no se superponen ni se salen de la tira, y no hay scroll horizontal a 375 px (e2e).
- El «Reintentar» del mapa vuelve a cargar el dibujo de verdad. En el informe de carga, si falla «Ver más importaciones» no se pierden las filas ya cargadas. La huella completa se puede leer y copiar con teclado.
- El radio de cercanía de la tira cubre el ramal entero, o la pantalla avisa que el listado está incompleto.

## Fuentes

- `docs/arquitectura.md` (UI) y la skill delta4c-dev:ui
- Revisión de las PR #109 y #111

## Notas

- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
