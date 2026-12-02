# Módulo de exportación completa

Paquete `@crm/exportacion`, esquema `exportacion`. Registra el pedido de exportación completa del final de la concesión (técnico 9.2.6: entregar datos, configuraciones y bases al finalizar), con su aprobación de cuatro ojos y los estados del trabajo que lo hace correr, y define el contrato del evento que avisa a `apps/worker`. Requisito: [REQ-PLA-011](../../plan/requisitos/PLA.md). Decisiones: [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md) (dónde vive el pedido y el contrato) y [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md) (rol `crm_exportacion`, trabajo y almacén). Cuatro ojos: `plan/decisiones.md` (2026-11-30).

El archivo lleva todos los datos reservados de la concesión: las PR del módulo las integra una persona (`requiere_humano`).

El módulo no importa otros módulos ni lee tablas de otros esquemas. La lectura completa de la base la hace `apps/worker` con el rol `crm_exportacion` y `@crm/db` (ADR 0015), no el módulo.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests: estados y transiciones del pedido y la regla de cuatro ojos (`pedido.ts`); el evento, el trabajo y el esquema del payload (`eventos.ts`) |
| `src/aplicacion/` | Casos de uso: pedir, aprobar, rechazar, leer y listar (`pedidos.ts`, T1-148); el avance del trabajo llega con T1-149. Toda escritura, en una transacción que audita y publica el evento |
| `src/http/` | `crearPluginDeExportacion(dependencias)`: el plugin de Fastify que monta `apps/api` (T1-61), con las rutas del pedido (T1-148) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` (T1-126); vacías por ahora |
| `src/contratos.ts` | Lo único que puede importar otro paquete: el evento, su payload y su esquema, y el nombre del trabajo |

Sin pantallas por ahora (no hay `src/web`).

## Montaje

- `crearPluginDeExportacion({ db })` (`@crm/exportacion/http`): `db` es el Kysely de la base única, con `crm_app`.
- `suscriptores` y `tareas` (`@crm/exportacion/worker`): vacías.
- `fuenteDeMigracionesExportacion` (`@crm/exportacion/migraciones`).

## Rutas (T1-148)

Todas exigen el rol `administracion` por nombre (`config.permiso: { rol: "administracion", accion, recurso: "exportacion.pedido" }`; el plugin de identidad responde 403 y audita cada uso) y el caso de uso lo vuelve a exigir con `tieneRol` y `rolPermite`, y rechaza además a un subcontratista, un operador o la CNRT. El usuario y la empresa salen siempre del token: un campo de más en el cuerpo se descarta. Un pedido de otra empresa (o un id que no existe o no es uuid) da 404.

| Ruta | Qué hace | Respuestas |
| --- | --- | --- |
| `POST /exportacion/pedidos` | Pide: `{ incluyeReservados, motivo, alcance? }` (`alcance` solo `completa`). Queda en `pedido`, auditado (`pedir`); no publica ni encola nada | 201, 400, 401, 403, 422 |
| `GET /exportacion/pedidos?estado=&despuesDe=&limite=` | Los pedidos de la empresa del usuario por id, de a páginas (`{ pedidos, siguiente }`); `estado=pedido`: los pendientes de aprobación | 200, 400, 401, 403 |
| `GET /exportacion/pedidos/:id` | El pedido: alcance, reservados, motivo, estado, quién lo pidió y cuándo, quién lo resolvió y cuándo, el motivo del rechazo o de la falla y hasta cuándo se descarga. Para quien va a aprobar y para quien lo pidió. Sin el archivo (clave, versión, manifiesto: T1-149) | 200, 401, 403, 404 |
| `POST /exportacion/pedidos/:id/aprobar` | Cuatro ojos: otra persona de la misma empresa (la comparación es por usuario, con `lower(btrim())` como la base; no por sesión). Bloquea el pedido (`for update`), lo pasa a `aprobado`, publica `exportacion.pedido-aprobado` `{ pedidoId }` y audita (`aprobar`), todo en una transacción | 200, 401, 403 (`cuatro-ojos`), 404, 409 |
| `POST /exportacion/pedidos/:id/rechazar` | Igual, con `{ motivo }` obligatorio; no publica nada (`rechazar`) | 200, 400, 401, 403, 404, 409, 422 |

Dos aprobaciones en paralelo del mismo pedido dejan una sola aprobación y una sola fila en el outbox: la segunda espera el bloqueo, ve el pedido ya aprobado y recibe 409. La auditoría guarda en `despues` el pedido, la empresa, el estado, quién resolvió y el motivo del rechazo; quién y cuándo, en el registro.

## Pedido de exportación (REQ-PLA-011)

Estados: `pedido`, `aprobado`, `rechazado`, `en-curso`, `listo`, `fallido` y `vencido`. Solo las transiciones válidas, nunca hacia atrás:

| Desde | Hacia |
| --- | --- |
| `pedido` | `aprobado`, `rechazado` |
| `aprobado` | `en-curso`, `fallido` |
| `en-curso` | `en-curso` (reintento: suma un intento), `listo`, `fallido` |
| `listo` | `vencido` |
| `rechazado`, `fallido`, `vencido` | ninguno (finales) |

- **Cuatro ojos**: aprueba o rechaza otra persona con rol `administracion` de la misma empresa, nunca quien pidió. El rechazo lleva motivo.
- **Fallido** solo desde `aprobado` o `en-curso`, con motivo: un pedido sin aprobar termina sin cambiar.
- **Listo** guarda la clave y la versión del archivo en el almacén de exportaciones, hasta cuándo se puede descargar (`vence_el`) y el manifiesto.
- La tabla de transiciones de `src/dominio/pedido.ts` es la misma que hace cumplir la base.

## Datos

- `exportacion.pedidos`: id (uuid), `empresa_id`, `pedido_por`, `alcance` (`completa`), `incluye_reservados`, `motivo`, `estado`, `pedido_en`; la resolución (`resuelto_por`, `resuelto_por_empresa`, `resuelto_en`, `motivo_de_resolucion`); `intentos` y `en_curso_en`; el archivo (`clave`, `version`, `vence_el`, `manifiesto` jsonb, `listo_en`); la falla (`motivo_de_falla`, `fallido_en`) y `vencido_en`. Índice por empresa, estado y fecha.
- La base es la última defensa (migración `0002-pedidos.sql`):
  - `check`: quien resuelve es de la empresa del pedido; todo pedido fuera de `pedido` tiene `resuelto_por`; `listo` tiene clave, versión, `vence_el` y manifiesto; `fallido` y `rechazado` tienen su motivo.
  - Trigger `pedido_nace_pedido` (before insert): un pedido solo nace en `pedido`, sin resolución, sin archivo, sin falla y con cero intentos.
  - Trigger `pedido_sin_retroceso` (before update): solo las transiciones válidas; al resolver, `resuelto_por` no nulo, distinto de `pedido_por` (`is distinct from`) y de la misma empresa, con fecha; campos congelados (`empresa_id`, `pedido_por`, alcance, `incluye_reservados`, motivo y fecha del pedido siempre; la resolución, `clave` y `version` una vez fijadas).
  - Migración `0003-pedido-congelado-por-estado.sql` (T1-166): `pedido_sin_retroceso` hace que cada transición escriba solo las columnas de su estado destino (la resolución al salir de `pedido`; `en_curso_en` e `intentos` al entrar en `en-curso`, con `intentos` = anterior + 1 y `en_curso_en` sin retroceder; el archivo en `en-curso` → `listo`; la falla al pasar a `fallido`; `vencido_en` en `listo` → `vencido`) y nada de eso vuelve a cambiar; cuatro ojos con `lower(btrim(...))`. `check` nuevos: `pedido_por` y `resuelto_por` con formato de `sub` (sin espacios al borde, minúsculas, `^[a-z0-9][a-z0-9._:@-]*$`, hasta 255), `resuelto_en >= pedido_en` y el archivo nulo en `pedido`, `aprobado`, `rechazado` y `en-curso`.
  - `exportacion.rechazar_borrado()` rechaza `DELETE` y `TRUNCATE` (migración `0001-inalterabilidad.sql`; contrato 24.3.3).
- `crm_app` tiene `select`, `insert` y `update` sobre `pedidos` (sin `delete`). `crm_exportacion` la lee como a cualquier otra tabla (ADR 0015).
- Errores de la base: `23514` (`check_violation`) para lo incompleto o incoherente; `42501` (`insufficient_privilege`) para lo que no se permite (volver atrás, cambiar lo congelado, resolver el pedido propio, borrar).

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript y el esquema de validación están en `src/contratos.ts` (`EVENTOS_DE_EXPORTACION`, `validarDatosDePedidoAprobado`). Un cambio incompatible sube la versión.

### `exportacion.pedido-aprobado` · versión 1

Lo publica la aprobación del pedido (T1-148), por outbox en la misma transacción: no hay pedido aprobado sin trabajo ni trabajo sin pedido aprobado (ADR 0003 y 0016). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `pedidoId` | string (uuid) | Id del pedido aprobado; el resto se lee del pedido |

El esquema es estricto: rechaza un payload sin `pedidoId`, con un `pedidoId` que no es uuid o con campos que no se esperan (`evento-invalido`).

Lo consume `apps/worker` (T1-126): un suscriptor valida el payload y encola el trabajo pg-boss `exportacion.completa` con el mismo `{ pedidoId }`, `singletonKey` igual al `pedidoId` y un vencimiento mayor a los 900 s por omisión de pg-boss; la tarea exporta con `crm_exportacion` y avanza el pedido por la capa de aplicación del módulo (T1-149). El handler es idempotente por `evento.id`.

Reservados: ninguno.
