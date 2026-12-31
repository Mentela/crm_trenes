---
id: T1-677
titulo: API: ambiente recibe el tamaño máximo de un archivo
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-665]
requisitos: []
requiere_humano: true
---

## Objetivo

Si una de las fotos de un envío supera el máximo del almacén, ambiente la rechaza recién al subirla, cuando las anteriores ya quedaron guardadas y no se pueden borrar. [T1-665](T1-665-ambiente-prioridad-alta-la-clave-de-un-archivo-se-anota-antes-de-subirlo.md) deja al módulo listo para controlarlo antes, pero la API no le dice cuál es el máximo.

## Criterio de aceptación

- La API le pasa a ambiente `tamanoMaximoDeArchivo`, como ya hace con bienes y sucesos (test).
- Un punto con una foto chica y otra que supera el máximo da 413, sin ningún archivo en el almacén (test por la aplicación completa).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9
- `apps/api/src/registro.ts`

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- La encontraron las lecturas independientes de la PR #668, 2026-12-31.
