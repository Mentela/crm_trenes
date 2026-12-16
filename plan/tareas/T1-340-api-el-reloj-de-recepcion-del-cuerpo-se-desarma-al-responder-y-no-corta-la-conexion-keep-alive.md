---
id: T1-340
titulo: API: el reloj de recepción del cuerpo se desarma al responder y no corta la conexión keep-alive de los pedidos siguientes
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-319]
requisitos: [REQ-PLA-010]
requiere_humano: true
---

## Objetivo

Seguimiento de la sesión de revisión sobre la PR #342 (T1-319, integrada en `desarrollo`, `5bf9610`), hallazgo medio. Con un lugar tomado, `topesAntesDeParsear` le pone plazo a la recepción del cuerpo: `vigilarLaRecepcion` (`apps/api/src/topesAntesDeParsear.ts:197-236`) arma dos relojes (`sinDatosMs` y `totalMs`) y solo los apaga cuando el cuerpo vigilado termina (`flush`), se cierra o se cierra `request.raw` (`:231-232`). Si la API responde sin leer el cuerpo (por ejemplo un 415 por tipo de contenido no soportado, o cualquier respuesta que no pasa por el parser), nada de eso ocurre mientras la conexión keep-alive siga abierta: los relojes siguen armados y, al vencer, `alVencer` (`:350-355`) destruye el socket (`request.raw.socket?.destroy()`). Eso corta los pedidos siguientes que usan la misma conexión, que no tienen nada que ver con el cuerpo colgado. El lugar ya se libera en `onResponse` y `onRequestAbort` (`:366-367`); los relojes, no.

## Criterio de aceptación

- **Los relojes se desarman al terminar el pedido.** `onResponse` y `onRequestAbort` (`:366-367`) apagan los relojes de recepción del pedido, además de liberar su lugar. La forma (guardar el `apagar` del pedido en `pendientes` o en un `WeakMap` por pedido, por ejemplo) la elige la tarea.
- **Se destruye solo si el pedido sigue recibiendo.** `alVencer` cierra la conexión solo si el pedido todavía está recibiendo su cuerpo: no hay respuesta enviada (`reply.raw.writableEnded` o el `respondido` de `onSend`) y el cuerpo no terminó. Si ya se respondió, vencer no destruye nada ni loguea «venció el plazo para recibir el cuerpo».
- **Test `REQ-PLA-010` (nuevo, en `src/topesAntesDeParsear.test.ts`) con keep-alive:** con plazos cortos inyectados (`plazosDelCuerpo`) y un agente HTTP con keep-alive y un solo socket, un pedido a una ruta con tope que la API responde sin leer el cuerpo (415) y, pasado el plazo, un segundo pedido por **la misma conexión** termina bien (200, y el test comprueba que se reusó el socket). Falla sin el arreglo (el segundo pedido se corta).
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
