---
id: T1-319
titulo: API: tope común antes de parsear para todas las rutas con cuerpo grande (tamaño y pedidos en curso por usuario), con el gancho de T1-317
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-317]
requisitos: [REQ-PLA-010]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión independiente de la PR #323 (T1-310, `3b566e2`, ya integrada en `desarrollo`), 2026-12-15, ítem a, la parte que [T1-317](T1-317-api-el-limite-de-subidas-de-la-constatacion-cuenta-antes-de-leer-el-cuerpo-y-acota-los-pedidos-en-curso-por-usuario.md) no cubre. Por decisión de la sesión de revisión del 2026-12-15, por delegación de Lorenzo, pasa de la sección e de [`plan/handoff-cierre.md`](../handoff-cierre.md) a tarea, como seguridad (agotamiento de recursos).

Las rutas con `bodyLimit` grande que no son de la constatación leen y parsean el cuerpo entero antes de validar, sin tope de pedidos en curso: un usuario autenticado puede mandar sin pausa, y en paralelo, cuerpos grandes, válidos o no, y la API los junta en memoria. Anterior a la #323. Verificado en `7c9107e` (rama de T1-316, mismo código que `desarrollo` en esos archivos):

- **Bienes:** las fotos de las observaciones, `bodyLimit: limiteDeLasFotos` en `modulos/bienes/src/http/index.ts:534` (`POST …/observaciones`) y `:583` (`POST …/observaciones/:id/fotos`), del tamaño máximo de archivo en base64 por foto, hasta 10 fotos por pedido (`aplicacion/conciliacionDeFotos.ts:43`); y las dos del inventario inicial con `bodyLimit: limiteDelPdf`, `index.ts:776` (`…/inventarios-iniciales/:id/acta`) y `:804` (`…/:id/comunicaciones`), que no están en `RUTAS_QUE_SUBEN_LA_CONSTATACION` (la fila de la sección e no las nombraba; aparecieron al verificar las citas).
- **Ambiente:** `LIMITE_DEL_CUERPO` de `modulos/ambiente/src/http/*.ts`, de 64 a 128 MiB (`remediaciones.ts:40`, 128 MiB; `inspecciones.ts:62`, `index.ts:70`, `pasivosDetectados.ts:37` e `incidentes.ts:40`, 96 MiB; `presentaciones.ts:13`, `residuos.ts:64`, `documentos.ts:63` y `pedidos.ts:42`, 64 MiB).
- **Sucesos:** `modulos/sucesos/src/http/evidencias.ts:44` e `investigacion.ts:64`, 64 MiB.
- **Tráfico:** `modulos/trafico/src/http/index.ts:42`, el máximo de bytes en base64 más 64 KiB.

## Decisión: se reusa el gancho de `preParsing` de T1-317, no la cuenta por ventana

Un solo mecanismo, no dos: el gancho de `preParsing` de la raíz que deja T1-317 en `apps/api` se extiende con una regla más, para toda ruta con cuerpo grande. De lo de T1-317 se reusan el **tope de tamaño antes de parsear** y el **tope de pedidos en curso por usuario** (con su liberación única en `onResponse` u `onRequestAbort`); **no** se reusa la cuenta por ventana (20 cada 10 minutos). Motivos:

- Lo que agota la memoria es cuántos cuerpos grandes se leen **a la vez**, no cuántos por ventana: los 20 de una ventana pueden llegar juntos. Con el tope en curso, lo que un usuario retiene en memoria queda acotado por `en curso × bodyLimit`, sea cual sea la ruta; la ventana no da esa cota.
- La ventana de T1-310 está pensada para COMPLIANCE, donde lo subido no se borra (ADR 0015 y 0017). En las otras rutas hay cargas legítimas seguidas (las evidencias de una inspección, las fotos de una recorrida, los partes de tráfico): una ventana las cortaría sin proteger la memoria.
- El tope en curso ya es estado en memoria del proceso autorizado por T1-317 (excepción acotada al ADR 0008, como la de T1-310); extenderlo a más rutas es la misma excepción, no una nueva. Si al implementar resultara otra cosa (por ejemplo, un tope global o compartido entre réplicas), es ADR y la tarea pasa a `bloqueada`.

## Criterio de aceptación

