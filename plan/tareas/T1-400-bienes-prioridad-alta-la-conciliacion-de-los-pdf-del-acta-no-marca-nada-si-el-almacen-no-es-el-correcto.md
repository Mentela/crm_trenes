---
id: T1-400
titulo: Bienes: prioridad alta: la conciliación de los PDF del acta no marca nada si el almacén no es el correcto
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-218, T1-393]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

[T1-218](T1-218-worker-registrar-la-conciliacion-de-los-pdf-huerfanos-del-acta-del-inventario-inicial.md) puso en marcha la conciliación de los PDF del acta del inventario inicial. Con el worker apuntado a otro bucket, o a uno vacío, marca `fallida` cada hora hasta 500 intenciones cuyo PDF sí se subió. Cada marca queda en la auditoría encadenada y a los 30 días es final. [T1-393](T1-393-bienes-prioridad-alta-la-conciliacion-de-fotos-no-marca-nada-si-el-almacen-no-es-el-correcto.md) ya lo evita en las fotos. **Tiene que estar antes del primer despliegue a producción** (condición de la sesión de revisión para la PR #428).

## Criterio de aceptación

- **Comprobación previa del almacén**, como en T1-393, con un PDF `asentada` reciente: si falla, la corrida no marca ninguna intención y el trabajo termina `failed`, con el motivo en el log. Sin ningún PDF asentado no marca `fallida` ninguna, lo dice en el log y las deja `pendiente`.
- **Tope de falla sistémica, por línea y absoluto**, con las mismas reglas de T1-393: por encima no se marca ninguna de esa línea y la corrida termina `failed`.
- **Tope de tamaño:** `crearTareaDeConciliarPdfsDelActa` recibe `tamanoMaximoDeArchivo` y lo usa en lugar de los 50 MiB fijos. Un test con un PDF más grande que 50 MiB y un tope mayor no lo marca `huella-distinta`.
- **Error aislado:** si la base rechaza la escritura de una intención, las demás de la corrida se concilian igual y el trabajo termina `failed`.
- **Cada marca publica su evento en el outbox**, en la misma transacción que la audita. Hoy solo audita.
- Tests contra MinIO: bucket equivocado, sin PDF asentados, falla sistémica con la comprobación previa en verde y un PDF perdido entre varios sanos, que sí queda `fallida`.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; ADR 0002 y 0017; REQ-BIE-006 ([plan/requisitos/BIE.md](../requisitos/BIE.md)).

## Notas

- **Sensible, prioridad alta:** son los PDF del Acta de TdP y sus comunicaciones.
- Dónde mirar: `src/aplicacion/conciliacionDePdfsDelActa.ts` (`TOPE_PARA_REEXAMINAR_UNA_FALLIDA_MS`, la rama `ausente` y el recorrido de la corrida) y `src/worker.ts`.
- Mientras tanto, el worker no arranca si `ARCHIVOS_TAMANO_MAXIMO_MB` no es 50. Al terminar, `apps/worker` pasa el tope y saca ese control: va en otra tarea, por ser otro paquete.

### Criterios sumados y permiso de alcance (2026-12-24)

Los sumó la sesión de revisión después de T1-398 (PR #435) y llegaron con el encargo de esta tarea; valen igual que los de arriba.

1. La conciliación de fotos (T1-393) y la de los PDF no comprueban el almacén con una sola guardada. Además de la más reciente, por cada pendiente que se va a marcar comprueban la guardada, o el PDF asentado, más cercana anterior a su último intento y, si no hay, la más cercana posterior. Sin repetir consultas al almacén por el mismo control y sin una consulta SQL por fila. Si alguna falla, la corrida no marca ninguna y termina `failed`.
2. A la foto o al PDF de control no se le exige el plazo de `ARCHIVOS_RETENCION_DIAS`: alcanza con que esté, con su versión registrada y en COMPLIANCE. Vale para el worker y para el cierre manual. Lo que se exige a la foto pedida o pendiente no cambia.
3. `SPEC.md`: si alguna lectura o exportación llega a mostrar el historial de auditoría de los cierres manuales, tiene que sacar `fotosDeControl` o dejar solo las de la empresa y el alcance del usuario (contrato 7.2.10.2).

Permiso de alcance, acordado con la sesión de revisión: además de `modulos/bienes`, un solo archivo de `apps/worker`, `src/conciliarPdfsDelActa.test.ts`, porque dos de sus tests exigían `fallida` sin ningún PDF asentado. Solo la preparación, la lista de claves consultadas y un test nuevo sin ningún asentado.

### Plan

(1) `comprobacionDelAlmacen.ts` sirve para fotos y PDF: lo que cambia es de dónde salen los registros y los textos (`pdfsDeControl.ts`), y `fotosDeControl` se muda ahí desde `cierreDeFotos.ts`; (2) la corrida de los PDF comprueba, mira el lote y después escribe; (3) error aislado, evento y tope de tamaño; (4) tests contra PostgreSQL y dos buckets de MinIO, vistos en rojo contra el código anterior; (5) SPEC y arquitectura.

### Hecho (2026-12-24)

- Los cinco cambios del criterio en los PDF y los tres criterios sumados. El detalle está en `modulos/bienes/SPEC.md`, «Comprobación del almacén antes de marcar PDF» y «Comprobación del almacén antes de marcar fotos». Evento nuevo: `bienes.pdf-del-acta-conciliado`.
- Se partió de un borrador sin probar de otro agente, revisado entero y cambiado en la regla del control más cercano.
- Lectura de «cada pendiente que se va a marcar»: las que el almacén da por ausentes o sin retención y que ningún tope frenó. Por una que está en el almacén no se comprueba ningún control: la decide su propio contenido. Si se comprobara también por esas, al volver al bucket correcto una foto sana quedaría trabada para siempre por una guardada que está en el otro.
- «No marca ninguna» se tomó al pie de la letra: si falla un control, la corrida tampoco asienta las que están bien.
- La revisión del diff la hizo el mismo agente con las guías de código y de seguridad, porque en esta sesión no había subagentes. Falta una revisión independiente.

### Asserts que cambiaron en tests existentes

- `modulos/bienes/src/aplicacion/conciliacionConElAlmacenEquivocado.test.ts`, «con más días de retención…»: exigía `AlmacenSinComprobar` y la foto `pendiente`. Ahora exige que la corrida termine sin error y que la pendiente que no cumple el plazo nuevo quede `fallida`. Es el criterio sumado 2: el error era por la foto de control.
- `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.test.ts`, «una comunicación asentada no se concilia…»: exigía ninguna consulta al almacén antes de la antigüedad mínima, y una después. Ahora exige la del PDF asentado en la primera corrida; en la segunda, esa más dos de la pendiente (al mirar el lote y al conciliarla).
- `modulos/bienes/src/credencialDelWorker.test.ts`, el de los PDF: exigía que no se publicara ningún evento. Ahora exige uno por marca, en la misma transacción.
- `apps/worker/src/conciliarPdfsDelActa.test.ts`: la lista de claves consultadas suma la del asentado y las pendientes figuran dos veces por corrida; en el segundo test se cuenta en cada corrida. Los estados, la auditoría, las alertas y los trabajos se exigen igual que antes. El test nuevo, sin ningún asentado, exige `pendiente`, sin auditoría, el aviso en el log y el trabajo `completed`, como en las fotos.

### Límites conocidos

- **Una sola ausente puede frenar todo.** Mientras quede `pendiente` una ausente cuyo control falta en el almacén del worker, la conciliación de todas las líneas termina `failed` cada hora y no asienta tampoco las sanas. En las fotos, el cierre manual tampoco la cierra, porque comprueba el mismo control; se destraba si se reenvía la foto, que con el informe inicial cerrado se rechaza. Con los PDF no hay salida desde el sistema. Una foto sana que espera puede encontrar cerrado el informe de su línea (contrato 6.3.5). Es lo que pide el criterio sumado 1; hace falta decidir cómo se destraba, en otra tarea.
- Si el almacén cambió entre el control y la pendiente, no se detecta.
- Subir `ARCHIVOS_RETENCION_DIAS` ya no frena la corrida, así que las fotos `pendiente` que ya estaban en el almacén quedan `fallida` por no cumplir el plazo nuevo, si ningún tope lo frena. No hay que subirlo mientras haya pendientes.
- En una línea que superó un tope no se distingue un PDF tapado con una marca de borrado de uno que no llegó: queda `pendiente`, sin su alerta propia, y el trabajo termina `failed`.
- `apps/worker` todavía no pasa el tope de tamaño (T1-409).
- No se probó contra S3 de AWS, solo contra MinIO.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** la tarea que busca en el almacén los PDF del Acta de TdP y de sus comunicaciones ya no da por perdido ninguno si no puede comprobar que el almacén es el correcto. Lo comprueba con el último PDF asentado y, por cada uno que falta, con el asentado más cercano en el tiempo, primero el anterior. Si faltan más de 10 de una línea, o más de 10 en total y son la mayoría de los pendientes, tampoco los da por perdidos. En esos casos el trabajo queda como fallido y el motivo va al log; si todavía no hay ningún PDF asentado, queda un aviso. La conciliación de fotos suma la comprobación por cada foto que falta.
  A la foto o al PDF de control ya no se le exige el plazo de retención configurado, tampoco en el cierre manual de fotos: alcanza con que esté, con su versión y en modo COMPLIANCE.
  Condición del primer despliegue a producción.
  En `modulos/bienes/src/aplicacion/conciliacionConElAlmacenEquivocado.test.ts`, con más días de retención configurados, un test exigía que la corrida fallara y la foto siguiera pendiente; ahora exige que la corrida termine bien y que la foto que no cumple el plazo nuevo quede fallida.
  En `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.test.ts` se exigían cero consultas al almacén en una corrida y una en la otra; ahora se exigen una y tres.
  En `modulos/bienes/src/credencialDelWorker.test.ts` se exigía que la conciliación de los PDF no publicara eventos; ahora se exige uno por marca.
  En `apps/worker/src/conciliarPdfsDelActa.test.ts` se exigía una consulta por cada PDF pendiente; ahora se exigen dos, más una del PDF asentado. Los estados finales, la auditoría y las alertas que exige no cambiaron.
- **Por qué es sensible:** son los PDF del acta firmada y las constancias de sus comunicaciones (contrato 5.4.2). Cada marca queda en la auditoría encadenada; un PDF dado por perdido se vuelve a buscar durante 30 días y después ya no.
- **Qué mirar:** ¿se acepta que un solo archivo que falta, si tampoco está su control, frene la conciliación de todas las líneas hasta que alguien lo resuelva, sabiendo que para los PDF el sistema todavía no ofrece cómo resolverlo?
- **Si está mal:** se pueden dar por perdidos archivos que están en otro almacén, o quedar sin asentar los que están bien, con el trabajo fallando cada hora. Los archivos no se borran. Para frenarla hay que quitar la tarea del worker; las fotos ya marcadas siguen fallidas.
