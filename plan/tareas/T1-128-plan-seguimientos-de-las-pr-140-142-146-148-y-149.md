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
  - T1-133 (`modulos/bienes`, humana): ocupantes ajenos, «única oportunidad» con línea y clase fijadas al cierre, `agregarFotos` de otra empresa y el test de REQ-BIE-003 que no prueba su título.
  - T1-134 (`modulos/ambiente`): un solo cálculo del vencimiento con el calendario inyectable.
  - T1-135 (`modulos/bienes`, humana): las fotos de las observaciones se suben al almacén con la huella calculada por el servidor (sale de T1-133).
  - T1-136 (`apps/api`, humana): pasar el almacén a los plugins de bienes y de sucesos.
  - T1-137 (`modulos/sucesos`): seguimiento de la PR #155 (T1-31): ramal del bien afectado, reclasificación con arrollamiento e historial reservado.
  - T1-138 (`apps/web`): seguimiento de la PR #154 (T1-109): una sola alerta ante el rol reservado no habilitado.
- Las tareas que crea quedan `lista`; esta, `hecha` al integrarse.
- Quedan en `plan/decisiones.md`: partir el seguimiento de T1-65 en T1-131 y T1-132; sacar la huella de las fotos de T1-133 (T1-135 y T1-136); T1-129 sin depender de `plataforma/archivos`; y, en Pendientes, que #146 (T1-76) se integra con dos hallazgos medios abiertos que corrige T1-133.
- `pnpm tareas` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones de las PR #140, #142, #146, #148 y #149; revisiones de la PR #153 (esta) y revisiones automáticas de las PR #154 y #155 (2026-11-30).

## Notas

- Creada por la sesión del orquestador el 2026-11-30.
- Revisión de la PR #153 (2026-11-30): se confirmó que el criterio de T1-133 sobre la huella de las fotos calculada por el servidor no se puede cumplir dentro de `modulos/bienes` (hace falta `@crm/archivos` y pasar el almacén desde `apps/api/src/registro.ts`). Como es una PR de plan, la corrección de T1-133 (y de sus criterios de tests, de «única oportunidad» y de la constancia en T1-76/`plan/decisiones.md`) queda para la sesión del orquestador; en esta revisión no se cambió ninguna tarea.
- Segunda revisión de la PR #153 (2026-11-30): dos refutadores confirmaron (severidad media) que T1-133 no se puede integrar como está: el criterio de la huella calculada por el servidor exige `@crm/archivos` y pasar el almacén desde `apps/api/src/registro.ts`, sin tarea previa de `apps/api` ni ampliación en `plan/decisiones.md`. También quedan sin corregir el criterio de «única oportunidad» de T1-133 (debe rechazar cualquier bien que figure en un informe cerrado aunque cambie su línea o su clase, con dos tests) y la frase «en otra tarea» del primer criterio de T1-129 (`@crm/archivos` es humano). Esta revisión no tocó ninguna tarea: lo corrige la sesión del orquestador antes de integrar.
- Corrección de las revisiones de la PR #153 (sesión del orquestador, 2026-11-30): lo que señalan las dos notas de arriba quedó corregido en esta misma PR y ellas quedan como registro. T1-133 ya no pide la huella calculada por el servidor: pasó a T1-135 (`modulos/bienes`) y T1-136 (`apps/api`), sin tarea de `plataforma/archivos` (ya calcula la huella al subir y acepta JPEG y PNG). T1-133 pide fijar y guardar línea y clase al cierre, tests que fallan hoy (ocupante de otra empresa, ocupante de un bien fuera del informe, `agregarFotos` de otra empresa) y nombra el test de REQ-BIE-003 a corregir. T1-129 ya no remite a «otra tarea» de `@crm/archivos`. Se sumaron T1-137 y T1-138. Esta es la tarea del plan: queda `hecha` al integrarse, y las que crea, `lista`.
