# Módulo de exportación completa

Paquete `@crm/exportacion`, esquema `exportacion`. Registra el pedido de exportación completa del final de la concesión (técnico 9.2.6: entregar datos, configuraciones y bases al finalizar), con su aprobación de cuatro ojos y los estados del trabajo que lo hace correr, y define el contrato del evento que avisa a `apps/worker`. Requisito: [REQ-PLA-011](../../plan/requisitos/PLA.md). Decisiones: [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md) (dónde vive el pedido y el contrato) y [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md) (rol `crm_exportacion`, trabajo y almacén). Cuatro ojos: `plan/decisiones.md` (2026-11-30).

El archivo lleva todos los datos reservados de la concesión: las PR del módulo las integra una persona (`requiere_humano`).

El módulo no importa otros módulos ni lee tablas de otros esquemas. La lectura completa de la base la hace `apps/worker` con el rol `crm_exportacion` y `@crm/db` (ADR 0015), no el módulo.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests: estados y transiciones del pedido y la regla de cuatro ojos (`pedido.ts`); qué pedido se exporta, el archivo listo, la falla, el vencimiento y la excepción `listo` → `fallido` por archivo no disponible (`avance.ts`, T1-149); el evento, el trabajo y el esquema del payload (`eventos.ts`) |
| `src/aplicacion/` | Casos de uso: pedir, aprobar, rechazar, leer y listar (`pedidos.ts`, T1-148); el avance por el trabajo y el barrido de vencidos (`avance.ts`) y la descarga por URL firmada (`descarga.ts`), T1-149. Toda escritura, en una transacción que audita (y publica el evento al aprobar y al fallar un aprobado sin trabajo) |
| `src/http/` | `crearPluginDeExportacion(dependencias)`: el plugin de Fastify que monta `apps/api` (T1-61), con las rutas del pedido (T1-148) y la descarga (T1-149) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | Lo que usa `apps/worker` (T1-126): `suscriptores` y `tareas` (vacías), `crearTareaDeVencimiento` (arma `exportacion.vencer-pedidos` con el puerto de la cola) y los casos de uso del avance del pedido |
| `src/contratos.ts` | Lo único que puede importar otro paquete: el evento, su payload y su esquema, y el nombre del trabajo |

Sin pantallas por ahora (no hay `src/web`).

## Montaje

- `crearPluginDeExportacion({ db, almacen })` (`@crm/exportacion/http`): `db` es el Kysely de la base única, con `crm_app`; `almacen` es el puerto `AlmacenDeExportaciones` de la descarga (`existe(clave, version)` y `urlFirmada(clave, version, segundos)`), que en `apps/api` implementa el almacén de T1-125 con lo que agrega T1-164 y conecta T1-61. Opcionales: `reloj` (tests) y `segundosDeLaUrl` (300 por omisión).
- `@crm/exportacion/worker` (solo `apps/worker`, T1-126): `suscriptores` y `tareas` (vacías), `crearTareaDeVencimiento({ trabajos })` (`exportacion.vencer-pedidos`, con el puerto de la cola) y el avance del pedido: `cargarPedidoParaExportar`, `marcarEnCurso`, `marcarListo`, `marcarFallido`, `marcarVencido`, `vencerPedidos`, `fallarPedidoSinTerminar`, `fallarPedidosSinTerminar`, `fallarAprobadoSinTrabajo` y `fallarAprobadosSinTrabajo`, con `MOTIVO_EN_CURSO_SIN_TERMINAR`, `MOTIVO_APROBADO_SIN_TRABAJO` y los tiempos. El worker no recibe ni implementa el almacén de la descarga.
- `fuenteDeMigracionesExportacion` (`@crm/exportacion/migraciones`).

## Rutas (T1-148)

Todas exigen el rol `administracion` por nombre (`config.permiso: { rol: "administracion", accion, recurso: "exportacion.pedido" }`; el plugin de identidad responde 403 y audita cada uso) y el caso de uso lo vuelve a exigir con `tieneRol` y `rolPermite`, y rechaza además a un subcontratista, un operador o la CNRT. El usuario y la empresa salen siempre del token: un campo de más en el cuerpo se descarta. Un pedido de otra empresa (o un id que no existe o no es uuid) da 404.

