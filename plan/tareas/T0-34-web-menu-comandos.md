---
id: T0-34
titulo: Web: menú de comandos ⌘K y hoja de atajos
etapa: 0
modulo: apps/web
estado: lista
depende: [T0-33]
requisitos: []
requiere_humano: false
---

## Objetivo

El menú de comandos global del brief (`docs/diseno/layout-panel.md`): se abre con ⌘K / Ctrl+K o con el disparador de la cabecera, busca destinos y acciones ignorando tildes y mayúsculas, y una hoja de atajos con «?». Los módulos podrán registrar sus propias acciones.

## Criterio de aceptación

- ⌘K / Ctrl+K abre el menú desde cualquier pantalla (también con el foco en la página, no en un campo de texto que use el atajo); Esc lo cierra y devuelve el foco (e2e).
- Grupos: *Ir a* (Panorama, módulos y pantallas), *Alcance* (cambiar línea), *Acciones* (tema; registro abierto para que cada módulo agregue las suyas) y *Recientes* (últimos destinos, recordados).
- Búsqueda: «trafico» encuentra «Tráfico», «SUC» encuentra «Sucesos y emergencias»; flechas, Enter y ratón; con 0 resultados, mensaje «Sin resultados para "…"» (tests de la lógica de búsqueda, pura y sin DOM).
- Un usuario de solo lectura (CNRT) no ve acciones de escritura (test).
- «?» abre la hoja de atajos (⌘K, ⌘B, ?) y no se dispara mientras se escribe en un campo.
- En el teléfono el menú ocupa toda la pantalla; patrón dialog + combobox/listbox con `aria-activedescendant`; axe sin violaciones a 375 y 1280.
- Diseñado y pulido con `impeccable`.

## Fuentes

- `docs/diseno/layout-panel.md` §3 (Comportamiento).

## Notas

- Preferí `<dialog>` y ARIA propios a una librería; si usás una, justificalo acá.
