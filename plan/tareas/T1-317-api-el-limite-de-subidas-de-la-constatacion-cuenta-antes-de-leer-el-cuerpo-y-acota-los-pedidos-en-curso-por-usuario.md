---
id: T1-317
titulo: API: el límite de subidas de la constatación cuenta antes de leer el cuerpo, con tope de tamaño, y acota los pedidos en curso por usuario
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-310]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión independiente de la PR #323 (T1-310, `3b566e2`, ya integrada en `desarrollo`), 2026-12-15, ítems a y b (bajos, de seguridad: agotamiento de recursos). Por decisión de la sesión de revisión, por delegación de Lorenzo, los dos van juntos a esta tarea de `apps/api`.

El límite de T1-310 (`instalarLimiteDeSubidasDeLaConstatacion` en `apps/api/src/limiteDeSubidasDeLaConstatacion.ts`) deja dos huecos sobre las dos rutas que suben el PDF de la constatación (`RUTAS_QUE_SUBEN_LA_CONSTATACION`):

1. **(a) Cuenta tarde.** El gancho es un `preHandler`: cuando responde 429, Fastify ya leyó y parseó el cuerpo entero (hasta el `bodyLimit` de la ruta, `limiteDelPdf` en `modulos/bienes/src/http/index.ts`: el tamaño máximo del PDF en base64, unos 67 MiB). Y un cuerpo que falla la validación del esquema (400) nunca llega al `preHandler`, así que no cuenta: un usuario puede mandar sin pausa cuerpos grandes inválidos y la API los lee todos a memoria. T1-310 lo dejó anotado como fuera de alcance («Fuera de alcance, anotado»).
2. **(b) El tope es por ventana, no de concurrencia.** `LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION` admite 20 pedidos cada 10 minutos, y los 20 pueden llegar juntos. Cada uno retiene la fila del reclamo y una conexión del pool hasta `PLAZO_DE_SUBIDA_MS` (15 s, `modulos/bienes/src/aplicacion/evidencias.ts`; la espera del candado es de 5 s de `lock_timeout`), y el pool de la API tiene `max: 10` (`apps/api/src/arranque.ts`, `crearPool` en `iniciarApi`): con el almacén lento, un solo usuario ocupa el pool de toda la API.

## Criterio de aceptación

- **(a) La cuenta pasa a `preParsing`.** El gancho del límite deja de ser `preHandler` y pasa a `preParsing`, que corre después del `onRequest` de la identidad (`plataforma/identidad/src/plugin.ts`, que deja `request.usuario`) y antes de leer el cuerpo. La tarea comprueba el orden con un test (no lo da por supuesto). Sigue contando por `request.usuario.id`, nunca por IP ni por un dato del cuerpo, y las dos rutas comparten la cuenta. Un pedido sin credenciales (401) o sin permiso (403) sigue sin contar.
- **(a) Los inválidos también cuentan.** Un pedido que pasa la identidad cuenta para el tope aunque después su cuerpo sea demasiado grande (413) o no pase la validación del esquema (400): la cuenta se toma en `preParsing`, antes de saber si el cuerpo es válido.
- **(a) Tope de tamaño antes de parsear.** En el mismo `preParsing`, después de contar, un pedido cuyo `Content-Length` supera el `bodyLimit` de la ruta (`request.routeOptions.bodyLimit`) se rechaza con 413 problem+json sin leer el cuerpo; sin `Content-Length` (cuerpo por partes), el flujo se corta al pasar ese mismo límite, sin juntarlo entero. El 429 del tope tampoco lee el cuerpo. Una respuesta que deja el cuerpo sin leer cierra la conexión (`Connection: close`) para que el resto del cuerpo no se tome como el pedido siguiente de una conexión persistente; la tarea dice en Notas cómo lo resolvió (cerrar, o drenar con tope) y por qué.
- **(b) Tope de pedidos en curso por usuario.** Una constante con nombre de `apps/api` (por ejemplo `MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO`, de 1 o 2 según el ítem de la revisión; la tarea elige y lo justifica en el comentario: retiene la fila y una conexión hasta 15 s, pool de 10), inyectable desde la composición como la de T1-310. El pedido que lo pasa recibe 429 problem+json con un código propio (por ejemplo `demasiadas-subidas-en-curso`) y `Retry-After`, sin leer el cuerpo, sin leer la base, sin tomar candados y sin llamar al almacén. El lugar en curso se toma en `preParsing` y se libera **una sola vez** por pedido en `onResponse` o en `onRequestAbort` (lo que pase primero; una marca en el pedido evita liberar dos veces), también si el manejador falla o el cliente corta.
- **Tests con `REQ-BIE-007` en el título**, en `apps/api`, con el plugin de bienes montado y el doble del almacén que cuenta las subidas:
  - un pedido rechazado por el tope (429) no lee el cuerpo: con el servidor escuchando en un puerto (no con `inject`, que entrega el cuerpo entero) y un cuerpo por partes que el test no termina de mandar, el 429 llega igual y la conexión se cierra;
  - un cuerpo que no pasa el esquema (400) cuenta: con el tope en N, N pedidos inválidos y el siguiente válido da 429;
  - un `Content-Length` mayor que el `bodyLimit` de la ruta da 413 sin leer el cuerpo y cuenta;
  - con el doble del almacén retenido por el test (responde cuando el test lo libera, sin `setTimeout` como sincronización), el pedido que pasa el tope en curso da 429 con su código y `Retry-After`; al liberar uno, el siguiente pasa; otro usuario no se ve afectado;
  - un pedido cortado por el cliente (`onRequestAbort`) y uno que termina con error del manejador liberan su lugar, y uno que termina bien no lo libera dos veces (el contador vuelve a 0, no a menos);
  - 401 y 403 siguen sin contar para ninguno de los dos topes.
