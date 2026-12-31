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
- **El worker la llena mirando desde afuera** (`src/revisionDeAgotadas.ts`) lo fallido en pg-boss y en `eventos.entregas`, una vez por minuto y al arrancar. El camino de una entrega que anda bien no cambió: ni el orden, ni los reintentos, ni lo que se guarda en la cola.
- **Para la API y para T1-657** (`src/agotadas.ts`): `listarAgotadas`, `pedirReenvio` y `pendientesPorSuscriptor`. La interfaz está en `plataforma/eventos/SPEC.md`, «Una entrega agotada queda a la vista y se puede reenviar».
- **Pedir no es encolar.** La API atiende como `crm_app`, que no llega a pg-boss, y eso no cambió: escribe el pedido en la fila y el worker lo encola en la pasada siguiente.
- **La auditoría la escribe quien llama**, en la misma transacción. Es un parámetro obligatorio de `pedirReenvio`: si falla, no se pide nada.
- **Una externa reenviada exige que la marca de la base diga `produccion`**, aunque la primera vez haya salido sin marca: una `fallida` no recuerda si antes estuvo retenida. Si no la hay, espera.
- **`detener` ahora espera la pasada del barrido que esté corriendo.** Antes solo apagaba el reloj, y la base se podía cerrar en el medio. El worker ya le ponía un tope a esa espera.

### El orden

Un evento reenviado llega detrás de otros más nuevos. De los suscriptores de hoy ninguno depende del orden:

| Suscriptor | Qué pasa si llega tarde |
| --- | --- |
| `red-ferroviaria.baja-por-cierre-de-cruce` | La baja rige desde el día del cierre, no desde que llega. Si mientras tanto el cruce cambió y ya no corresponde, queda en `mensajes_rechazados` |
| `ambiente.incidentes-desde-sucesos` | Compara la fecha del evento con la del último que aplicó: uno viejo no pisa la ubicación, solo suma orígenes |
| `red-ferroviaria.precauciones-de-boletines` (todavía no registrado) | La exclusión puede llegar antes que la inclusión: se guardan por separado |
| El que encola la exportación completa | Hay un solo evento por pedido |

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
- **No cubre** un trabajo que espera más de 14 días sin que ningún worker lo tome: pg-boss lo borra y no llegó a fallar. Ya era así.

### Verificación

- **En rojo antes:** sin la migración fallan 45 tests, todos los de `agotadas.test.ts` y los de permisos de la tabla nueva. Además, seis cambios a propósito en el código: cinco los detectaron los tests, y para el sexto, sacar el candado entre workers, se agregó uno.
- Con PostgreSQL y pg-boss reales, publicando y pidiendo como `crm_app` y despachando como `crm_worker`: se agota, pg-boss borra el trabajo de ocho días y la entrega sigue a la vista; el worker parado más de siete días la registra al arrancar; dos pedidos a la vez, con el segundo esperando en el candado de la fila, y el efecto una sola vez.
- En verde, con Node 24: lint, límites, trazabilidad, los tipos de `plataforma/eventos`, `plataforma/operacion`, `apps/worker`, `apps/api`, `modulos/red-ferroviaria`, `modulos/ambiente` y `modulos/sucesos`, y Vitest sobre `plataforma/eventos`, `plataforma/operacion`, `apps/worker`, `apps/api` y los tres archivos de los suscriptores de red. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** cuando un módulo o un sistema externo no puede recibir un evento después de todos los reintentos, eso queda guardado hasta que lo reciba, en lugar de borrarse a los siete días. Una persona puede pedir que se reenvíe, y el pedido queda auditado. La API recibió permiso para leer esa lista y anotar el pedido. Va en alta porque cambia permisos de la base, aunque la tarea decía media.
- **Por qué es sensible:** si un evento se pierde sin que nadie lo sepa, dos módulos dicen cosas distintas, por ejemplo un cruce cerrado que la red muestra abierto (REQ-PLA-004). La lista no puede llevar datos de personas (Ley 25.326, art. 9): guarda solo ids, tipo, cantidad de intentos, fechas y un código.
- **Qué mirar:** ¿está bien que un aviso a un sistema externo reenviado a mano salga solo si la base está marcada como producción, y que si no lo está quede esperando?
- **Si está mal:** se deja de ofrecer el reenvío; la lista sigue sirviendo para saber qué no llegó. Lo que ya se reenvió no se deshace: el destinatario lo recibió una vez.