| Ruta | Qué hace | Respuestas |
| --- | --- | --- |
| `POST /exportacion/pedidos` | Pide: `{ incluyeReservados, motivo, alcance? }` (`alcance` solo `completa`). Queda en `pedido`, auditado (`pedir`); no publica ni encola nada | 201, 400, 401, 403, 422 |
| `GET /exportacion/pedidos?estado=&despuesDe=&limite=` | Los pedidos de la empresa del usuario por id, de a páginas (`{ pedidos, siguiente }`); `estado=pedido`: los pendientes de aprobación | 200, 400, 401, 403 |
| `GET /exportacion/pedidos/:id` | El pedido: alcance, reservados, motivo, estado, quién lo pidió y cuándo, quién lo resolvió y cuándo, el motivo del rechazo o de la falla y hasta cuándo se descarga. Para quien va a aprobar y para quien lo pidió. Nunca la clave ni la versión; el `manifiesto`, solo a quien lo pidió y con el pedido `listo` (T1-149) | 200, 401, 403, 404 |
| `POST /exportacion/pedidos/:id/aprobar` | Cuatro ojos: otra persona de la misma empresa (la comparación es por usuario, con `lower(btrim())` como la base; no por sesión). Bloquea el pedido (`for update`), lo pasa a `aprobado`, publica `exportacion.pedido-aprobado` `{ pedidoId }` y audita (`aprobar`), todo en una transacción | 200, 401, 403 (`cuatro-ojos`), 404, 409 |
| `POST /exportacion/pedidos/:id/rechazar` | Igual, con `{ motivo }` obligatorio; no publica nada (`rechazar`) | 200, 400, 401, 403, 404, 409, 422 |
| `GET /exportacion/pedidos/:id/descarga` | `{ url, venceEn }`: URL firmada de 5 minutos del archivo, solo para quien pidió un pedido `listo` (T1-149; ver «Descarga») | 200, 401, 403, 404, 409, 410, 502 |

Dos aprobaciones en paralelo del mismo pedido dejan una sola aprobación y una sola fila en el outbox: la segunda espera el bloqueo, ve el pedido ya aprobado y recibe 409. La auditoría guarda en `despues` el pedido, la empresa, el estado, quién resolvió y el motivo del rechazo; quién y cuándo, en el registro.

## Descarga (T1-149)

Orden de los controles (seguridad), y ninguno de los rechazos de 1 a 3 escribe nada (ni estado ni auditoría):

1. El rol `administracion` vigente: si no, 403.
2. La empresa del pedido: otra, 404 (como si no existiera; también un id que no existe o no es uuid).
3. Quien lo pidió (`pedido_por`): cualquier otro usuario de la misma empresa, incluido quien lo aprobó, 404.
4. El vencimiento, antes que el almacén: si `vence_el <= ahora`, `marcarVencido` (en su transacción, auditado a nombre de quien descarga) y 409 `pedido-vencido`. Un pedido que no está `listo`: 409 `pedido-no-listo` (`vencido`: `pedido-vencido`; `fallido` por archivo: 410).
5. `almacen.existe(clave, version)`: si lanza (permiso, red), 502 `almacen-no-disponible` y el pedido no cambia. Si el archivo falta, `listo` → `fallido` con `archivo-no-disponible` por un `update ... where estado = 'listo' and vence_el > ahora` que audita solo si cambió la fila, y 410 `archivo-no-disponible`. Si no cambió (otra descarga o la tarea lo cambiaron), se relee y se responde 409 o 410 según cómo quedó, nunca 500.
6. `almacen.urlFirmada(clave, version, 300)` y la auditoría `descargar` con quien descargó, el pedido, quién lo aprobó, la clave, la versión y hasta cuándo vale la URL (si el pedido sigue `listo` y sin vencer, con `for share`).

