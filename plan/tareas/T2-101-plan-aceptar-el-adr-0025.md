---
id: T2-101
titulo: Plan: aceptar el ADR 0025
etapa: 2
modulo: plan/tareas
estado: lista
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Que el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md) figure como lo que es: una decisión tomada.

## Criterio de aceptación

- La línea «Estado» del ADR pasa de `Propuesta` a `Aceptada`. Es lo único que cambia en ese archivo.
- `plan/decisiones.md` suma una fila con lo decidido y lo descartado, sin cambiar las que tenía.
- La PR no toca nada más, salvo esta tarea.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Lo aceptó la sesión de revisión el 2026-12-30, por delegación (ADR 0022): no reemplaza a otro ADR ni cambia los controles.
- Después, la rama de [T2-94](T2-94-auditoria-adr-de-la-lectura-de-consultas-de-varios-modulos.md) la pasa a `hecha`. Con eso se pueden tomar T2-95 y las que dependen de ella.
