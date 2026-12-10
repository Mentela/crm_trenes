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
- Correcciones de la revisión de la PR #261 (2026-12-10, por delegación de Lorenzo; fila en plan/decisiones.md, «Aceptadas por delegación»):
  1. (Medio) `TIEMPO_MINIMO_EN_CURSO_MS` pasa de 6 h 15 min a 8 h. Verificado en `node_modules` (pg-boss 12.38.1, `failJobs` en `dist/plans.js` y `dist/manager.js`): la espera al reintento es `retryDelay * (2^n / 2 + 2^n / 2 * random())` con `n = retry_count + 1`, o sea de 5 a 10 min antes del segundo intento y de 10 a 20 min antes del tercero (no 5 y 10 fijos), y el worker toma de a un trabajo (`batchSize: 1`), así que un reintento puede esperar en cola. Cita corregida en `src/dominio/avance.ts`, `src/worker.ts`, `src/aplicacion/avance.ts` y `SPEC.md`. El criterio de arriba que dice «6 h 15 min» queda superado por esta decisión. Tests: el valor esperado del mínimo cambia (8 h); se sigue probando que el mínimo menos 1 ms (y 6 h 20 min) se rechaza y que el mínimo se acepta; «el tiempo máximo configurado se respeta» usa 12 h de corte, 13 h (no falla) y 9 h (falla), porque 7 h ya no es válido.
  2. (Bajo) La carrera «un reintento retomó entre la lectura y el update» ahora discrimina: el reintento retomado también supera el tiempo máximo (antes lo salvaba la guarda `en_curso_en < límite`), y dos pruebas más aíslan cada guarda (reintento con reloj atrasado: mismo `en_curso_en`, otro `intentos`; intento leído con los mismos `intentos` y otro `en_curso_en`). Comprobado quitando las guardas del `update` de `fallarPedidoSinTerminar` y restaurándolas: sin la de `intentos`, 1 rojo; sin la de `en_curso_en`, 1 rojo; sin las dos, 3 rojos; restaurado, 13 verdes.
  3. (Bajo) Tope de 30 días (`TIEMPO_TOPE_EN_CURSO_MS`) en `validarTiempoMaximoEnCurso`: un valor mayor falla al armar la tarea (`crearTareaDeVencimiento`), no en cada corrida; 30 días justos se aceptan y la tarea corre. Test REQ-PLA-011 nuevo; comprobado que quitar la condición del tope lo pone en rojo.
  4. `pnpm verificar` en verde después de las correcciones (422 archivos, 4271 tests).
- Segunda revisión de la PR #261 (2026-12-10): 8 h no cubría la cola. La política `exclusive` es única por pedido y el worker toma de a un trabajo, así que el último reintento puede esperar detrás de un trabajo de otro pedido (hasta 6 h): 6 h + 1 min de detección (`superviseIntervalSeconds`) + 20 min + 6 h + 1 min = 12 h 22 min. `TIEMPO_MINIMO_EN_CURSO_MS` pasa a 13 h; citas corregidas en `src/dominio/avance.ts`, `src/worker.ts`, `src/aplicacion/avance.ts`, `SPEC.md` y plan/decisiones.md, que ahora dicen que la espera en cola no tiene cota (con dos o más trabajos adelante, ni 13 h ni las 24 h por omisión alcanzan: límite conocido). Tests: el mínimo esperado es 13 h; se rechazan también 12 h 22 min y 8 h; «el tiempo máximo configurado se respeta» usa 20 h de corte, 21 h (no falla) y 14 h (falla), porque 9 h ya no es válido.