- **Un solo gancho.** La regla nueva vive en el gancho de `preParsing` de T1-317 (o en el módulo de `apps/api` en que T1-317 lo haya dejado), sin un segundo `addHook("preParsing", …)` para lo mismo. Las rutas de la constatación siguen con sus topes de T1-317 (ventana y en curso propio) y además cuentan para el común: la memoria es una sola.
- **Qué rutas alcanza, sin tocar los módulos.** La regla se aplica a toda ruta cuyo `request.routeOptions.bodyLimit` supera una constante con nombre de `apps/api` (por ejemplo `UMBRAL_DE_CUERPO_GRANDE`, igual al `bodyLimit` de omisión de la app, 1 MiB, salvo que la tarea justifique otro), leído en el gancho: las rutas de arriba ya declaran su `bodyLimit`, así que no hace falta marca en su `config` ni tocar `modulos/*`. Un test recorre las rutas montadas (`onRoute` o `printRoutes`) y compara las alcanzadas con una **lista exacta** esperada (método y ruta, las de arriba), no con «al menos estas»: una ruta nueva que pase el umbral, o una con un `bodyLimit` propio apenas mayor que el de omisión, hace fallar el test hasta que se la sume a la lista a sabiendas; y una ruta sin `bodyLimit` propio no queda alcanzada. Si `routeOptions.bodyLimit` no estuviera disponible en `preParsing` con el Fastify del repo (5.x), la tarea no toca los módulos: lo dice en Notas, pasa a `bloqueada` y nombra las tareas de módulo que harían falta (una por módulo: `modulos/bienes`, `modulos/ambiente`, `modulos/sucesos` y `modulos/trafico`, para poner una marca en el `config` de esas rutas), sin crearlas.
- **Tope de tamaño antes de parsear.** Como en T1-317: un `Content-Length` mayor que el `bodyLimit` de la ruta da 413 problem+json sin leer el cuerpo; sin `Content-Length` (cuerpo por partes) el flujo se corta al pasar ese límite, sin juntarlo entero; la respuesta que deja el cuerpo sin leer cierra la conexión (`Connection: close`), como resuelva T1-317.
- **Tope de cuerpos grandes en curso por usuario.** Una constante con nombre de `apps/api` (por ejemplo `MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO`; la tarea elige el valor y lo justifica en el comentario con el `bodyLimit` mayor, 128 MiB, y el pool de 10 de `crearPool`), inyectable desde la composición como las de T1-310 y T1-317. Cuenta por `request.usuario.id`, nunca por IP ni por un dato del cuerpo, y se comparte entre todas las rutas alcanzadas. El pedido que lo pasa recibe 429 problem+json con un código propio (por ejemplo `demasiados-cuerpos-grandes-en-curso`) y `Retry-After`, sin leer el cuerpo ni llamar al manejador. El lugar se toma en `preParsing` y se libera una sola vez por pedido en `onResponse` u `onRequestAbort`, también si el manejador falla o el cliente corta. Un pedido sin credenciales (401) o sin el rol de la ruta (403), que la identidad rechaza en `onRequest` (`plataforma/identidad/src/plugin.ts`, antes de `preParsing`), no cuenta. Un 403 o 404 que el módulo decide después de parsear porque depende del cuerpo (por ejemplo, el alcance por la `linea` del cuerpo en la `preValidation` de `modulos/trafico/src/http/index.ts:70`) sí ocupa su lugar mientras dura, porque el cuerpo ya se leyó; se libera como cualquier otro.
- **Tests con `REQ-PLA-010` en el título**, en `apps/api`, con al menos un plugin de módulo montado (el de sucesos o el de ambiente, además del de bienes que ya monta T1-317) y el servidor escuchando en un puerto cuando el test necesita que el cuerpo no se lea (no con `inject`, que entrega el cuerpo entero):
  - en una ruta de otro módulo (por ejemplo `POST` de evidencias de sucesos), un `Content-Length` mayor que su `bodyLimit` da 413 sin leer el cuerpo y la conexión se cierra;
  - en esa ruta, un cuerpo por partes que pasa el límite se corta sin juntarlo entero;
  - con un manejador retenido por el test (un doble que responde cuando el test lo libera, sin `setTimeout` como sincronización), el pedido de un usuario que pasa el tope en curso da 429 con su código y `Retry-After`, aunque los pedidos en curso sean de rutas distintas (fotos de bienes y evidencias de sucesos); al liberar uno, el siguiente pasa; otro usuario no se ve afectado;
  - un pedido cortado por el cliente y uno que termina con error del manejador liberan su lugar, y uno que termina bien no lo libera dos veces (el contador vuelve a 0, no a menos);
  - en rutas de otros módulos (no solo la constatación): sin credenciales da 401 y sin el rol da 403, y ninguno toma lugar en el tope en curso (con el tope lleno de un usuario, otro pedido suyo sin el rol sigue dando 403, no 429); una ruta sin `bodyLimit` propio no pasa por el tope;
  - el recorrido de rutas del criterio anterior, con la lista exacta.
