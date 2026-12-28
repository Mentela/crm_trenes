---
id: T1-423
titulo: Bienes: prioridad alta: salida para un archivo pendiente cuyo control también se perdió
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-400, T1-417]
requisitos: [REQ-BIE-005, REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Desde [T1-400](T1-400-bienes-prioridad-alta-la-conciliacion-de-los-pdf-del-acta-no-marca-nada-si-el-almacen-no-es-el-correcto.md), una foto o un PDF pendiente que falta en el almacén no se da por perdido si también falta el archivo guardado más cercano, que sirve de control. Queda pendiente y el trabajo falla cada hora. El cierre manual de fotos ([T1-398](T1-398-bienes-prioridad-alta-cierre-manual-de-las-fotos-perdidas-con-registro.md)) usa el mismo control y tampoco lo destraba, y para los PDF no hay cierre manual. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #441): ahí se firman las actas y se cierran los informes iniciales.

## Criterio de aceptación

- Cierre manual de fotos: si el control más cercano se perdió, se usa el siguiente que esté bien de cada lado. Hacen falta uno anterior y uno posterior; con uno solo no se cierra.
- El pedido dice qué control se salteó. Quien confirma lo ve, sin datos de otra empresa, y queda en la auditoría.
- Los PDF del acta y de sus comunicaciones tienen la misma salida: la pide una persona, con motivo, y la confirma otra.
- Quien pide no confirma: 403, y también lo impide la base.
- El archivo guardado que se perdió queda registrado como tal, para que alguien lo investigue. No se marca `fallida` solo.
- Con el almacén equivocado no se cierra nada, con test contra dos buckets.
- Al cerrar la pendiente, la conciliación siguiente termina bien si no queda otra trabada.
- **De paso** (revisión de la PR #535): al importar un anexo, el recorte de la descripción a 4.000 (`src/dominio/anexos.ts`, `recortar`) no parte un emoji ni otro carácter de dos unidades. Hoy se guarda U+FFFD; el original queda entero en `origen_texto`. Con su test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 6.3.5; REQ-BIE-005 y REQ-BIE-006; [plan/decisiones.md](../decisiones.md), 2026-12-24, «Fotos perdidas de las observaciones».

## Notas

- **Sensible, prioridad alta:** es evidencia del acta firmada y del estado de los bienes recibidos.
- Pedida por la sesión de revisión en la PR #441, 2026-12-24. Si no entra en una PR, se parte en fotos y PDF.
- **Partida (2026-12-28):** los PDF necesitan su propio pedido, con tablas, rutas y eventos nuevos: no entraban en la misma PR. Esta tarea cubre las fotos y el recorte de la descripción, y queda `hecha`. El criterio de los PDF del acta y de sus comunicaciones pasa a T1-534 (abajo, «Lo que pasa a T1-534»).

### Hecho: las fotos (2026-12-28)

- Si la guardada más cercana a una foto pedida ya no está o no tiene la retención COMPLIANCE, el almacén se comprueba con la siguiente que esté bien de cada lado: una anterior y una posterior. Con un solo lado, 503 como antes. De cada lado se saltean hasta 10 perdidas seguidas (`MAXIMO_DE_CONTROLES_SALTEADOS`), el máximo de perdidas por línea de la conciliación.
- El pedido lleva `controlesSalteados`: qué foto, su observación, su bien, qué respondió el almacén, cuándo se subió y por cuáles de las pedidas. Si es de otra empresa o está fuera del alcance de quien lee, los tres ids van en `null`: se ve que se salteó una y de cuándo es, no cuál. En la auditoría del pedido y de la confirmación están todas.
- Al confirmar no se saltea ninguna que el pedido no diga: 409 `controles-distintos`. Esa otra perdida queda registrada igual, con su auditoría y su evento, en una transacción propia antes del 409; repetir la confirmación no la duplica, y a quien pidió o no tiene permiso o alcance se le responde antes de mirar el almacén. Con menos que al pedir sí se confirma.
- La guardada que se perdió queda en `bienes.fotos_guardadas_perdidas` (migración 0022) en la transacción del pedido (o en la suya, si apareció al confirmar), con su auditoría y el evento `bienes.foto-guardada-perdida`, y sigue `guardada`. Su empresa la consulta en `GET /bienes/fotos-guardadas-perdidas`. Ni la consulta ni el evento dicen quién pidió o confirmó, que puede ser de otra empresa.
- La base exige que cada salteada esté registrada como perdida y no deja agregar una a un pedido ya respondido. Que no confirme quien pidió ya lo impedía desde la 0017.
- La migración 0022 agrega dos tablas; no toca filas ni restricciones que ya existan.
- Ningún texto escrito por una persona se agrega a la auditoría ni al evento: solo ids, claves, versiones y huellas (T1-499).
- El recorte de la descripción de un anexo a 4.000 ya no parte un emoji ni otro carácter de dos unidades: si no entra entero, queda afuera.

### Decisiones de esta tarea

- **La guardada más reciente no se saltea.** Con el almacén equivocado es la que falta, así que saltearla sacaría el control. Si se perdió de verdad, hay que esperar a que se guarde otra foto.
- **«Se perdió» es que no está o que no tiene la retención**, lo mismo que se exige a una pedida. Una que tiene otra versión, o por la que el almacén da error, no se saltea: 503.
- Si el almacén no se pudo comprobar (503), la guardada perdida queda solo en el log: sin una sana de cada lado no se sabe si se perdió o si el almacén es otro. También queda solo en el log si una de las fotos pedidas está en el almacén (422).
- **La fecha que se muestra de cada salteada (`subidaEn`) es la de su último intento de subida (`intentada_en`)**, la misma con la que se decide cuál es la más cercana. Es la última vez que la API la mandó al almacén, así que se puede comparar con un cambio de su configuración, y no cambia una vez guardada. Si un intento anterior había llegado y el último no, el archivo es de antes: al buscar, mirar también el período anterior. La del registro no sirve si la foto se reenvió, y cuándo pasó a `guardada` tampoco: si la asentó la conciliación, fue después de subirla. De una foto de otra empresa se muestra también, sin los ids: lo pidió la sesión de revisión.

### Límites

- Si la API usó otro almacén durante un tiempo y después volvió, las fotos de ese tiempo parecen perdidas y tienen una guardada sana de cada lado. Dos personas podrían cerrar una foto que está en el otro almacén. El sistema no lo distingue. Por lo mismo, si al confirmar la API apunta a otro almacén, una foto sana puede quedar en la lista de perdidas: sigue `guardada` y no se cierra nada. **El riesgo lo aceptó la sesión de revisión el 2026-12-28**, con tres agregados: cada salteada muestra cuándo se subió, también sin los ids; la descripción de la ruta de confirmar en el OpenAPI dice que una sola ya puede ser de un período con otro almacén y que hay que buscar ahí antes de confirmar; y una instrucción de operación, que va al handoff en la PR de plan.
- **Una foto que está en el almacén pero no se puede asentar, con su control perdido, no tiene salida.** Por ejemplo, con otro contenido o con un archivo sin huella. El cierre manual responde 422 `foto-en-el-almacen`, la conciliación no la marca mientras el control siga perdido y su trabajo falla en cada corrida; con el informe inicial cerrado, reenviarla da 422. Ya pasaba antes de esta tarea y no se pierde ningún archivo. La toma **T1-536**, que nace en la próxima PR de plan y tiene que estar antes de cerrar el primer informe inicial (contrato 6.3.5).
- **Que no se haya salteado ninguna no descarta otro almacén.** Para la primera foto de un período con otro almacén, el control anterior está sano: se confirma con `controlesSalteados` vacío. Por eso el registro de cambios de `ARCHIVOS_*` se mira siempre antes de confirmar; lo dicen la ruta y `SPEC.md`, y va al handoff.
- Si otra persona rechaza el pedido mientras una lo está confirmando y falta otra guardada, esa perdida queda registrada igual y quien confirma recibe `controles-distintos`, no que el pedido ya se respondió. No se cierra nada.
- La lista de perdidas muestra el último hallazgo nuevo de cada foto: si el almacén repite una respuesta ya registrada, no se anota de nuevo.
- Solo se registran las perdidas que se encuentran al pedir o confirmar un cierre: nadie revisa todas las guardadas.
- No hay forma de anotar qué se investigó ni de cerrar la investigación. Tampoco pantalla: el pedido con sus salteadas se ve por la API.
- No se probó contra S3 de AWS, solo contra MinIO.

### Lo que pasa a T1-534

T1-534, «Bienes: prioridad alta: cierre manual de los PDF del acta perdidos, con registro», nace en la próxima PR de plan (T1-531). **También es condición de la primera toma de posesión**, como esta. Le toca:

- Una intención de PDF del acta o de una comunicación que sigue `pendiente` se cierra a mano: la pide una persona con motivo, la confirma otra (403 quien pidió, y también la base), como en las fotos.
- El almacén se comprueba igual que acá, con los PDF `asentada`: el más cercano o, si se perdió, el siguiente sano de cada lado. `comprobarParaElCierre` hoy lee solo las fotos: hay que pasarle `PDFS_DEL_ACTA` y `TEXTOS_DE_LOS_PDF`.
- El asentado que se perdió queda registrado, sin cambiar de estado, y el pedido dice cuál se salteó.
- Decidir qué pasa con un PDF que está en el almacén pero es huérfano y tiene el control perdido: hoy tampoco sale de `pendiente` (T1-400).
- Con el almacén equivocado no se cierra nada, con test contra dos buckets, y al cerrar la pendiente la conciliación siguiente termina bien.

### Asserts que cambiaron en tests existentes

Los cuatro exigen más que antes; ninguno se quitó.

- `modulos/bienes/src/http/cierreDeFotos.test.ts`, el pedido leído por otro usuario: exigía trece campos exactos y ahora esos más `controlesSalteados` vacío.
- El mismo archivo, las rutas del OpenAPI: exigía siete y ahora esas más la de las guardadas perdidas (cambió «siete» por «ocho» en el título).
- `modulos/bienes/src/http/plugin.test.ts`, la lista exacta de rutas con su permiso: exigía las que había y ahora esas más la nueva.
- `modulos/bienes/src/db/migraciones.test.ts`, la lista exacta de columnas de alcance: suma `fotos_guardadas_perdidas.empresa_id`.

### Verificación

Con PostgreSQL y MinIO reales: lint, tipos, límites y trazabilidad en verde; `modulos/bienes` completo, 766 de 766 (64 archivos), con los cambios posteriores a la revisión. Antes de esos cambios, `apps/api`, `apps/worker` y `apps/datos-de-prueba`, 1863 de 1871. Los 8 que fallan son de `apps/datos-de-prueba/src/cargar.test.ts`: exigen que no exista un bucket que en el MinIO compartido de esta máquina ya estaba. Fallan igual sin estos cambios. La corrida completa con cobertura queda para el CI.

Los tests se escribieron antes y se vieron en rojo. Después, con el código hecho, quitar cada control hizo fallar el suyo: exigir los dos lados, no saltear la más reciente, no saltear una con otra versión, comparar las salteadas al confirmar y tapar los ids ajenos.

La revisión independiente la hicieron dos revisores, sin hallazgos altos. Lo que cambió después (el registro de la perdida que aparece al confirmar, `subidaEn` y los textos) es posterior a esa revisión, y lo leyó la sesión de revisión, que pidió el último commit: solo textos y dos comprobaciones en los tests.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** para dar por perdida una foto a mano, el sistema comprueba que el almacén es el correcto buscando en él la foto guardada más cercana en el tiempo. Si esa también se había perdido, no había salida. Ahora usa la siguiente que esté bien de cada lado, una anterior y una posterior; con una sola no se cierra. El pedido dice qué foto guardada se salteó y cuándo se había subido, y quien confirma lo ve; si es de otra empresa o de una línea que no le toca, ve que se salteó una y de cuándo es, pero no cuál. La foto guardada que se perdió queda en una lista para que su empresa la investigue, y sigue figurando como guardada. Si al confirmar falta otra que el pedido no decía, no se cierra ninguna y esa otra también queda en la lista. Siguen haciendo falta dos personas. Los PDF del acta todavía no tienen esta salida: van en T1-534, que también es condición de la primera toma de posesión.
  En `modulos/bienes/src/http/cierreDeFotos.test.ts` cambiaron dos asserts: el pedido leído exigía trece campos y ahora exige esos más la lista de fotos salteadas vacía; las rutas publicadas eran siete y ahora son esas más la de las fotos guardadas que se perdieron.
  En `modulos/bienes/src/http/plugin.test.ts` la lista exacta de rutas exigía las que había y ahora exige esas más la nueva.
  En `modulos/bienes/src/db/migraciones.test.ts` la lista exacta de columnas de empresa y línea exigía las que había y ahora exige esas más la de la tabla nueva.
- **Por qué es sensible:** las fotos respaldan el estado de los bienes recibidos, que solo se puede observar hasta cerrar el informe inicial (contrato 6.3.5), y una foto dada por perdida no vuelve atrás. Esta tarea afloja un control: antes, si faltaba la guardada más cercana, no se cerraba nada.
- **Qué mirar:** pregunta para Lorenzo: ¿se acepta que, si el sistema usó otro almacén durante un tiempo y después volvió, dos personas puedan dar por perdida una foto que está en ese otro almacén? La sesión de revisión lo aceptó el 2026-12-28, porque quien confirma ve de cuándo es cada foto salteada y la ruta le dice que, si hay alguna, busque ahí antes de confirmar. Pero puede no haber ninguna salteada y haber existido igual otro almacén: por eso hay que mirar siempre, antes de confirmar, si cambió la configuración del almacén. ¿Quién investiga las fotos guardadas que aparecen en la lista nueva?
- **Si está mal:** se pueden dar por perdidas fotos que existen en otro almacén. El archivo no se borra, y quedan registrados quién lo pidió, quién lo confirmó y qué fotos se saltearon, pero la foto sigue fallida. Para frenarlo, hay que volver a exigir que la guardada más cercana esté bien: es un cambio en una sola función.
