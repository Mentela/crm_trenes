---
id: T1-462
titulo: Exportación: un pedido aprobado cuyo trabajo ya no existe pasa a fallido
etapa: 1
modulo: modulos/exportacion
estado: lista
depende: [T1-267]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

pg-boss borra a los 14 días un trabajo que nadie tomó. Si el pedido todavía estaba `aprobado`, queda así para siempre: el barrido solo mira los que están `en-curso`. Además quedaron textos y un puerto de antes de [T1-267](T1-267-worker-el-barrido-de-exportacion-pregunta-a-pg-boss-por-el-trabajo-del-pedido.md).

## Criterio de aceptación

- Un pedido `aprobado` sin ningún trabajo vivo pasa a `fallido`, con un motivo que dice que hay que pedirlo de nuevo, cuando pasó un plazo desde la aprobación. El plazo queda justificado en `SPEC.md`.
- Uno recién aprobado que todavía no se encoló no se toca. Uno con su trabajo vivo, tampoco, aunque haya pasado el plazo.
- Si no se puede leer la cola, la corrida falla y el pedido queda como estaba.
- El pase a `fallido` se audita y publica su evento en la misma transacción, como los demás.
- Los comentarios de `src/dominio/avance.ts` y `src/worker.ts` y `SPEC.md` dejan de decir que el barrido no tiene protección. Si nadie usa ya `SIN_TRABAJOS_EN_LA_COLA` fuera de los tests, sale de lo que exporta el módulo, sin cambiar otro paquete.
- Tests vistos en rojo por cada caso. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Técnico 9.2.6; ADR 0009 y 0015; REQ-PLA-011.

## Notas

- **Sensible:** decide cuándo se da por fallida la exportación completa de los datos. Prioridad baja.
- Pedida por la sesión de revisión en la PR #466, 2026-12-25.
