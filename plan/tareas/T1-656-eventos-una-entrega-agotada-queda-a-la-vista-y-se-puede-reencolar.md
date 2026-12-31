---
id: T1-656
titulo: Eventos: una entrega agotada queda a la vista y se puede reencolar
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Si un módulo no puede recibir un evento, el despachador lo reintenta nueve veces en dos o tres horas y después lo abandona. El trabajo fallido queda solo en pg-boss, que lo borra a los siete días: después nadie sabe que ese evento no llegó. Por ejemplo, un suceso cierra un cruce y la red lo sigue mostrando abierto. Una entrega a un sistema externo sí queda, como `fallida` en `eventos.entregas`, pero no hay forma de volver a mandarla.

## Criterio de aceptación

- **Queda registrada.** Una entrega interna que agota sus intentos queda en una tabla propia, que pg-boss no borra: evento, suscriptor, intentos, fecha y código del error. Sin datos del evento ni el mensaje del error. Test con pg-boss real y plazos cortos: se agota, corre la limpieza de pg-boss y sigue a la vista.
- **Se puede reencolar a mano,** la interna y la externa, y queda auditado quién lo hizo y cuándo:
  - Si el suscriptor ya recibió ese evento, no hace nada.
  - Dos pedidos a la vez encolan una sola vez, y el efecto se aplica una sola vez (test simultáneo).
  - Una externa vuelve a pasar por los controles de hoy: base marcada como producción, suscripción activa y evento declarado externo.
