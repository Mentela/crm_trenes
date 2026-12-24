---
id: T1-442
titulo: Sucesos: revisar los registrados antes de cargar la red
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: []
requisitos: [REQ-RED-001]
requiere_humano: true
---

## Objetivo

Un suceso guarda si su ubicación cae fuera de la concesión según la red que había al registrarlo. Si la red se carga después, los registrados antes quedan marcados «fuera de la concesión» aunque no lo estén, y nadie los revisa.

## Criterio de aceptación

- Con permiso y alcance sobre la línea, una persona pide revisar los sucesos registrados antes de cargar la red. Primero ve cuáles cambiarían y a qué valor; después confirma, con motivo obligatorio.
- Nunca se corrige en silencio: ni al cargar la red ni en un proceso automático.
- De cada suceso corregido quedan el valor anterior, el nuevo, quién y cuándo, en la misma transacción que la auditoría y el evento.
- Lo ya presentado o comunicado (partes, registros, comunicaciones) no cambia. Si el suceso figura en uno, la vista previa lo dice.
- Repetir la confirmación no cambia nada. Dos personas a la vez no pisan el valor anterior, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; contrato 24.3; REQ-RED-001.

## Notas

- **Sensible:** cambia un dato que entra en presentaciones ante la autoridad. Prioridad media.
- Mientras tanto, en producción la red se carga antes de habilitar el registro de sucesos (`plan/handoff-cierre.md`, sección c).
- Pedida por la sesión de revisión en la PR #457, 2026-12-24.
