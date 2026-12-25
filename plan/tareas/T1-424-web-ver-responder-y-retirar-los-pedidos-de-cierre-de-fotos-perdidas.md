---
id: T1-424
titulo: Web: ver, responder y retirar los pedidos de cierre de fotos perdidas
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-417]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

El cierre de una foto perdida lo pide una persona y lo confirma otra ([T1-398](T1-398-bienes-prioridad-alta-cierre-manual-de-las-fotos-perdidas-con-registro.md)). [T1-417](T1-417-bienes-el-pedido-de-cierre-de-fotos-le-llega-a-quien-lo-confirma-y-se-puede-retirar.md) da los pedidos abiertos y permite retirarlos, pero ninguna pantalla los muestra: quien tiene que confirmar no se entera.

## Criterio de aceptación

- Una pantalla lista los pedidos abiertos que el usuario puede responder, con quién lo pidió, cuándo, el motivo y las fotos. Los propios se ven aparte y solo se pueden retirar.
- Confirmar y rechazar piden una confirmación que dice que no vuelve atrás. Retirar pide un motivo.
- Si otra persona ya respondió (409), la pantalla lo dice y se actualiza.
- Estados de carga, vacío y error; teclado y lector de pantalla; 375 y 1280 px.
- Un usuario sin permiso para confirmar no ve las acciones. El permiso lo decide la API.
- E2e del recorrido con dos usuarios. `pnpm verificar` y `pnpm --filter @crm/web e2e` en verde.

## Fuentes

- Contrato 6.3.5; REQ-BIE-005.

## Notas

- **Sensible:** da por perdida evidencia del estado de los bienes recibidos.
- Pedida por la sesión de revisión en la PR #435. Usa la skill `impeccable` y `/delta4c-dev:ui`.
- Cambió el módulo, de `apps/web` a `modulos/bienes`: por el [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md) la pantalla vive en `modulos/bienes/src/web`. El e2e va en `apps/web/e2e`.
