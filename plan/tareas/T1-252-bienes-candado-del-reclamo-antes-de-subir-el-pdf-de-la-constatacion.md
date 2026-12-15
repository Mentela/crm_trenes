---
id: T1-252
titulo: Bienes: el candado del reclamo va antes de subir el PDF de la constatación, sin PDF huérfano en COMPLIANCE
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-175]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #248 (T1-175), sesión del 2026-12-09. En `adjuntarActaDeConstatacion` (`modulos/bienes/src/aplicacion/constatacionDelReclamo.ts`, rama `origin/tarea/T1-175`, `9ec81b5`) las comprobaciones de «una sola acta por reclamo» y de huella única se hacen sin candado, después se sube el PDF con `subirPdf` y recién entonces la transacción toma la fila del reclamo (`reclamoParaEscribir(trx, …, true)`) y vuelve a comprobar. Dos pedidos concurrentes para el mismo reclamo (o con la misma acta para dos reclamos) pasan los dos la primera comprobación y suben los dos su PDF; el segundo recibe 422 `reclamo-inmutable` (o 409), pero su PDF ya quedó en el almacén. Lo que entra en COMPLIANCE no se puede borrar ([ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md); ADR 0015): queda un PDF huérfano para siempre. `comunicarHuellaDeLaConstatacion` (mismo archivo) sube la constancia de envío con el mismo orden.

## Criterio de aceptación

