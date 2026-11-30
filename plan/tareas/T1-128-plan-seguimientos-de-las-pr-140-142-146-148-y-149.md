---
id: T1-128
titulo: Plan: seguimientos de las revisiones de las PR 140, 142, 146, 148 y 149
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan los seguimientos que dejaron las revisiones de las PR #142 (T1-29) y #149 (T1-30) de sucesos, #140 (T1-65) de la web, #146 (T1-76) de bienes y #148 (T1-108) de ambiente.

## Criterio de aceptación

- Tareas nuevas:
  - T1-129 (`modulos/sucesos`): evidencias y medidas, seguimiento de T1-29 y T1-30.
  - T1-130 (`apps/worker`): registrar las tareas de medidas vencidas y relojes del suceso.
  - T1-131 (`modulos/sucesos`): la pantalla del aviso muestra el nombre del ramal, con la aserción del e2e.
  - T1-132 (`apps/web`): la API de prueba de sucesos replica la regla de los once datos.
  - T1-133 (`modulos/bienes`): ocupantes ajenos, «única oportunidad» y fotos del informe conjunto.
  - T1-134 (`modulos/ambiente`): un solo cálculo del vencimiento con el calendario inyectable.
- La decisión de partir el seguimiento de T1-65 en T1-131 y T1-132 queda en `plan/decisiones.md`.
- `pnpm tareas` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones de las PR #140, #142, #146, #148 y #149 (2026-11-30).

## Notas

- Creada por la sesión del orquestador el 2026-11-30.
- Revisión de la PR #153 (2026-11-30): se confirmó que el criterio de T1-133 sobre la huella de las fotos calculada por el servidor no se puede cumplir dentro de `modulos/bienes` (hace falta `@crm/archivos` y pasar el almacén desde `apps/api/src/registro.ts`). Como es una PR de plan, la corrección de T1-133 (y de sus criterios de tests, de «única oportunidad» y de la constancia en T1-76/`plan/decisiones.md`) queda para la sesión del orquestador; en esta revisión no se cambió ninguna tarea.
- Segunda revisión de la PR #153 (2026-11-30): dos refutadores confirmaron (severidad media) que T1-133 no se puede integrar como está: el criterio de la huella calculada por el servidor exige `@crm/archivos` y pasar el almacén desde `apps/api/src/registro.ts`, sin tarea previa de `apps/api` ni ampliación en `plan/decisiones.md`. También quedan sin corregir el criterio de «única oportunidad» de T1-133 (debe rechazar cualquier bien que figure en un informe cerrado aunque cambie su línea o su clase, con dos tests) y la frase «en otra tarea» del primer criterio de T1-129 (`@crm/archivos` es humano). Esta revisión no tocó ninguna tarea: lo corrige la sesión del orquestador antes de integrar.
