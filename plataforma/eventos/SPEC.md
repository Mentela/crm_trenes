# Eventos (`@crm/eventos`)

Outbox transaccional, despacho con pg-boss y webhooks firmados con HMAC (ADR 0003; REQ-PLA-004; técnico 9.2.1 inc. 4 y 9.3.1). El código está en `src/` y el esquema en `db/migraciones/`.

## Qué puede hacer cada rol de base

Las tablas y los esquemas `eventos` y `pgboss` son de `crm_migrador` (ADR 0011). Los demás roles tienen solo lo que las migraciones les otorgan explícitamente, sin privilegios por defecto.

| Rol | Qué tiene | Por qué | Migración |
| --- | --- | --- | --- |
| `crm_app` (la API y los casos de uso) | USAGE en `eventos` e INSERT en `outbox (id, tipo, version, ocurrido, datos, reservados, externo)`. En `entregas_agotadas`, SELECT y UPDATE de `reenvio_pedido_en`. Nada más en `eventos` y nada en `pgboss` | `publicar` solo inserta el evento en la transacción del caso de uso, y quien opera lista las entregas agotadas y pide reenviar una. La API atiende Internet: no lee los secretos HMAC, no marca eventos como despachados ni toca colas | `0002-app-publica-en-outbox.sql` (T1-227), `0007-eventos-externos.sql` (T1-550) y `0008-entregas-agotadas.sql` (T1-656) |
| `crm_worker` (el worker: despachador y pg-boss) | Hereda lo de `crm_app` (miembro con `inherit true, set false`, ADR 0018) y recibe, solo él: en `eventos`, SELECT de las columnas del outbox que lee el despacho y UPDATE de `despachado_en`; INSERT y SELECT de `(suscriptor, evento_id)` en `recepciones`; SELECT de `id`, `tipos`, `activa`, `url` y `secreto` en `suscripciones`; INSERT, SELECT y UPDATE por columna en `entregas`; INSERT y UPDATE por columna en `entregas_agotadas`. En `pgboss`, USAGE, el DML tabla por tabla que usa pg-boss con `migrate: false` y EXECUTE de `job_now()` y `create_queue(text, jsonb)` | Es exactamente lo que hacen `despachador.ts` y pg-boss en el worker. Sin DELETE ni TRUNCATE en `eventos`, sin escritura en `suscripciones` y sin CREATE en ningún esquema ni en la base | `0003-worker-despacha.sql` y `0004-pg-boss.sql` (T1-248), `0007-eventos-externos.sql` (T1-550), `0008-entregas-agotadas.sql` (T1-656) |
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

## Qué queda de un trabajo que falla

El mensaje de un error puede citar el dato de una persona (Ley 25.326, art. 4; REQ-PLA-003 y REQ-PLA-011; T1-541). pg-boss guarda en `pgboss.job.output` lo que se le lanza, con sus propiedades y su `cause`, y lo copia en `source_output` si la cola tiene una de fallidos (hoy ninguna la tiene).

| Qué falla | En `pgboss.job.output` | A `alFallar` |
| --- | --- | --- |
| Un suscriptor interno | `IntentoFallido`: el suscriptor, la clase y el código | `FallaDeTrabajo` |
| La base durante una entrega | `IntentoFallido`: el id de la entrega, la clase y el código | `FallaDeTrabajo` |
| El envío, por la red, el DNS, el tiempo o la lectura de la marca | Si se reintenta, `ErrorDeEntrega` con el id, la clase y el código. Si no, nada | `FallaDeTrabajo` |
| El receptor responde con un error | Si se reintenta, `ErrorDeEntrega` con el id y el código HTTP | Nada: no hay error, y el código queda en `ultimo_error` |
| El trabajo vence | Un texto fijo de pg-boss | `FallaDeTrabajo`, si el suscriptor falla después |
| El error falla al leerlo (un getter que lanza otro) | Lo mismo que en su fila, con «error ilegible» en lugar de la clase y el código | `FallaDeTrabajo` con lo que se pudo leer, o con «error ilegible» |
| El log | Lo mismo que en su fila | Nada: el resumen de la falla sale por la consola |
| El trabajo sale bien y falla la consulta con que pg-boss lo marca terminado | El error de esa consulta, entero: si se cortó la conexión, con la dirección y el puerto de la base, sin usuario ni clave. Si el reintento sale bien, se pierde | Nada: ese error es de pg-boss y no pasa por `alFallar` |

