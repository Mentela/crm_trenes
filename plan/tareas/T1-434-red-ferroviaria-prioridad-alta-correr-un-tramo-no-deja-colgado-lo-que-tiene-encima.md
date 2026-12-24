---
id: T1-434
titulo: Red ferroviaria: prioridad alta: correr un tramo no deja colgado lo que tiene encima
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-003, REQ-RED-006]
requiere_humano: true
---

## Objetivo

Corregir las progresivas mueve el tramo, pero los responsables, las estaciones, los pasos a nivel y las obras van por ramal y km, y quedan en los km viejos. Ejemplo: un tramo del km 10 al 20, a cargo de un subcontratista, pasa a 15 a 25. Los km 20 a 25 quedan a cargo del concesionario sin aviso, y los km 10 a 15, asignados fuera de la red. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442).

## Criterio de aceptación

- Si la corrección cambia los km de vía que cubre una asignación de responsable, o deja una estación, un paso a nivel o una obra de arte fuera de todo tramo, responde 409 con la lista. No mueve nada en silencio.
- Un test por cada tipo de elemento y otro con un tramo invertido.
- Un tramo sin nada encima se sigue pudiendo correr, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.2.10.2 y 21.1; REQ-RED-003 y REQ-RED-006.

## Notas

- **Sensible, prioridad alta:** quién es responsable de un tramo decide qué ve un subcontratista.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24. Mientras no esté, rige la instrucción de operación del [handoff](../handoff-cierre.md), sección c.
