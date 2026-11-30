---
id: T1-148
titulo: Exportación: pedir, aprobar, rechazar y consultar el pedido con cuatro ojos y el evento en la misma transacción
etapa: 1
modulo: modulos/exportacion
estado: lista
depende: [T1-147, T1-86]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Los casos de uso y las rutas del pedido de exportación completa que usan las personas, en el plugin del módulo (ADR 0016): pedir, aprobar, rechazar, consultar y listar los pendientes de aprobación. La aprobación hace correr el trabajo publicando `exportacion.pedido-aprobado` por outbox en su misma transacción.

## Criterio de aceptación

- Toda escritura pasa por `src/aplicacion/`, en una transacción que audita (quién, cuándo, empresa, pedido) y, si corresponde, publica el evento (outbox). Ninguna ruta escribe la tabla directo.
- Todas las rutas exigen el rol `administracion` de T1-86 con su chequeo explícito (no alcanza `config.permiso` de leer); el usuario y la empresa salen siempre del token, nunca del cuerpo ni de la ruta. Un operador, un subcontratista o la CNRT reciben 403 en cada ruta (test de integración con cada uno).
- **Pedir** (`POST /exportacion/pedidos`): registra el pedido en estado `pedido`, con alcance, si incluye los reservados y motivo; no publica nada ni encola nada.
- **Leer antes de aprobar:** otra persona con rol `administracion` de la misma empresa lista los pedidos pendientes (`GET /exportacion/pedidos?estado=pedido`) y lee el pedido completo (`GET /exportacion/pedidos/:id`): alcance, si incluye los reservados, motivo, quién lo pidió y cuándo. Un administrador de otra empresa recibe 404. El manifiesto y la descarga son solo de quien lo pidió (T1-149).
- **Aprobar** (`POST /exportacion/pedidos/:id/aprobar`) y **rechazar** (`POST /exportacion/pedidos/:id/rechazar`, con motivo obligatorio): solo un administrador de la misma empresa distinto de quien pidió. Quien pidió recibe 403 al aprobar o rechazar el propio, también con otra sesión o un token nuevo (la comparación es por usuario, no por sesión). Un pedido que ya no está en `pedido` da 409. Aprobación, rechazo y su autor quedan auditados.
- **Evento en la misma transacción:** la aprobación publica `exportacion.pedido-aprobado` `{ pedidoId }` (contrato de T1-147) con `publicar` de `@crm/eventos` dentro de la transacción que cambia el estado. Tests: después de aprobar hay exactamente una fila en el outbox con ese tipo y ese `pedidoId`; si la transacción falla después de publicar (error inyectado en la auditoría), no queda ni el estado `aprobado` ni la fila del outbox; un rechazo no publica nada.
- **Consultar** (`GET /exportacion/pedidos/:id` para quien pidió): devuelve el estado (pedido, aprobado, rechazado con motivo, en curso, listo, fallido con motivo o vencido) y quién lo resolvió.
- La cuenta de quién puede qué vive en el caso de uso (con `exigir` y la regla de cuatro ojos del dominio de T1-147), además del control de la base; un test intenta aprobar el propio por el caso de uso y otro por SQL directo, y los dos fallan.

## Fuentes

- [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md); `plan/decisiones.md` (cuatro ojos, pendiente de revisar).
- Técnico 9.2.6; revisión de la PR #143.

## Notas

- Creada por T1-146 (2026-11-30). Estos criterios salían de T1-61, que ahora solo monta el plugin y prueba de punta a punta.
- Para T1-61: montar `crearPluginDeExportacion({ db, ... })` en `apps/api/src/registro.ts`. Mientras T1-103 no pase `empresaConcesionaria` al verificador de la API, los tests de esta tarea arman el usuario con el rol `administracion` con los ayudantes de prueba de `@crm/identidad`, sin pasar por el verificador de `apps/api`.
