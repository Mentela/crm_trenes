---
id: T1-649
titulo: Worker: un pedido de exportación que falla con la auditoría ocupada no queda en curso
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-640]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Si una exportación falla y tampoco se puede anotar que falló, porque la auditoría está ocupada ([T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md)), solo lo dice el log y el pedido queda «en curso» hasta que lo levanta la tarea que cierra los pedidos sin terminar.

## Criterio de aceptación

Tests vistos en rojo antes.

- Si `fallar()` no pudo por `auditoria-ocupada`, el trabajo se reintenta y el pedido termina «fallido», también con la cadena rota o el trabajo vencido. En el último intento, `fallar()` prueba unas pocas veces antes de rendirse.
- Un pedido no queda anotado dos veces como fallido ni se exporta de nuevo por esto.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-011 y REQ-PLA-003; técnico 9.2.6
- `apps/worker/src/exportacion/exportacionCompleta.ts` (`fallar`)

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- La encontró la revisión de la PR #641, 2026-12-30.