`FallaDeTrabajo` lleva la cola, el id y los datos del trabajo (que son solo ids) y, en `errors`, el error original y cada una de sus causas. Puede citar datos: no se guarda en la base, y quien la escribe en el log deja solo el resumen (`resumenDelError` del núcleo), como hace el worker desde T1-582. Sale en cada intento, también en el último.

Si el error trae bytes de la red o datos del pedido, en `errors` va una copia sin ellos (`src/errorParaElLog.ts`): un receptor puede devolver lo que recibió, con la firma, el token y la clave de la URL. Se sacan `rawPacket` y cualquier otro valor binario, `data` en un error `HPE_*` o `HTTPParserError` de `fetch`, `input` y `base` en `ERR_INVALID_URL`, y `cert` en `ERR_TLS_CERT_ALTNAME_INVALID`. Quedan el mensaje, `code` y `reason`.

**La consola también es una salida del proceso** (T1-632; Ley 25.326, arts. 4 y 9). Si `alFallar` falla, o si no se pasó ninguno, sale por ahí una línea con un texto fijo y el resumen: la cola, el id del trabajo, la clase, el código, la tabla, la restricción y dónde falló. Ni el mensaje, ni los datos del trabajo, ni el mensaje del error del log, que puede repetir lo que no pudo escribir. Un `alFallar` que falla tampoco corta el barrido ni cambia el resultado de una entrega.

**Los avisos del despachador** tienen su clase, `AvisoDelDespachador`, que exporta el índice: que los webhooks no se envían por la marca de la base, y que una suscripción pide un tipo que no es externo. No son la falla de nadie y todo lo que dicen está en su mensaje, que se arma con textos fijos, ids, tipos y códigos: es el único que puede ir entero al log. Quien agregue uno no puede poner ahí el mensaje de otro error.

Otro proceso con colas de pg-boss usa lo mismo por la entrada `@crm/eventos/fallas` (T1-549): `codigoSeguro`, `sinBytes`, `FallaDeTrabajo` y `registrarFalla`. El índice del paquete no las suma. El último parámetro de `registrarFalla` es el prefijo con que escribe en la consola si falla el log: un texto fijo de quien llama, nunca un dato. Sin él es «Despachador de eventos».

## A un sistema externo sale solo lo declarado externo

Un evento sale por webhook solo si su módulo lo declaró externo (contrato 7.6.5.1; técnico 9.2.1 inc. 4; REQ-PLA-004 y REQ-PLA-006; T1-550). Lo que no se declara no sale, con ningún filtro, ni crea una entrega. Los suscriptores internos reciben todo.

```ts
import { eventoExterno } from "@crm/eventos/definicion";

export const EVENTOS_DE_X = {
  avisoPresentado: eventoExterno({ tipo: "x.aviso-presentado", version: 1, motivo: "Por qué puede salir" }),
  avisoRegistrado: { tipo: "x.aviso-registrado", version: 1 }, // interno
} as const;
```

