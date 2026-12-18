---
id: T1-340
titulo: API: el reloj de recepción del cuerpo se desarma al responder y no corta la conexión keep-alive de los pedidos siguientes
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-319]
requisitos: [REQ-PLA-010]
requiere_humano: true
---

## Objetivo

Seguimiento de la sesión de revisión sobre la PR #342 (T1-319, integrada en `desarrollo`, `5bf9610`), hallazgo medio. Con un lugar tomado, `topesAntesDeParsear` le pone plazo a la recepción del cuerpo: `vigilarLaRecepcion` (`apps/api/src/topesAntesDeParsear.ts:197-236`) arma dos relojes (`sinDatosMs` y `totalMs`) y solo los apaga cuando el cuerpo vigilado termina (`flush`), se cierra o se cierra `request.raw` (`:231-232`). Si la API responde sin leer el cuerpo (por ejemplo un 415 por tipo de contenido no soportado, o cualquier respuesta que no pasa por el parser), nada de eso ocurre mientras la conexión keep-alive siga abierta: los relojes siguen armados y, al vencer, `alVencer` (`:350-355`) destruye el socket (`request.raw.socket?.destroy()`). Eso corta los pedidos siguientes que usan la misma conexión, que no tienen nada que ver con el cuerpo colgado. El lugar ya se libera en `onResponse` y `onRequestAbort` (`:366-367`); los relojes, no.

## Criterio de aceptación

- **Al responder, el reloj depende de si el cuerpo ya terminó** (`onResponse` y `onRequestAbort`, `:366-367`, además de liberar el lugar):
  - **Cuerpo completo:** si la API respondió y el cuerpo ya terminó de llegar (aunque no lo haya leído), los relojes de recepción se desarman y la conexión keep-alive sigue disponible para el pedido siguiente. La forma (guardar el `apagar` del pedido en `pendientes` o en un `WeakMap` por pedido, por ejemplo) la elige la tarea.
  - **Cuerpo incompleto:** si la API respondió pero el cuerpo todavía no terminó, la conexión no puede quedar abierta sin plazo (sería un slowloris: un 415 con el cuerpo a medio mandar retendría el socket para siempre). La tarea elige una de dos: cerrar la conexión al responder (`Connection: close` en la respuesta y destruir el socket después de enviarla), o dejar el reloj armado para que la destruya al vencer. Nunca las dos cosas a la vez sin necesidad, y nunca apagar el reloj con el cuerpo sin terminar.
- **Vencer no corta pedidos ajenos.** `alVencer` (`:350-355`) cierra la conexión solo si el cuerpo de ese pedido todavía no terminó. Si el cuerpo ya terminó, no destruye nada ni loguea «venció el plazo para recibir el cuerpo».
- **Test `REQ-PLA-010` (nuevo, en `src/topesAntesDeParsear.test.ts`), 415 con cuerpo completo:** con plazos cortos inyectados (`plazosDelCuerpo`) y un agente HTTP con keep-alive y un solo socket, un pedido con el cuerpo **completo** a una ruta con tope que la API responde sin leerlo (415) y, pasado el plazo, un segundo pedido por **la misma conexión** termina bien (200, y el test comprueba que se reusó el socket). Falla sin el arreglo (el segundo pedido se corta).
- **Test `REQ-PLA-010` (nuevo), 415 con cuerpo incompleto:** un pedido que manda solo parte del cuerpo y deja de mandar recibe el 415 y la conexión se cierra (al responder o al vencer el plazo, según lo que elija la tarea); el test comprueba que el socket termina cerrado dentro de un tiempo acotado y no queda colgado. Falla si el arreglo apaga el reloj sin cerrar la conexión.
- **Test `REQ-PLA-010` (nuevo):** un cuerpo que deja de llegar sigue cortándose al vencer el plazo, como hoy (el arreglo no apaga el reloj de un pedido que sigue recibiendo).
- **Sin cambiar los tests existentes** de `topesAntesDeParsear.test.ts` ni de `topeDeCuerposGrandes.test.ts`. Si alguno tuviera que cambiar, se lista en la PR con el antes y el después.
- `docs/arquitectura.md` (párrafo de T1-319) dice cuándo se desarma el reloj de recepción.
- `pnpm verificar` en verde.