## Avance por el trabajo (T1-149)

Casos de uso de `src/aplicacion/avance.ts`, que `apps/worker` llama con su `Kysely` (o una transacción abierta) con `crm_app`. Cada uno corre en una transacción que audita (actor `sistema:exportacion.completa`, o el que se pase):

| Caso de uso | Qué hace | Rechaza |
| --- | --- | --- |
| `cargarPedidoParaExportar(db, id)` | Devuelve el pedido `aprobado` o `en-curso` que resolvió otra persona (auditoría `cargar-para-exportar`) | `PedidoNoExportable` (409 `pedido-no-exportable`, con `motivo`: `sin-aprobar`, `rechazado`, `ya-terminado:<estado>`, `sin-cuatro-ojos`), auditado como `no-exportar`; 404 |
| `marcarEnCurso(db, id)` | `aprobado` o `en-curso` → `en-curso`, suma un intento (el reintento es válido) | 409 `transicion-invalida` |
| `marcarListo(db, id, { clave, version, manifiesto, venceEl })` | `en-curso` → `listo` con el archivo y `venceEl` (lo calcula el trabajo con el vencimiento del almacén de T1-125) | 422 `archivo-incompleto` (falta algo, o `venceEl` no es posterior a ahora); 409 |
| `marcarFallido(db, id, motivo)` | `aprobado` o `en-curso` → `fallido` con su motivo | 422 `motivo-obligatorio`; 409 `transicion-invalida` desde `pedido`, `rechazado`, `listo` o `vencido` (no cambia nada) |
| `marcarVencido(db, id)` | `listo` → `vencido` si `vence_el <= ahora`, por `update` condicional; audita solo si cambió la fila. Devuelve si lo venció | Nada: si ya está vencido o no venció, termina sin auditar |
| `fallarPedidoSinTerminar(db, id, { intentos, enCursoEn }, { tiempoMaximoMs })` | `en-curso` → `fallido` con `MOTIVO_EN_CURSO_SIN_TERMINAR` («el trabajo no terminó en el tiempo máximo») si `en_curso_en < ahora - tiempoMaximoMs` (por omisión 24 h), por `update` condicional sobre `estado = 'en-curso'` y el intento leído (`intentos` y `en_curso_en`): si un reintento lo retomó o lo terminó entre medio, no cambia. Audita `fallar` solo si cambió la fila. Devuelve si lo pasó a `fallido` (T1-222) | 500 `tiempo-maximo-invalido` si el tiempo máximo es menor que 13 h, mayor que 30 días o no es finito |
| `fallarAprobadoSinTrabajo(db, id)` | `aprobado` → `fallido` con `MOTIVO_APROBADO_SIN_TRABAJO` si `resuelto_en < ahora - 24 h`, por `update` condicional sobre `estado = 'aprobado'`. Audita `fallar` y publica `exportacion.pedido-fallido` solo si cambió la fila. No mira la cola: eso lo hace antes el barrido. Devuelve si lo pasó a `fallido` (T1-462) | Nada: si ya no está `aprobado` o no pasó el plazo, termina sin auditar ni publicar |

Tarea programada `exportacion.vencer-pedidos` (`17 3 * * *`, zona horaria por omisión del worker): barre los `listo` con `vence_el <= ahora` (en instante, no por día) y los vence uno por transacción con `marcarVencido` (actor `sistema:exportacion.vencer-pedidos`). Correrla dos veces da lo mismo; la tarea y una descarga a la vez dejan una sola transición.