- **Se declara en el contrato del módulo**, o en el `dominio/eventos.ts` que el contrato reexporta. `src/definicion.test.ts` falla si otro archivo importa esa entrada o `src/definicion.ts`, de la forma que sea; un comentario no cuenta (T1-573). La entrada no lleva nada de Node, porque los contratos también los importa la web.
- **Cada módulo declara solo los suyos** (T1-573). El prefijo del tipo tiene que ser el nombre de la carpeta del módulo que declara: `modulos/x` declara `x.…`. La carpeta sale de la ruta del archivo, no de algo que el módulo escriba. Lo comprueba el mismo test, no `eventoExterno` al correr, y por eso el contrato importa `eventoExterno` solo por su nombre y escribe el `tipo` como un texto fijo en la llamada.
- **Quien publica no la cambia.** `publicar` busca la declaración por tipo y versión e ignora cualquier otro campo. Si el proceso no cargó el contrato, el evento cuenta como no declarado.
- **Es por versión.** Una versión nueva se escribe en la misma definición; la anterior, si alguien la publicara a mano, no sale.
- **Queda en `eventos.outbox.externo`**, porque el despachador corre en otro proceso. Ningún rol tiene UPDATE sobre esa columna y un trigger rechaza el cambio también a la dueña. Declarar un evento vale para los que se publican después: los ya guardados no salen.

| Dónde se mira, siempre en la base | Si no está declarado |
| --- | --- |
| Al despachar | No se crea la entrega |
| Antes de cada envío, antes que la marca y la pausa | `no_realizada`, final, sin sumar un intento |
| Al reencolar las `retenida` y `pausada` | `no_realizada`, también con la suscripción pausada |

Si una suscripción activa pide por su tipo exacto un evento que no es externo, `alFallar` recibe un aviso con el tipo y el id de la suscripción. Sale una vez por suscripción y tipo en cada proceso. Puede repetirse si la suscripción se pausa y se reactiva. Con `*` o `modulo.*` no se avisa.

**Al desplegar:** parar el worker anterior antes de migrar. No conoce la columna y seguiría mandando lo no declarado.

## Una entrega agotada queda a la vista y se puede reenviar

Cuando un trabajo agota sus intentos, pg-boss lo guarda fallido y a los siete días lo borra. El worker copia antes lo indispensable a `eventos.entregas_agotadas`, y ahí queda hasta que el evento se reciba (T1-656; REQ-PLA-004; ADR 0003). Hay una fila por destinatario y evento, de un suscriptor interno o de una suscripción externa.

**No lleva los datos del evento ni el mensaje del error**, que pueden citar a una persona (Ley 25.326, art. 9): solo ids, el tipo, cuántos intentos, desde cuándo y un código. La base rechaza un código con forma de mensaje.

### Para quien la usa

Todo sale del índice de `@crm/eventos` y anda como `crm_app` y como `crm_worker`. Este paquete no tiene ruta ni pantalla, y **no controla permisos**: la ruta que lo ofrezca exige antes el rol `administracion`.

| Función | Qué hace | Quién |
| --- | --- | --- |
| `listarAgotadas(db, { conLasCerradas?, suscriptor?, limite?, despuesDe? })` | Una página, desde la que espera hace más tiempo. Por defecto, solo las pendientes, de a 100 (tope 500). `despuesDe` es el `id` de la última de la página anterior | La ruta de la API |
| `pedirReenvio(trx, id, auditar)` | Pide que se vuelva a encolar, en la transacción de quien llama | La ruta de la API |
| `pendientesPorSuscriptor(db)` | Una fila por suscriptor con pendientes: `suscriptor`, `clase`, `cantidad`, `desde`, `tipos` y `codigos` | El aviso del worker (T1-657): abre uno por fila y cierra el de quien ya no está en la lista |

Cada `EntregaAgotada` tiene `id` (`agt_…`), `clase` (`interna` o `externa`), `suscriptor` (el nombre del suscriptor o el id de la suscripción), `eventoId`, `tipo`, `entregaId` (solo en una externa: es el `x-crm-entrega` que recibe el sistema externo), `intentos`, `codigo`, `primeraVez`, `ultimaVez`, `situacion` y `pendiente`.

```ts
await enTransaccion(db, (trx) =>
  pedirReenvio(trx, id, (entrega) => auditar(trx, { actor, accion: "reenviar", recurso: `entrega-agotada:${entrega.id}` })),
);
```

