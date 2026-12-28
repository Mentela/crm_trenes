---
id: T1-540
titulo: Worker: la cola de las tareas programadas no guarda el mensaje del error
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-512, T1-537, T1-549]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Cuando falla una tarea programada (`apps/worker/src/tareas.ts`), pg-boss guarda el error entero en `pgboss.job.output`. Un error de la base puede citar el nombre o el documento de una persona. [T1-512](T1-512-worker-el-motivo-de-una-exportacion-fallida-no-lleva-el-mensaje-del-error.md) lo resolvió para los trabajos a demanda. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Cuando una tarea programada falla, lo que se le lanza a pg-boss lleva la clase y el código del error con `codigoDelError` de `@crm/nucleo` (T1-537), sin el mensaje, el detalle ni el error original. `pgboss.job.output` no lleva nada más.
- El error entero queda en el log en cada intento fallido, con el nombre y el id del trabajo.
- El texto con que el worker escribe en el log la falla de un trabajo dice de qué trabajo es. Hoy todas salen como «error al despachar el outbox» (`src/worker.ts`), también las que avisa `@crm/eventos` desde T1-541.
- Al log no llegan los bytes de una respuesta externa, y un error que falla al leerlo no llega a la cola, como en T1-541. Se usa la entrada `@crm/eventos/fallas` de [T1-549](T1-549-eventos-el-filtro-de-las-fallas-se-puede-usar-desde-el-worker.md), sin copiarla.
- Vale para todos los trabajos del worker, no solo para `src/tareas.ts`. `src/mantenimiento.ts` deja de guardar `error.message` con `boss.fail`: guarda el código, salvo en `RestosSinBorrar`, cuyo mensaje lleva solo rutas y códigos del sistema. En `src/trabajos.ts` tampoco llega entero a la cola el error de escribir en el log, el de `boss.cancel` ni el de un `manejar` que lanza de forma síncrona. Un test por cada uno.
- Test con el cliente S3 real contra un servidor local que devuelve lo que recibe: ni la clave del objeto ni el identificador de la clave de acceso llegan al log ni a la cola.
- Los tests se corren con Node 24, el de producción.
- Los reintentos y los estados no cambian.
- Test con PostgreSQL: una falla de la base que cita el nombre de una persona no aparece en ninguna tabla, tampoco en las de pg-boss, y sí en el log.
- `pnpm verificar` en verde.
- `apps/worker` deja su copia de `codigoDelError` y usa la de `@crm/nucleo`; los tests de T1-512 pasan sin aflojar ninguno.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- No va a la auditoría ni a la exportación final, y pg-boss borra los trabajos terminados a los 7 días.
- Pedida por la sesión de revisión en la PR #550, 2026-12-28.

### Qué se hizo

- **Un solo lugar para las fallas del worker**, `src/fallas.ts`, sobre `@crm/eventos/fallas`. `dejarEnElLog` escribe el error en el log, una vez por falla y sin lanzar nunca: si el log falla, sale por la consola. `TrabajoFallido` es lo que recibe pg-boss: la clase y el código, sin el error original ni `cause`.
- **Tareas programadas** (`src/tareas.ts`): cada intento fallido deja su error en el log («falló un intento de la tarea `<nombre>`», con el nombre y el id) y pg-boss guarda una `TareaFallida`. Su `name` sigue siendo la clase del error, con el código si tiene, y por eso `conciliarFotos.test.ts` pasa sin cambios.
- **Trabajos a demanda** (`src/trabajos.ts`): tampoco llega entero a la cola el error de un `manejar` que lanza de forma síncrona, el de `boss.cancel`, el de escribir en el log ni uno que falla al leerlo.
- **Mantenimiento** (`src/mantenimiento.ts`): `boss.fail` guarda el código, salvo en `RestosSinBorrar`, reconocido por su clase.
- **Despachador** (`src/worker.ts`): el texto del log dice «Falló un intento del trabajo `<id>` de la cola `<cola>`» o «falló el despacho de los eventos».
- Se borró la copia de `codigoDelError`: `DONDE_QUEDO_EL_MENSAJE` quedó en `src/fallas.ts`.
- Las causas van al log aparte, en `causas`, con su `detail`: pino no lo copia.

### El error del almacén

`sinBytes` saca los bytes de una respuesta que no es HTTP, pero no alcanza con un error de S3 bien formado: el cliente copia en su error todos los campos que contestó el almacén. Con una firma que no coincide venían en claro `AWSAccessKeyId`, `Key` y `StringToSign`, y en un permiso negado el mensaje nombra al usuario y al objeto. `paraElLog` deja la clase, el código de S3, el estado HTTP y el id del pedido, también si el error viene como causa de otro. **De lo que pasa por este filtro, el texto que contestó el almacén no queda en ningún lado.** No pasan los avisos que escriben por su cuenta las conciliaciones de bienes y de sucesos (ver «Límites»). Está en el worker porque esta tarea no toca `plataforma/`.

### Qué lleva cada cola