Después, la misma tarea barre los `en-curso` cuyo último intento (`en_curso_en`, que `marcarEnCurso` actualiza en cada intento) es anterior a `ahora - tiempoMaximoEnCursoMs` y los pasa a `fallido` uno por transacción con `fallarPedidoSinTerminar` (`fallarPedidosSinTerminar`, actor `sistema:exportacion.vencer-pedidos`, motivo `MOTIVO_EN_CURSO_SIN_TERMINAR`), en lotes de 100 y con la señal de corte (T1-222): si el proceso del worker muere en el último intento, ningún manejador pasa el pedido a `fallido`. El tiempo máximo se configura con `crearTareaDeVencimiento({ tiempoMaximoEnCursoMs })` y vale 24 h por omisión (`TIEMPO_MAXIMO_EN_CURSO_MS`): entre un intento y el siguiente pasan como mucho el vencimiento del trabajo (6 h, ADR 0016), la espera al reintento, que pg-boss 12.38.1 calcula con jitter (`retryDelay * (2^n / 2 + 2^n / 2 * random())`: de 5 a 10 min antes del segundo intento y de 10 a 20 min antes del tercero), lo que pg-boss tarda en detectar el vencimiento (`superviseIntervalSeconds`, 60 s) y lo que el reintento espere en cola: el worker toma de a un trabajo (`batchSize: 1`) y la política `exclusive` es única por pedido, así que los trabajos de otros pedidos van adelante, cada uno de hasta 6 h. El mínimo de 13 h (`TIEMPO_MINIMO_EN_CURSO_MS`, plan/decisiones.md) cubre un trabajo de otro pedido adelante (12 h 22 min); la espera en cola no tiene cota y ningún tiempo la acota: la solución es el puerto `TrabajosDeExportacion` (abajo, T1-263), y el tiempo máximo queda como respaldo para el proceso muerto sin trabajo vivo. Uno menor que 13 h o mayor que 30 días (`TIEMPO_TOPE_EN_CURSO_MS`) se rechaza al armar la tarea, no en cada corrida. Si el trabajo termina después, `marcarListo` falla (el pedido ya está `fallido`) y el worker borra la copia subida (T1-126). Correrla dos veces da lo mismo.

**El trabajo en la cola (T1-263; ADR 0009 §2).** Antes de pasar a `fallido` un pedido candidato, el barrido pregunta por el puerto `TrabajosDeExportacion` (`estadosDelPedido(pedidoId)`) los estados de **todos** los trabajos `exportacion.completa` con `singletonKey` igual al pedido (`created`, `retry`, `active`, `completed`, `failed` o `cancelled`, los de pg-boss 12.38.1; puede haber más de uno: la política `exclusive` solo impide dos vivos a la vez). Si **alguno** está `created`, `retry` o `active` (`algunTrabajoVivo`, que mira la lista entera; un estado desconocido cuenta como vivo), no lo falla ni audita nada: le queda un intento. Si todos terminaron, o no hay ninguno, lo falla como antes. Si el puerto falla, el barrido falla sin tocar ese pedido y la próxima corrida vuelve a intentar. `crearTareaDeVencimiento({ trabajos })` y `fallarPedidosSinTerminar(db, { trabajos })` exigen el puerto (`puerto-de-trabajos-faltante` si falta). El módulo no lee el esquema `pgboss`: el adaptador con pg-boss (`findJobs`) es de `apps/worker` (T1-267), y devuelve las filas de todas las páginas o lanza, nunca una lista parcial. La tarea se arma solo con ese puerto: `tareas` no la trae.

- **Carrera.** La lectura del puerto no está en la misma transacción que el `update` del pedido. Si entre las dos un trabajo pasa a `active` y `marcarEnCurso` suma un intento, el `update` condicional de `fallarPedidoSinTerminar` sobre `intentos` y `en_curso_en` no lo falla (lo muestra un test). Queda sin cubrir un trabajo que pg-boss crea o empieza después de leer «sin trabajo vivo» y que todavía no llamó a `marcarEnCurso` cuando corre el `update`: el pedido pasa a `fallido` y ese trabajo no lo exporta (`motivoParaNoExportar`) o, si ya subió el archivo, `marcarListo` falla y el worker borra la copia (T1-126). Para ese pedido hay que pedir la exportación de nuevo.