- Los tests existentes de `apps/api/src/limiteDeSubidasDeLaConstatacion.test.ts` no cambian de título ni de asserts. Si alguno tiene que cambiar, la PR lo nombra y explica el motivo, y no se aflojan (sigue la regla de la casa). `docs/arquitectura.md` (la línea del límite de T1-310) dice dónde cuenta ahora y el tope en curso; `apps/api/src/openapi.ts` documenta la 413 y la 429 nueva en las dos rutas, sin tocar `modulos/bienes`. Nada cambia fuera de `apps/api` y `docs/arquitectura.md`. `pnpm verificar` pasa.

## Fuentes

- Revisión independiente de la PR #323 (T1-310, `3b566e2`), 2026-12-15, ítems a y b; decisión de la sesión de revisión del 2026-12-15, por delegación de Lorenzo: (a) y (b) son de seguridad (agotamiento de recursos) y van juntas a una tarea de `apps/api`.
- REQ-BIE-007; contrato 9.6.7; ADR 0015 y [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md) (COMPLIANCE no se borra); ADR 0008 (estado en memoria entre pedidos, excepción acotada de T1-310).
- `origin/desarrollo` (`442bcec`): `apps/api/src/limiteDeSubidasDeLaConstatacion.ts` (`instalarLimiteDeSubidasDeLaConstatacion`, `crearCuentaPorUsuario`, `LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION`, `RUTAS_QUE_SUBEN_LA_CONSTATACION`, `subeLaConstatacion`), `src/limiteDeSubidasDeLaConstatacion.test.ts`, `src/app.ts` (`crearApp`, opción `limiteDeSubidasDeLaConstatacion`), `src/arranque.ts` (`crearPool` con `max: 10`) y `src/openapi.ts`; `plataforma/identidad/src/plugin.ts` (el `onRequest` que deja `request.usuario`); `modulos/bienes/src/http/index.ts` (`bodyLimit: limiteDelPdf` de las dos rutas) y `src/aplicacion/evidencias.ts` (`PLAZO_DE_SUBIDA_MS`).

## Notas

- Creada el 2026-12-15 por [T1-316](T1-316-plan-seguimientos-de-las-pr-319-a-323.md).
- **Humana:** es de seguridad (agotamiento de recursos) sobre las rutas que suben a COMPLIANCE, donde lo subido no se borra, y depende de T1-310, humana (ninguna automática depende de una humana, ADR 0012 §1).
- El tope en curso es por usuario: con muchos usuarios a la vez el pool igual se puede agotar. Un tope global o una cuenta compartida entre réplicas es otra decisión (ADR), como dice T1-310 para la cuenta por ventana.
- **Fuera de alcance: las demás rutas con `bodyLimit` grande.** El ítem a de la revisión daba como alternativa una tarea sobre el consumo de memoria por cuerpos grandes en todas las rutas con `bodyLimit` grande; esta tarea queda acotada a las dos rutas de la constatación, y las demás (fotos e inventario inicial de bienes, `ambiente`, `sucesos` y `trafico`) van a [T1-319](T1-319-api-tope-comun-antes-de-parsear-para-las-rutas-con-cuerpo-grande.md), que depende de esta y reusa su gancho (ajustada por T1-316).
- **Pensar el gancho para extenderlo (ajustada por T1-316).** T1-319 le suma a este mismo gancho de `preParsing` una regla para toda ruta cuyo `request.routeOptions.bodyLimit` supera un umbral, con el tope de tamaño antes de parsear y un tope de pedidos en curso por usuario común a esas rutas (no la cuenta por ventana). Conviene que esta tarea deje el gancho como uno solo que decide por ruta qué topes aplica (por ejemplo, una lista de reglas con su predicado sobre `request.routeOptions`), con el tope de tamaño y el contador en curso como piezas reusables (el contador, con su liberación única, parametrizable por clave y por máximo), en vez de atarlos a `RUTAS_QUE_SUBEN_LA_CONSTATACION`. No cambia los criterios de esta tarea.
- Los ítems c y f de la misma revisión (el comentario de `barrer` y el test de la cota) no van acá: están en la sección e de [`plan/handoff-cierre.md`](../handoff-cierre.md). Si esta tarea reescribe `crearCuentaPorUsuario` igual puede corregir el comentario de c; f cambia un test existente y queda para una persona.
