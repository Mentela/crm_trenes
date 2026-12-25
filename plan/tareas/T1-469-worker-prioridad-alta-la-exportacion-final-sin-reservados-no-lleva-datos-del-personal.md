---
id: T1-469
titulo: Worker: prioridad alta: la exportación final sin reservados no lleva datos del personal
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-455, T1-456, T1-471, T1-473, T1-480]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La exportación completa del final de la concesión, pedida sin los datos reservados, deja afuera el contenido de los documentos de sucesos, pero lleva la huella de cada versión y de sus firmas: es el SHA-256 del contenido, y un nombre o un legajo solo se recupera probando candidatos. Además lleva `auditoria/registro.csv` entero. El contenido de los documentos ya no está ahí ([T1-471](T1-471-sucesos-prioridad-alta-la-auditoria-de-un-documento-no-lleva-su-contenido.md)). La nota de [T1-455](T1-455-sucesos-prioridad-alta-reservar-el-contenido-de-los-documentos-en-las-exportaciones.md) dice que quedan las huellas y los textos libres. En la auditoría siguen los del plan de respuesta, hasta T1-456, y el fundamento del descarte de un hecho relevante. **Tiene que estar antes de la primera exportación completa con datos reales.**

## Criterio de aceptación

- Sin los datos reservados, ningún texto de `TEXTOS_LIBRES` de sucesos aparece en ningún archivo del paquete, tampoco en `auditoria/registro.csv`, ni los nombres y legajos de un formulario /02 o /05. La única excepción es el fundamento del descarte de un hecho relevante (`descarte_de_hecho_relevante` y `fundamento_del_descarte`), mientras REQ-SUC-006 pida que quede en la auditoría. Con un test que los carga por la API y busca en todos los archivos.
- Se evalúa la huella que la auditoría guarda de cada exportación hecha con los reservados: quien reciba esta sin ellos tendría esa huella y gran parte de las filas, y podría probar valores. O alcanza con declararlo, o en esta entrega conviene otra cosa sin romper la cadena. Si la solución cambia la cadena de auditoría o el ADR 0015, va un ADR en `Propuesta` y la tarea pasa a `bloqueada`.
- Sin los datos reservados, la huella de `sucesos.versiones_de_documento` y la de `sucesos.firmas_de_documento` no salen, ni cualquier otra que `HUELLAS_DE_TEXTOS_RESERVADOS` de sucesos nombra, si su texto no sale en esta exportación. Con ellos, salen completas.
- El manifiesto dice qué columnas quedaron afuera y sigue verificando sobre lo que sale. La cadena de auditoría se sigue pudiendo verificar.
- Las listas de textos y de huellas se leen del punto de entrada que agrega [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md): el worker no las copia. Con test por cada columna. `pnpm verificar` en verde.
- La cabecera de `columnasDeLaExportacion.ts` (`modulos/sucesos/src/dominio`) dice que en `COLUMNAS_PUBLICAS` van catálogos, códigos y textos que arma el sistema. Desde [T1-456](T1-456-sucesos-reservar-los-datos-personales-del-plan-de-respuesta-y-de-dos-eventos.md) hay también textos escritos a mano que se decidió dejar públicos: tiene que decirlo.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015; REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** datos personales que salen de la empresa.
- Vista en la PR #472; la auditoría la sumó la sesión de revisión, 2026-12-25.
- Ampliada por la sesión de revisión en la PR #480, 2026-12-25: depende de [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md), de [T1-480](T1-480-worker-prioridad-alta-la-exportacion-final-reserva-lo-que-cada-evento-declara-reservado.md) y de [T1-456](T1-456-sucesos-reservar-los-datos-personales-del-plan-de-respuesta-y-de-dos-eventos.md) (`sucesos.medida-registrada` publica `autoridad` sin declararla reservada), cubre todos los textos libres y evalúa las huellas de las exportaciones.

### Hecho (2026-12-25)

El plan fue: un escenario que carga cada campo por la API, los tests en rojo, la traducción de las listas en `apps/worker/src/exportacion/reservadosDeTextos.ts`, y buscar las copias que quedaran en otros archivos del paquete.

