---
id: T1-691
titulo: API: los avisos que no son de un disco se listan y se cierran
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-689, T1-678]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-689](T1-689-operacion-avisar-de-una-entrega-agotada-y-de-una-tarea-diaria-que-no-corrio.md) agrega los avisos de una entrega agotada y de una tarea diaria que no corrió, que no tienen máquina, disco ni ruta. La lista de avisos los tiene que mostrar.

## Criterio de aceptación

- La lista trae los dos tipos nuevos, con el suscriptor o el nombre de la tarea, y la fecha que se perdió. Uno de estos no hace fallar la lista ni esconde los demás (test con los cuatro tipos juntos).
- La ruta que los cierra acepta «ya no existe» solo para estos dos. Con un motivo de un disco da 422 y el aviso sigue abierto (tests).
- Los de un disco se ven igual que hoy (mismos tests).
- El log y los errores no llevan nada nuevo. El OpenAPI dice qué campos trae cada tipo.
- Tests por ruta, atendidos con `crm_app`.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md), enmienda 6; REQ-PLA-004
- `apps/api/src/avisosDeOperacion.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión al leer la PR #678, 2026-12-31.
