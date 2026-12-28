---
id: T1-512
titulo: Worker: el motivo de una exportación fallida no lleva el mensaje del error
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-504]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Cuando una exportación agota los reintentos, `motivoDe` (`src/exportacion/exportacionCompleta.ts`) guarda el mensaje del error en el pedido y en la auditoría. Un error de la base puede citar un valor, y de la auditoría no se puede sacar ([T1-504](T1-504-exportacion-clasificar-los-textos-escritos-a-mano-que-quedan-en-la-auditoria.md)). **Tiene que estar antes de la primera exportación con datos reales.**

## Criterio de aceptación

- El motivo guardado lleva el tipo o el código del error y un texto fijo. El mensaje completo queda solo en el registro técnico del worker (el log).
- Un test provoca un error de la base que cita un valor y comprueba que el valor no está en el pedido, en la auditoría ni en los eventos.
- La nota dice a dónde va el log del worker y si sale del equipo.
- Los asserts existentes no se aflojan. Si uno exige el mensaje completo en el motivo, la nota dice qué exigía y qué exige. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media:** decide qué queda para siempre en la auditoría.
- Orden: prioridad baja.
- Pedida por la sesión de revisión en la PR #525, 2026-12-25.

### Qué se hizo

- El motivo de una exportación que agota los reintentos es ahora «reintentos agotados: `<clase> <código>`. El mensaje del error quedó en el log del worker». Por ejemplo, `DatabaseError 22P02`, `Error ECONNREFUSED` o `S3ServiceException HTTP 503`.
- El código sale de `src/codigoDelError.ts`: la clase del error (de su prototipo) y un código solo si es de un vocabulario cerrado (SQLSTATE de un error de `pg`, código del sistema o `ERR_…` de Node, código de un `ErrorDeDominio`, estado HTTP del almacén). `message`, `detail` y `name` no se copian nunca.
- **También la cola:** pg-boss guarda en `pgboss.job.output` el error que se le lanza, con todas sus propiedades. Ahora recibe un `TrabajoFallido` con el código, sin el error original. Vale para todo trabajo a demanda (`src/trabajos.ts`); hoy el único es `exportacion.completa`.
- El error entero queda en el log en **cada** intento fallido («falló un intento del trabajo», con el id del trabajo), también cuando no se pudo cargar el pedido. Antes el log no lo tenía: llevaba el motivo, y solo en el último intento. Si el trabajo vence, el error que lo cortó queda en «la exportación completa venció».
- Si además no se puede borrar la carpeta temporal, los dos errores quedan en el log; antes el del borrado tapaba la causa. La carpeta la borra después la limpieza de restos (T1-411).
- No cambian los otros motivos, que ya eran textos fijos: vencimiento, apagado, carga fallida y cadena rota (este suma números de registro, que arma `verificarCadena`).

### A dónde va el log del worker

A la salida estándar del proceso, en JSON (`src/log.ts`: pino sin `transport`). El worker no usa `@crm/observabilidad`, así que no manda trazas ni registros por OTLP, y ningún código del repo lo saca del equipo. Quién junta esa salida, cuánto la guarda y quién la lee lo define el despliegue, que todavía no está en el repo. **El log puede llevar datos de personas**, porque el mensaje y el `detail` de un error de `pg` van enteros: si el despliegue lo manda a un servicio externo, esos datos salen (Ley 25.326), y hay que decidirlo ahí.

### Límites

- Con `LOG_LEVEL` en `fatal` o `silent` el mensaje no queda en ningún lado.
- El log propio de PostgreSQL también escribe sus errores, con el valor citado: es de la base, no del worker.
- Fuera de esta tarea, sin tocar: las tareas programadas (`src/tareas.ts`) y los suscriptores del despachador (`plataforma/eventos`) siguen dejando el error crudo en `pgboss.job.output`, salvo las que ya lo limpian. No va a la auditoría ni a la exportación final, y pg-boss borra los trabajos terminados a los 7 días.
- La tabla de textos de `modulos/exportacion/SPEC.md` todavía dice que el motivo lleva «el mensaje del error técnico»: es de otro módulo.
- Lo ya auditado no se corrige. Hoy no hay datos reales.

### Asserts existentes que cambiaron

- `src/exportacion/exportacionCompleta.test.ts`, «si falla en el último intento, el pedido queda fallido con el motivo»: exigía el motivo exacto «reintentos agotados: el almacén no responde», con el mensaje del error. Ahora exige, también exacto, «reintentos agotados: Error. El mensaje del error quedó en el log del worker». Es lo que pide la tarea.

### Verificación

Los tests nuevos y el assert cambiado se vieron fallar antes del código. `src/exportacion/motivoDeLaFalla.test.ts` corre el worker en modo producción como `crm_worker`: el evento encola la exportación, PostgreSQL falla citando «Juana Pérez, DNI …», y el test busca ese texto en todas las tablas de la base, incluidas las de pg-boss, y lo encuentra solo en el log.

La revisión independiente (dos revisores) encontró el caso de la carpeta temporal, corregido después con su test en rojo antes.

Con código de salida 0, antes de esa corrección: `pnpm lint`, los tipos de `@crm/worker` y `@crm/api`, `pnpm limites`, `pnpm trazabilidad`, y Vitest sobre `apps/worker` (25 archivos, 337 tests) y `apps/api` (25, 304), con PostgreSQL y MinIO reales. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** cuando una exportación de la concesión falla después de todos los reintentos, el motivo que queda en el pedido y en la auditoría lleva el tipo y el código del error, no su mensaje. Tampoco queda en la cola de trabajos. El mensaje completo está solo en el log del worker. Cambió un assert en `exportacionCompleta.test.ts`: exigía el mensaje del error en el motivo y ahora exige el texto fijo con el código.
- **Por qué es sensible:** un error de la base puede citar el dato que lo causó, por ejemplo el nombre o el documento de una persona (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final.
- **Qué mirar:** quien pidió la exportación ve ahora un código, no una explicación, y para saber qué pasó hay que leer el log del worker. ¿Está definido quién lo lee, cuánto se guarda y si sale del equipo? Hoy va a la salida estándar del proceso y el despliegue todavía no lo define.
- **Si está mal:** si el log no se guarda, la causa de una falla se pierde y hay que repetir la exportación para verla; no se pierde ningún dato de la concesión. Si se guarda en un servicio externo, los datos que cite un error salen con él.
