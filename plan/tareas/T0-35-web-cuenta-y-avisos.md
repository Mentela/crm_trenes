---
id: T0-35
titulo: Web: menú de cuenta, tema claro/oscuro/sistema, toasts y progreso de navegación
etapa: 0
modulo: apps/web
estado: lista
depende: [T0-34]
requisitos: []
requiere_humano: false
---

## Objetivo

El pie de la barra lateral y el feedback del brief (`docs/diseno/layout-panel.md`): menú de cuenta con el usuario del login, tema de tres estados, avisos tipo toast y una barra fina de progreso al navegar.

## Criterio de aceptación

- Menú de cuenta al pie de la barra: avatar con iniciales, nombre, rol y empresa del usuario del login (T0-13); tema Claro / Oscuro / Sistema (Sistema sigue `prefers-color-scheme` y reacciona al cambio); Atajos; Cerrar sesión (e2e).
- El tema elegido se recuerda; el botón de tema de la banda vieja desaparece.
- Toasts abajo a la derecha: `aria-live="polite"`, se apilan, se cierran con botón o Esc; los de error no se van solos; API única para que cualquier pantalla los dispare (test).
- Barra fina de progreso arriba al navegar entre rutas que tardan; respeta `prefers-reduced-motion` (e2e).
- Esqueletos de carga como componente base, usados en Panorama (nada de spinner de página entera).
- axe sin violaciones a 375 y 1280; diseñado y pulido con `impeccable`.

## Fuentes

- `docs/diseno/layout-panel.md` §3 y §6.

## Notas

- (sin notas)