## Fuentes

- Sesión de revisión sobre la PR #342 (T1-319), 2026-12-15, hallazgo medio.
- REQ-PLA-010; técnico 9.1 (funcionamiento 24 h).
- Código leído en `origin/desarrollo` (`ebe2311`): `apps/api/src/topesAntesDeParsear.ts` (`vigilarLaRecepcion`, `:197-236`; `alVencer`, `:350-355`; `onSend`, `onResponse` y `onRequestAbort`, `:358-367`), `src/topesAntesDeParsear.test.ts`.

## Notas

- Creada el 2026-12-16 por [T1-339](T1-339-plan-seguimientos-de-las-pr-341-a-353.md).
- **Humana:** es `apps/api` y toca los topes antes de parsear, que son de seguridad (agotamiento de recursos), como [T1-317](T1-317-api-el-limite-de-subidas-de-la-constatacion-cuenta-antes-de-leer-el-cuerpo-y-acota-los-pedidos-en-curso-por-usuario.md) y [T1-319](T1-319-api-tope-comun-antes-de-parsear-para-las-rutas-con-cuerpo-grande.md). Ninguna automática depende de ella.
- La fila de la sección e de `plan/handoff-cierre.md` sobre el `warn` de `conexion-cerrada` (#330) toca el mismo archivo: conviene mirarla al tomar esta.
- Ajustada antes de integrar (2026-12-16, sesión de revisión sobre la PR #355): el criterio original apagaba los relojes al responder siempre, y eso dejaba abierta sin plazo una conexión con el cuerpo a medio mandar (slowloris). Ahora se distingue cuerpo completo de incompleto, con un test de cada caso.
- **Hecha (2026-12-18, agente autónomo).** Plan: reproducir con un agente HTTP keep-alive de un solo socket, arreglar en `topesAntesDeParsear.ts`, documentar en `docs/arquitectura.md`. Lo que se vio al reproducir: Fastify manda el 415 antes de que el cuerpo termine de llegar (en `onResponse`, `request.raw.complete` todavía es `false`); el cuerpo llega después, pero el flujo vigilado nadie lo lee y, si pasa sus búferes (unas 2,5 veces el `highWaterMark` de omisión), su `flush` no corre y el reloj destruía el socket aunque el cuerpo ya estuviera entero. Por eso no alcanza con mirar al responder: también se mira al vencer.
  - **Arreglo:** «cuerpo completo» es `request.raw.complete` (el parser HTTP de Node vio el final del cuerpo). `vigilarLaRecepcion` devuelve su `apagar`, que el gancho guarda en un `WeakMap` por pedido; `onResponse` y `onRequestAbort`, además de liberar el lugar, desarman los relojes si el cuerpo ya llegó entero. `alVencer` no cierra nada ni loguea si el cuerpo ya llegó entero.
  - **Cuerpo incompleto al responder:** se eligió dejar el reloj armado para que cierre la conexión al vencer (no se cierra al responder ni se drena, como dice `cerrarLaConexion`).
  - **Tests nuevos** en `apps/api/src/topesAntesDeParsear.test.ts` (app mínima con `instalarTopesAntesDeParsear`, plazos de 100/200 ms): 415 con cuerpo completo y segundo pedido por el mismo socket (falla sin el arreglo: el socket no se reusa); 415 con cuerpo a medio mandar que se cierra al vencer (fallaría si se apagara el reloj al responder: el keep-alive de Fastify es de 72 s); cuerpo que deja de llegar sin respuesta, que se sigue cortando y libera el lugar. No cambió ningún test existente.
  - No se tocaron `composicion.ts`, `registro.ts` ni `registro.test.ts` (PR abierta de T1-136). La fila del `warn` de `conexion-cerrada` (#330) de `plan/handoff-cierre.md` queda fuera de alcance: es el manejador de errores de `app.ts`, otra tarea.
  - REQ-PLA-010 sigue `en-curso`: su criterio (salud, apagado, contingencia) no lo cierra esta tarea.
