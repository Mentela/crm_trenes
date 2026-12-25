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

1. La conciliación de fotos (T1-393) y la de los PDF no comprueban el almacén con una sola guardada. Además de la más reciente, por cada pendiente que se va a marcar comprueban la guardada, o el PDF asentado, más cercana anterior a su último intento y, si no hay, la más cercana posterior. Sin repetir consultas al almacén por el mismo control y sin una consulta SQL por fila. Si alguna falla, la corrida no marca ninguna y termina `failed`. **Esta última frase la reemplazó la regla de abajo.**
2. A la foto o al PDF de control no se le exige el plazo de `ARCHIVOS_RETENCION_DIAS`: alcanza con que esté, con su versión registrada y en COMPLIANCE. Vale para el worker y para el cierre manual. Lo que se exige a la foto pedida o pendiente no cambia.
3. `SPEC.md`: si alguna lectura o exportación llega a mostrar el historial de auditoría de los cierres manuales, tiene que sacar `fotosDeControl` o dejar solo las de la empresa y el alcance del usuario (contrato 7.2.10.2).

**Regla nueva para un control que falla, en fotos y PDF.** La decidió la sesión de revisión en la PR #441 (2026-12-24) y reemplaza en ese punto al criterio sumado 1. Por qué: con la regla vieja, un solo archivo perdido, si también faltaba su control más cercano, frenaba la conciliación de todas las líneas cada hora; con los PDF no había salida, y una foto sana podía encontrar cerrado el informe de su línea (contrato 6.3.5).

1. Falla el control de la guardada, o el asentado, **más reciente**: no se marca ni se asienta nada y el trabajo termina `failed`.
2. Falla solo el control **cercano** a una pendiente: esa pendiente se puede asentar si su propio archivo está bien, pero no recibe ninguna marca negativa (ausente, sin retención, otro contenido, huérfano) y sigue `pendiente`.
3. Las demás se concilian y el trabajo termina `failed`, con el motivo, la pendiente y el control en el log, que distingue los dos casos.
4. Las pendientes con el control fallido y sin archivo cuentan como perdidas para los topes por línea y de mayoría.
5. Una guardada, o un asentado, que ya no está en el almacén es una pérdida de evidencia por sí misma y va al log con nivel `error`.

El cierre manual no cambia: falla cerrado.

Permiso de alcance, acordado con la sesión de revisión: además de `modulos/bienes`, un solo archivo de `apps/worker`, `src/conciliarPdfsDelActa.test.ts`, porque dos de sus tests exigían `fallida` sin ningún PDF asentado. Solo la preparación, la lista de claves consultadas y un test nuevo sin ningún asentado.

### Plan

(1) `comprobacionDelAlmacen.ts` sirve para fotos y PDF: lo que cambia es de dónde salen los registros y los textos (`pdfsDeControl.ts`), y `fotosDeControl` se muda ahí desde `cierreDeFotos.ts`; (2) la corrida de los PDF comprueba, mira el lote y después escribe; (3) error aislado, evento y tope de tamaño; (4) tests contra PostgreSQL y dos buckets de MinIO, vistos en rojo contra el código anterior; (5) SPEC y arquitectura.

### Hecho (2026-12-24)

- Los cinco cambios del criterio en los PDF y los tres criterios sumados. El detalle está en `modulos/bienes/SPEC.md`, «Comprobación del almacén antes de marcar PDF» y «Comprobación del almacén antes de marcar fotos». Evento nuevo: `bienes.pdf-del-acta-conciliado`.
- Se partió de un borrador sin probar de otro agente, revisado entero y cambiado en la regla del control más cercano.
- Un control cercano se comprueba por cada pendiente del lote, también por las que están en el almacén: sin él no se las puede marcar por otro contenido ni como huérfanas. Por eso una pendiente sana con su control perdido se asienta y ese trabajo termina `failed` una vez.
- Tampoco se marca `fallida` una foto con el control fallido que está bien pero cuyo informe ya se cerró: se tomó «ninguna marca negativa» al pie de la letra.
- Las `fallida` de los PDF que se vuelven a mirar durante 30 días no llevan control cercano: la regla habla de pendientes, y ya se marcaron con uno en su momento.
- Una posible manipulación de un PDF trabado se sigue alertando en el log, aunque no se marque.
- Si además se superó un tope, el error del trabajo es el del tope y el control fallido queda solo en el log.
- La revisión del diff la hizo el mismo agente con las guías de código y de seguridad, porque en esta sesión no había subagentes. La sesión de revisión pidió después, en la PR #441, la regla nueva de arriba. **La revisión en contexto limpio se hizo sobre `7ec6f80`** (código, seguridad y UI): solo observó una frase de «Para la revisión final», ya corregida.

### Asserts que cambiaron en tests existentes