- **La auditoría es obligatoria.** `auditar` corre en la misma transacción y solo si el pedido cambió algo; si falla, no se pide nada. Fuera de una transacción, `pedirReenvio` se rechaza.
- **Pedir es idempotente.** De dos pedidos a la vez, el segundo espera al primero y contesta `ya-pedida`. Los otros resultados sin efecto son `ya-reenviada`, `ya-recibida` y `no-realizada`. Un id que no existe es un 404.
- **Quien pide no encola.** `crm_app` no llega a pg-boss: deja el pedido en la fila y el worker lo encola en la pasada siguiente, más o menos un segundo.
- **Un solo `pedirReenvio` por transacción.** Cada uno deja tomada su fila hasta que la transacción confirma. Dos transacciones que piden las mismas dos entregas en distinto orden se esperan entre sí, y PostgreSQL corta una con `40P01` (T1-679). Para reenviar varias va una transacción por cada una.

| `situacion` | Qué significa | Cómo sigue |
| --- | --- | --- |
| `agotada` | Nadie pidió reenviarla | `pedida` |
| `pedida` | El worker todavía no la encoló, o espera a que termine un trabajo anterior de la misma entrega | `reenviada`, o `recibida` sin encolar nada si el destinatario ya tenía el evento |
| `reenviada` | Tiene un trabajo nuevo, con la política de reintentos completa | `recibida`, o `agotada` otra vez, con los intentos sumados |
| `recibida` | El destinatario tiene el evento | Final |
| `no_realizada` | Una externa que no puede salir: base de pruebas o evento no externo | Final |

Las tres primeras son las pendientes. Las dos últimas quedan como historia.

**El código** es la clase y el código del error (`DatabaseError 55P03`, `TypeError`), el estado que respondió el receptor (`HTTP 503`) o uno de estos: `SIN_RESPUESTA` (el receptor no contestó), `VENCIDO` (el trabajo pasó su tiempo o el proceso se cortó), `TRABAJO_PERDIDO` (el trabajo del reenvío ya no está en pg-boss) y `SIN_CODIGO`.

### Cómo se registra y se reenvía

- **Mira desde afuera** (`src/revisionDeAgotadas.ts`): lo que quedó fallido en pg-boss y en `eventos.entregas`. El camino de una entrega que anda bien, su orden y sus reintentos no cambian. Así se ve también la que venció sin que su handler llegara a fallar, y las `fallida` de antes de esta tabla.
- **Una vez por minuto, y la primera dentro de `iniciar`,** antes de despachar, atender una cola o reenviar.
- **Antes de esa primera, `iniciar` aplaza la limpieza de pg-boss** (T1-679), que corre al minuto de `boss.start()`: con el worker parado más de siete días y la base lenta, borraría antes de la copia. `aplazarLaLimpieza` anota en `pgboss.queue.maintain_on` que a las dos colas ya se les hizo la limpieza, y pg-boss no borra sus trabajos hasta un día después. Se repite mientras no haya una revisión completa reciente (dos minutos), y al completarse una se devuelve: le toca en la pasada siguiente de pg-boss. No frena los reintentos, los vencimientos ni las entregas. Usa el UPDATE sobre `pgboss.queue` que `crm_worker` ya tenía. Al actualizar pg-boss hay que ver que `maintain_on` siga significando lo mismo: lo cubren los tests de «la revisión va antes que la limpieza de pg-boss» y de «nada se pierde ni se demora al arrancar». Hay que llamar a `iniciar` dentro de ese primer minuto, como hace `apps/worker`.
- **Cuenta como hecha solo si corrió y no quedó ninguna.** Encontrar el candado tomado no es lo mismo que no encontrar nada: se repite en la pasada siguiente. Si falla, se repite a los cinco segundos.
- **Si la primera no puede terminar en diez segundos, o falla, el worker arranca igual y lo avisa.** No arrancar dejaría sin entregar todo lo demás por un problema de esta copia.
- **Qué cubren esos diez segundos:** todo junto, y no cada consulta: aplazar la limpieza (tres segundos como mucho), la espera del candado, todos los lotes y el lugar en el pool. Se cuentan también si la base no contesta. **No cubren** lo que tarda pg-boss, antes y después: comprobar que existan las dos colas y empezar a atenderlas. Si eso se demora, se demora el arranque, porque sin las colas no hay nada que atender.
- **Las demás pasadas también tienen tope:** cada revisión y cada pasada de reenvíos se cortan solas a los diez segundos, en total, y aplazar la limpieza a los tres. Los diez de los reenvíos son para sus dos transacciones juntas. No cubren comprobar que existan las dos colas, que es de pg-boss y no se puede cortar: en el worker no suma, porque ya lo hizo `iniciar`. `detener` espera la que esté corriendo, y así entra en los treinta segundos que el worker le da.
- **El tiempo no depende de cuánto atraso hay** (T1-679):
  - **No lee los trabajos terminados.** Busca por estado, con el índice de pg-boss.
  - **Lee los vivos una vez por consulta, y ninguna si no hay entregas que revisar.** Primero junta las entregas candidatas, que son pocas, y después agrupa las dos listas para sacar las que tienen un trabajo vivo. No hay índice por lo que lleva un trabajo, así que buscarlos por cada candidata los leería a todos cada vez. No usa `not in`: con unos 100.000 vivos deja de entrar en `work_mem`, y la revisión se cortaba siempre a los diez segundos.
  - **Medido** con hasta 200.000 vivos y 400.000 terminados por cola, 3.500 fallidos y estadísticas viejas y al día: ninguna consulta de la revisión pasó de 0,75 segundos. La tabla está en la nota de T1-679. No hizo falta ningún índice ni más `work_mem`.
