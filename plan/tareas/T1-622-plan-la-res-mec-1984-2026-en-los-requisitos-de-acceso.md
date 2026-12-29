---
id: T1-622
titulo: Plan: la Res. MEC 1984/2026 en los requisitos de acceso
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Pasar a los requisitos de acceso la Res. MEC 1984/2026, que el plan daba por faltante y que la sesión de revisión consiguió en el Boletín Oficial.

## Criterio de aceptación

- La norma está en `docs/normas/res-mec-1984-2026.md`, con su fuente, su huella y qué partes no se transcribieron.
- `plan/requisitos/ACC.md` la recoge en REQ-ACC-002, 004, 009, 011, 013, 014, 018 y 028, y suma REQ-ACC-033.
- [T1-623](T1-623-acceso-prioridad-alta-plazo-de-30-dias-habiles-y-silencio-del-procedimiento.md) queda cargada, y T2-06 y T2-37 citan la norma.
- `node herramientas/tareas.mjs` y `pnpm trazabilidad` no dan errores.

## Notas

- **La integra Lorenzo:** cambia el texto de los requisitos.
- REQ-ACC-002 pasa de `hecho` a `en-curso`: lo que ya hacía sigue igual, pero le falta el silencio de 15 días. Lo completa [T1-623](T1-623-acceso-prioridad-alta-plazo-de-30-dias-habiles-y-silencio-del-procedimiento.md).
- **Pregunta para el asesor:** el contrato (7.2.3) pide aprobación previa para todo cambio del procedimiento y la norma permite aplicarlo en forma provisional. Mientras tanto, un cambio provisional no reemplaza solo al aprobado.
- **Pregunta para el asesor:** qué pasa si vencen los 30 días hábiles sin respuesta. La norma no lo dice.
- `plan/handoff-cierre.md` sigue esperando a la PR #587: ahí queda por actualizar la fila que pide conseguir la norma.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** los requisitos de acceso recogen la Res. MEC 1984/2026: 30 días hábiles para resolver una solicitud, 15 para el silencio del procedimiento, qué trae una solicitud, cuatro causales para denegarla y qué se publica. Se suma T1-623, y T2-06, que ya existía, pasa a depender de ella. T2-37, que ya existía, cita la norma. No cambia código.
- **Por qué es sensible:** hasta T1-623, el sistema no avisa que vence el plazo para resolver una solicitud de acceso (Res. MEC 1984/2026, anexo, art. 3).
- **Qué mirar:** ¿el texto de `docs/normas/` coincide con el del Boletín Oficial, y está hecha T1-623 antes de recibir la primera solicitud real?
- **Si está mal:** se corrige el texto en otra PR. Ningún dato cambia.
