---
id: T1-690
titulo: Worker: avisar a quien opera que una tarea diaria no corrió
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-667, T1-689, T1-691]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-667](T1-667-worker-los-avisos-diarios-salen-aunque-la-auditoria-este-ocupada.md) una tarea de una vez por día se reintenta durante más de una hora. Si agota los intentos, los avisos de ese día no salen y solo queda en el log.

## Criterio de aceptación

- Si una tarea de una vez por día agota sus intentos, se abre un aviso de `@crm/operacion`: uno por tarea, con su nombre y la fecha que se perdió, sin el mensaje del error (test con pg-boss real).
- Si la misma tarea falla varios días, no se abre un aviso por día (test).
- Se cierra solo cuando esa tarea vuelve a terminar bien (test).
- Si no se puede escribir porque la auditoría sigue ocupada, se reintenta en la vuelta siguiente y el worker sigue (test con la cabeza tomada de verdad).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- ADR 0024; REQ-PLA-004
- `apps/worker/src/tareas.ts` y, como ejemplo, `apps/worker/src/exportacion/avisosDeRestos.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Pedida por la sesión de revisión al leer la PR #676, 2026-12-31.
- Ajustada el 2026-12-31 por [T2-113](T2-113-plan-enmienda-del-adr-0024-cerrar-un-aviso-porque-se-recupero-el-acceso.md): espera a [T1-691](T1-691-api-los-avisos-que-no-son-de-un-disco-se-listan-y-se-cierran.md), para que la lista de avisos no falle con uno que no conoce.