- **No se registra lo que todavía puede llegar:** lo que espera un reintento, lo que tiene otro trabajo en la cola, y una externa `retenida` o `pausada`, que espera por su cuenta.
- **Un worker por vez**, con un candado de la base. El estado y el trabajo se confirman en la misma transacción.
- **Si el candado sigue tomado cinco minutos, avisa,** una sola vez hasta que se suelte: mientras tanto no se registra ni se reenvía nada. Puede ser una sesión colgada, que hay que cerrar en la base.
- **El suscriptor que ya recibió el evento no lo procesa de nuevo:** además de no encolarlo, la marca de `eventos.recepciones` sigue valiendo.
- **Una externa vuelve a pasar por todos los controles de `entregar`**, y sale solo si la marca de la base dice `produccion`: vuelve a la cola como `reencolada`, porque una `fallida` no recuerda si antes estuvo retenida. Sin la marca, o con la suscripción pausada, queda `retenida` y sale sola cuando se cumplen las dos cosas.
- **El orden no se conserva:** un evento reenviado llega detrás de otros más nuevos. Un suscriptor nuevo que dependa del orden tiene que comparar `evento.ocurrido` con lo que ya aplicó, como hace ambiente con los sucesos. Quien recibe una externa tiene el mismo cuidado con el `ocurrido` del sobre.

### Un envío externo: una vez, salvo que se pierda el acuse

- **Una entrega externa tiene a lo sumo un trabajo vivo** (T1-679). El despachador guarda `fallida` y recién después pg-boss da el trabajo por terminado. Si el worker se corta en el medio, ese trabajo vuelve a la cola a los quince minutos. Por eso una `fallida` se registra como agotada solo cuando no le queda ninguno, y un pedido de reenvío espera a que termine el que haya. Antes se encolaba otro, y si el cortado también venía de un reenvío, dos workers podían enviar los dos a la vez.
- **La garantía sigue siendo «al menos una vez».** Si el receptor recibió el pedido y el worker se cortó, o perdió la base, antes de guardar la respuesta, de este lado no hay cómo saberlo, y se envía de nuevo. Lo mismo si contestó después del plazo o con un error. También puede pasar si un proceso queda suspendido más de quince minutos en el medio de un envío: pg-boss le da el trabajo a otro.
- **El receptor lo reconoce por `x-crm-entrega`,** que es igual en todos los intentos y reenvíos de una entrega: si ya procesó ese valor, contesta 200 y no hace nada. `x-crm-evento-id`, que es el `id` del sobre, tampoco cambia, y sirve si tiene más de una suscripción. `x-crm-timestamp` y `x-crm-firma` cambian en cada intento: no sirven para esto.

