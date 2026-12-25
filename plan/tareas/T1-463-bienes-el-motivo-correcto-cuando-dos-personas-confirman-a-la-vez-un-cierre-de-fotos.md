---
id: T1-463
titulo: Bienes: el motivo correcto cuando dos personas confirman a la vez un cierre de fotos
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-398]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Si dos personas confirman a la vez el mismo pedido de cierre de fotos, se cierra una sola vez, pero la segunda puede recibir 409 `foto-no-pendiente` en lugar de `cierre-ya-respondido`. `confirmarCierreDeFotos` (`src/aplicacion/cierreDeFotos.ts`) controla antes de la transacción: lee el pedido todavía abierto y después las fotos, que la otra confirmación ya cerró. Con ese motivo la persona busca un problema en la foto que no existe. Además hace fallar el CI de vez en cuando.

## Criterio de aceptación

- Antes de responder `foto-no-pendiente`, tanto al confirmar como en cualquier otra respuesta al pedido que haga ese control previo, se vuelve a leer el pedido. Si ya no está abierto, responde `cierre-ya-respondido` o `cierre-retirado`, el que corresponda.
- Si el pedido sigue abierto y la foto dejó de estar pendiente por otra causa, sigue respondiendo `foto-no-pendiente`.
- Un test fuerza el orden, sin depender de la carga de la máquina, y se ve en rojo antes del cambio.
- El test «dos confirmaciones a la vez» de `src/http/cierreDeFotos.test.ts` no cambia. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.3.5; REQ-BIE-005.

## Notas

- **Sensible:** cierre de evidencias. Prioridad media. No cambia qué se cierra, solo el motivo que se informa.
- Visto en el CI de la PR #468 (`cierreDeFotos.test.ts:858`), que no toca bienes. Acordada con la sesión de revisión, 2026-12-25.