**Aprobado sin trabajo (T1-462).** pg-boss borra a los 14 días un trabajo que nadie tomó (`retention_seconds` por omisión). Si el pedido seguía `aprobado`, nadie lo exportaba ni lo fallaba. Al final de la misma tarea, `fallarAprobadosSinTrabajo` busca los `aprobado` hace más de 24 h, pregunta por el puerto `TrabajosDeExportacion` y, si no hay ningún trabajo vivo, los pasa a `fallido` con `fallarAprobadoSinTrabajo` (actor `sistema:exportacion.vencer-pedidos`). El motivo es «el trabajo que hacía la exportación ya no existe: hay que pedir la exportación de nuevo». Con un trabajo vivo no lo toca, pase el tiempo que pase. Si la cola no se puede leer, la corrida falla y el pedido queda como estaba.

- **Plazo: 24 h desde la aprobación** (`TIEMPO_MAXIMO_APROBADO_SIN_TRABAJO_MS`, fijo). Tiene que cubrir lo que tarda en encolarse el trabajo después de aprobar: si el suscriptor falla, el despachador lo reintenta 8 veces, con esperas que suman hasta 3 h 3 min y nueve intentos de hasta 15 min. Son menos de 6 h; agotadas, ya nadie lo encola. Son las mismas 24 h que las del pedido `en-curso`.
- **Límite.** Si el worker estuvo parado más de 24 h desde la aprobación y el barrido corre antes de que se encole lo atrasado, el pedido pasa a `fallido` y hay que pedirlo de nuevo.
- **Sin la configuración de la exportación** (solo fuera de producción) no hay cola ni quien encole: un pedido aprobado pasa a `fallido` después de las 24 h.
- **Carrera.** La cola se lee antes de tomar el candado del pedido, que es el del `update`. Si el worker toma el pedido después de la lectura, el `update` lo encuentra `en-curso` y no lo cambia. Con el candado primero, el worker esperaría y encontraría el pedido `fallido`, y el candado quedaría tomado mientras responde pg-boss. Ningún orden cubre un trabajo que se encola después de la lectura y que todavía no pasó el pedido a `en-curso`: el pedido pasa a `fallido` y ese trabajo no lo exporta.

## Pedido de exportación (REQ-PLA-011)

Estados: `pedido`, `aprobado`, `rechazado`, `en-curso`, `listo`, `fallido` y `vencido`. Solo las transiciones válidas, nunca hacia atrás:

| Desde | Hacia |
| --- | --- |
| `pedido` | `aprobado`, `rechazado` |
| `aprobado` | `en-curso`, `fallido` |
| `en-curso` | `en-curso` (reintento: suma un intento), `listo`, `fallido` |
| `listo` | `vencido`; `fallido` solo con `archivo-no-disponible` (la descarga, T1-149; fuera de la tabla del dominio: `puedeFallarPorArchivo`) |
| `rechazado`, `fallido`, `vencido` | ninguno (finales) |

- **Cuatro ojos**: aprueba o rechaza otra persona con rol `administracion` de la misma empresa, nunca quien pidió. El rechazo lleva motivo.
- **Fallido** solo desde `aprobado` o `en-curso`, con motivo: un pedido sin aprobar termina sin cambiar. La única excepción es la descarga que encuentra el archivo faltante antes de vencer (`listo` → `fallido`, motivo `archivo-no-disponible`); `marcarFallido` no la acepta.
- **Listo** guarda la clave y la versión del archivo en el almacén de exportaciones, hasta cuándo se puede descargar (`vence_el`) y el manifiesto.
- La tabla de transiciones de `src/dominio/pedido.ts` es la misma que hace cumplir la base.

## Datos