- **Las listas:** `TEXTOS_LIBRES` y `HUELLAS_DE_TEXTOS_RESERVADOS` se leen de `@crm/sucesos/worker`. El worker no copia ninguna. Si sucesos suma un campo, sale reservado sin tocar el worker, y el test del escenario falla hasta que se cargue un valor para él.
- **Qué queda afuera sin los datos reservados, además de lo que ya marcaban las migraciones:**
  - Las columnas de `TEXTOS_LIBRES` que son un texto entero y las seis de `HUELLAS_DE_TEXTOS_RESERVADOS`. No salen, y el manifiesto las lista en `excluidos.columnas`.
  - Las partes reservadas de `sucesos.magnitud`, `sucesos.no_aplica`, `informes_de_investigacion.causas`, `simulacros_del_pre.participantes` y `simulacros_del_pre.acciones`. En su lugar sale «[reservado]», y el resto igual. El manifiesto las lista en `columnasTratadas`.
  - `informes.emitidos.datos` y `huella_datos`. El registro semestral copia ahí las causas y las medidas en las que no reconoce a una persona, y lo encontró esta tarea. No sale el de ningún informe, porque la forma la decide cada plantilla; hoy solo sucesos emite informes con ese paquete.
  - `exportacion.pedidos.manifiesto` de un pedido anterior hecho con los reservados: lleva la huella de cada archivo con ellos adentro. Sale «[reservado]». El de un pedido sin ellos sale igual.
- **Con los reservados, sale todo completo.** El test comprueba en cada campo que el mismo valor sí aparece.
- **Nunca lanza por el contenido de una fila:** si un jsonb no tiene la forma esperada, se reserva entero.
- **Formato y ADR 0015:** no cambian. Se usan `reservados.columnas` y `reglas`, que `exportarEsquemaCompleto` ya tenía.

### Qué puede quedar en el paquete sin los reservados

- El fundamento del descarte de un hecho relevante, en `auditoria/registro.csv`, mientras REQ-SUC-006 lo pida ahí. Puede nombrar a una persona.
- **El nombre y el contacto de quien hace un reclamo de la comunidad**, en claro, en `auditoria/registro.csv`. La migración 0010 de ambiente marca las dos columnas `reservado` y no salen en `ambiente/reclamos_comunidad.csv`, y el manifiesto las declara excluidas. Pero ambiente audita el reclamo entero al recibirlo, editarlo y responderlo, con los valores anteriores también. Es de antes de esta tarea y no se puede tapar acá sin romper la cadena: lo cierra T1-498, que tiene que estar antes de cargar datos reales de ambiente. Lo encontró la revisión independiente de la PR #514, y lo comprobé con el paquete del escenario.
- Quién validó, anuló, registró o emitió un envío a la CNRT. Esas columnas están marcadas `reservado` y no salen, pero el `actor` del registro de auditoría es el id de ese usuario. El cargo no va.
- La huella de cada archivo de las exportaciones de sucesos hechas con los reservados (punto siguiente) y la de los datos de cada informe emitido, las dos en la auditoría. La de los datos del estado de situación sale además en `eventos/outbox.csv`; ese informe no lleva textos escritos a mano ni nombres.
- La huella del PDF de cada informe, que sucesos clasificó como pública. Sale en la auditoría y también de `informes.emitidos` y de las tablas de documentos a la CNRT, así que T1-501 no la saca: queda a propósito, porque prueba qué se mandó.
- Los textos que sucesos decidió dejar públicos en `COLUMNAS_PUBLICAS`: por ejemplo, el contenido de una capacitación, el escenario de un simulacro, la denominación de un contacto, y la descripción y la base de un recurso. Si alguien escribe ahí un nombre, sale.
- **Los textos de los demás módulos que ninguna migración marca `reservado`,** en su tabla y en la auditoría. Es de antes de esta tarea, que no los clasificó. Vistos leyendo el código, sin una exportación de cada uno; puede haber más:
  - **Un documento de identidad.** El acta del inventario inicial (`modulos/bienes`) y las conformidades de las correcciones (`modulos/red-ferroviaria`) piden «Nombre y documento del representante» en un solo texto, y sale en claro.
  - **También por `eventos/outbox.csv`,** porque el evento los lleva y no los declara reservados: el `responsable` de un relevamiento de bienes, el `titular` de un desvío particular y el `inspector` de una obra de arte.
  - El `responsable` de varios registros de ambiente y quien constató un reclamo de bienes.
  - El motivo de leer la identidad de un ocupante (`modulos/bienes`, `ocupaciones.ts`). Está solo en la auditoría y puede nombrarlo.
  - Fundamentos y motivos escritos a mano: el del rechazo de una solicitud (`modulos/acceso`) y el de una decisión del sistema de tráfico, que salen también por `eventos/outbox.csv`, y el de un pedido de exportación.
  - Los cierran T1-498 (ambiente), T1-499 (bienes), T1-500 (red), T1-502 (acceso), T1-503 (tráfico) y T1-504 (exportación).
