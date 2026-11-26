---
id: T0-32
titulo: Web: marco tipo panel con barra lateral colapsable y cabecera con breadcrumbs
etapa: 0
modulo: apps/web
estado: hecha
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

### Plan (modo autónomo, 2026-11-26)

1. Lógica pura con tests primero: `logica/migas.ts` (migas desde lo que cada ruta declara en `staticData`, recorte por el medio sin tocar el último tramo, ancho por ruta, «atrás» del teléfono), `shell/lateral.ts` (barra colapsada recordada, ⌘B / Ctrl+B, «?» sin pisar campos, ⌘ o Ctrl según la plataforma) e `iniciales()` del avatar.
2. e2e del journey (`e2e/marco.spec.ts`) a 375 y 1280 px antes de la pantalla.
3. Marco: `Shell.tsx` (barra en `<aside>`, columna con cabecera, contenido y pie; panel `<dialog>` en el teléfono), `Lateral.tsx`, `Cabecera.tsx`, `Ayuda.tsx`, `shell.css`; tokens nuevos en `tokens.css`; `staticData` en `rutas.tsx`.
4. Pasada de `impeccable` (polish) con capturas a 375, 768, 980 y 1280 px, claro y oscuro, abierta y colapsada.
5. DESIGN.md, PRODUCT.md, `docs/arquitectura.md`; verificación, revisión y PR.

### Qué se hizo

- **Barra lateral** a todo el alto con la identidad de previ arriba (isologo blanco sin recolorear sobre una baldosa azul noche, «CRM ferroviario» en Previ Sans), el lugar del alcance («Todas las líneas / Todos los ramales», sin forma de control hasta T0-33), la navegación por área y un pie con «Ayuda», tema, colapsar y la cuenta (avatar con iniciales, nombre, rol y «Salir»; el menú de cuenta es T0-35). Se colapsa a una columna de íconos de 56 px con su botón (`aria-expanded`, `aria-controls`) o con ⌘B / Ctrl+B; los nombres aparecen como rótulo al pasar o enfocar y el estado queda en `localStorage` (`crm.lateral`). Ítem activo con `aria-current="page"`, fondo sutil, peso 500 y filete de 2 px del azul de acción.
- **Cabecera fina** con migas navegables «Alcance › Módulo › Pantalla», el disparador «Buscar… ⌘K» deshabilitado (lo habilita T0-34) y la hora oficial chica. Cada ruta declara en `staticData` su tramo (`miga`) y su ancho (`ancho`); el panorama usa el completo y el resto el de lectura.
- **Teléfono:** cabecera con «Menú», el título (último tramo) con «atrás» al tramo anterior y la búsqueda como ícono; la barra completa abre como panel.
- **Encabezado de página:** acepta `pestanas` (navegación nombrada, pegada bajo la cabecera); ninguna pantalla las usa todavía. En el teléfono las acciones bajan a su renglón.
- **Hoja de atajos** (`<dialog>`) con «?» o «Ayuda»: lista solo los atajos que ya andan.
- El tema pasó a un estado compartido (`useTema`): había dos conmutadores (barra y panel) que se desincronizaban.
- La banda queda solo en las pantallas sin sesión (acceso y retorno), que no tienen barra; sus estilos pasaron a `shell/banda.css`.
- Corregido de paso: un módulo inexistente se resolvía en el `notFoundComponent` de `_app` y reemplazaba el marco entero; ahora lo resuelve la ruta del módulo, dentro de la shell.

### Decisiones y desvíos del brief

- **Corte del teléfono en 960 px**, no en los 768 del brief: coincide con el de las áreas táctiles (T0-19) y con los e2e existentes; entre 768 y 959 px la barra abierta le dejaba poco al contenido.
- **Ítem de navegación de 30 px** en escritorio (antes 34; 44 en táctil): con 19 destinos, 5 áreas, identidad, alcance y pie no hay otra forma de que la barra entre sin scroll a 1280 × 900. Se agregó `--alto-nav` en `tokens.css` y `e2e/tactil.spec.ts` mide 30 en lugar de 34 (cambio de diseño, no un assert más débil).
- **Sin dependencias nuevas:** `<dialog>`, ARIA y CSS propios. Los rótulos usan `position: fixed` en su posición estática para que el desplazamiento de la barra no los recorte (sin JS de posicionamiento).
- **Specs existentes ajustados al diseño nuevo** (sin aflojar): el botón y el panel del teléfono se llaman «Menú» porque ya no son solo módulos; la cuenta, el tema y «Salir» se buscan en la barra o en el panel; los controles táctiles de la cabecera del teléfono son «Menú», «atrás» y «Buscar».
- En el panel del teléfono los botones de solo ícono miden 48 px de ancho: mientras el panel entra deslizándose, un redondeo los dejaba en 43,99 px y el e2e táctil fallaba de a ratos.

### Verificación

- `pnpm verificar` en verde (lint, tipos, límites, trazabilidad y 63 archivos de test con cobertura).
- `pnpm --filter @crm/web e2e`: 50 pasan a 375 y 1280 px, con axe sin violaciones y sin scroll horizontal (dos corridas seguidas).
- Revisión en el mismo hilo (este entorno no tiene subagentes): hallazgos corregidos en el último commit de código.

### Para otras tareas

- T0-38 / T0-39: el `DescriptorDePagina` del ADR 0010 puede llevar `miga` y `ancho` tal cual los lee `logica/migas.ts`, para que las pantallas de los módulos declaren su tramo sin tocar el shell.
- T0-34: habilitar el botón `.buscar` de `Cabecera.tsx` y sumar ⌘K a la hoja de atajos (`Ayuda.tsx`).
- T0-33: reemplazar `Alcance` de `Lateral.tsx` por el selector y pasar el alcance elegido a `migasDeRuta(coincidencias, alcance)`.
- `<meta name="theme-color">` de `index.html` sigue en azul noche (pensado para la banda); con la cabecera blanca conviene revisarlo junto con el tema oscuro.
