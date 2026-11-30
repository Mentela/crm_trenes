---
id: T1-119
titulo: Plan: seguimientos de las revisiones de las PR 137, 138 y 139
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan los seguimientos que mandó la sesión de revisión sobre las PR #137 (T1-93), #138 (T1-95) y #139 (T1-115).

## Criterio de aceptación

- T1-91 depende de T1-117.
- T1-118 queda reformulada: depende de T1-120, la tolerancia es igualdad exacta de km y los casos de test están enumerados.
- Tareas nuevas: T1-120 (red ferroviaria), T1-121 (STC) y T1-122 (ambiente).
- `pnpm tareas` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisión de la sesión de revisión de las PR #137, #138 y #139 (2026-11-30).

## Notas

- Creada por la sesión del orquestador el 2026-11-30.
- Revisión de la PR #141 (corregido): la nota de T1-118 afirmaba que T1-41 ya comparaba el km, y no era cierto (ni su criterio ni la implementación de la PR #133). Se suma a T1-41 el criterio «mismo km o rechazo `cruce-en-otro-km`, sin baja, con test» y se corrige la nota y el criterio de T1-118, que además suma el caso «PaN de otro ramal con el mismo km» y fija la fecha del cierre para la consulta. T1-121 pasa a cubrir REQ-STC-002 y T1-84 depende de ella, para que T1-85 (que cierra el requisito) la tenga como ancestro.
- Segunda revisión de la PR #141 (corregido): el criterio de km de T1-41 dependía de que alguien leyera la nota, porque la PR #133 (sin km, CI en verde) se integraba sin conflictos encima de esta y dejaba T1-41 `hecha`. Mecanismo elegido: T1-41 pasa a `estado: en-curso` (la #133 la pasa de `lista` a `hecha`), así la #133 choca en el frontmatter y hay que rehacerla con el criterio de km; además, comentario en la PR #133. No se abrió una tarea nueva de red-ferroviaria (eso lo decide el orquestador). Sin test: es un cambio del plan, sin código; se comprobó con `git merge-tree` contra `origin/tarea/T1-41` que ahora hay conflicto.
