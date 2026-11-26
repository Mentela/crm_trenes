---
id: T0-33
titulo: Web: selector de alcance línea › ramal
etapa: 0
modulo: apps/web
estado: hecha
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
- Plan (variante autónoma de `/delta4c-dev:feature`; la spec es esta tarea): 1) lógica pura del alcance con tests (opciones según los claims `lineas` y `ramales`, búsqueda sin tildes, opción vigente, texto de las migas); 2) `alcanceDesdeToken` y `Sesion.alcancePermitido()`; 3) contexto único `ProveedorAlcance` / `useAlcance` con lo elegido guardado por usuario; 4) `SelectorDeAlcance` (combobox + listbox) con test de componente; 5) shell, migas y página de módulo leyendo el contexto; 6) estilos con `impeccable` y e2e a 375 y 1280 con axe.
- Hecho (2026-11-26): `apps/web/src/alcance/` (`alcance.ts` lógica pura, `contexto.tsx` el único lugar del alcance, `guardado.ts` último alcance por usuario en el navegador), `apps/web/src/shell/SelectorDeAlcance.tsx` (botón con placa de la línea, línea y ramal en dos renglones; popover con buscador y lista, flechas, Inicio, Fin, Enter, Esc, foco devuelto; colapsada, la placa LB/LSM/LU/«Todas» y el popover a la derecha), `Sesion.alcancePermitido()` y `useAlcancePermitido()` en la sesión, las migas y la página de módulo leen `useAlcance()`. Estilos en `shell.css`, dos tokens nuevos (`--ancho-selector`, `--alto-lista-alcance`), `DESIGN.md` y una línea en `docs/arquitectura.md`.
- REQ-PLA-006: el selector solo ofrece lo que traen los claims del login, con el mismo criterio de mínimo privilegio que `usuarioDesdeClaims` (sin claim o con claim roto, ninguna línea). Tests con los usuarios de `@crm/identidad/pruebas` (vía `claimsDe`): concesionario y CNRT ven «Todas las líneas» y las tres; el operador, «Todas tus líneas», Belgrano y Urquiza; el subcontratista, solo «Belgrano · Ramal C3». El requisito ya estaba en `hecho`.
- Decisiones: los ids de línea son `belgrano`, `san-martin` y `urquiza` (los del realm para Belgrano y Urquiza; `san-martin` sigue la forma de los demás ids, ningún usuario de ejemplo lo usa todavía). Con un solo ramal asignado se ofrece solo ese ramal; con varios, «Todos tus ramales» y cada uno, en cada línea del usuario (el token no dice de qué línea es cada ramal, y `dentroDeAlcance` combina las dos dimensiones igual). El motivo de «Todos los ramales» va fuera del listbox (un listbox solo lleva opciones) y ligado con `aria-describedby`. Sin dependencias nuevas: popover propio con posición absoluta, sin la API `popover` (el panel del teléfono es un `<dialog>` con transformación).
- Pendiente fuera de `apps/web` (ya anotado en T0-30, punto 17): `GET /red/ramales` (ramales por línea, filtrados por el alcance del usuario) en la primera tarea de rutas de `modulos/red-ferroviaria`, y una tarea de `apps/web` que habilite los ramales en el selector. Para T0-38: `apps/web/src/alcance/contexto.tsx` y `alcance.ts` son el contexto de lectura que pide copiar; `alcanceDesdeToken` queda en `apps/web` con `usuarioDesdeToken`.
- Revisión: los subagentes revisores de `/delta4c-dev:revision` no estaban disponibles en esta corrida (no hay herramienta de subagentes); la revisión del diff se hizo en la misma sesión contra esta spec. Se corrigió un hallazgo: la opción activa se buscaba con un selector CSS armado con el ramal del token (podía romper con caracteres raros); ahora va por id.