- `modulos/bienes/src/aplicacion/conciliacionConElAlmacenEquivocado.test.ts`, «con más días de retención…»: exigía `AlmacenSinComprobar` y la foto `pendiente`. Ahora exige que la corrida termine sin error y que la pendiente que no cumple el plazo nuevo quede `fallida`. Es el criterio sumado 2: el error era por la foto de control.
- `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.test.ts`, «una comunicación asentada no se concilia…»: exigía ninguna consulta al almacén antes de la antigüedad mínima, y una después. Ahora exige la del PDF asentado en la primera corrida; en la segunda, esa más dos de la pendiente (al mirar el lote y al conciliarla).
- `modulos/bienes/src/credencialDelWorker.test.ts`, el de los PDF: exigía que no se publicara ningún evento. Ahora exige uno por marca, en la misma transacción.
- `apps/worker/src/conciliarPdfsDelActa.test.ts`: la lista de claves consultadas suma la del asentado y las pendientes figuran dos veces por corrida; en el segundo test se cuenta en cada corrida. Los estados, la auditoría, las alertas y los trabajos se exigen igual que antes. El test nuevo, sin ningún asentado, exige `pendiente`, sin auditoría, el aviso en el log y el trabajo `completed`, como en las fotos.
- Por la regla nueva de la PR #441, en los tests que sumó esta misma tarea:
  - «la última guardada está en el bucket nuevo y la anterior a la ausente no» (fotos) y su par de los PDF: exigían la que está en el bucket nuevo `pendiente` y ninguna auditoría. Ahora exigen que quede `guardada`, o `huerfana`, con su auditoría. Las ausentes siguen `pendiente` y el error es el mismo.
  - «una pendiente que está en el bucket nuevo se guarda…»: exigía que la corrida terminara sin error. Ahora exige el error por la guardada que falta, y la foto `guardada` igual que antes.
  - `apps/worker/src/conciliarPdfsDelActa.test.ts` no cambió.

### Puesta al día con la rama de integración (2026-12-25)

La PR #512 sacó la ruta que congelaba el inventario con una sola persona, y el test nuevo de esta tarea la usaba: con lo integrado adentro fallaban 14 de los 15 tests de `conciliacionDePdfsConElAlmacenEquivocado.test.ts`, aunque no había conflictos y el CI, anterior, estaba en verde. Ahora el inventario lo pide una persona y lo confirma otra, con `congelarPorHttp`. El nombre del representante ya no lleva un documento, porque la PR #522 lo rechaza. No cambió ningún assert ni el código.

### Límites conocidos

- **Una pendiente ausente con su control cercano perdido queda trabada**, y el trabajo sigue `failed` cada hora mientras no haya otra guardada, o asentado, sano más cercano. Lo mismo una que está pero no se puede asentar, como un PDF huérfano. Ya no frena a las demás. En las fotos, el cierre manual tampoco la cierra, porque comprueba el mismo control. La salida va en otra tarea, que la sesión principal carga en el plan y que es condición de la primera toma de posesión (contrato 5.4.2 y 6.3.5).
- Si se pierde la guardada, o el asentado, más reciente, la conciliación de todas las líneas sigue frenada hasta que haya otra más nueva.
- Si el almacén cambió entre el control y la pendiente, no se detecta.
- Subir `ARCHIVOS_RETENCION_DIAS` ya no frena la corrida, así que las fotos `pendiente` que ya estaban en el almacén quedan `fallida` por no cumplir el plazo nuevo, si ningún tope lo frena. No hay que subirlo mientras haya pendientes.
- En una línea que superó un tope no se distingue un PDF tapado con una marca de borrado de uno que no llegó: queda `pendiente`, sin su alerta propia, y el trabajo termina `failed`.
- `apps/worker` todavía no pasa el tope de tamaño (T1-409).
- No se probó contra S3 de AWS, solo contra MinIO.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** la tarea que busca en el almacén los PDF del Acta de TdP y de sus comunicaciones ya no da por perdido ninguno si no puede comprobar que el almacén es el correcto. Lo comprueba con el último PDF asentado y, por cada pendiente, con el asentado más cercano en el tiempo, primero el anterior. Si falla el último, no marca ni asienta nada. Si falla solo el cercano, esa pendiente se asienta si su archivo está bien y si no sigue pendiente, sin ninguna marca; las demás se concilian. Si faltan más de 10 de una línea, o más de 10 en total y son la mayoría de los pendientes, tampoco los da por perdidos. En esos casos el trabajo queda como fallido y el motivo va al log; si todavía no hay ningún PDF asentado, queda un aviso. La conciliación de fotos suma la misma comprobación por cada foto pendiente. Si la foto guardada o el PDF asentado que se usa de control ya no está en el almacén, queda en el log como evidencia perdida; los demás guardados no se revisan acá.
  A la foto o al PDF de control ya no se le exige el plazo de retención configurado, tampoco en el cierre manual de fotos: alcanza con que esté, con su versión y en modo COMPLIANCE.
  Condición del primer despliegue a producción.
  En `modulos/bienes/src/aplicacion/conciliacionConElAlmacenEquivocado.test.ts`, con más días de retención configurados, un test exigía que la corrida fallara y la foto siguiera pendiente; ahora exige que la corrida termine bien y que la foto que no cumple el plazo nuevo quede fallida.
  En `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.test.ts` se exigían cero consultas al almacén en una corrida y una en la otra; ahora se exigen una y tres.
  En `modulos/bienes/src/credencialDelWorker.test.ts` se exigía que la conciliación de los PDF no publicara eventos; ahora se exige uno por marca.
  En `apps/worker/src/conciliarPdfsDelActa.test.ts` se exigía una consulta por cada PDF pendiente; ahora se exigen dos, más una del PDF asentado. Los estados finales, la auditoría y las alertas que exige no cambiaron.
- **Por qué es sensible:** son los PDF del acta firmada y las constancias de sus comunicaciones (contrato 5.4.2). Cada marca queda en la auditoría encadenada; un PDF dado por perdido se vuelve a buscar durante 30 días y después ya no.
- **Qué mirar:** ¿se acepta que un archivo que falta, si tampoco está su control más cercano, quede pendiente sin darse por perdido y con el trabajo fallando cada hora, hasta que exista la salida que se carga en otra tarea, antes de la primera toma de posesión?
- **Si está mal:** se pueden dar por perdidos archivos que están en otro almacén, o quedar pendientes sin resolver, con el trabajo fallando cada hora. Los archivos no se borran. Para frenarla hay que quitar la tarea del worker; las fotos ya marcadas siguen fallidas.