| Cola | Datos del trabajo | ¿Van al log? |
| --- | --- | --- |
| Las 16 tareas programadas (sucesos, bienes, ambiente, exportación, STC y tráfico) | Ninguno (`null`) | No hay |
| `exportacion.completa` | `{ pedidoId }`, un uuid que se valida al encolar y al correr | No, solo el id del trabajo |
| `exportacion.completa.limpiar-restos` | `{ maquina, pid }`: el nombre del equipo y el número de proceso | No |
| `eventos-internos` (despachador) | `{ suscriptor, eventoId }` | Sí: son ids y un nombre del código |
| `eventos-webhooks` (despachador) | `{ entregaId, intentosPrevios }` | Sí: un id y un número; la dirección no está |
| `__pgboss__send-it` (de pg-boss) | El nombre de la tarea y sus opciones de envío | No la atiende el worker |

Ninguna trae hoy un texto escrito por una persona, un correo ni una dirección con clave. Como un trabajo futuro, o uno con el payload inválido, podría traerlos, las colas del worker no mandan sus datos al log ni a la consola. Lo prueba un test con un trabajo inventado que lleva un motivo, un correo y una URL con clave.

### Límites

- Si el trabajo sale bien y falla la consulta con que pg-boss lo marca terminado, pg-boss guarda ese error suyo, entero (el mismo límite de T1-541). La fila lleva ids, fechas y opciones.
- `__pgboss__send-it` es de pg-boss: si falla al encolar una tarea, guarda su propio error.
- Un error `HPE_*` (respuesta que no es HTTP) queda como «Error» en la cola; el código está en el log. Aceptado por la sesión de revisión.
- La clave del objeto sí está en el log en tres casos a propósito, para que alguien encuentre el archivo: «exportación completa lista», «no se pudo borrar una exportación sin registrar» y los avisos de las conciliaciones de bienes y de sucesos.
- **Los avisos de esas conciliaciones llevan también el mensaje de S3**, que puede nombrar al usuario del almacén y el objeto. Los escriben los módulos y no pasan por este filtro: `detalleDelError` en `modulos/bienes` (fotos y PDF del acta) y `conciliacionDeCargasDeEvidencia.ts` en `modulos/sucesos`. Se proponen dos tareas, una por módulo, para que lleven solo el código.
- `RestosSinBorrar` deja en la base la ruta de la carpeta temporal y el código del sistema.
- Con `LOG_LEVEL` en `fatal` o `silent` el error no queda en ningún lado. A dónde va el log lo define el despliegue (ver T1-512).
- La línea de T1-512 en `docs/arquitectura.md` enlaza `codigoDelError.ts`, que ya no existe: ese documento solo admite agregar líneas, y la nueva lo dice.
- Lo que ya esté en la cola no se corrige. Hoy no hay datos reales.

### Tests existentes

**No cambió ningún assert.** `src/codigoDelError.test.ts` prueba ahora la función de `@crm/nucleo/errores-en-registros` en lugar de la copia borrada: cambió el `import`, con los mismos casos y valores.

### Verificación

- `src/fallasSinMensaje.test.ts` (20 tests) corre el worker en modo producción como `crm_worker`, con PostgreSQL y pg-boss reales, y busca el dato en todas las tablas de la base. Antes del código fallaban 18. El otro, el del almacén que contesta un 400 en texto, ya pasaba: queda como control. El del suscriptor al que le falla el almacén se agregó después de la revisión independiente, y falla si se saca el filtro de `alFallar`. `src/fallas.test.ts` se escribió después del código.
- Con Node 24.24, en verde: `pnpm lint`, `pnpm limites`, `pnpm trazabilidad`, los tipos de `@crm/worker`, y Vitest sobre `apps/worker` (27 archivos, 368 tests) y `apps/api` (28, 353), con PostgreSQL y MinIO reales. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** cuando falla una tarea automática del sistema (los avisos de plazos, las conciliaciones, la limpieza de archivos), la cola de trabajos guarda el tipo y el código del error, no su mensaje. El error queda en el log del worker, sin lo que contestó el almacén de archivos. La excepción son los avisos de las conciliaciones de bienes y de evidencias de sucesos, que todavía llevan ese mensaje: se propone una tarea para cada módulo. No cambió ningún assert existente.
- **Por qué es sensible:** un error de la base puede citar el dato que lo causó, por ejemplo el nombre o el documento de una persona (Ley 25.326). La cola está en la base y en sus copias de respaldo.
- **Qué mirar:** el log del worker lleva ahora también los errores de las tareas programadas, y puede citar datos de personas. Falta definir quién lo lee, cuánto se guarda y si sale del equipo: hoy va a la salida estándar del proceso y el despliegue todavía no lo dice.
- **Si está mal:** si el log no se guarda, la causa de una falla se pierde y hay que esperar a que se repita; no se pierde ningún aviso, porque los reintentos no cambian. Si se guarda en un servicio externo, los datos que cite un error salen con él.
