---
id: T1-310
titulo: API: límite de frecuencia por usuario de las dos rutas que suben el PDF de la constatación del reclamo, con 429
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-252]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Ítem fuera de módulo de la revisión de la PR #314 (T1-252), sesión de revisión del 2026-12-15 (ítem c). Las dos rutas de `modulos/bienes` que suben un PDF de la constatación del reclamo al almacén COMPLIANCE, donde lo subido no se borra (ADR 0015 y ADR 0017):

- `POST /bienes/reclamos/:id/constatacion` (`adjuntarActaDeConstatacion`);
- `POST /bienes/reclamos/:id/constatacion/comunicaciones` (`comunicarHuellaDeLaConstatacion`);

no tienen límite de frecuencia por usuario. Con T1-252 cada pedido corre con la fila del reclamo y una conexión del pool tomadas hasta 15 s (`PLAZO_DE_SUBIDA_MS`), y un usuario con permiso de escritura sobre reclamos puede repetirlas sin pausa: ocupa el pool de toda la API y, si un fallo después de subir se repite, apila PDF en COMPLIANCE. La sesión de revisión lo asignó a `apps/api` (el límite va donde se montan las rutas, sin tocar `modulos/bienes`).

## Criterio de aceptación

- **Tope por usuario y ventana**, en `apps/api`, para esas dos rutas (método y camino con el prefijo `/bienes` con que `src/registro.ts` monta el plugin de bienes): una constante de `apps/api` (por ejemplo `LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION = { pedidos, ventanaMs }`) con un comentario que cite el motivo (ADR 0015 y 0017: COMPLIANCE no se borra; T1-252: cada pedido retiene la fila y una conexión), inyectable desde la composición para los tests. Se cuenta por usuario autenticado (`request.usuario.id`), nunca por IP ni por un dato del cuerpo, y las dos rutas comparten la cuenta.
- **Dónde y cuándo:** un gancho de Fastify (`preHandler` u `onRoute` que lo agregue a esas dos rutas) que corre **después** de la autenticación y **antes** del manejador del módulo: un pedido rechazado por el tope no lee la base, no toma ningún candado y no llama al almacén. Un pedido sin credenciales sigue dando 401 sin contar. El gancho no importa nada de `modulos/bienes` salvo `@crm/bienes/contratos` si hiciera falta.
- **Cuenta en memoria del proceso**, salvo que la tarea encuentre en `apps/api` o en `plataforma/` un límite de frecuencia reutilizable sin dependencia nueva. Con varios procesos de la API cada uno cuenta lo suyo: queda en Notas y en `docs/arquitectura.md`, como el límite de turnos de `verificarParaTerceros` (`plan/decisiones.md`, «Pendientes de revisar»). Si hace falta una dependencia nueva (por ejemplo `@fastify/rate-limit`) o una cuenta compartida entre procesos, es una decisión de arquitectura: ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada`. La memoria de la cuenta tiene cota (entradas vencidas que se descartan) y no crece con usuarios inactivos.
- **429 con problem+json:** un `ErrorDeDominio` con estado 429 y código propio (por ejemplo `demasiadas-subidas-de-la-constatacion`), por `src/problema.ts`, con el header `Retry-After` en segundos hasta que se libere la ventana. La respuesta 429 queda en el OpenAPI de las dos rutas si `apps/api` puede sumarla sin tocar `modulos/bienes` (`src/openapi.ts`); si no, se anota en Notas y se abre una tarea de `modulos/bienes` para el esquema.
- Tests con `REQ-BIE-007` en el título, en `apps/api`, con el plugin de bienes montado y un doble del almacén que cuenta las subidas: por debajo del tope pasa; en el tope pasa y el siguiente da 429 con el código, `application/problem+json` y `Retry-After`, sin subida nueva al almacén y sin sentencia nueva en la base (por ejemplo, sin registro nuevo en `auditoria.registro` ni fila nueva de la constatación); las dos rutas suman a la misma cuenta; otro usuario no se ve afectado; con el reloj inyectado, la ventana vencida vuelve a admitir; un pedido sin credenciales da 401 y no cuenta.
- Nada cambia fuera de `apps/api`. `pnpm verificar` pasa.

## Fuentes

- Mensaje de la sesión de revisión del 2026-12-15 sobre las PR #314 a #316 (ítem c: «rate limit por usuario en las dos rutas de constatación (apps/api)»).
- REQ-BIE-007; contrato 9.6.7; ADR 0015 y [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md).
- `origin/tarea/T1-252` (`17cac1c`): `modulos/bienes/src/http/index.ts` (las rutas de `CONSTATACION` y `${CONSTATACION}/comunicaciones`), `src/aplicacion/constatacionDelReclamo.ts` y `src/aplicacion/evidencias.ts` (`PLAZO_DE_SUBIDA_MS`). `origin/desarrollo` (`05e0220`): `apps/api/src/registro.ts` (montaje de bienes con prefijo `/bienes`), `src/problema.ts` y `src/openapi.ts`.
- Antecedente: [T1-273](T1-273-bienes-limite-de-frecuencia-de-las-cargas-de-fotos-de-las-observaciones-por-usuario.md) (límite de las fotos de bienes, en el módulo y contado en la base).

## Notas

- Creada el 2026-12-15 por [T1-306](T1-306-plan-seguimientos-de-las-pr-314-a-316.md).
- **Humana:** depende de T1-252 (humana; ninguna automática depende de una humana, ADR 0012 §1) y acota qué entra en el almacén COMPLIANCE, que no se borra. Depende de T1-252 porque los tests prueban el límite sobre las rutas con los candados que trae la #314.
- A diferencia de T1-273, el rechazo por el tope no se audita: `apps/api` no escribe en la cadena por un módulo. Si se quiere auditado, es un cambio en `modulos/bienes` (otra tarea).
- **Plan (2026-12-15, agente autónomo):** (1) tests de integración en `apps/api` con `crearApp`, el plugin de bienes montado con `montarBajoSuPrefijo`, la base efímera migrada (crm_app) y un doble del almacén que cuenta las subidas; (2) `src/limiteDeSubidasDeLaConstatacion.ts` con la constante, la cuenta por usuario y el `preHandler`; (3) opción en `crearApp` y la 429 en `openapi.ts`; (4) línea en `docs/arquitectura.md`.
- **Hecho:** `apps/api/src/limiteDeSubidasDeLaConstatacion.ts`: `LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION = { pedidos: 20, ventanaMs: 10 min }` (comentario con ADR 0015 y 0017 y T1-252), `RUTAS_QUE_SUBEN_LA_CONSTATACION` (`POST /bienes/reclamos/:id/constatacion` y `…/constatacion/comunicaciones`, comparten la cuenta), `crearCuentaPorUsuario` (ventana deslizante en memoria: a lo sumo `pedidos` instantes por usuario; los vencidos se descartan al consultar al usuario y, una vez por ventana, en un barrido de todos, así un usuario inactivo no queda más de dos ventanas) y `instalarLimiteDeSubidasDeLaConstatacion`, un `preHandler` de la raíz que `crearApp` instala antes de los módulos (opción `limiteDeSubidasDeLaConstatacion`, inyectable con su reloj; sin ella, la constante). Corre después del `onRequest` de la identidad (401 y 403 no llegan y no cuentan) y antes del manejador del módulo: el rechazo no lee la base, no toma candados ni llama al almacén. Cuenta por `request.usuario.id`. Responde 429 problem+json `demasiadas-subidas-de-la-constatacion` por el manejador de errores de `app.ts`, con `Retry-After` en segundos hasta que se libera el pedido más antiguo de la ventana. Los rechazados no cuentan. `openapi.ts` documenta la 429 (con `Retry-After` y `application/problem+json`) solo en esas dos rutas, sin tocar `modulos/bienes`. No importa nada de `modulos/bienes`. No hacía falta dependencia nueva ni había un límite reutilizable en `apps/api` o `plataforma/` (el de `verificarParaTerceros` se cuenta en la base y es de esa ruta).
- **Varios procesos:** la cuenta es del proceso; con varias réplicas de la API cada una cuenta lo suyo (el tope efectivo se multiplica por las réplicas) y un reinicio la vacía. Es estado en memoria entre pedidos, una excepción acotada al ADR 0008 («sin estado en memoria entre requests») que la tarea autoriza, como los turnos de `verificarParaTerceros`; anotado en `docs/arquitectura.md`. Una cuenta compartida entre procesos pide ADR cuando haya réplicas.
- **Fuera de alcance, anotado:** el gancho es `preHandler`, así que el cuerpo (hasta el tamaño máximo del PDF en base64) se lee y valida antes del rechazo; un `preParsing` lo evitaría, pero responder sin consumir el cuerpo en HTTP real tiene sus propios riesgos y la tarea pedía `preHandler`. El rechazo no se audita (ver arriba). En producción las dos rutas todavía responden 503 `almacen-no-configurado` hasta que T1-136 pase el almacén al plugin de bienes; el límite ya rige igual.
- **Tests (REQ-BIE-007):** `apps/api/src/limiteDeSubidasDeLaConstatacion.test.ts`: por debajo y en el tope pasa sumando las dos rutas, el siguiente da 429 con el código, `application/problem+json` y `Retry-After`, sin subida nueva al almacén ni cambio en `auditoria.registro`, `bienes.constataciones_de_reclamo` y `bienes.comunicaciones_de_constatacion`; otro usuario no se ve afectado; con el reloj, la ventana vencida vuelve a admitir (y un segundo antes, `Retry-After: 1`); sin credenciales 401 y el 403 del `cnrt` no cuentan; las otras rutas no cuentan; sin límite inyectado rige la constante; la 429 en el OpenAPI de las dos rutas y no en la confirmación; la cuenta tiene cota. Con el gancho desactivado fallan los tres tests del tope.
- **Verificación:** `pnpm verificar` en verde (lint, tipos, límites, trazabilidad, tests y cobertura), con `DATABASE_URL` en la base propia de la tarea. REQ-BIE-007 ya estaba `hecho`. La revisión de `delta4c-dev:revision` se hizo leyendo los roles de `agents/` en la misma sesión: la herramienta de subagentes no estaba disponible.
