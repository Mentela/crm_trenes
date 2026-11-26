---
id: T0-33
titulo: Web: selector de alcance línea › ramal
etapa: 0
modulo: apps/web
estado: lista
depende: [T0-32]
requisitos: [REQ-PLA-006]
requiere_humano: false
---

## Objetivo

El selector de alcance de la barra lateral (`docs/diseno/layout-panel.md`): elegir línea y ramal en un gesto, que todas las pantallas lean el alcance elegido y que se recuerde. Respeta el alcance del usuario que viene del login.

## Criterio de aceptación

- Botón en la barra con «Línea» y «Ramal» en dos renglones; abre un popover con buscador y lista (patrón combobox/listbox, flechas, Enter, Esc, foco devuelto) — e2e con teclado.
- Opciones: «Todas las líneas» y las tres líneas (Belgrano, San Martín, Urquiza). Ramales: desde la API cuando exista `GET /red/ramales`; mientras no exista, «Todos los ramales» deshabilitado con el motivo visible, sin ramales de ejemplo (test).
- REQ-PLA-006: si el usuario del login tiene alcance limitado (subcontratista, operador), el selector solo ofrece sus líneas y ramales; la CNRT ve todas (test con los usuarios de prueba de `@crm/identidad/pruebas`).
- El alcance elegido vive en un contexto de la app (un solo lugar) que leen las rutas y los breadcrumbs; se recuerda por usuario al recargar.
- Colapsada la barra, el selector se ve como la sigla de la línea (LB, LSM, LU, o «Todas»).
- Diseñado y pulido con `impeccable`; e2e a 375 y 1280 con axe.

## Fuentes

- `docs/diseno/layout-panel.md` §3 y §5.
- `plataforma/identidad` (alcance por empresa, línea y ramal).

## Notas

- Si para mostrar ramales hace falta el endpoint, anotalo como tarea de `modulos/red` o `apps/api`; no lo implementes desde `apps/web`.
