---
id: T1-437
titulo: Eventos: con la suscripción pausada no sale ningún envío
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-408]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Pausar una suscripción es la forma de decir «a este receptor no le mandes más». Hoy solo frena los eventos nuevos: una entrega ya encolada sigue saliendo mientras le queden reintentos, cerca de una hora. Los avisos llevan datos de accidentes. [T1-408](T1-408-eventos-una-base-de-pruebas-no-entrega-webhooks.md) lo resolvió para las entregas retenidas por una marca dudosa; falta el resto.

## Criterio de aceptación

- Con la suscripción pausada no sale ningún envío, tampoco un reintento ya encolado. Se mira en cada envío y no suma intentos.
- Al reactivarla sale lo que esperaba, una sola vez y con la política de reintentos completa.
- Lo que espera por la pausa y lo que espera por la marca se distinguen en la fila. Lo que espera solo por la pausa sale también en una base sin marca, como hoy; por eso no alcanza con el estado `retenida`, que exige leer `produccion`. Lo que espera por las dos cosas exige las dos.
- Una base marcada `pruebas` sigue sin mandar nada, tampoco al reactivar.
- Tests: pausa con un reintento pendiente; reactivar; pausa y marca dudosa a la vez, corregidas en los dos órdenes; base sin marca.
- El `SPEC.md` dice que un pedido HTTP que ya había salido no se frena. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, artículos 9 y 11; técnico 9.1.4; REQ-PLA-004.

## Notas

- **Sensible:** decide qué sale del sistema. Prioridad media.
- Pedida por la sesión de revisión en la PR #450, 2026-12-24. No es nuevo de esa PR: ya era así.
- Si hace falta una migración, que no borre ni reescriba entregas.
