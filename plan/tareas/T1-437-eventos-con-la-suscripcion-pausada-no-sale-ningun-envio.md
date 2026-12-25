---
id: T1-437
titulo: Eventos: con la suscripción pausada no sale ningún envío
etapa: 1
modulo: plataforma/eventos
estado: hecha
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
- **Plan y cómo quedó:** `entregar` mira la pausa en cada envío, después de la marca, y no suma un intento. Hay dos estados nuevos, espejo de `retenida` y `reencolada`: `pausada` (espera solo por la pausa) y `reanudada` (volvió a la cola). `reencolarPausadas` las encola al reactivar, por lotes, sin leer la marca: la lee `entregar`. El barrido arranca con `iniciar`, que el worker ya llama; no hizo falta tocar `apps/worker`.
- **La que estuvo retenida no lo olvida:** al encontrar la pausa vuelve a `retenida`, no a `pausada`, y después de reactivar sigue exigiendo leer `produccion`.
- **Migración `0006-entregas-pausadas.sql`:** solo agrega los dos estados al control de la columna. Un test comprueba con `xmin` y `ctid` que no reescribe filas. Ningún permiso nuevo para `crm_worker`: por eso son estados y no una columna.
- **No sale dos veces:** a una `reanudada` solo la atiende un trabajo creado al reencolar. Además, al frenar una entrega su trabajo de pg-boss se cierra en la misma transacción que el estado. Eso también quita el límite aceptado en T1-408 (dos trabajos vivos si se retiene dos veces y el proceso se corta en el medio).
- **Lectura de la marca:** si todo lo que espera es de suscripciones pausadas, el barrido la lee una vez por minuto y no en cada pasada. Vale también para las `retenida` de una suscripción pausada, que antes la hacían leer cada segundo. Hace falta leerla para que en una base de pruebas queden `no_realizada` sin esperar a que se reactive.
- **Marca sin respuesta con la suscripción pausada:** queda `pausada` y no gasta un intento. Con la suscripción activa sigue contando como intento.
- **Lo que no cubre:** la pausa que llega después de que `entregar` leyó la entrega no frena ese pedido; en el medio está la lectura de la marca, de hasta 3 s. Un corte entre el pedido HTTP y guardar el resultado repite el envío con el mismo `x-crm-entrega`, como antes. Un reintento que no llegó a correr durante la pausa sigue con la política que tenía.
- **Al desplegar:** hay que parar el worker viejo antes de arrancar el nuevo. Una versión anterior no conoce `reanudada` y daría por terminado su trabajo sin enviar. Está en el `SPEC.md`; no hay nada en el código que lo impida.
- **Aviso único:** si la base no contesta al leer la marca se avisa una vez, también cuando lo que espera es solo de suscripciones pausadas y la marca se lee cada minuto. Lo encontró la revisión de código de la PR #458.
- **Tests** (`plataforma/eventos/src/pausa.test.ts`): 19, vistos en rojo antes del código salvo el que cuida que el minuto no demore a las retenidas activas. Se quitaron de a una diez protecciones (estado que recuerda, cierre del trabajo, transacción, bloqueo, trabajo viejo, intento sin gastar, lectura por minuto, descarte en pruebas, filtro de activa, marca no exigida) y cada una hizo fallar al menos un test. `marca.test.ts` no cambió.
- **Test existente tocado, sin cambiar asserts:** `entregaHacia`, la ayuda de `despachador.test.ts`, pausaba la suscripción antes de enviar para que otros tests no le crearan entregas. Se apoyaba en lo que esta tarea corrige. Ahora usa un tipo de evento por destino y no la pausa.
- **Verificación local:** lint, tipos de todo el repo, límites, trazabilidad y los tests de `plataforma/eventos` y `apps/worker`. La corrida completa con cobertura queda para el CI.
- **Revisión:** la de código, con la skill `code-review` en contexto aparte: un hallazgo, el del despliegue con dos versiones del worker, resuelto escribiéndolo en el `SPEC.md`. La sesión principal repitió después las dos con los revisores del plugin, en contexto limpio: seguridad, sin hallazgos; código, el del aviso repetido, corregido.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** al pausar un receptor externo dejan de salirle también los avisos que ya estaban en la cola, no solo los nuevos. Esperan sin gastar intentos y salen solos, una vez, cuando se lo reactiva. En una base de pruebas no salen nunca.
- **Por qué es sensible:** decide qué sale del sistema, y los avisos llevan datos de accidentes. Antes, un receptor pausado podía seguir recibiendo reintentos cerca de una hora.
- **Qué mirar:** ¿se acepta que, al reactivar un receptor, le lleguen todos juntos los avisos que esperaban, sin límite de antigüedad?
- **Si está mal:** se quita el reencolado automático y las pausadas quedan en la base, con su motivo, hasta que una persona decida cuáles enviar. Lo que ya salió no se puede recuperar.
