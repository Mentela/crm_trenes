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

La instalación es idempotente cuando el dueño de `pgboss` es `crm_migrador` (o un rol del que es miembro): correrla dos veces, o sobre una base donde la librería lo instaló con la credencial del migrador, termina sin error y con el mismo esquema y los mismos grants. Si el esquema es de otro rol, la migración falla, dice de quién es y quién migra, y no se aplica; no intenta reasignarlo (corriendo como `crm_migrador` no puede pasarse objetos de un superusuario). Pasa en una base de desarrollo donde el worker instaló pg-boss al arrancar con `migrate: true` y la credencial del administrador (`crm`).

Recuperar una base de desarrollo donde `pgboss` es de otro rol (T1-281):

1. Como administrador de la base, `drop schema pgboss cascade`. Se pierden los trabajos de la cola, que en desarrollo no se conservan.
2. Volver a migrar (`base.migrar()` o el migrador de siempre): la `0004-pg-boss.sql` instala el esquema como `crm_migrador` y la base queda con el mismo esquema y los mismos grants que una limpia.

En producción el esquema siempre lo instala el migrador, así que esta recuperación no aplica ahí. La prueba de esto es `src/pgBoss.test.ts` («si pgboss lo instaló el administrador…»).

Actualizar pg-boss: subir la versión en `package.json`, generar el SQL con `pnpm --filter @crm/eventos exec pg-boss plans migrate`, quitarle el `BEGIN` y el `COMMIT` y sumarlo en una migración nueva con el chequeo de la versión de partida y los grants de lo que agregue (y sus listas en `permisosDelWorker.test.ts`). No se usan colas con `partition` ni `persistQueueStats`: crean tablas en tiempo de ejecución y `crm_worker` no tiene CREATE.

El rol `crm_worker` lo crea quien administra la base (en las pruebas, `@crm/db/pruebas`): sin él, `0003-worker-despacha.sql` falla y lo dice.

## Una base de pruebas no entrega webhooks

Los datos de prueba publican sus eventos como cualquier otro, y son accidentes y comunicaciones que no existieron. Antes de cada envío, `entregar` lee la marca `datos_de_prueba.marca` (`src/marca.ts`, T1-408; REQ-PLA-003). Los suscriptores internos no cambian: reciben los eventos siempre.

| Marca | Qué pasa con el envío |
| --- | --- |
| No está | Se envía. Producción siempre tiene la suya (T1-385) |
| Una fila, `produccion` | Se envía |
| `pruebas` | No se envía |
| Existe y no se puede leer, está vacía, tiene más de una fila u otro valor | No se envía, y se avisa por `alFallar` una vez por motivo |
| La lectura falla por otra causa o pasa de 3 s, por ejemplo con la tabla bloqueada | No se envía. Cuenta como un intento con falla transitoria: se reintenta y, al agotar los intentos, queda `fallida` con ese motivo |

- **Lo que no se envió** queda en `eventos.entregas` con `estado = 'no_realizada'` y el motivo en `ultimo_error`. Es final: no se reintenta y no sale aunque la marca cambie después. Volver a enviarlo no tiene herramienta.
- **Se lee en cada envío**, no al arrancar: alcanza a las suscripciones que ya existían, a las entregas y reintentos ya encolados y a una marca puesta con el worker andando. Un pedido que ya había salido cuando aparece la marca no se puede frenar.
- **Un cambio que habilita no alcanza.** Si el proceso leyó `pruebas`, no envía más hasta reiniciarlo, aunque la marca se borre o pase a `produccion`. Si leyó una marca dudosa, vuelve a enviar solo cuando lee `produccion`. Es memoria de cada proceso: después de reiniciar, una base sin la marca vuelve a enviar.
