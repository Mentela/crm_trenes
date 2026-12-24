---
id: T1-444
titulo: Red ferroviaria: cargar clase de vía, velocidades, zonas y jurisdicción por una ruta
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-008, REQ-RED-009, REQ-RED-020, REQ-RED-021]
requiere_humano: true
---

## Objetivo

La clase de vía, las velocidades, las zonas de vía y la jurisdicción de cada tramo existen en la base, pero ninguna ruta las carga. En una base real quedan vacías.

## Criterio de aceptación

- El rol `concesionario` con alcance sobre el ramal carga y corrige cada una por segmento de km, con su fuente. Los demás roles solo leen (403).
- Una progresiva fuera del ramal, dos segmentos encimados de lo mismo o un valor que el catálogo no conoce responden 422.
- Antes del Acta de TdP es carga inicial. Después, una corrección exige motivo y no cambia el inventario congelado, con test.
- La clase de vía recibida, la actual y la exigida se guardan por separado (contrato 9.6.7).
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 9.6.7; REQ-RED-008, REQ-RED-009, REQ-RED-020 y REQ-RED-021.

## Notas

- **Sensible:** la clase de vía recibida es parte del escudo del 9.6.7. Prioridad media.
- Si no entra en una PR revisable, se hace primero la clase de vía y se propone el resto como tarea.
- Pedida por la sesión de revisión en la PR #457, 2026-12-24.
