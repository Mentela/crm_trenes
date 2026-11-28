---
id: T1-97
titulo: Plan: seguimientos de la revisión de la etapa 1 (ADR 0014, ramales en el alcance, montaje de red y ajustes al pliego)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Registrar en el plan las decisiones que el dueño tomó el 2026-11-28 en la sesión del orquestador («hacé lo que recomiendes, lo más inclinado posible a cumplir los pliegos») y las tareas de seguimiento que salieron de las revisiones de las PR de la etapa 1.

## Criterio de aceptación

- ADR 0014 pasa a Aceptada con la opción A, y T1-63 vuelve a `lista` dependiendo de T1-98 y T1-99.
- T1-86 amplía su alcance a `plataforma/ui/src/sesion/usuario.ts` (test espejo REQ-PLA-006).
- Tareas nuevas: T1-98 (catálogo de ramales en `@crm/ui`), T1-99 (montar red ferroviaria en la API), T1-100 (ajustes al pliego en red ferroviaria), T1-101 (pantallas de red accesibles), T1-102 (capa de bienes accesible) y T1-103 (empresa concesionaria en el verificador).
- `pnpm tareas` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones automáticas de las PR #96, #101, #104, #105, #107, #108, #109 y #111.
- [ADR 0014](../../docs/adr/0014-catalogo-de-ramales-en-el-alcance.md)

## Notas

- Queda para una persona, porque es archivo de control: pasar al worker las variables `CONCESION_*` en `infra/` (lo anotó T1-62).
- REQ-RED-018: se toma la lectura literal del requisito («la última anterior a ese día») en lugar de la inclusiva que implementó T1-12. La corrige T1-100.
- Ampliada (2026-11-28): registra el ADR 0012 como aceptado, la decisión de dominio de T1-95 y el registro de decisiones `plan/decisiones.md`, con la regla de fundamentos que fijó Lorenzo.