- Los ids de usuario de quien hizo cada cosa.

De lo que las migraciones marcan `reservado` fuera de sucesos, revisé en el código qué se audita. Son cuatro casos: los dos de ambiente, que salen, y en bienes la identidad de los ocupantes y el motivo de un pedido de congelamiento, que no se auditan en claro.

### La huella que la auditoría guarda de cada exportación hecha con los reservados

- **Qué pasa:** `resumen` y `contenidos` de `modulos/sucesos/src/aplicacion/exportacion.ts` auditan el SHA-256 de cada archivo entregado. Lo probé con el paquete sin reservados del escenario: con los ids que trae y el contenido correcto de los cuatro documentos se arma `contenidos_de_documentos.json` y da exactamente la huella auditada. O sea que permite confirmar un candidato. Con varios datos desconocidos hay que acertarlos todos juntos; en un suceso con un solo formulario y un solo legajo desconocido alcanza con probar los legajos posibles.
- **Qué se eligió:** declararlo acá y en la cabecera del trabajo, sin tapar nada. Taparlo en el archivo haría que la cadena no se pueda recalcular: el contenido entra en la huella de cada registro, y un test lo muestra. Eso cambiaría el ADR 0015. Declararlo no cambia nada guardado y no impide ninguna solución posterior.
- **Qué se decidió:** la sesión de revisión había decidido en la PR #480 que la auditoría las conservara, como constancia de qué se le entregó a la autoridad (`plan/decisiones.md`). Con esta comprobación lo cambió en parte, por delegación de Lorenzo, 2026-12-25: las huellas van a una tabla reservada e inalterable de sucesos, con una sal aleatoria, y la auditoría guarda el SHA-256 de la sal más las huellas, como en el ADR 0020. Así sigue encadenado qué se entregó, y sin la sal no se puede probar un dato. No cambia la cadena ni el ADR 0015. Lo hace T1-501, también para la huella de los datos del registro semestral. **Tiene que estar antes de la primera exportación con los reservados sobre datos reales y del primer registro semestral real:** lo ya auditado no se corrige.

### Sin cumplir o sin probar

- **Las tareas T1-496 y T1-498 a T1-504 las carga la PR de plan que sigue** (T1-505). Hasta que se integre no están en `plan/tareas/`.
- **El último criterio no se cumplió:** el comentario de `columnasDeLaExportacion.ts` es de `modulos/sucesos` y esta tarea es solo de `apps/worker`. Lo toma T1-496.
- Los eventos guardados antes de T1-456, si los hubiera, siguen como dice la nota de T1-480.
- Lo que un archivo del almacén lleva adentro (evidencias y PDF) no va en el paquete, y no se revisó. El test comprueba que el paquete solo tiene CSV y manifiestos en texto: no hay comprimidos ni PDF. También busca cada valor en hexadecimal y en base64.

### Tests y verificación

