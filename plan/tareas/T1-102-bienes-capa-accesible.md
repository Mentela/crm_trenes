---
id: T1-102
titulo: Bienes: capa geográfica accesible y bienes fuera de la concesión por km
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-45]
requisitos: []
requiere_humano: false
---

## Objetivo

Corregir la capa geográfica de bienes (T1-45) para que se lea sin depender del color y no dibuje rangos que no existen.

## Criterio de aceptación

- Cada estado de tramo de la capa se distingue por algo más que el color (WCAG 1.4.1), y la leyenda usa las mismas muestras.
- Los bienes fuera de la concesión se muestran por km, no unidos en un rango que tape tramos concesionados (test con bienes fuera de la concesión a los dos lados de un tramo).
- La ubicación de los bienes de una página se resuelve sin una consulta a red por km repetido del mismo tramo.

## Fuentes

- Revisión de la PR #96
- `docs/arquitectura.md` (UI)

## Notas

- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.
