---
id: T1-148
titulo: Exportación: pedir, aprobar, rechazar y consultar el pedido con cuatro ojos y el evento en la misma transacción
etapa: 1
modulo: modulos/exportacion
estado: hecha
depende: [T1-147, T1-86, T1-166]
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
- **El evento lleva solo `{ pedidoId }` y el módulo no encola.** El payload es exactamente `{ pedidoId }` (el esquema del contrato de T1-147 rechaza campos de más): quién pidió, quién aprobó y lo demás se leen del pedido guardado. La aprobación no encola el trabajo pg-boss: lo encola el suscriptor de `apps/worker` (T1-126), que pone `singletonKey: pedidoId` sobre la cola con política `exclusive`. Lo que le toca a esta tarea es no publicar dos veces: dos aprobaciones concurrentes del mismo pedido (dos administradores distintos de quien pidió) dejan una sola aprobación y una sola fila en el outbox, y la otra recibe 409 (test con las dos en paralelo).
- **Consultar** (`GET /exportacion/pedidos/:id` para quien pidió): devuelve el estado (pedido, aprobado, rechazado con motivo, en curso, listo, fallido con motivo o vencido) y quién lo resolvió.
- La regla de cuatro ojos del caso de uso es la de `validarCuatroOjos` con la comparación de T1-166 (`lower(btrim())`): un test aprueba con el id de quien pidió en mayúsculas o con espacios y recibe 403, igual que por SQL directo.
- REQ-PLA-011 sigue `en-curso`: esta tarea no lo pasa a `hecho` (lo cierra T1-61 con su test de punta a punta); los tests que lo cubren lo nombran en el título.
- La cuenta de quién puede qué vive en el caso de uso (con `exigir` y la regla de cuatro ojos del dominio de T1-147), además del control de la base; un test intenta aprobar el propio por el caso de uso y otro por SQL directo, y los dos fallan.

## Fuentes

- [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md); `plan/decisiones.md` (cuatro ojos, pendiente de revisar).
- Técnico 9.2.6; revisión de la PR #143.

## Notas

- Creada por T1-146 (2026-11-30). Estos criterios salían de T1-61, que ahora solo monta el plugin y prueba de punta a punta.
- Ajustada por T1-150 (2026-12-01, puntos i y j de la revisión de la PR #166): el evento lleva solo `{ pedidoId }` y quien encola con `singletonKey: pedidoId` es el suscriptor de T1-126, no esta tarea; la doble aprobación no publica dos veces; REQ-PLA-011 sigue `en-curso`.
- Para T1-61: montar `crearPluginDeExportacion({ db, ... })` en `apps/api/src/registro.ts`. Mientras T1-103 no pase `empresaConcesionaria` al verificador de la API, los tests de esta tarea arman el usuario con el rol `administracion` con los ayudantes de prueba de `@crm/identidad`, sin pasar por el verificador de `apps/api`.
- Ajustada por T1-165 (2026-12-01, revisión de la PR #184): depende de T1-166 (pedido congelado por estado y cuatro ojos sin variantes del id), que cambia el trigger y `validarCuatroOjos` que esta tarea usa.
- Hecha (T1-148, 2026-12-01). Plan: (1) reglas puras del pedido y del rechazo en el dominio; (2) casos de uso en `src/aplicacion/pedidos.ts` con test de integración; (3) rutas y esquemas en `src/http/` con test por `inject`; (4) SPEC.md y docs/arquitectura.md.
  - Dominio (`src/dominio/pedido.ts`): `validarNuevoPedido` (alcance solo `completa`, `incluyeReservados` booleano, motivo no en blanco y hasta 2000; todas las faltas en un 422) y `validarMotivoDeRechazo`.
  - Aplicación (`src/aplicacion/pedidos.ts`): `pedirExportacion`, `aprobarPedido`, `rechazarPedido`, `leerPedido` y `listarPedidos`. Cada uno exige `administracion` con `tieneRol` + `rolPermite` y rechaza a subcontratista, operador y CNRT aunque traigan el rol; `exigir` sobre el pedido y su empresa (otra empresa → 404). Aprobar y rechazar bloquean la fila (`for update`), aplican `validarCuatroOjos` y `validarTransicion` (409), actualizan, publican `exportacion.pedido-aprobado` `{ pedidoId }` (solo al aprobar) y auditan (`pedir`, `aprobar`, `rechazar` sobre `exportacion.pedido/<id>`), todo en una transacción. El módulo no encola nada.
  - Rutas (`src/http/index.ts`): `POST /exportacion/pedidos`, `GET /exportacion/pedidos` (`estado`, `despuesDe`, `limite`), `GET /exportacion/pedidos/:id`, `POST /exportacion/pedidos/:id/aprobar` y `/rechazar`, con `config.permiso: { rol: "administracion", ... }`. Sin el archivo en la respuesta (T1-149).
  - Tests: `src/aplicacion/pedidos.test.ts` (rol, cuatro ojos con variantes del id por caso de uso y por SQL directo, 404 entre empresas, 409, falla inyectada en la auditoría con un trigger temporal, dos aprobaciones en paralelo, rechazo, lectura y listado paginado) y `src/http/pedidos.test.ts` (403 de operador, subcontratista, CNRT, concesionario sin el rol y el rol solo en cada ruta; 401; 404 de otra empresa con un verificador de dos concesiones; otra sesión de quien pidió → 403; paralelo por la API). `src/http/plugin.test.ts` ahora espera las cinco rutas.
  - REQ-PLA-011 sigue `en-curso` (lo cierra T1-61).
  - Para T1-61: montar `crearPluginDeExportacion({ db })`. Un `sub` que no cumpla el `check` de formato de la base (mayúsculas) daría 500 al pedir; los de Keycloak son uuid en minúsculas.
  - Sin subagentes disponibles en la sesión: la revisión de código y seguridad se hizo con los criterios de `revisor-codigo` y `revisor-seguridad`, en la misma sesión.
