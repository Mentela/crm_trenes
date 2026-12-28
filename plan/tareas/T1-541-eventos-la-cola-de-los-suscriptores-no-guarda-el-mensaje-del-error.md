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
- **El log:** cada intento fallido llama a `alFallar` con una `FallaDeTrabajo`: la cola, el id y los datos del trabajo (solo ids) y, en `errors`, el error original (o su copia sin los bytes de la red) y cada una de sus causas por separado. Se mira cada causa aparte porque pino junta los mensajes de las causas pero no copia sus propiedades (el `detail` de PostgreSQL) ni una causa que no es un `Error`. Se comprobó con el log del worker.
- **Causas que antes se perdían y ahora quedan en el log:** el error de red o de DNS de una entrega, el de la base al leer la marca (`MarcaSinRespuesta` lo lleva ahora como `cause`), y el de un suscriptor que falla después de vencido su trabajo. Si falla la red y después la base al guardar el resultado, quedan los dos.
- **Si falla el log,** el error sale por la consola y a la cola llega igual solo el código. Pasa de verdad: pino lanza un error si se le da uno congelado (`Object.freeze`). Si también falla la consola, a la cola tampoco llega nada más.
- **Los bytes de la red no van al log.** Si la respuesta del receptor no es HTTP válido o trae cabeceras demasiado grandes (`HPE_*`), Node cuelga del error `rawPacket`, y un receptor que devuelve lo que recibe pone ahí el cuerpo del evento, la firma, el token de la consulta y el usuario y la clave de la URL. `src/errorParaElLog.ts` los saca en una copia, también de las causas y de un `AggregateError`; el error original no cambia. Quedan el mensaje, `code` y `reason`. Con el mismo criterio salen `data` (la respuesta como texto, en los errores `HPE_*` de `fetch`), `input` y `base` de una URL inválida, `cert` de un certificado que no corresponde y cualquier otro valor binario.
- **Un error que falla al leerlo** (un getter de `cause` o de `code` que lanza otro) deja en la cola «error ilegible», en las dos colas. Al log va lo que se pudo leer.
- `ErrorDeEntrega` dice la clase y el código cuando no hubo respuesta («Entrega ent_…: DatabaseError 57014»); antes decía «sin respuesta». Con respuesta sigue llevando el código HTTP.
- No cambian los reintentos, las esperas, los estados de la entrega ni los del trabajo.

### Lo que se miró de pg-boss 12.38.1

- No tiene tabla `archive`: los trabajos terminados quedan en `pgboss.job` hasta que se borran. Una cola de fallidos copia `output` en `source_output`; hoy ninguna cola la tiene, y un test la configura y comprueba que la copia sale limpia.
- Lo que guarda por su cuenta al vencer un trabajo o al apagarse es un texto fijo. `pgboss.warning` no se usa (`persistWarnings` apagado), y la tabla de instancias guarda la fecha del último error, no el error.

### Límites

- **Un caso sigue igual:** si el trabajo sale bien y falla la consulta con que pg-boss lo marca terminado, pg-boss guarda ese error suyo, entero. Puede ser un error sobre la fila del trabajo o uno de conexión, que lleva la dirección y el puerto de la base, sin usuario ni clave. No pasa por `alFallar`, y si el reintento sale bien se pierde. Se podría evitar llamando a `boss.complete` dentro del `try` del despachador: así queda un `IntentoFallido` limpio. Se decidió no hacerlo porque suma una consulta por trabajo y en ninguna prueba el error citó datos de una persona: la fila lleva ids, fechas y opciones.
- En el log del worker estas líneas salen con el texto «error al despachar el outbox», porque `alFallar` se conecta en `apps/worker/src/worker.ts`, que esta tarea no toca. El error de adentro dice qué trabajo es. Conviene ajustar ese texto en T1-540.
- Con `LOG_LEVEL` en `fatal` o `silent` el error no queda en ningún lado. A dónde va el log y quién lo lee lo define el despliegue (ver T1-512).
- Un webhook que el receptor rechaza con un código HTTP no va al log: no hay error, el código está en `eventos.entregas.ultimo_error`, y un test existente (`ciclo.test.ts`) exige que no se avise.
- Lo que ya esté en la cola no se corrige. Hoy no hay datos reales.

### Verificación

- Los primeros 13 tests de `src/fallasSinMensaje.test.ts` se vieron en rojo antes del código. Publican como `crm_app`, despachan como `crm_worker` y buscan el dato en todas las tablas de la base. Después de escribir el código se corrigieron dos de esos tests, que estaban mal armados: uno esperaba una lista exacta de tablas y pg-boss tiene además la partición; el otro usaba una IP y no pasaba por la resolución de nombres.
- La sesión de revisión hizo la revisión independiente sobre el commit `c0b42b6c`, sin hallazgos altos, y pidió los cambios de los bytes de la red, del error que falla al leerlo y de esta nota. Sumaron 13 tests: 5 en `src/fallasSinMensaje.test.ts`, uno con un receptor TCP que devuelve en crudo lo que recibe y el pino del worker, y 8 en `src/fallas.test.ts`. Se vieron en rojo antes del código, salvo el de la cadena de causas sin fin, que con el código anterior no terminaba. Sin la guarda de ciclos falla el test de las causas en ciclo.
- **No cambió ningún assert existente.** Ninguno exigía el mensaje en la cola.
- El CI de `abcd5e42` encontró que en Node 24, el de producción, el error de `fetch` con una respuesta ilegible viene sin código, y su `data` llegaba al log: acá se probaba con Node 22. Ahora se reconoce también por su nombre, `HTTPParserError`. Suma dos tests y cambia uno de esta PR, que exigía el código. Los tres se vieron con Node 22 y con Node 24.24; sin el arreglo, en Node 24 fallan dos.
- En verde: `pnpm lint`, `pnpm limites`, `pnpm trazabilidad`, los tipos de `@crm/eventos`, `@crm/worker` y `@crm/api`, y Vitest sobre `plataforma/eventos` y `apps/worker` (39 archivos, 594 tests, con Node 24.24), con PostgreSQL y MinIO reales. Vitest sobre `apps/api` (26 archivos, 339 tests) se corrió en `c0b42b6c` y no se repitió después. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** cuando falla el aviso de un evento, a otro módulo o a un sistema externo, la cola de trabajos guarda el tipo y el código del error, no su mensaje. El error, con su mensaje, queda solo en el log del worker, en cada intento, con el trabajo que falló y sin los bytes que contestó el sistema externo. No cambió ningún assert existente.
- **Por qué es sensible:** un error de la base puede citar el dato que lo causó, por ejemplo el nombre o el documento de una persona (Ley 25.326). La cola está en la base y en sus copias de respaldo.
- **Qué mirar:** el log del worker lleva ahora también los errores de los sistemas externos a los que se avisa, además de los de la base, y puede citar datos de personas. Falta definir quién lo lee, cuánto se guarda y si sale del equipo: hoy va a la salida estándar del proceso y el despliegue todavía no lo dice.
- **Si está mal:** si el log no se guarda, la causa de una falla se pierde y hay que esperar a que se repita; no se pierde ningún evento, porque los reintentos no cambian. Si se guarda en un servicio externo, los datos que cite un error salen con él.