### Mientras esté pendiente, su evento no se borra

Hoy nada borra del outbox. La regla está en la base para cuando haya una limpieza: la fila referencia al evento, y un trigger rechaza borrar una pendiente, también a la dueña de la tabla. Una limpieza tiene que respetar además lo que esta tabla todavía no sabe: un evento con un trabajo en pg-boss, fallido o en espera, o con una entrega sin terminar, tampoco se borra.

**Lo que no cubre:** un trabajo que espera en la cola más de 14 días sin que ningún worker lo tome lo borra pg-boss, y no llegó a fallar.

## Una base de pruebas no entrega webhooks

Los datos de prueba publican sus eventos como cualquier otro, y son accidentes y comunicaciones que no existieron. Antes de cada envío, `entregar` lee la marca `datos_de_prueba.marca` (`src/marca.ts`, T1-408; REQ-PLA-003). Los suscriptores internos no cambian: reciben los eventos siempre.

| Marca | Qué pasa con el envío |
| --- | --- |
| No está | Se envía, salvo una entrega que estuvo retenida, que vuelve a quedar `retenida`. Producción siempre tiene la suya (T1-385) |
| Una fila, `produccion` | Se envía |
| `pruebas` | No se envía: `no_realizada`, final |
| Existe y no se puede leer, está vacía, tiene otro valor o más de una fila (si alguna dice `pruebas`, cuenta como `pruebas`) | No se envía: `retenida` hasta que la marca diga `produccion`. Se avisa por `alFallar` una vez por motivo |
| La lectura falla por otra causa o pasa de 3 s, por ejemplo con la tabla bloqueada | No se envía. Cuenta como un intento con falla transitoria: se reintenta y, al agotar los intentos, queda `fallida` con ese motivo |

El motivo queda en `ultimo_error`. Ni `retenida` ni `no_realizada` suman un intento, y su trabajo de pg-boss termina sin error, en la misma transacción que el estado.

| Estado en `eventos.entregas` | Qué significa | Cómo sigue |
| --- | --- | --- |
| `no_realizada` | La base es de pruebas, o el evento no está declarado externo (T1-550) | Final: no sale aunque la marca cambie después |
| `retenida` | No se sabe de qué base es. No tiene trabajo en pg-boss | `reencolada` al leer `produccion`; `no_realizada` al leer `pruebas` |
| `reencolada` | Estuvo retenida y tiene un trabajo nuevo | Como una `pendiente`, pero solo sale si se lee `produccion`; si no, vuelve a `retenida` |

- **Se lee en cada envío**, no al arrancar: alcanza a las suscripciones que ya existían, a las entregas y reintentos ya encolados y a una marca puesta con el worker andando. Un pedido que ya había salido cuando aparece la marca no se puede frenar.
- **Las retenidas salen solas.** `reencolarRetenidas`, que `iniciar` corre con el mismo período que el despacho, las encola por lotes y en el orden de los eventos cuando la marca dice `produccion`. El estado y el trabajo se confirman en la misma transacción, con `for update skip locked`: dos workers no encolan la misma y un corte no la pierde. Sin nada que espere no lee la marca, y si todo lo que espera es de suscripciones pausadas la lee una vez por minuto. Salen tarde y todas juntas.
- **Los intentos** ya hechos se conservan en la fila, pero no cuentan para agotar la política: al reencolar arranca completa. El trabajo lleva en `intentosPrevios` los que había.
- **Las de una suscripción pausada esperan** las dos cosas: siguen `retenida` hasta que se reactive y la marca diga `produccion`, en cualquier orden.
- **Una retenida nunca sale con la marca ausente**, tampoco en un proceso nuevo: lo dice su estado, no la memoria del proceso. Si la marca de producción se borró, hay que volver a ponerla.
- **Un cambio que habilita no alcanza.** Si el proceso leyó `pruebas`, no envía más hasta reiniciarlo, aunque la marca se borre o cambie: lo nuevo y las retenidas que encuentre quedan `no_realizada`. Si leyó una marca dudosa, vuelve a enviar solo cuando lee `produccion`. Es memoria de cada proceso: después de reiniciar, una base sin la marca vuelve a enviar lo que nunca se retuvo.

