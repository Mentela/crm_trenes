---
id: T1-417
titulo: Bienes: el pedido de cierre de fotos le llega a quien lo confirma y se puede retirar
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-398]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Con [T1-398](T1-398-bienes-prioridad-alta-cierre-manual-de-las-fotos-perdidas-con-registro.md), un pedido de cierre queda abierto hasta que otra persona lo responda, y nadie le avisa. Quien lo pidió tampoco puede retirarlo si se equivocó, y mientras tanto esas fotos no admiten otro pedido.

## Criterio de aceptación

- El módulo da los pedidos abiertos que el usuario puede responder: de su empresa y alcance, y no los que pidió él. Paginados, con quién lo pidió, cuándo y el motivo.
- Quien pidió puede retirar su pedido mientras esté abierto, con motivo obligatorio (422 si falta). Otra persona, 403; ya respondido, 409.
- Retirar no cambia el estado de ninguna foto y las libera para un pedido nuevo. Queda en la auditoría y publica su evento en la misma transacción.
- Responder y retirar a la vez: gana una, la otra da 409, con test.
- OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.3.5; REQ-BIE-005; [plan/decisiones.md](../decisiones.md), 2026-12-24, «Fotos perdidas de las observaciones».

## Notas

- **Sensible:** es evidencia del estado de los bienes recibidos.
- Pedida por la sesión de revisión en la PR #435. Mostrarlo en pantalla va en [T1-424](T1-424-web-ver-responder-y-retirar-los-pedidos-de-cierre-de-fotos-perdidas.md).