- **Mientras esté pendiente no se borra su evento del outbox.** Hoy nada lo borra; la regla queda escrita y en la base, para cuando haya una limpieza.
- Una entrega que se recibe después deja de figurar como pendiente.
- Los permisos de `crm_worker` y `crm_app` son los justos (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004; ADR 0003; Ley 25.326, art. 9
- `plataforma/eventos/src/despachador.ts` y `fallas.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- **El orden no se conserva:** un evento reencolado días después llega detrás de otros más nuevos. La nota de cierre dice qué suscriptores de hoy dependen del orden.
- No hay ruta ni pantalla: va el caso de uso. El aviso a quien opera es [T1-657](T1-657-worker-avisar-a-quien-opera-que-una-entrega-se-agoto.md).
- Pedida por la sesión de revisión al leer la PR #651, 2026-12-30. No frena [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md).

### Qué se hizo (2026-12-31)

- **Tabla `eventos.entregas_agotadas`** (`0008-entregas-agotadas.sql`): una fila por destinatario y evento, con ids, tipo, intentos, desde cuándo y un código. La base rechaza un código con forma de mensaje (Ley 25.326, art. 9).
- **El worker la llena mirando desde afuera** (`src/revisionDeAgotadas.ts`) lo fallido en pg-boss y en `eventos.entregas`, una vez por minuto y al arrancar, antes que nada. El camino de una entrega que anda bien no cambió: ni el orden, ni los reintentos, ni lo que se guarda en la cola.
- **Para la API y para T1-657** (`src/agotadas.ts`): `listarAgotadas`, `pedirReenvio` y `pendientesPorSuscriptor`. La interfaz está en `plataforma/eventos/SPEC.md`, «Una entrega agotada queda a la vista y se puede reenviar».
- **Pedir no es encolar.** La API atiende como `crm_app`, que no llega a pg-boss, y eso no cambió: escribe el pedido en la fila y el worker lo encola en la pasada siguiente.
- **La auditoría la escribe quien llama**, en la misma transacción. Es un parámetro obligatorio de `pedirReenvio`: si falla, no se pide nada.
- **Una externa reenviada exige que la marca de la base diga `produccion`**, aunque la primera vez haya salido sin marca: una `fallida` no recuerda si antes estuvo retenida. Si no la hay, espera.
- **`detener` ahora espera la pasada del barrido que esté corriendo.** Antes solo apagaba el reloj, y la base se podía cerrar en el medio. El worker ya le ponía un tope a esa espera.

- **Corregido en la revisión de la PR #663:** una pasada que encontraba el candado tomado, o que fallaba, contaba como hecha, y la siguiente era un minuto después. El mantenimiento de pg-boss corre antes, y un trabajo de más de siete días se perdía sin rastro. Ahora:
  - Se cuenta solo la que corrió y terminó. Con el candado tomado se repite en la pasada siguiente, y si falla, a los cinco segundos.
  - La primera corre dentro de `iniciar`, con un tope de diez segundos. Si no puede, el worker arranca igual y lo avisa.
  - Mientras no haya una completa, pg-boss no borra los trabajos viejos de las dos colas: el worker le aplaza la limpieza. Es lo que más conviene mirar, porque escribe `pgboss.queue.maintain_on`, una columna de pg-boss. Se eligió porque no arrancar deja sin entregar todo lo demás, y arrancar sin aplazar pierde entregas. No hizo falta ningún permiso nuevo.

### El orden

Un evento reenviado llega detrás de otros más nuevos. Mirado en el código, suscriptor por suscriptor: **ninguno de los registrados hoy deja un dato viejo encima de uno nuevo**, pero en dos casos llegar tarde cambia el resultado.

| Suscriptor | Si llega días después que otro más nuevo del mismo objeto |
| --- | --- |
| `ambiente.incidentes-desde-sucesos` | Compara `ocurrido` con el del último que aplicó: uno viejo no pisa la línea, el ramal ni el km, solo suma orígenes. En orden queda igual. **Se pierde un dato si el incidente ya se cerró** (caso 1) |
| `red-ferroviaria.baja-por-cierre-de-cruce` | Hay un solo cierre por suceso. La baja rige desde el día del cierre y mira el cruce como era ese día. Si después cambiaron la condición legal, los atributos o los datos del cruce, si hay una acción legal o una señal posterior, o si ya tiene su baja, la red la rechaza: lo nuevo no se toca. **El cruce puede quedar abierto en la red** (caso 2) |
| El que encola la exportación completa (`apps/worker`) | Hay un solo evento por pedido, y el trabajo vuelve a mirar el estado del pedido: uno terminado no se exporta de nuevo |
| `red-ferroviaria.precauciones-de-boletines` (no registrado) | La exclusión y la inclusión se guardan por separado, en cualquier orden. **Este sí puede dejar un dato equivocado** (caso 3) |

1. **Módulo ambiente, sin tarea.** Un suceso abre un incidente por incendio. Se corrige y suma un derrame, y ese evento se agota. Una persona cierra el incidente: nadie le pide el aviso del derrame a Seguridad del Trabajo, porque el derrame no llegó. Al reenviarlo, `incidenteDesdeSuceso` no hace nada (`sin_cambios`), sin dejar rastro, y la entrega figura como recibida. En orden, el cierre se habría frenado. Pasa con cualquier atraso, no solo con un reenvío. Propuesta: que un origen nuevo sobre un incidente cerrado deje algo a la vista.
2. **Módulo red-ferroviaria, sin tarea.** El rechazo queda en `mensajes_rechazados`, que hoy no se ve por ninguna ruta, y la entrega figura como `recibida`. Por ejemplo: el cierre se agota, alguien registra una señal en ese cruce, y al reenviarlo la baja se rechaza. Hay que darla a mano. Propuesta: que ese rechazo se vea.
3. **Módulo red-ferroviaria, ya está en [T2-104](T2-104-red-ferroviaria-una-precaucion-registrada-tarde-no-pierde-ningun-km.md),** que va antes de registrar el suscriptor (T2-98). Boletines publica 240-245, después se registra un corrimiento con fecha anterior, y la precaución que llega tarde se lee con los km nuevos: queda en otro lugar.

Los tres casos salen de leer el código; no se probaron acá.

### Permisos que se agregan

- `crm_app`: SELECT de la tabla nueva y UPDATE de una sola columna, `reenvio_pedido_en`. Un `check` no lo deja pedir de nuevo una reenviada o cerrada, tampoco con SQL directo.
- `crm_worker`: INSERT y UPDATE por columna de la tabla nueva, sin cambiar qué evento ni de quién es, y SELECT de `entregas.actualizada_en`, para decir cuándo falló. Sin DELETE ni TRUNCATE.

### Asserts existentes que cambiaron

Todos en `permisosDelWorker.test.ts`, porque la tarea agrega una tabla. Son listas cerradas y siguen siendo exactas.

| Test | Exigía | Exige |
| --- | --- | --- |
| Lo directo de `crm_worker` en `eventos` (`DIRECTOS_EN_EVENTOS`) | La lista anterior | La misma más los 15 permisos de `entregas_agotadas` y SELECT de `entregas.actualizada_en` |
| Lo que hereda de `crm_app` (`HEREDADOS_EN_EVENTOS`, en tres tests; dos cambiaron el título) | INSERT en siete columnas del outbox | Eso más SELECT de las 13 columnas de `entregas_agotadas` y UPDATE de `reenvio_pedido_en` |
| `crm_app` en todo el esquema `eventos` (cambió el título) | USAGE e INSERT en siete columnas | Eso más los mismos 14 permisos |

### Lo que queda

- **La ruta de `apps/api`** para listar y reenviar, solo para `administracion`: este paquete no controla el rol. No tiene tarea en el plan todavía.
- **Una limpieza del outbox**, si se hace: qué tiene que respetar está en el SPEC.
- **No cubre** un worker que tarde más de un minuto entre que arranca pg-boss y llama a `iniciar`: en el medio limpia el disco y registra sus trabajos, que hoy es rápido. Cerrarlo del todo es de `apps/worker`.
- **No cubre** un trabajo que espera más de 14 días sin que ningún worker lo tome: pg-boss lo borra y no llegó a fallar. Ya era así.

### Verificación

- **En rojo antes:** sin la migración fallan 45 tests, todos los de `agotadas.test.ts` y los de permisos de la tabla nueva. Además, seis cambios a propósito en el código: cinco los detectaron los tests, y para el sexto, sacar el candado entre workers, se agregó uno.
- Con PostgreSQL y pg-boss reales, publicando y pidiendo como `crm_app` y despachando como `crm_worker`: se agota, pg-boss borra el trabajo de ocho días y la entrega sigue a la vista; el worker parado más de siete días la registra al arrancar; dos pedidos a la vez, con el segundo esperando en el candado de la fila, y el efecto una sola vez.
- En verde, con Node 24: lint, límites, trazabilidad, los tipos de `plataforma/eventos`, `plataforma/operacion`, `apps/worker`, `apps/api`, `modulos/red-ferroviaria`, `modulos/ambiente` y `modulos/sucesos`, y Vitest sobre `plataforma/eventos`, `plataforma/operacion`, `apps/worker`, `apps/api` y los tres archivos de los suscriptores de red. `pnpm verificar` entero queda para el CI.

- **De la corrección de la PR #663:** ocho tests nuevos de la revisión y uno de dos suscriptores del mismo evento. Seis se vieron en rojo antes de tocar el código. Los otros tres cubren algo que ya andaba o que es nuevo, y se vieron en rojo sacando la regla: la condición por suscriptor, la espera de `detener` y el corte si lo detienen mientras arranca. Ninguno de los asserts existentes cambió. El de ocho días usa el mantenimiento real de pg-boss, con su propio reloj. Con Node 24, `plataforma/eventos` y `apps/worker` enteros en verde.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** cuando un módulo o un sistema externo no puede recibir un evento después de todos los reintentos, eso queda guardado hasta que lo reciba, en lugar de borrarse a los siete días. Una persona puede pedir que se reenvíe, y el pedido queda auditado. Si el worker todavía no pudo guardar eso, le pide a la cola que no borre lo viejo hasta un día después. La API recibió permiso para leer esa lista y anotar el pedido. Va en alta porque cambia permisos de la base, aunque la tarea decía media.
- **Por qué es sensible:** si un evento se pierde sin que nadie lo sepa, dos módulos dicen cosas distintas, por ejemplo un cruce cerrado que la red muestra abierto (REQ-PLA-004). La lista no puede llevar datos de personas (Ley 25.326, art. 9): guarda solo ids, tipo, cantidad de intentos, fechas y un código.
- **Qué mirar:** ¿está bien que un aviso a un sistema externo reenviado a mano salga solo si la base está marcada como producción, y que si no lo está quede esperando?
- **Si está mal:** se deja de ofrecer el reenvío; la lista sigue sirviendo para saber qué no llegó. Lo que ya se reenvió no se deshace: el destinatario lo recibió una vez.
