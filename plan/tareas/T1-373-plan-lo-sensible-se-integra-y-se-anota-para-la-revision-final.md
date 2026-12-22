---
id: T1-373
titulo: Plan: lo sensible se integra revisado y se anota para la revisión final, en vez de esperar a una persona
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Pedido de Lorenzo, 2026-12-22: las PR `requiere-humano` las aprobaba sin mirarlas, así que frenaban el ciclo sin proteger nada. Se cambia la aprobación una por una por un registro ordenado de lo sensible, que una persona revisa junto.

## Criterio de aceptación

- `docs/automatizacion.md` dice qué es común, qué es sensible y qué frena; cómo se revisa y se anota lo sensible; cuándo lo revisa una persona; y qué falta cambiar en archivos de control para que la regla rija.
- `plan/revision-final.md` nuevo, con el lugar para lo que se integre desde ahora y con las 155 tareas `requiere_humano` ya integradas (sin las de plan) agrupadas por tema.
- `plan/decisiones.md` («Cómo se decide») y `plan/handoff-cierre.md` apuntan a la regla y al registro.
- `node herramientas/tareas.mjs` sin errores.

## Notas

- **La revisión de prioridad alta va antes de cada PR `desarrollo → master`, no toda al final del proyecto:** la etapa 1 entra en uso en 2027 y la 5 termina en 2029 (`plan/PLAN.md`).
- **El reparto de las 155 se hizo por título,** sin releer cada PR.
- Los archivos de control (`herramientas/lib.mjs`, `herramientas/pr.mjs`, `CLAUDE.md`) no se tocan acá. Hasta que cambien, las PR sensibles las sigue integrando Lorenzo.
- El [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) §1 da por contexto que una tarea automática no depende de una humana. Su decisión (el consumidor fija el contrato del evento) sigue igual; solo pierde ese motivo.
