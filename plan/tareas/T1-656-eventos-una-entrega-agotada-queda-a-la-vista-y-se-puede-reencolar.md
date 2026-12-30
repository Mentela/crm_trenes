---
id: T1-656
titulo: Eventos: una entrega agotada queda a la vista y se puede reencolar
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Si un módulo no puede recibir un evento, el despachador lo reintenta nueve veces en dos o tres horas y después lo abandona. El trabajo fallido queda solo en pg-boss, que lo borra a los siete días: después nadie sabe que ese evento no llegó. Por ejemplo, un suceso cierra un cruce y la red lo sigue mostrando abierto. Una entrega a un sistema externo sí queda, como `fallida` en `eventos.entregas`, pero no hay forma de volver a mandarla.

## Criterio de aceptación

- **Queda registrada.** Una entrega interna que agota sus intentos queda en una tabla propia, que pg-boss no borra: evento, suscriptor, intentos, fecha y código del error. Sin datos del evento ni el mensaje del error. Test con pg-boss real y plazos cortos: se agota, corre la limpieza de pg-boss y sigue a la vista.
- **Se puede reencolar a mano,** la interna y la externa, y queda auditado quién lo hizo y cuándo:
  - Si el suscriptor ya recibió ese evento, no hace nada.
  - Dos pedidos a la vez encolan una sola vez, y el efecto se aplica una sola vez (test simultáneo).
  - Una externa vuelve a pasar por los controles de hoy: base marcada como producción, suscripción activa y evento declarado externo.
- **Mientras esté pendiente no se borra su evento del outbox.** Hoy nada lo borra; la regla queda escrita y en la base, para cuando haya una limpieza.
- Una entrega que se recibe después deja de figurar como pendiente.
- Los permisos de `crm_worker` y `crm_app` son los justos (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004; ADR 0003; Ley 25.326, art. 9
- `plataforma/eventos/src/despachador.ts` y `fallas.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- **El orden no se conserva:** un evento reencolado días después llega detrás de otros más nuevos. La nota de cierre dice qué suscriptores de hoy dependen del orden.
- No hay ruta ni pantalla: va el caso de uso. El aviso a quien opera es [T1-657](T1-657-worker-avisar-a-quien-opera-que-una-entrega-se-agoto.md).
- Pedida por la sesión de revisión al leer la PR #651, 2026-12-30. No frena [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md).