- Los tests de T1-310 y T1-317 (`apps/api/src/limiteDeSubidasDeLaConstatacion.test.ts` y los que sume T1-317) no cambian de título ni de asserts; si alguno tuviera que cambiar, la PR lo nombra y explica el motivo, sin aflojarlo. `docs/arquitectura.md` (la línea del límite de T1-310 y T1-317) dice que el gancho alcanza a toda ruta con cuerpo grande y con qué topes; `apps/api/src/openapi.ts` documenta la 413 y la 429 nueva en las rutas alcanzadas, sin tocar los módulos. Nada cambia fuera de `apps/api` y `docs/arquitectura.md`. `pnpm verificar` pasa.

## Fuentes

- Revisión independiente de la PR #323 (T1-310, `3b566e2`), 2026-12-15, ítem a (la alternativa de una tarea sobre el consumo de memoria por cuerpos grandes en todas las rutas con `bodyLimit` grande); decisión de la sesión de revisión del 2026-12-15, por delegación de Lorenzo: pasa a tarea de `apps/api`, de seguridad (agotamiento de recursos), que comparte el mecanismo de T1-317.
- REQ-PLA-010 (Técnico 9.2.2 y 9.2.3: funcionamiento 24 h); ADR 0008 (estado en memoria entre pedidos, excepción acotada de T1-310 y T1-317); ADR 0015 y 0017.
- Código en `7c9107e`: `modulos/bienes/src/http/index.ts` (`:534`, `:583`, `:776`, `:804`), `modulos/bienes/src/http/fotos.ts` (`limiteDeLasFotos`), `modulos/ambiente/src/http/*.ts` (`LIMITE_DEL_CUERPO`), `modulos/sucesos/src/http/evidencias.ts:44` e `investigacion.ts:64`, `modulos/trafico/src/http/index.ts:42`; `apps/api/src/limiteDeSubidasDeLaConstatacion.ts`, `src/app.ts` (`crearApp`, sin `bodyLimit` propio: rige el de omisión) y `src/arranque.ts` (`crearPool` con `max: 10`).

## Notas

- Creada el 2026-12-15 por [T1-316](T1-316-plan-seguimientos-de-las-pr-319-a-323.md), por decisión de la sesión de revisión (por delegación de Lorenzo): era la fila de la sección e de [`plan/handoff-cierre.md`](../handoff-cierre.md) «las demás rutas con `bodyLimit` grande sin tope antes de parsear», que se saca de ahí.
- **Humana:** es de seguridad (agotamiento de recursos), alcanza rutas que suben a COMPLIANCE (como las fotos de bienes) y depende de T1-317, humana (ninguna automática depende de una humana, ADR 0012 §1).
- **Requisito:** REQ-PLA-010 (disponibilidad: funcionamiento 24 h) es el que cubre que un solo usuario no deje sin memoria a la API para todos. No se usa REQ-BIE-007, el de T1-310 y T1-317, porque es de la constatación del reclamo y estas rutas son de cuatro módulos; los tests de T1-317 siguen con el suyo. El requisito no pasa a `hecho` por esta tarea: su criterio (salud, apagado prolijo, contingencia) es otro.
- **Un solo módulo:** el gancho lee `request.routeOptions.bodyLimit`, que las rutas ya declaran; por eso no hace falta tocar `modulos/*`. Solo si eso fallara harían falta tareas de módulo (ver el criterio), y entonces se abren aparte.
- **Acta y comunicaciones del inventario inicial (`index.ts:776` y `:804`):** suben PDF a COMPLIANCE (ADR 0017, A + D) y quedan con el tope de tamaño y el de en curso, **sin** cuenta por ventana. Es decidido, no omitido: esta tarea es de memoria, y la cuenta por ventana de T1-310 responde al crecimiento de COMPLIANCE en la constatación (ADR 0015 y 0017; T1-252). Si se quisiera una ventana también para el inventario inicial, es otra tarea, que no se abre acá.
- El tope es por usuario y por proceso: con muchos usuarios a la vez, o varias réplicas, la memoria igual puede crecer. Un tope global o compartido entre réplicas es ADR, como dicen T1-310 y T1-317.
