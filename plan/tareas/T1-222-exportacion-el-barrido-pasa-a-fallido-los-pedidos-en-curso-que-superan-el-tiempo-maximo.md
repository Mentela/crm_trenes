---
id: T1-222
titulo: Exportación: el barrido diario pasa a fallido los pedidos en curso que superan el tiempo máximo, con motivo propio
etapa: 1
modulo: modulos/exportacion
estado: hecha
depende: [T1-149]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Seguimiento (2) medio de la revisión de la PR #228 (T1-126, integrada en `f24d31d`), sesión del 2026-12-02, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Barrido de pedidos en curso vencidos»).

Si el proceso del worker muere durante el último intento del trabajo `exportacion.completa`, ningún manejador corre: el pedido queda `en-curso` para siempre. El barrido diario `exportacion.vencer-pedidos` (`src/worker.ts`, `crearTareaDeVencimiento`; `src/aplicacion/avance.ts`, `vencerPedidos`) solo mira los pedidos `listo` con `vence_el <= ahora`.

## Criterio de aceptación

- `vencerPedidos` (o una función hermana que la misma tarea programada llama) también pasa a `fallido` los pedidos `en-curso` cuyo último intento (`en_curso_en`, que `marcarEnCurso` actualiza en cada intento) es anterior a `ahora - tiempoMáximo`, con un motivo propio (una constante exportada, por ejemplo `MOTIVO_EN_CURSO_SIN_TERMINAR`, «el trabajo no terminó en el tiempo máximo»), distinto de «venció el trabajo» y de «reintentos agotados».
- El tiempo máximo es configurable (opción de `crearTareaDeVencimiento` y de la función, con un valor por omisión en una constante) y su comentario cita el fundamento: un intento dura como mucho el vencimiento del trabajo (6 h, `VENCIMIENTO_DEL_TRABAJO_SEGUNDOS` de `apps/worker/src/exportacion/exportacionCompleta.ts`, ADR 0016) más la espera hasta el siguiente (5 y 10 min, `ESPERA_ENTRE_REINTENTOS_SEGUNDOS` con espera exponencial), así que 24 h por omisión deja margen y no marca un pedido que todavía reintenta. El módulo no importa `apps/worker`: el número va escrito con la cita. Un valor menor que 6 h 15 min se rechaza al armar la tarea.
- Cada pedido se pasa a `fallido` en su transacción auditada por la capa de aplicación (como `marcarVencido`, actor `ACTOR_DEL_VENCIMIENTO`), con un update condicional sobre `estado = 'en-curso'` y la misma `en_curso_en` que se leyó: si un reintento lo retomó o lo terminó entre medio, no se toca y no se audita. Si el trabajo termina después y `marcarListo` falla porque el pedido ya está `fallido`, el worker ya borra la copia subida (T1-126): no cambia nada en el worker.
- Lotes y señal de corte como el barrido de hoy (`LOTE_DEL_BARRIDO`, `senal`); correrlo dos veces da lo mismo. Va en `SPEC.md` del módulo.
- Tests con REQ-PLA-011 en el título contra PostgreSQL real: un pedido `en-curso` con `en_curso_en` más viejo que el tiempo máximo pasa a `fallido` con el motivo propio y queda auditado; uno más nuevo no cambia; un pedido que pasa a `listo` entre la lectura y el update no se toca; el tiempo máximo configurado se respeta; un valor menor que el mínimo se rechaza. Los tests existentes del barrido de `listo` y de `src/http/plugin.test.ts` (la lista de tareas sigue siendo `["exportacion.vencer-pedidos"]`) pasan sin cambios ni aflojarse.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #228 (T1-126), sesión del 2026-12-02: seguimiento (2), medio.
- REQ-PLA-011; técnico 9.2.6; ADR 0016 (pedido de exportación completa y su contrato).
- Verificado contra `origin/desarrollo` (`f24d31d`): `modulos/exportacion/src/worker.ts` (`crearTareaDeVencimiento`, cron `17 3 * * *`), `src/aplicacion/avance.ts` (`marcarEnCurso`, `en_curso_en` del último intento; `marcarFallido`; `ACTOR_DEL_VENCIMIENTO`; `LOTE_DEL_BARRIDO`; `vencerPedidos`, solo `listo`), `src/db/esquema.ts` (`en_curso_en`, `motivo_de_falla`, `fallido_en`) y `src/http/plugin.test.ts` (línea 46); `apps/worker/src/exportacion/exportacionCompleta.ts` (`VENCIMIENTO_DEL_TRABAJO_SEGUNDOS = 21_600`, `REINTENTOS_DEL_TRABAJO = 2`, `ESPERA_ENTRE_REINTENTOS_SEGUNDOS = 300`).