- `textosDeSucesos.test.ts` (nuevo, 58 tests): la API escribe como `crm_app` y el trabajo lee como `crm_exportacion`, contra PostgreSQL y MinIO. Hay un test por cada campo y por cada huella. Antes del código fallaban 50 de los 57 que había. No fallaban los que miran el escenario, la forma del paquete, la búsqueda, el personal y la verificación, ni el del texto de `textos_de_la_auditoria`, que ya reservaba la migración.
- La cadena se recalcula desde el génesis con el CSV del paquete, y deja de verificar si se cambia un registro. Cada archivo da la huella del manifiesto, y deja de darla si se altera.
- **Corrección tras la revisión de la PR #514:** el escenario carga y edita un reclamo de ambiente por la API. Un test nuevo (son 59) exige que quien reclama y su contacto no estén en ningún archivo salvo la auditoría, y que el manifiesto declare las dos columnas excluidas. No exige que estén en la auditoría, para no trabar T1-498. Que hoy están lo comprobé corriéndolo una vez con ese assert: los cuatro valores, los del alta y los de la edición, salen en `auditoria/registro.csv`. Después de la corrección, `pnpm verificar` completo terminó en verde.
- `reservadosDeTextos.test.ts` (nuevo, 8 tests) se escribió después de la función. Se vieron fallar sacando o invirtiendo ocho controles, de a uno.
- **Assert existente que cambió, uno:** en `exportacionCompleta.test.ts`, «sin los reservados, el legajo de un arrollamiento…» exigía que la única columna tratada de todo el paquete fuera `outbox.datos` de `eventos`. Ahora exige la lista exacta: esa, `pedidos.manifiesto` de `exportacion` y las cinco de `sucesos`.
- `apps/worker` suma `fastify` y `@crm/identidad` como dependencias de desarrollo, para montar las rutas de sucesos y de ambiente en el test. Ya estaban en el repo, con la misma versión.
- Con código de salida 0, por separado: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `apps/worker` completo (23 archivos, 305 tests). `exportacionDePuntaAPunta.test.ts`, los de `modulos/exportacion` y los de exportación de `plataforma/db` también pasaron. La corrida completa con cobertura queda para el CI.
- **Revisión:** dos revisores en contexto limpio, de código y de seguridad, sobre 07cb3f5. Encontraron un problema de gravedad alta, que esta nota no decía que la auditoría lleva el nombre y el contacto de quien reclama, y otros de gravedad media y baja, todos sobre lo que se declara. Se corrigieron. Otros dos, sobre fd96274, no encontraron nada grave. Lo que siguieron marcando, de texto, se corrigió después y no lo miró otro revisor.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** alta
- **Qué cambió:** la exportación completa pedida sin los datos reservados ya no saca los textos libres de los sucesos y del plan de respuesta que el módulo de sucesos marca como reservados, ni sus huellas. Tampoco saca los datos con que se emitió cada informe, que copian causas y medidas, ni el manifiesto de una exportación anterior hecha con los reservados. El manifiesto dice qué columnas quedaron afuera. Con los datos reservados sale todo, como antes. Cambió un assert: en `apps/worker/src/exportacion/exportacionCompleta.test.ts`, un test exigía que la única columna tratada del paquete fuera la de los datos de los eventos, y ahora exige la lista exacta con las seis nuevas.
- **Por qué es sensible:** son datos personales que salen de la empresa en la entrega final de la concesión (Ley 25.326, arts. 4 y 10; técnico 9.2.6). La auditoría sale entera, para que la cadena se pueda verificar, y por ahí **todavía salen datos personales, aunque se pida sin los reservados**: el nombre y el contacto de cada persona que hace un reclamo ambiental, en claro, aunque el manifiesto declare excluidas esas dos columnas; el fundamento del descarte de un hecho relevante, que puede nombrar a alguien; el usuario que validó, anuló, registró o emitió cada envío a la CNRT; y los textos de otros módulos que nadie marcó como reservados. Entre esos hay **un documento de identidad**: el del representante que firma el acta del inventario inicial o una conformidad, que se escribe junto con su nombre. Algunos salen también por el archivo de eventos (`eventos/outbox.csv`): el responsable de un relevamiento, el titular de un desvío, el inspector de una obra de arte y los fundamentos de acceso y de tráfico. También lleva la huella de cada archivo de las exportaciones de sucesos hechas con los reservados y la de los datos de cada informe emitido: no muestran un dato, pero sirven para confirmar si uno que se prueba es el correcto. La huella del PDF de cada informe sale a propósito, porque prueba qué se mandó. Lo de los reclamos ya pasaba antes de este cambio y lo corrige T1-498. **Un criterio de la tarea no se cumplió:** corregir un comentario de `modulos/sucesos`, que es de otro módulo; no cambia qué sale, y lo toma T1-496.
- **Qué mirar:** ¿se acepta integrar esto sabiendo que la auditoría y algunos eventos siguen llevando nombres de personas, y el documento de quien firma como representante, hasta que estén T1-498, T1-499 y T1-500, y que esas tareas son condición para cargar datos reales de cada módulo? Lo de las huellas ya lo decidió la sesión de revisión: las cambia T1-501.
- **Si está mal:** qué columnas quedan afuera se cambia en las listas de `modulos/sucesos/src/dominio/exportacion.ts` y en `RESERVADOS_POR_ESQUEMA` de `apps/worker/src/exportacion/exportacionCompleta.ts`, sin migración: lo guardado no cambia y se puede pedir otra exportación. Una copia ya descargada no se puede retirar. Lo que ya esté en la auditoría, dato o huella, no se puede sacar, porque la base rechaza cambiar un registro.
