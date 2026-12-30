---
id: T1-657
titulo: Worker: avisar a quien opera que una entrega se agotó
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-656, T1-427]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-656](T1-656-eventos-una-entrega-agotada-queda-a-la-vista-y-se-puede-reencolar.md) deja registrada la entrega que agotó sus intentos. Falta que alguien se entere sin tener que ir a buscarla.

## Criterio de aceptación

- Una entrega agotada, interna o externa, abre un aviso de operación de `@crm/operacion`: qué suscriptor, qué tipo de evento, desde cuándo y el código del error. Sin datos del evento.
- Varias entregas del mismo suscriptor no abren un aviso cada una (test).
- El aviso se cierra solo cuando no queda ninguna pendiente (test).
- Si el aviso no se puede escribir, el worker sigue y lo reintenta en la vuelta siguiente (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- ADR 0024; REQ-PLA-004
- `apps/worker/src/exportacion/` (el aviso de los restos, de [T1-427](T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md), como ejemplo)

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Si `@crm/operacion` no conoce esta clase de aviso, se frena y se abre otra tarea para ese paquete: cada una toca un solo módulo.
- Pedida por la sesión de revisión al leer la PR #651, 2026-12-30.