- Antes de subir el PDF del acta de constatación, el pedido toma un candado por reclamo que dura hasta el final de la transacción que guarda el acta: la fila del reclamo con `SELECT … FOR UPDATE` en una transacción abierta desde la comprobación, o un candado de sesión por reclamo (`pg_advisory_lock` con una conexión propia, liberado en un `finally`), como resolvió T1-210 por línea en `modulos/red-ferroviaria/src/aplicacion/conformidades.ts` (ese archivo está en la PR #254 y entra a `desarrollo` cuando se integre; mientras tanto, leerlo en `origin/tarea/T1-210`). Además del candado del reclamo, y siempre **después** de él (orden fijo, para no trabarse), un `pg_advisory_xact_lock` por empresa y huella del acta, con la huella calculada de lo recibido: es lo que serializa dos reclamos distintos con la misma acta, que el candado del reclamo solo no frena. La comprobación de huella única va dentro de los dos candados. Los candados se toman recién después de exigir la empresa del usuario y el permiso de escritura sobre el reclamo (un pedido sin permiso no espera ni bloquea a nadie). Lo mismo para la constancia de envío de `comunicarHuellaDeLaConstatacion`.
- El orden de los pasos no cambia lo que ya se rechaza antes de subir (404, 403, 415, 413, 422 de faltas, 409 de huella repetida, 422 `reclamo-inmutable`): ninguno sube nada.
- Test de concurrencia con REQ-BIE-007 en el título: dos pedidos en paralelo adjuntan un acta al mismo reclamo; uno da 200 con el acta guardada y el otro recibe el error de siempre (422 `reclamo-inmutable`), y el almacén recibe **un solo** PDF (el doble del almacén cuenta las subidas). Otro con dos reclamos distintos de la misma empresa y la misma acta: uno se guarda, el otro da 409, el almacén recibe un solo PDF y no queda ningún intento sin auditar (si el segundo llegó a subir, su intento queda auditado; con el candado por huella no debería llegar a subir).
- Si el pedido falla **después** de subir (falla la transacción, el índice único frena la inserción por otra vía), lo subido queda en COMPLIANCE y se audita el intento rechazado en su propia transacción (por ejemplo acción `rechazar-constatacion-del-reclamo`, con clave, versión y huella del archivo y el código del error), como el `rechazar-conformidad-de-correcciones` de T1-210. Test con REQ-BIE-007 en el título que fuerza el fallo después de subir y encuentra el registro del intento.
- Los tests de T1-175 siguen pasando sin aflojarse. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #248 (T1-175), 2026-12-09.
- Contrato 9.6.7 y anexo IV 7 (acta de constatación de la AC); REQ-BIE-007; ADR 0017 (A + D) y ADR 0015 (COMPLIANCE, sin borrado).
- Modelo resuelto: T1-210 (PR #254, todavía no integrada: `origin/tarea/T1-210`), candado de sesión por línea y auditoría del intento rechazado.
- Verificado contra `origin/tarea/T1-175` (`9ec81b5`): `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts` (`reclamoParaEscribir` con `bloquear`, líneas 74 a 79; `adjuntarActaDeConstatacion`, líneas 151 a 235, `subirPdf` en la 175 antes de `enTransaccion`; `comunicarHuellaDeLaConstatacion`, `subirPdf` en la 340).

## Notas

- Creada por T1-251 (2026-12-09).
- `requiere_humano: true`: toca qué entra en el almacén COMPLIANCE (no se borra) y depende de T1-175, humana.
- Depende de T1-175 porque cambia el código que entra con ella.

### Plan e implementación (2026-12-15)

1. Tests primero, en `modulos/bienes/src/http/constatacionDelReclamo.test.ts` (REQ-BIE-007 en el título): el doble del almacén puede demorar cada subida (para que los dos pedidos lleguen juntos a la comprobación) o devolver otra huella (fallo después de subir). Cuatro tests nuevos: dos pedidos en paralelo al mismo reclamo (201 y 422 `reclamo-inmutable`, una sola subida); la misma acta en paralelo a dos reclamos de la empresa (201 y 409, una sola subida, cada clave subida con su registro de auditoría); el fallo después de subir el acta (502, el acta no se guarda, `rechazar-constatacion-del-reclamo` con clave, versión, huella de lo mandado, tamaño y `{ codigo, estado }` del error, el PDF sigue en el almacén y un reintento adjunta); y lo mismo para la constancia de envío (`rechazar-comunicacion-de-la-constatacion`). Los cuatro fallaban antes del cambio; los 13 de T1-175 siguen igual.
2. `constatacionDelReclamo.ts`: `adjuntarActaDeConstatacion` y `comunicarHuellaDeLaConstatacion` autorizan sin candado (empresa y `exigir` escribir: 404/403) y validan (415/413/422) antes de abrir la transacción; ya en ella, la fila del reclamo `FOR UPDATE`, después (orden fijo) `pg_advisory_xact_lock` por empresa y huella del acta (solo el acta: la constancia de envío no es única), y recién ahí `reclamo-inmutable`/`constatacion-sin-acta`, la huella única (409), el almacén (503), la subida y el guardado, todo hasta el commit. Se eligió la transacción abierta desde la comprobación (una de las dos variantes del criterio) y no el `pg_try_advisory_lock` de T1-210: el criterio pide que el segundo pedido espere y reciba el error de siempre, no un 409 `carga-en-curso`. `conElIntentoAuditado` audita en la conexión raíz, después del rollback, lo que `subirPdf` anotó en `subidos`; si esa auditoría falla, prevalece el error del pedido con `falloDeLaAuditoria`. Las dos funciones exigen la conexión raíz (`deps.db` no puede ser una transacción), como T1-258.
3. `evidencias.ts`: `subirPdf` recibe `subidos` opcional y anota lo guardado apenas el almacén responde, antes de comprobar la huella (las actas del inventario no cambian).
4. `reclamos.ts`: con `bloquear`, `reclamoPorId` toma la fila en una sentencia y lee el reclamo en otra. Lo destapó el primer test: en READ COMMITTED, si `FOR UPDATE` esperó, la misma sentencia vuelve a leer la fila del reclamo pero ve el acta (otra tabla) como antes de la espera, y el segundo pedido llegaba a subir y chocaba con el índice único (409 en vez de 422). Arregla también la carrera equivalente de `confirmarConstatacion`. La edición del reclamo no usaba `reclamoPorId` y seguía expuesta (revisión de la PR #314): ver el punto 6.
5. `docs/arquitectura.md`: una entrada nueva con el patrón y el ejemplo.

Costo aceptado: mientras sube el PDF, la transacción y su conexión del pool quedan abiertas, y un segundo pedido del mismo reclamo (o de la misma acta) espera con su conexión. Es lo que pide el criterio (que espere y dé el error de siempre); si con carga real molesta, la alternativa es la de T1-210 (candado de sesión que no espera y 409 `carga-en-curso`).

Verificación: `DATABASE_URL=…/crm_t1_252 pnpm verificar` en verde (454 archivos, 4807 tests). Revisión: no había herramienta de subagentes en la sesión; la hice yo con los criterios de `revisor-codigo` y `revisor-seguridad` del plugin (sin problemas críticos ni altos abiertos). Sin pantallas: no hay e2e.

### Revisión de la PR #314 (2026-12-15)

6. `subirPdf` anota la clave y la huella intentadas (`version: null`, `sinConfirmar: true`) también cuando `almacen.subir` lanza o no responde a tiempo, y el intento se audita igual: el objeto pudo quedar en COMPLIANCE (respuesta perdida, o el reintento del SDK recibió el 412 de `IfNoneMatch`). El 502 `archivo-no-subido` ya no afirma «No se registró nada».
7. Topes para que un almacén lento no agote el pool de la API: `lock_timeout` local de la transacción (`esperaDelCandadoMs`, 5 s por omisión) para quien espera la fila del reclamo o el candado de la huella, con 409 `reclamo-ocupado`; y un plazo a la respuesta del almacén (`subidaMs`, 15 s por omisión) con 504 `subida-sin-respuesta`. Los dos en `deps.plazosDeLasCargas`. Sin rate limit por usuario: va en `apps/api`, fuera de este módulo.
8. `editarReclamo` toma la fila y lee el reclamo en sentencias aparte (`reclamoPorId` con `bloquear`): mover el bien mientras se adjunta el acta da 422 `reclamo-inmutable` (antes, 500 del trigger de la base).
