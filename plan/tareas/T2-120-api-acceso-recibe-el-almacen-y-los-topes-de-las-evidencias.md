---
id: T2-120
titulo: API: acceso recibe el almacén y los topes de las evidencias
etapa: 2
modulo: apps/api
estado: lista
depende: [T2-119]
requisitos: [REQ-ACC-020]
requiere_humano: true
---

## Objetivo

[T2-119](T2-119-acceso-condiciones-y-aptitud-de-los-operadores-y-su-material-rodante.md) deja las rutas para que un operador presente sus papeles, pero la API todavía no le pasa el almacén al módulo: hoy contestan 503 y no guardan nada.

## Criterio de aceptación

- El módulo de acceso recibe el almacén y el tamaño máximo de un archivo, los mismos que usan los demás módulos. Presentar una evidencia de un operador y una de una unidad de material rodante funciona de punta a punta, con el almacén real (tests).
- Las dos rutas entran en el tope de cuerpos grandes, y la lista `ALCANZADAS` de `apps/api/src/topeDeCuerposGrandes.test.ts` las suma. Un archivo más grande que el máximo contesta 413 (tests).
- El tope de cargas del módulo contesta 429 con su espera (test).
- Con el almacén caído, 503 y nada guardado; el reintento no deja otra copia (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-ACC-020; técnico 5.6.3; Ley 25.326, art. 9

## Notas

- **Sensible, prioridad alta, antes de cargar papeles reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Creada al partir T2-17, 2026-12-31. Es la que abre la carga: antes tiene que estar resuelto quién baja los archivos con datos de personas (T2-119).
