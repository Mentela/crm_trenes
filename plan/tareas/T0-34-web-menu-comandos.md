---
id: T0-34
titulo: Web: menú de comandos ⌘K y hoja de atajos
etapa: 0
modulo: apps/web
estado: hecha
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
- **Hecho (agente autónomo, 2026-11-26).** Plan seguido: lógica pura con TDD → registro → diálogo → cableado en el marco → estilos con `impeccable` → e2e a 375 y 1280.
  - Lógica pura en `apps/web/src/comandos/`: `comandos.ts` (tipo `Comando`, búsqueda sin tildes ni mayúsculas, orden por coincidencia, grupos, filtro de escritura, recorrido con flechas, recientes), `marco.ts` (Ir a: Panorama, los 19 módulos y Sistema de diseño; Alcance: lo que permite el login; Acciones: tema, atajos y «Nuevo registro en <módulo>» de escritura cuando hay un módulo en pantalla), `registro.ts` (registro abierto: `registrarComandos(modulo, fuente)`) y `recientes.ts` (últimos 5 destinos por usuario en el navegador, como el alcance). `normalizar`/`coincide` pasaron a `logica/texto.ts` y `alcance.ts` los reexporta.
  - Pantalla: `shell/MenuDeComandos.tsx` con `<dialog>` modal y ARIA propios (combobox + listbox con grupos y `aria-activedescendant`), sin librería nueva. Ctrl+K / ⌘K abre y cierra desde cualquier lado (también desde un campo, salvo que el campo lo haya atendido con `preventDefault`); el disparador «Buscar…» de la cabecera queda habilitado; Esc, clic en el velo o «Cerrar» cierran y el foco vuelve a donde estaba. La hoja de atajos suma ⌘K (⌘K, ⌘B, ?).
  - Decisiones chicas: el mensaje vacío usa las comillas latinas del selector de alcance («Sin resultados para «roca».») en lugar de las rectas del criterio, por coherencia con el resto de la web; Recientes son los destinos de Ir a visitados por cualquier camino (barra, migas o menú), sin el de la pantalla; con consulta, el grupo con la mejor coincidencia va primero («tema» pone Acciones antes que «Sistema de diseño»); en el detalle y las palabras clave cuenta el comienzo de palabra («tra» no trae todo «Administración»). La pantalla completa en el teléfono usa el mismo corte que el resto del marco (< 960 px) y no el de 768 del brief, para que el menú no cambie de forma antes que la cabecera.
  - Para otro módulo/tarea: cuando el primer módulo exporte acciones, el tipo del descriptor de comando conviene que viva en `@crm/ui` (ADR 0010) y que `apps/web/src/modulos.ts` las registre con `registrarComandos`. No hay endpoint nuevo.
  - Verificación: `pnpm verificar` en verde (76 archivos, 696 tests; trazabilidad ok) y `pnpm --filter @crm/web e2e` 78/78 (nuevo `e2e/comandos.spec.ts`, con axe a 375 y 1280). La revisión de `/delta4c-dev:revision` se hizo en el mismo contexto: esta corrida no tenía herramienta para lanzar revisores independientes.
