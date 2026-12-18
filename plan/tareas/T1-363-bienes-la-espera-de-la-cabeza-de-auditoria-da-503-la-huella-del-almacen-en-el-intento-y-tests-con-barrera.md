---
id: T1-363
titulo: Bienes: la espera de la cabeza de auditoría da 503 auditoria-ocupada, el intento rechazado anota la huella del almacén y no se audita lo que se guardó, y los tests de concurrencia usan barreras
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-307]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

La segunda parte de [T1-307](T1-307-bienes-la-edicion-del-reclamo-autoriza-antes-del-candado-y-las-esperas-de-la-constatacion-tienen-tope.md), que se partió según su nota «Se puede partir» (PR #395, 2026-12-18). La #395 se queda con lo urgente:
- la edición autoriza antes del candado (medio de seguridad);
- los topes de espera (bajo 2);
- el 409 `reclamo-ocupado` escrito en el `SPEC.md`.

Acá van los bajos 3 (la parte de la cabeza de auditoría), 4, 5 y 6 de T1-307. Sus criterios se copian sin aflojarlos (Objetivo y criterio de aceptación de T1-307). Estos son los problemas, en `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts` y `evidencias.ts`:

- **Bajo 3.** El `lock_timeout` local de `enTransaccionConTopes` vale para toda la transacción, también para la espera de la cabeza de la cadena de auditoría (`auditar` → `auditoria.tomar_cabeza()`). Esa espera sale como 409 `reclamo-ocupado`, que le dice al cliente algo falso, y además ocurre después de subir.
- **Bajo 4.** Con `huella-del-almacen-no-coincide` (502), `subirPdf` anota en `subidos` la huella enviada y no la que devolvió el almacén, que es la del objeto en COMPLIANCE.
- **Bajo 5.** `conElIntentoAuditado` audita `rechazar-…` ante cualquier error, también ante uno que llega después de un `COMMIT` confirmado. La cadena, que la CNRT lee, queda con un intento «rechazado» de un acta que sí se guardó.
- **Bajo 6.** Tres tests de concurrencia sincronizan con tiempos (`demoraMs` y un `setTimeout` de 250 ms).

## Criterio de aceptación

- **Código propio para la espera de la cabeza de auditoría (bajo 3).** Un `55P03` que no viene de la fila del reclamo ni del candado de la huella no sale como `reclamo-ocupado`. Es, por ejemplo, la espera de `auditoria.tomar_cabeza()` dentro de `auditar`.
  - Se envuelve `auditar` dentro de las transacciones con tope y su `55P03` se traduce a 503 `auditoria-ocupada` con `Retry-After`.
  - Es una decisión por delegación de la sesión de revisión del 2026-12-15. Se descarta devolver `lock_timeout` a su valor de sesión antes de subir.
  - Queda escrito en el comentario de `enTransaccionConTopes`, en el `SPEC.md` y en el OpenAPI de las rutas de la constatación. El `Retry-After` toca `modulos/bienes/src/http/index.ts`: si la #367 (T1-273) sigue abierta, la tarea se coordina con ella.
- **La huella del almacén en el intento (bajo 4).**
  - Con `huella-del-almacen-no-coincide`, la entrada de `subidos` lleva la huella que devolvió el almacén y, aparte, la calculada sobre lo recibido (por ejemplo `huella` y `huellaEnviada`).
  - El JSDoc de `ArchivoAnotado` y el `SPEC.md` dicen cuál es cuál.
  - **Cambia el assert** del test «REQ-BIE-007: si el pedido falla después de subir el acta, el PDF queda en COMPLIANCE y el intento rechazado se audita con su clave, versión, huella y el código del error, sin guardar el acta». Lo mismo vale para el de la constancia de envío, si su assert la nombra. El cambio se explica en la PR y no se toca ningún otro assert.
- **Sin intento «rechazado» de lo que se guardó (bajo 5).**
  - Antes de auditar el intento rechazado, `conElIntentoAuditado` comprueba con la conexión raíz si lo que el pedido iba a guardar quedó guardado. Si quedó, no audita un `rechazar-…`, y la respuesta elegida se documenta en el `SPEC.md`. Si no quedó, audita como hoy.
  - Si la comprobación misma falla, audita como hoy y el registro lo dice (`resultadoIncierto: true`).
- **Tests de concurrencia con barrera (bajo 6).** Los tres tests REQ-BIE-007 de concurrencia citados en T1-307 dejan de depender de `demoraMs` y del `setTimeout` de 250 ms.
  - El doble del almacén retiene la subida en una promesa que el test suelta.
  - El test la suelta recién cuando ve, desde otra conexión, que el segundo pedido espera un candado (`pg_stat_activity` con `wait_event_type = 'Lock'`, o `pg_locks` con `granted = false`).
  - Si el pedido nunca llega a esperar, el test falla al vencer un tope.
  - Sus títulos y asserts no cambian.
- **Tests nuevos `REQ-BIE-007`**, contra PostgreSQL real:
  - Con la cabeza de la cadena tomada por otra transacción más que `esperaDelCandadoMs`, el pedido que adjunta el acta responde 503 `auditoria-ocupada` con `Retry-After`, no `reclamo-ocupado`. Lo subido queda auditado como intento cuando la cabeza se suelta.
  - Con un doble que confirma la transacción del acta y después lanza un error de conexión, no queda un `rechazar-constatacion-del-reclamo` y el acta está guardada. Con un fallo antes del `COMMIT`, el intento se audita como hoy.
- Ningún test existente se afloja: cambia solo el assert de la huella del bajo 4, explicado en la PR. `pnpm verificar` pasa.

## Fuentes

- [T1-307](T1-307-bienes-la-edicion-del-reclamo-autoriza-antes-del-candado-y-las-esperas-de-la-constatacion-tienen-tope.md), Objetivo y criterio (bajos 3 a 6), y su nota «Hecho (2026-12-18)» en la PR #395.
- Contrato 9.6.7 y anexo IV 7; REQ-BIE-007; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md) y ADR 0015.

## Notas

- Creada el 2026-12-18 por [T1-361](T1-361-plan-decisiones-de-la-384-y-la-391-y-adr-de-la-clave-de-idempotencia.md), al partirse T1-307 (PR #395).
- **Humana:** cambia el assert de un test existente (bajo 4) y toca la auditoría de intentos, que la CNRT lee.
- [T1-311](T1-311-bienes-la-subida-del-pdf-de-la-constatacion-se-corta-con-su-plazo-sin-reintentos-del-cliente-s3.md) depende de esta tarea por el bajo 4 (`subirPdf` y `ArchivoAnotado`).
