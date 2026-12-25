---
id: T1-462
titulo: Exportación: un pedido aprobado cuyo trabajo ya no existe pasa a fallido
etapa: 1
modulo: modulos/exportacion
estado: hecha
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
- **Plan:** (1) tests del barrido de los `aprobado`, con pg-boss y con dos conexiones; (2) el motivo y el plazo en `dominio/avance.ts`, el caso de uso y el barrido en `aplicacion/avance.ts`, y la llamada en la tarea; (3) el evento; (4) sacar el puerto «sin trabajo»; (5) `SPEC.md` y los comentarios.
- **Hecho (2026-12-25).** `exportacion.vencer-pedidos` termina con un barrido más, `fallarAprobadosSinTrabajo`: pasa a `fallido` los pedidos `aprobado` hace más de 24 h que no tienen ningún trabajo vivo en la cola. El motivo dice «el trabajo que hacía la exportación ya no existe: hay que pedir la exportación de nuevo». `apps/worker` ya le pasa el puerto a la tarea: no hizo falta tocarlo.
- **Plazo:** 24 h desde la aprobación. Los reintentos del suscriptor que encola el trabajo entran en menos de 6 h (cuenta en `SPEC.md`, hecha leyendo el código de `@crm/eventos` y de pg-boss 12.38.1; no hay un test de esos reintentos).
- **Orden de la carrera:** primero se lee la cola y después se toma el candado del pedido, que es el del `update`. Si el worker toma el pedido entre medio, el `update` lo encuentra `en-curso` y no lo cambia. Con el orden inverso el worker esperaría y encontraría el pedido `fallido`, y el candado quedaría tomado mientras responde pg-boss. Probado con dos conexiones en los dos sentidos, la del worker con `crm_worker`.
- **Sin cubrir:** un trabajo que se encola después de leer la cola y que todavía no pasó el pedido a `en-curso`. El pedido pasa a `fallido`, ese trabajo no lo exporta y hay que pedirlo de nuevo. Pide que se encole más de 24 h después de aprobar, por ejemplo con el worker parado más de un día.
- **El evento:** el criterio dice «como los demás», pero las otras fallas del pedido no publican ninguno, solo se auditan. Esta publica uno nuevo, `exportacion.pedido-fallido` v1 `{ pedidoId }`, en la misma transacción. Nadie lo consume todavía.
- **`SIN_TRABAJOS_EN_LA_COLA`** salió del módulo y quedó solo en `entorno.test-utils.ts`. La usaba `tareas`, que ahora está vacía: la tarea se arma solo con `crearTareaDeVencimiento` y el puerto. `apps/worker` ya reemplazaba la del módulo, y sigue registrando una sola.
- **Asserts cambiados** (los tres exigían que `tareas` trajera la tarea con el puerto «sin trabajo»):
  - `src/aplicacion/avance.test.ts`: antes `tareas` tenía solo `exportacion.vencer-pedidos` y se miraban su cron y su zona horaria; ahora `tareas` está vacía y lo mismo se exige de la tarea que arma `crearTareaDeVencimiento`.
  - `src/http/plugin.test.ts`: antes `tareas` tenía `exportacion.vencer-pedidos`; ahora está vacía.
  - `src/aplicacion/barridoConCola.test.ts`: antes la tarea de `tareas` pasaba a `fallido` un pedido con su trabajo en `retry`; ahora `tareas` está vacía y el módulo no exporta ningún puerto «sin trabajo».
- **Vistos en rojo:** antes de implementar, y después sacando de a una cada condición: mirar la cola, dejar pasar su error, el plazo, el estado en el `update`, el evento, la auditoría y el orden de la lectura y el candado. En cada caso fallan los tests que corresponden.
- **Verificación:** lint, tipos, límites y trazabilidad en verde; vitest en `modulos/exportacion`, `apps/worker/src/exportacion`, `apps/worker/src/composicion.test.ts` y los tests de exportación de `apps/api`, en verde. La corrida completa con cobertura queda para el CI.
- **Revisión:** la hizo el mismo agente que implementó, con los roles de código y de seguridad del plugin, porque en la sesión no se podían lanzar subagentes. Sin hallazgos graves. Falta una revisión independiente.
- **Tareas propuestas:**
  - `apps/worker`: `tareasDeExportacionCon` de `src/registro.ts` ya no tiene nada que reemplazar y su comentario habla del puerto transitorio. Sumar ahí un test de la tarea registrada con un pedido `aprobado` sin trabajo.
  - `modulos/exportacion`: decidir si las demás fallas también publican `exportacion.pedido-fallido`.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** el barrido diario ahora también mira los pedidos aprobados. Si pasaron más de 24 horas desde la aprobación y en la cola no queda ningún trabajo que haga la exportación, el pedido pasa a `fallido`, con un motivo que dice que hay que pedirlo de nuevo, su registro de auditoría y un evento nuevo. Si no puede leer la cola, la corrida falla y el pedido queda como estaba. Cambiaron asserts de tres tests que ya existían, de `modulos/exportacion/src`: `aplicacion/avance.test.ts`, `http/plugin.test.ts` y `aplicacion/barridoConCola.test.ts`. Antes exigían que la lista `tareas` del módulo trajera el barrido armado sin mirar la cola; ahora exigen que esté vacía, porque el barrido se arma solo con la lectura de la cola.
- **Por qué es sensible:** decide cuándo se da por fallida la exportación completa de los datos (REQ-PLA-011, técnico 9.2.6). Antes el pedido quedaba aprobado para siempre sin que nadie lo exportara.
- **Qué mirar:** ¿está bien que un pedido aprobado sin trabajo pase a `fallido` a las 24 horas, aunque el worker haya estado parado más de un día y todavía no haya llegado a encolarlo?
- **Si está mal:** se alarga el plazo en `TIEMPO_MAXIMO_APROBADO_SIN_TRABAJO_MS`. Un pedido que ya pasó a `fallido` no vuelve atrás: hay que pedir la exportación y aprobarla de nuevo.
