---
id: T1-171
titulo: Sucesos: el aviso de relojes del suceso no relee los ya alertados como vencidos, pagina y no hace N+1
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: []
requisitos: [REQ-SUC-004, REQ-SUC-005, REQ-SUC-006]
requiere_humano: false
---

## Objetivo

`avisarRelojesDelSuceso` (`modulos/sucesos/src/aplicacion/alertasDeRelojes.ts`) corre cada 5 minutos desde que T1-130 registró la tarea `sucesos.relojes-del-suceso` en `apps/worker`. Lee todos los relojes de 24 h abiertos con `vence <= ahora + 6 h`, sin límite y sin excluir los que ya tienen su alerta de vencido, y abre una transacción con un `insert ... on conflict do nothing` por cada uno: cada corrida repasa todos los vencidos que nunca se cumplieron (N+1 que crece sin techo).

## Criterio de aceptación

- **Excluir los ya alertados.** La consulta deja afuera, en SQL (`not exists` sobre `sucesos.alertas_de_reloj_del_suceso`), los relojes que ya tienen la alerta del estado que les toca ahora: `vencido` si `vence <= ahora`; `por_vencer` si todavía no venció. Un reloj vencido con su alerta `vencido` no se vuelve a leer nunca. Se mantiene la regla de T1-27: un reloj que vence sin haber avisado a la hora 18 deja solo la de vencido (técnico 8.3.1; contrato 7.6.4.1 y 24.3.1).
- **Paginar.** Lee en lotes acotados (p. ej. 500) con cursor por `(vence, id)` y procesa lote por lote hasta agotar, sin cargar todo en memoria. Si hace falta, un índice que sirva a la consulta (migración nueva del esquema `sucesos`).
- **Sin N+1.** Por lote, una transacción con un `insert ... select` (o un `insert` de varias filas) `on conflict (reloj_id, estado) do nothing returning`, y la auditoría y el outbox solo de las filas insertadas. Un reloj ya avisado no cuesta ninguna sentencia. Sigue siendo idempotente: dos corridas a la vez dejan una sola alerta, una auditoría y un evento por reloj y estado.
- Tests con el reloj inyectado (en `http/avisos.test.ts` o un archivo propio), con REQ-SUC-004 a REQ-SUC-006 en el título: con muchos relojes vencidos ya alertados, una corrida no inserta, no audita ni publica nada, y la consulta no los devuelve; un reloj que pasa de por vencer a vencido deja su segunda alerta; más relojes que el tamaño del lote se procesan todos; dos corridas en paralelo no duplican.
- Ningún test existente se edita para que pase. `pnpm verificar` pasa.

## Fuentes

- Revisión de la tanda que integró la PR #182 (T1-130), 2026-12-01.
- Técnico 8.3.1; contrato 7.6.4.1 y 24.3.1; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-004 a REQ-SUC-006).

## Notas

- Creada por T1-165 (2026-12-01). No cambia la tarea de `apps/worker` (el nombre, el cron y el registro siguen iguales).