- `exportacion.pedidos`: id (uuid), `empresa_id`, `pedido_por`, `alcance` (`completa`), `incluye_reservados`, `motivo`, `estado`, `pedido_en`; la resolución (`resuelto_por`, `resuelto_por_empresa`, `resuelto_en`, `motivo_de_resolucion`); `intentos` y `en_curso_en`; el archivo (`clave`, `version`, `vence_el`, `manifiesto` jsonb, `listo_en`); la falla (`motivo_de_falla`, `fallido_en`) y `vencido_en`. Índice por empresa, estado y fecha.
- La base es la última defensa (migración `0002-pedidos.sql`):
  - `check`: quien resuelve es de la empresa del pedido; todo pedido fuera de `pedido` tiene `resuelto_por`; `listo` tiene clave, versión, `vence_el` y manifiesto; `fallido` y `rechazado` tienen su motivo.
  - Trigger `pedido_nace_pedido` (before insert): un pedido solo nace en `pedido`, sin resolución, sin archivo, sin falla y con cero intentos.
  - Trigger `pedido_sin_retroceso` (before update): solo las transiciones válidas; al resolver, `resuelto_por` no nulo, distinto de `pedido_por` (`is distinct from`) y de la misma empresa, con fecha; campos congelados (`empresa_id`, `pedido_por`, alcance, `incluye_reservados`, motivo y fecha del pedido siempre; la resolución, `clave` y `version` una vez fijadas).
  - Migración `0003-pedido-congelado-por-estado.sql` (T1-166): `pedido_sin_retroceso` hace que cada transición escriba solo las columnas de su estado destino (la resolución al salir de `pedido`; `en_curso_en` e `intentos` al entrar en `en-curso`, con `intentos` = anterior + 1 y `en_curso_en` sin retroceder; el archivo en `en-curso` → `listo`; la falla al pasar a `fallido`; `vencido_en` en `listo` → `vencido`) y nada de eso vuelve a cambiar; cuatro ojos con `lower(btrim(...))`. `check` nuevos: `pedido_por` y `resuelto_por` con formato de `sub` (sin espacios al borde, minúsculas, `^[a-z0-9][a-z0-9._:@-]*$`, hasta 255), `resuelto_en >= pedido_en` y el archivo nulo en `pedido`, `aprobado`, `rechazado` y `en-curso`.
  - Migración `0004-archivo-no-disponible.sql` (T1-149): reemplaza `pedido_sin_retroceso` con todo lo anterior y una sola excepción, `listo` → `fallido` solo con `motivo_de_falla = 'archivo-no-disponible'` exacto y su `fallido_en` (la clave, la versión, el vencimiento y el manifiesto quedan como estaban); con otro motivo o sin motivo, 42501. Suma el índice parcial `pedidos_listos_por_vencimiento` del barrido.
  - Migración `0005-fechas-en-orden-y-finitas.sql` (T1-184): `check` de orden entre estados, cuando las fechas están cargadas (`orden_en_curso_tras_resolucion`: `en_curso_en >= resuelto_en`; `orden_listo_tras_en_curso`: `listo_en >= en_curso_en`; `orden_fallido_tras_lo_anterior`: `fallido_en >= coalesce(listo_en, en_curso_en, resuelto_en)`; `orden_vencido_tras_listo`: `vencido_en >= listo_en`) y `fechas_finitas`, que rechaza `'infinity'` y `'-infinity'` en todas las columnas de fecha. Antes de sumarlos cuenta las filas que no cumplen y falla con 23514 sin corregirlas. El avance (`marcarEnCurso`, `marcarListo`, `marcarFallido`, `marcarVencido`, `fallarPedidoSinTerminar`, `fallarAprobadoSinTrabajo` y la falla por archivo de la descarga) escribe cada fecha como el máximo entre el `ahora` del llamador y las fechas de los estados anteriores (`src/aplicacion/fechas.ts`, T1-270): la aprobación usa el `now()` de la base y el reloj del worker o de la API puede ir atrás, y así no choca con estos `check`.
  - `exportacion.rechazar_borrado()` rechaza `DELETE` y `TRUNCATE` (migración `0001-inalterabilidad.sql`; contrato 24.3.3).
- `crm_app` tiene `select`, `insert` y `update` sobre `pedidos` (sin `delete`). `crm_exportacion` la lee como a cualquier otra tabla (ADR 0015).
- Errores de la base: `23514` (`check_violation`) para lo incompleto o incoherente; `42501` (`insufficient_privilege`) para lo que no se permite (volver atrás, cambiar lo congelado, resolver el pedido propio, borrar).

