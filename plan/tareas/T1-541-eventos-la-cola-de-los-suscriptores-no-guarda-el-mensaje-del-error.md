---
id: T1-541
titulo: Eventos: la cola de los suscriptores no guarda el mensaje del error
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: [T1-512, T1-537]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Cuando falla un suscriptor de un evento (`plataforma/eventos/src/despachador.ts`), pg-boss guarda el error entero en `pgboss.job.output`, y puede citar datos de una persona. En la cola de los webhooks, un envío rechazado ya deja solo un código, pero una falla de la base mientras se entrega deja el error entero. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Cuando falla un suscriptor, o la base durante la entrega a un webhook, lo que se le lanza a pg-boss lleva la clase y el código del error con `codigoDelError` de `@crm/nucleo` (T1-537), sin el mensaje, el detalle ni el error original. `pgboss.job.output` no lleva nada más.
- El error entero queda en el log en cada intento fallido, con el nombre y el id del trabajo.
- Los reintentos y los estados no cambian.
- Test con PostgreSQL: una falla de la base que cita el nombre de una persona no aparece en ninguna tabla, tampoco en las de pg-boss, y sí en el log. Uno por cada una de las dos colas.
- `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión en la PR #550, 2026-12-28.

### Qué se hizo (2026-12-28)

- **La cola:** cuando falla un suscriptor, o la base durante una entrega, a pg-boss le llega un `IntentoFallido` con un texto fijo, la clase y el código: «Falló regulatorio.hechos: DatabaseError 22P02. El mensaje del error quedó en el log del worker». `pgboss.job.output` guarda eso y su `stack`, que lleva el mismo texto y rutas del código. Vale también para un `AggregateError`, para un texto o un objeto que no es `Error` y para un error que cita el dato en `name` o en `code`.
- **El log:** cada intento fallido llama a `alFallar` con una `FallaDeTrabajo`: la cola, el id y los datos del trabajo (solo ids) y, en `errors`, el error original y cada una de sus causas por separado. Se mira cada causa aparte porque pino junta los mensajes de las causas pero no copia sus propiedades (el `detail` de PostgreSQL) ni una causa que no es un `Error`. Se comprobó con el log del worker.
- **Causas que antes se perdían y ahora quedan en el log:** el error de red o de DNS de una entrega, el de la base al leer la marca (`MarcaSinRespuesta` lo lleva ahora como `cause`), y el de un suscriptor que falla después de vencido su trabajo. Si falla la red y después la base al guardar el resultado, quedan los dos.
- **Si falla el log,** el error sale por la consola y a la cola llega igual solo el código. Pasa de verdad: pino lanza un error si se le da uno congelado (`Object.freeze`).
- `ErrorDeEntrega` dice la clase y el código cuando no hubo respuesta («Entrega ent_…: DatabaseError 57014»); antes decía «sin respuesta». Con respuesta sigue llevando el código HTTP.
- No cambian los reintentos, las esperas, los estados de la entrega ni los del trabajo.

### Lo que se miró de pg-boss 12.38.1

- No tiene tabla `archive`: los trabajos terminados quedan en `pgboss.job` hasta que se borran. Una cola de fallidos copia `output` en `source_output`; hoy ninguna cola la tiene, y un test la configura y comprueba que la copia sale limpia.
- Lo que guarda por su cuenta al vencer un trabajo o al apagarse es un texto fijo. `pgboss.warning` no se usa (`persistWarnings` apagado), y la tabla de instancias guarda la fecha del último error, no el error.

### Límites

- **Un caso sigue igual:** si el trabajo sale bien y falla la consulta con que pg-boss lo marca terminado, pg-boss guarda ese error suyo, entero. Desde el despachador no se puede interceptar. Es un error sobre la fila del trabajo, que solo lleva ids, así que no puede citar datos de una persona.
- En el log del worker estas líneas salen con el texto «error al despachar el outbox», porque `alFallar` se conecta en `apps/worker/src/worker.ts`, que esta tarea no toca. El error de adentro dice qué trabajo es. Conviene ajustar ese texto en T1-540.
- Con `LOG_LEVEL` en `fatal` o `silent` el error no queda en ningún lado. A dónde va el log y quién lo lee lo define el despliegue (ver T1-512).
- Un webhook que el receptor rechaza con un código HTTP no va al log: no hay error, el código está en `eventos.entregas.ultimo_error`, y un test existente (`ciclo.test.ts`) exige que no se avise.
- Lo que ya esté en la cola no se corrige. Hoy no hay datos reales.

### Verificación

- Los 13 tests de `src/fallasSinMensaje.test.ts` se vieron en rojo antes del código. Publican como `crm_app`, despachan como `crm_worker` y buscan el dato en todas las tablas de la base. Después de escribir el código se corrigieron dos de esos tests, que estaban mal armados: uno esperaba una lista exacta de tablas y pg-boss tiene además la partición; el otro usaba una IP y no pasaba por la resolución de nombres.
- **No cambió ningún assert existente.** Ninguno exigía el mensaje en la cola.
- En verde: `pnpm lint`, `pnpm limites`, `pnpm trazabilidad`, los tipos de `@crm/eventos`, `@crm/worker` y `@crm/api`, y Vitest sobre `plataforma/eventos` y `apps/worker` (38 archivos, 579 tests) y `apps/api` (26 archivos, 339 tests), con PostgreSQL y MinIO reales. `pnpm verificar` entero queda para el CI; la revisión independiente, para la sesión de revisión.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** cuando falla el aviso de un evento, a otro módulo o a un sistema externo, la cola de trabajos guarda el tipo y el código del error, no su mensaje. El error completo queda solo en el log del worker, en cada intento, con el trabajo que falló. No cambió ningún assert existente.
- **Por qué es sensible:** un error de la base puede citar el dato que lo causó, por ejemplo el nombre o el documento de una persona (Ley 25.326). La cola está en la base y en sus copias de respaldo.
- **Qué mirar:** el log del worker recibe ahora más errores enteros que antes, también los de red de los webhooks, y puede llevar datos de personas. ¿Está definido quién lo lee, cuánto se guarda y si sale del equipo? Hoy va a la salida estándar del proceso y el despliegue todavía no lo define.
- **Si está mal:** si el log no se guarda, la causa de una falla se pierde y hay que esperar a que se repita; no se pierde ningún evento, porque los reintentos no cambian. Si se guarda en un servicio externo, los datos que cite un error salen con él.
