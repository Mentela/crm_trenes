# Eventos (`@crm/eventos`)

Outbox transaccional, despacho con pg-boss y webhooks firmados con HMAC (ADR 0003; REQ-PLA-004; técnico 9.2.1 inc. 4 y 9.3.1). El código está en `src/` y el esquema en `db/migraciones/`.

## Qué puede hacer cada rol de base

Las tablas y los esquemas `eventos` y `pgboss` son de `crm_migrador` (ADR 0011). Los demás roles tienen solo lo que las migraciones les otorgan explícitamente, sin privilegios por defecto.

| Rol | Qué tiene | Por qué | Migración |
| --- | --- | --- | --- |
| `crm_app` (la API y los casos de uso) | USAGE en `eventos` e INSERT en `outbox (id, tipo, version, ocurrido, datos, reservados)`. Nada más en `eventos` y nada en `pgboss` | `publicar` solo inserta el evento en la transacción del caso de uso. La API atiende Internet: no lee los secretos HMAC, no marca eventos como despachados ni toca colas | `0002-app-publica-en-outbox.sql` (T1-227) |
| `crm_worker` (el worker: despachador y pg-boss) | Hereda lo de `crm_app` (miembro con `inherit true, set false`, ADR 0018) y recibe, solo él: en `eventos`, SELECT de las columnas del outbox que lee el despacho y UPDATE de `despachado_en`; INSERT y SELECT de `(suscriptor, evento_id)` en `recepciones`; SELECT de `id`, `tipos`, `activa`, `url` y `secreto` en `suscripciones`; INSERT, SELECT y UPDATE por columna en `entregas`. En `pgboss`, USAGE, el DML tabla por tabla que usa pg-boss con `migrate: false` y EXECUTE de `job_now()` y `create_queue(text, jsonb)` | Es exactamente lo que hacen `despachador.ts` y pg-boss en el worker. Sin DELETE ni TRUNCATE en `eventos`, sin escritura en `suscripciones` y sin CREATE en ningún esquema ni en la base | `0003-worker-despacha.sql` y `0004-pg-boss.sql` (T1-248) |
| `crm_migrador` | Dueño | Crea y cambia el esquema, incluido el de pg-boss | todas |

El detalle de cada grant y su motivo está en el comentario de cada migración. Los tests de catálogo con las listas cerradas son `src/permisos.test.ts` (`crm_app`) y `src/permisosDelWorker.test.ts` (`crm_worker`, y que `crm_app` no recibió nada de eso).

## Esquema de pg-boss

Lo instala el migrador con `0004-pg-boss.sql`, que lleva el SQL de `pg-boss plans create` para la versión fijada en `package.json` (12.38.1, esquema 46) sin su `BEGIN` y `COMMIT`, para que corra entero dentro de la transacción del migrador: si falla, no queda nada. Si `pgboss` ya está instalado con la versión 46, no lo reinstala; con otra versión, falla y dice cuál encontró y cuál espera. El worker arranca con `migrate: false` (T1-249) y solo comprueba la versión.

Actualizar pg-boss: subir la versión en `package.json`, generar el SQL con `pnpm --filter @crm/eventos exec pg-boss plans migrate`, quitarle el `BEGIN` y el `COMMIT` y sumarlo en una migración nueva con el chequeo de la versión de partida y los grants de lo que agregue (y sus listas en `permisosDelWorker.test.ts`). No se usan colas con `partition` ni `persistQueueStats`: crean tablas en tiempo de ejecución y `crm_worker` no tiene CREATE.

El rol `crm_worker` lo crea quien administra la base (en las pruebas, `@crm/db/pruebas`): sin él, `0003-worker-despacha.sql` falla y lo dice.