## Con la suscripción pausada no sale ningún envío

Pausar una suscripción es decir «a este receptor no le mandes más» (Ley 25.326, artículos 9 y 11; T1-437; REQ-PLA-004). No se le crean entregas nuevas, y `entregar` mira la pausa en cada envío, después de la marca: alcanza también a un reintento ya encolado. No suma un intento, y `ultimo_error` dice que la suscripción está pausada.

| Estado en `eventos.entregas` | Qué espera | Cómo sigue |
| --- | --- | --- |
| `pausada` | Solo la pausa: nunca estuvo retenida. No tiene trabajo en pg-boss | `reanudada` al reactivar; `no_realizada` si se lee `pruebas` |
| `reanudada` | Nada: estuvo pausada y tiene un trabajo nuevo | Como una `pendiente`: sale también en una base sin marca. Con otra pausa vuelve a `pausada`; con una marca dudosa pasa a `retenida` |
| `retenida`, con la suscripción pausada | La pausa y la marca, o solo la pausa si la marca ya dice `produccion` | `reencolada` cuando se cumplen las dos |

- **La que estuvo retenida no lo olvida.** Una `reencolada` que encuentra la pausa vuelve a `retenida`, no a `pausada`: después de reactivar sigue exigiendo leer `produccion`.
- **Al reactivar salen solas.** `reencolarPausadas`, que `iniciar` corre con el mismo período que el despacho, las encola por lotes, en el orden de los eventos y con la política de reintentos completa. No lee la marca: la lee `entregar` antes de cada envío. Un reintento que no llegó a correr durante la pausa sigue con la política que tenía.
- **Reactivar no envía dos veces.** El estado y el trabajo se confirman en la misma transacción, al frenar y al reencolar, con `for update skip locked` entre despachadores. A una `reanudada` solo la atiende un trabajo creado al reencolar, no el anterior a la pausa.
- **En una base de pruebas** una pausada queda `no_realizada`: al intentarla, al reactivarla o, mientras espera, en la lectura de una vez por minuto. Si la marca dice `pruebas` por menos de un minuto y nadie la lee, las pausadas no se enteran.
- **Lo que no se frena:** un pedido HTTP que ya había salido, y uno cuya entrega se leyó antes de la pausa. Entre esa lectura y el pedido está la lectura de la marca, que tarda hasta 3 s.
- **Lo que ya pasaba y sigue igual:** si el proceso se corta después del pedido HTTP y antes de guardar el resultado, la entrega se repite con el mismo `x-crm-entrega`, también si en el medio hubo una pausa.
- **Al desplegar o volver atrás, un solo worker por vez.** Una versión anterior a T1-437 no conoce `reanudada`: si toma ese trabajo, lo da por terminado sin enviar y la entrega queda `reanudada` sin trabajo. Hay que parar el worker viejo antes de arrancar el nuevo, y no volver a la versión anterior con entregas `pausada` o `reanudada`.

## La dirección de una suscripción no lleva usuario ni clave

`crearSuscripcion` rechaza con `suscripcion-invalida` una dirección con usuario, con clave o con las dos (Ley 25.326, art. 9; T1-547; REQ-PLA-004): se guardaría en claro, y el aviso ya va firmado con el secreto de la suscripción (ADR 0003). Decide sobre la dirección ya leída por `new URL`, la misma que se usa al enviar. El error no repite la dirección. Las que ya estaban guardadas no se migran: se pueden pausar, reactivar y siguen despachando.
