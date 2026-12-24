---
id: T1-363
titulo: Bienes: la espera de la cabeza de auditoría da 503 auditoria-ocupada, el intento rechazado anota la huella del almacén y no se audita lo que se guardó, y los tests de concurrencia usan barreras
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-273, T1-307]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

La segunda parte de [T1-307](T1-307-bienes-la-edicion-del-reclamo-autoriza-antes-del-candado-y-las-esperas-de-la-constatacion-tienen-tope.md), que se partió según su nota «Se puede partir» (PR #395, 2026-12-18). La #395 se queda con lo urgente:
- la edición autoriza antes del candado (medio de seguridad);
- los topes de espera (bajo 2);
- el 409 `reclamo-ocupado` escrito en el `SPEC.md`.

Acá van los bajos 3 (la parte de la cabeza de auditoría), 4, 5 y 6 de T1-307. Sus criterios se copian textuales de T1-307, sin aflojarlos (corregido el 2026-12-21 por la revisión de la #394: la primera copia había perdido precisiones). Estos son los problemas, en `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts` y `evidencias.ts`:

- **Bajo 3.** El `lock_timeout` local de `enTransaccionConTopes` vale para toda la transacción, también para la espera de la cabeza de la cadena de auditoría (`auditar` → `auditoria.tomar_cabeza()`). Esa espera sale como 409 `reclamo-ocupado`, que le dice al cliente algo falso, y además ocurre después de subir.
- **Bajo 4.** Con `huella-del-almacen-no-coincide` (502), `subirPdf` anota en `subidos` la huella enviada y no la que devolvió el almacén, que es la del objeto en COMPLIANCE.
- **Bajo 5.** `conElIntentoAuditado` audita `rechazar-…` ante cualquier error, también ante uno que llega después de un `COMMIT` confirmado. La cadena, que la CNRT lee, queda con un intento «rechazado» de un acta que sí se guardó.
- **Bajo 6.** Tres tests de concurrencia sincronizan con tiempos (`demoraMs` y un `setTimeout` de 250 ms).

## Criterio de aceptación

- **Código propio para la espera de la cabeza de auditoría (bajo 3).** Un `55P03` que no viene de la fila del reclamo ni del candado de la huella (por ejemplo, la espera de `auditoria.tomar_cabeza()` dentro de `auditar`) **no** sale como `reclamo-ocupado`. Se envuelve `auditar` dentro de las transacciones con tope y se traduce su `55P03` a 503 `auditoria-ocupada` con `Retry-After` (decisión por delegación de la sesión de revisión del 2026-12-15: se descarta devolver `lock_timeout` a su valor de sesión antes de subir, porque dejaría la espera de la cabeza sin tope y el test de la cabeza tomada no podría terminar). Queda escrito en el comentario de `enTransaccionConTopes`, en el `SPEC.md` y en el OpenAPI de las rutas de la constatación. El `Retry-After` toca `modulos/bienes/src/http/index.ts`, que también tocó T1-273 (PR #367, ya integrada): se parte de su versión.
- **El 503 `auditoria-ocupada` queda escrito.** `modulos/bienes/SPEC.md`, junto al 409 `reclamo-ocupado` que dejó T1-307: la espera de la cabeza de auditoría que vence responde 503 `auditoria-ocupada` con `Retry-After`.
- **La huella del almacén en el intento (bajo 4).** Con `huella-del-almacen-no-coincide`, la entrada de `subidos` lleva la huella que devolvió el almacén (la del objeto en COMPLIANCE) y, aparte, la calculada sobre lo recibido (por ejemplo `huella` y `huellaEnviada`). El JSDoc de `ArchivoAnotado` y la entrada del `SPEC.md` sobre el intento rechazado dicen cuál es cuál. **Cambia el assert** del test «REQ-BIE-007: si el pedido falla después de subir el acta, el PDF queda en COMPLIANCE y el intento rechazado se audita con su clave, versión, huella y el código del error, sin guardar el acta», que hoy exige la huella enviada (comentario «La huella de lo que se mandó, no la que devolvió el almacén»): el cambio se explica en la PR (la decisión es de la revisión del 2026-12-15) y ningún otro assert se toca. Lo mismo para la constancia de envío (el test «REQ-BIE-007: si registrar la comunicación de la huella falla después de subir la constancia de envío, …»), si su assert la nombra.
- **Sin intento «rechazado» de lo que se guardó (bajo 5).** Antes de auditar el intento rechazado, `conElIntentoAuditado` comprueba con la conexión raíz si lo que el pedido iba a guardar quedó guardado (la constatación con el `constatacionId` del intento, o la comunicación con el suyo). Si quedó, no audita un `rechazar-…` (el registro del acta ya está encadenado en la misma transacción que se confirmó) y el pedido responde lo que la tarea elija y documente en el `SPEC.md` (por ejemplo, el reclamo guardado, o un 5xx que no afirma que no se guardó nada); si no quedó, audita como hoy. Si la comprobación misma falla, se audita como hoy y el registro lo dice (por ejemplo `resultadoIncierto: true`).
- **Tests de concurrencia con barrera (bajo 6).** Los tests «REQ-BIE-007: dos pedidos en paralelo adjuntan un acta al mismo reclamo: …», «REQ-BIE-007: dos pedidos en paralelo adjuntan la misma acta a dos reclamos de la misma empresa: …» y «REQ-BIE-007: editar el bien de un reclamo mientras otro pedido le adjunta el acta da 422 `reclamo-inmutable`: …» dejan de depender de `demoraMs` y del `setTimeout` de 250 ms: el doble del almacén retiene la subida en una promesa que el test suelta, y el test suelta recién cuando ve, desde otra conexión, que el segundo pedido espera un candado (`pg_stat_activity` con `wait_event_type = 'Lock'` para su sesión, o `pg_locks` con `granted = false` sobre la fila o el candado de la huella), con un tope de espera que hace fallar el test si nunca llega a esperar. Sus títulos y asserts no cambian.
- **Tests nuevos** con `REQ-BIE-007` en el título, contra PostgreSQL real:
  - con la cabeza de la cadena tomada por otra transacción (`select … from auditoria.tomar_cabeza()` en una transacción abierta) más que `esperaDelCandadoMs`, el pedido que adjunta el acta **no** responde `reclamo-ocupado`: responde 503 `auditoria-ocupada` con `Retry-After`, y lo subido queda auditado como intento cuando la cabeza se suelta;
  - con un doble que confirma la transacción del acta y después lanza un error de conexión (la respuesta del `COMMIT` perdida), no queda un `rechazar-constatacion-del-reclamo` y el acta está guardada; con un fallo antes del `COMMIT`, el intento se audita como hoy.
- Ningún test existente se afloja: cambia solo el assert de la huella del bajo 4, explicado en la PR. `pnpm verificar` pasa.

## Fuentes

- [T1-307](T1-307-bienes-la-edicion-del-reclamo-autoriza-antes-del-candado-y-las-esperas-de-la-constatacion-tienen-tope.md), Objetivo y criterio (bajos 3 a 6), y su nota «Hecho (2026-12-18)» en la PR #395.
- Contrato 9.6.7 y anexo IV 7; REQ-BIE-007; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md) y ADR 0015.

## Notas

- Creada el 2026-12-18 por [T1-361](T1-361-plan-decisiones-de-la-384-y-la-391-y-adr-de-la-clave-de-idempotencia.md), al partirse T1-307 (PR #395).
- **Humana:** cambia el assert de un test existente (bajo 4) y toca la auditoría de intentos, que la CNRT lee.
- [T1-311](T1-311-bienes-la-subida-del-pdf-de-la-constatacion-se-corta-con-su-plazo-sin-reintentos-del-cliente-s3.md) depende de esta tarea por el bajo 4 (`subirPdf` y `ArchivoAnotado`).
- **Depende de T1-273** (PR #367, integrada) porque las dos tocan `modulos/bienes/src/http/index.ts`; pedido de la revisión de la #394.
- **Hecha el 2026-12-23.** Plan: tests rojos en `src/http/constatacionDelReclamo.test.ts` → `constatacionDelReclamo.ts` y `evidencias.ts` → rutas y OpenAPI → `SPEC.md`. Sin migración ni ADR.
  - **Bajo 3.** Cada candado traduce su propio `55P03`: la fila del reclamo y el candado de la huella (el de la aplicación y el del trigger), 409 `reclamo-ocupado`; la cabeza de la auditoría, 503 `auditoria-ocupada` con `Retry-After` (los segundos que esperó, redondeados hacia arriba). Cualquier otro `55P03` es un 500. El JSDoc de `enTransaccionConTopes` lo dice.
  - **Bajo 4.** Con `huella-del-almacen-no-coincide`, `archivos` lleva `huella` (la que devolvió el almacén) y `huellaEnviada` (la calculada).
  - **Bajo 5.** Si lo del pedido quedó guardado pese al error, se elige responder **201 con lo guardado** y no auditar un rechazo. Si se llegó a mandar el `COMMIT`, la comprobación espera antes la fila del reclamo, porque la base puede estar todavía confirmando. Si la comprobación falla, el intento se audita con `resultadoIncierto: true`.
  - **Bajo 6.** Los tres tests usan una barrera: la subida queda retenida hasta que se ve en `pg_stat_activity` que el otro pedido espera un candado. Sus títulos y asserts no cambiaron. Sin el candado de la huella, o sin tomar la fila, fallan (comprobado sacándolos).
  - **Único assert existente que cambió**, en `src/http/constatacionDelReclamo.test.ts`, test «REQ-BIE-007: si el pedido falla después de subir el acta, el PDF queda en COMPLIANCE y el intento rechazado se audita con su clave, versión, huella y el código del error, sin guardar el acta»: antes exigía en `archivos[0].huella` la huella de lo enviado; ahora exige ahí la que devolvió el almacén y, en `huellaEnviada`, la de lo enviado. El test de la constancia de envío no nombra la huella y no cambió.
  - Tests nuevos `REQ-BIE-007`: 8, contra PostgreSQL y MinIO reales. La pérdida de la respuesta del `COMMIT` se simula envolviendo la conexión: la transacción es real y el error lo pone el test; no se cortó una conexión de verdad.
  - Verificación: `pnpm verificar` en verde (Test Files 491 passed (491); Tests 5728 passed (5728)). La base se llamó `crm_t1_363`.
  - Revisión: hecha por el mismo agente con los criterios de los roles de código y de seguridad; en esta corrida no había subagentes, así que **no hubo revisión independiente**.
  - Límites: la auditoría del intento rechazado espera la cabeza sin tope (como antes), así que con la cabeza tomada el 503 sale recién cuando se suelta. Cuando se responde 201 después de un error, ese error no queda en el log. La confirmación y la edición del reclamo no tienen tope para la cabeza: su tope es solo para la fila (T1-307).

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** si se corta la conexión justo cuando se guarda un acta de constatación o su comunicación, la auditoría ya no dice «rechazado» de algo que sí se guardó: se mira primero y, si quedó, se responde lo guardado. Si no se puede mirar, el rechazo queda marcado como incierto. Si la auditoría está ocupada, el sistema lo dice con un aviso propio (503 `auditoria-ocupada`), en vez de culpar a otro pedido del mismo reclamo. Cambió un assert que ya existía, en `modulos/bienes/src/http/constatacionDelReclamo.test.ts` (el pedido que falla después de subir el acta): antes exigía en `huella` la del PDF enviado; ahora exige ahí la que devolvió el almacén y la del enviado aparte, en `huellaEnviada`.
- **Por qué es sensible:** la CNRT lee esa auditoría, y el acta de constatación decide si un reclamo se puede sancionar (contrato 9.6.7). Un rechazo falso pone en duda un acta válida.
- **Qué mirar:** ¿está bien que, si no se pudo comprobar, quede en la auditoría un intento rechazado con la marca `resultadoIncierto`, aunque el acta pueda estar guardada?
- **Si está mal:** se cambia en `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts` y `evidencias.ts`. Lo ya auditado no se puede corregir: queda como se escribió. Los registros anteriores a este cambio llevan en `huella` la del PDF enviado.
