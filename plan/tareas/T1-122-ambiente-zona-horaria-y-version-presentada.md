---
id: T1-122
titulo: Ambiente: zona horaria dentro de rango y la base exige la versión presentada para el acto de la AC
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-95]
requisitos: []
requiere_humano: false
---

## Objetivo

Seguimientos de la revisión de la PR #138 (T1-95).

## Criterio de aceptación

- La zona horaria de una fecha de presentación se acepta solo entre -12:00 y +14:00, mirando el signo. Hoy `presentaciones.ts` acepta -13:00 y -14:00. Tests con -12:00, +14:00, -13:00 y +15:00.
- Los triggers de la migración 0013, o una migración nueva, exigen que la versión esté `presentada` para registrar un acto de la AC y para fijar `presentada_en`. Test con SQL directo que intenta saltearlo.

## Fuentes

- Revisión de la PR #138 (sesión de revisión, 2026-11-30).

## Notas

- Creada por T1-119 (2026-11-30).