## Notas

- Creada por T1-219 (2026-12-02). Humana: `modulos/exportacion` maneja el pedido de la exportación completa con los datos reservados (todas sus tareas lo son) y cambia el estado de pedidos con efecto en la entrega final del técnico 9.2.6.
- Independiente de T1-221 (`apps/worker`): esa cubre el apagado ordenado y el último intento con manejador; esta, la muerte del proceso. T1-184 (misma carpeta, `lista`) ordena las fechas entre estados en la base (`fallido_en >= en_curso_en`): el barrido la cumple; si se toman a la vez, la segunda se rebasa sobre la primera.
- Plan y hecho (2026-12-09, agente autónomo):
  1. Dominio (`src/dominio/avance.ts`): `MOTIVO_EN_CURSO_SIN_TERMINAR` («el trabajo no terminó en el tiempo máximo»), `TIEMPO_MAXIMO_EN_CURSO_MS` (24 h), `TIEMPO_MINIMO_EN_CURSO_MS` (6 h 15 min, con la cita de `VENCIMIENTO_DEL_TRABAJO_SEGUNDOS` y `ESPERA_ENTRE_REINTENTOS_SEGUNDOS` de `apps/worker`, sin importarlo) y `validarTiempoMaximoEnCurso` (500 `tiempo-maximo-invalido` si es menor, no finito o no numérico).
  2. Aplicación (`src/aplicacion/avance.ts`): `fallarPedidoSinTerminar(db, id, { intentos, enCursoEn }, opciones)`, un `update` condicional sobre `estado = 'en-curso'`, el intento leído (`intentos` y `en_curso_en`, este truncado a milisegundos, la precisión de la `Date` que leyó el barrido) y `en_curso_en < ahora - tiempoMaximo`, que audita `fallar` solo si cambió la fila; y `fallarPedidosSinTerminar`, el barrido en lotes de `LOTE_DEL_BARRIDO` con la señal de corte y actor `ACTOR_DEL_VENCIMIENTO`. `vencerPedidos` no cambia.
  3. `src/worker.ts`: `crearTareaDeVencimiento({ reloj, tiempoMaximoEnCursoMs })` valida el tiempo máximo al armar la tarea y corre los dos barridos (primero `vencerPedidos`, después `fallarPedidosSinTerminar`). La lista de tareas sigue siendo `["exportacion.vencer-pedidos"]`. Sin cambios en `apps/worker`.
  4. Tests REQ-PLA-011 contra PostgreSQL real en `src/aplicacion/barridoEnCurso.test.ts` (viejo → fallido con motivo y auditoría; justo en el límite y más nuevo no cambian; dos corridas; tiempo configurado; listo y reintento entre lectura y update no se tocan; mínimo rechazado en la tarea, el barrido y el caso de uso; señal de corte y más de un lote). Los tests existentes no se tocaron. `SPEC.md` actualizado.
  5. REQ-PLA-011 queda `en-curso` (lo cierra T1-61). `pnpm verificar` en verde (422 archivos, 4268 tests).
  - La revisión de `delta4c-dev:revision` se hizo leyendo los roles de revisor en esta misma sesión: no había herramienta para lanzar subagentes.
