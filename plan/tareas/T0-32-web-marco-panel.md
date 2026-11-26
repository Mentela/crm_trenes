---
id: T0-32
titulo: Web: marco tipo panel con barra lateral colapsable y cabecera con breadcrumbs
etapa: 0
modulo: apps/web
estado: lista
depende: [T0-13, T0-19]
requisitos: []
requiere_humano: false
---

## Objetivo

Reemplazar la banda superior por el marco tipo panel de `docs/diseno/layout-panel.md`: barra lateral a todo el alto con la identidad de previ arriba, navegación por área y pie con ayuda y cuenta; colapsable a columna de íconos; cabecera fina con breadcrumbs, disparador de búsqueda y hora oficial; encabezado de página con acciones y pestañas; dos anchos de contenido por ruta.

## Criterio de aceptación

- La banda azul a todo el ancho desaparece; la identidad (isologo blanco de previ sobre azul noche, sin recolorear, y «CRM ferroviario») queda arriba de la barra lateral.
- La barra se colapsa a una columna de íconos con su botón y con ⌘B / Ctrl+B; los nombres aparecen como tooltip; el estado se recuerda al recargar (e2e).
- Ítem activo con `aria-current="page"`, fondo sutil, texto más pesado y filete de 2 px del color de acción (e2e verifica el atributo).
- Breadcrumbs navegables «Alcance › Módulo › Pantalla»; cada ruta declara su tramo y su ancho (lectura o completo); el último tramo nunca se recorta (test).
- En el teléfono (375 px): cabecera con menú, título y búsqueda como ícono; la barra abre como panel; nada de scroll horizontal (e2e a 375 y 1280, axe sin violaciones).
- La barra entra sin scroll a 1280 × 900; si no entra, scroll interno sin mover la cabecera.
- `apps/web/DESIGN.md` documenta el marco nuevo y `apps/web/PRODUCT.md` cambia el compromiso de marca de «banda de cabecera» a «identidad en la barra lateral».
- Diseñado y pulido con la skill `impeccable` (pasada de `polish` al final) y el estándar `/delta4c-dev:ui`.

## Fuentes

- `docs/diseno/layout-panel.md` (brief confirmado).
- Shell actual: `apps/web/src/shell/`.

## Notas

- El selector de alcance (T0-33), el menú de comandos (T0-34) y el menú de cuenta con toasts (T0-35) se construyen después sobre este marco: dejá los lugares preparados (botón de alcance, disparador de búsqueda, pie de la barra) sin implementarlos.