## Textos en la auditoría y en los eventos

T1-504; REQ-PLA-003 y REQ-PLA-011; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3. La cadena de auditoría no se corrige y sale entera en la exportación final, también en la pedida sin los datos reservados. La regla es la de `plan/decisiones.md` (2026-12-25, «Datos de personas en la auditoría de los módulos»): los motivos quedan en claro y la ayuda del campo pide no escribir nombres ni datos de personas.

| Texto | Quién lo escribe | Dónde queda en claro |
| --- | --- | --- |
| Motivo del pedido (`motivo` de `POST /exportacion/pedidos`) | Una persona | Auditoría `pedir` (`despues.motivo`) y `pedidos.motivo` |
| Motivo del rechazo (`motivo` de `POST /exportacion/pedidos/:id/rechazar`) | Una persona | Auditoría `rechazar` (`despues.motivo`) y `pedidos.motivo_de_resolucion` |
| Motivo de la falla (`motivoDeFalla`) | El sistema: una constante; si la cadena de auditoría no verifica, el número del registro y el motivo técnico; o, con los reintentos agotados, el mensaje del error técnico. Lo pasa `apps/worker` a `marcarFallido` | Auditoría `fallar` (`despues.motivoDeFalla`) y `pedidos.motivo_de_falla` |

- El módulo no tiene otro texto escrito a mano ni una tabla reservada. `alcance` llega como texto, pero solo se acepta `completa`.
- Es una advertencia, no un control: nada impide escribir un nombre en un motivo, y después no se puede sacar de la auditoría.
- Los dos eventos llevan solo `pedidoId`. Los demás campos auditados son ids (también el del usuario que actuó, como en toda la auditoría), estados, códigos, fechas, números y la clave y la versión del archivo.
- El módulo guarda el motivo de la falla tal como lo recibe `marcarFallido`: quien lo llama no le tiene que pasar datos de personas.
- Un campo de texto nuevo en el cuerpo de una ruta hace fallar `src/http/textosDeLaAuditoria.test.ts` hasta que se clasifica ahí; hay que sumarlo también a esta tabla.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript y el esquema de validación están en `src/contratos.ts` (`EVENTOS_DE_EXPORTACION`, `validarDatosDePedidoAprobado`). `exportacion.pedido-fallido` todavía no tiene validador: nadie lo consume. Un cambio incompatible sube la versión.

### `exportacion.pedido-aprobado` · versión 1

Lo publica la aprobación del pedido (T1-148), por outbox en la misma transacción: no hay aprobación sin evento ni evento sin aprobación (ADR 0003 y 0016). Si el trabajo se pierde después, ver «Aprobado sin trabajo». Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `pedidoId` | string (uuid) | Id del pedido aprobado; el resto se lee del pedido |

El esquema es estricto: rechaza un payload sin `pedidoId`, con un `pedidoId` que no es uuid o con campos que no se esperan (`evento-invalido`).

Lo consume `apps/worker` (T1-126): un suscriptor valida el payload y encola el trabajo pg-boss `exportacion.completa` con el mismo `{ pedidoId }`, `singletonKey` igual al `pedidoId` y un vencimiento mayor a los 900 s por omisión de pg-boss; la tarea exporta con `crm_exportacion` y avanza el pedido por la capa de aplicación del módulo (T1-149). El handler es idempotente por `evento.id`.

Reservados: ninguno.

### `exportacion.pedido-fallido` · versión 1

Un pedido `aprobado` pasó a `fallido` porque ya no tenía un trabajo que lo exportara (T1-462). Lo publica `fallarAprobadoSinTrabajo`, por outbox en la misma transacción. **Las demás fallas del pedido todavía no lo publican** (`marcarFallido`, `fallarPedidoSinTerminar` y el archivo no disponible de la descarga): solo se auditan. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `pedidoId` | string (uuid) | Id del pedido fallido; el motivo y el resto se leen del pedido |

Lo consume: nadie todavía (`apps/worker` no tiene un suscriptor de este evento).

Reservados: ninguno.
