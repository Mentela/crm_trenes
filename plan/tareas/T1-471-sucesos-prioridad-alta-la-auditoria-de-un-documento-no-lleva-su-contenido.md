---
id: T1-471
titulo: Sucesos: prioridad alta: la auditoría de un documento no lleva su contenido
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-455]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

`documentoAuditado` (`src/aplicacion/expediente.ts`) guarda en la auditoría el contenido, la huella y el motivo de cada documento no reservado. Los formularios /02 y /05 llevan los nombres y los legajos del personal, y la auditoría sale entera en la exportación final. **Tiene que estar antes de cargar documentos con datos reales:** lo auditado no se puede quitar después.

## Criterio de aceptación

- La auditoría de todo documento lleva ids, tipo, versión, si es reservado y las claves del contenido. No lleva los valores, la huella ni el motivo.
- El contenido y el motivo siguen en `sucesos.versiones_de_documento`, que no se borra: con la auditoría se llega a la versión exacta. Con test.
- Se revisa qué otros textos de `TEXTOS_LIBRES` y `HUELLAS_DE_TEXTOS_RESERVADOS` audita el módulo en claro. Los que puedan nombrar a una persona salen también, si el dato queda en su tabla; los que no se cambian se listan en Notas con el motivo.
- Los eventos publicados se revisan con la misma regla.
- Los asserts que hoy exigen el contenido en la auditoría pasan a exigir lo nuevo, sin ser más débiles, y la PR los nombra.
- Un test carga un /02 y un /05 por la API y comprueba que ningún nombre ni legajo aparece en la auditoría ni en el outbox. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; PETG, 06-221 y 06-224; técnico 9.2.6; REQ-SUC-016 y REQ-SUC-017.

## Notas

- **Sensible, prioridad alta:** datos personales en un registro que no se puede corregir.
- Pedida por la sesión de revisión en la PR #472, 2026-12-25. Ya pasaba antes de T1-455.
- **Implementada (2026-12-25), solo en `modulos/sucesos`.** La regla está en `src/dominio/textosEnLaAuditoria.ts`:
  1. `documentoAuditado` lleva ids, tipo, versión, si es reservado y las claves del contenido, también en los reservados. La auditoría de una firma ya no lleva la huella de lo firmado.
  2. En los demás registros, `auditado` pone «[reservado]» en el lugar de cada texto o huella que está en su tabla.
  3. En una edición, `cambioAuditado` deja en claro en `antes` solo el valor que se pisó: es la única copia. `despues` va reservado. Cada texto se compara con el del mismo elemento: los «no aplica» por su dato, el cronograma por el id de la medida, los asistentes por su legajo y las causas por su lugar en la lista. Las causas no tienen id: si se quita una, las que se corren quedan en claro en `antes` aunque sigan guardadas, porque perder la única copia no se puede deshacer.
  4. `sucesos.comunicacion-enviada` y `sucesos.informe-de-investigacion-firmado` ya no llevan `huella` y pasan a la versión 2. Ningún otro módulo los consume.
- **Tabla de la revisión**, cada llamada a `auditar` y `publicar` del módulo:

| Registro o evento | Qué llevaba en claro | Qué lleva ahora |
| --- | --- | --- |
| Documentos del expediente | contenido, huella y motivo de los no reservados | ids, versión y claves |
| Firma de un documento | huella de lo firmado | sin la huella |
| Suceso | `otros_datos`, detalle de la magnitud, fundamentos de «no aplica» | «[reservado]»; el valor pisado queda en `antes` |
| Comunicación enviada | destinatario, asunto, texto, constancia, huella | «[reservado]» |
| Aviso y validación de la difusión | destinatario y huella; huella | «[reservado]» |
| Evidencia | autor (el nombre y la descripción ya iban como largo) | «[reservado]»; sigue `cargadaPor` y la huella del archivo |
| Daño a terceros y sus bienes | descripciones | «[reservado]» |
| Demanda y su aviso al operador | carátula, destinatario, nombre de la copia, referencia de la constancia | «[reservado]»; siguen las huellas de los archivos |
| Informe de investigación | causas, conclusiones, fundamento, cronograma, huella | «[reservado]»; el valor pisado queda en `antes`; la firma, sin la huella |
| Medida | autoridad, descripción, responsable, evaluación | «[reservado]» |
| Normalización sin precaución | fundamento | «[reservado]»; está en la normalización, que no se modifica ni se borra |
| Padrón del plan de respuesta | legajo y nombre (reservados en la migración 0004) | «[reservado]»; el nombre pisado queda en `antes` |
| Capacitación | legajos de los asistentes (reservados en la migración 0004) | «[reservado]»; el legajo quitado queda en `antes` |
| Evento `comunicacion-enviada` | huella del texto | sin la huella, versión 2 |
| Evento `informe-de-investigacion-firmado` | huella del informe | sin la huella, versión 2 |
| Arrollamiento | nada en la auditoría; el evento `sucesos.arrollamiento-registrado` lleva `conductor.legajo`, declarado en `reservados` | sin cambios: la entrega externa lo saca, `eventos.outbox` lo guarda en claro |
| Apertura, edición y presentación del expediente, vínculo con un convenio, verificación de integridad, inicio de los trabajos, cierre del suceso, personas, pedidos de informe, envíos a la CNRT, costos, paso a nivel, tablero, alertas, conciliación de cargas | ningún texto reservado | sin cambios |

- **Única copia: siguen en claro, para consultar si tienen que salir y a dónde irían:**
  - El valor anterior de un texto que se edita: `otros_datos`, detalle de la magnitud y fundamentos de «no aplica» del suceso; causas, conclusiones y fundamento de un informe sin firmar; nombre de una persona del padrón; legajo de un asistente que se quita de una capacitación.
  - La autoridad y el motivo de un pedido de expediente, y el motivo de una lectura de datos reservados.
- **No cambia por requisito:** el fundamento del descarte del hecho relevante. REQ-SUC-006 pide que quede en la auditoría.
- **Del plan de respuesta, para T1-456:**
  - Siguen en claro en la auditoría los textos de `COLUMNAS_POR_DECIDIR`: versiones, coordinaciones, cambios significativos, contactos, recursos y simulacros, y el contenido, el instructor y la constancia de las capacitaciones. El criterio de T1-456 habla de la exportación y los eventos, no de la auditoría: se suma en el plan T1-472. Si pasan a `TEXTOS_LIBRES`, el test de clasificación falla hasta que se clasifiquen.
  - Siguen en los eventos: la autoridad en `medida-registrada`, el instructor y el contenido en los de capacitación, la base en los de recursos de auxilio, el motivo y el responsable en `version-del-pre-registrada`, y el escenario y `participantes[].nombre` en `simulacro-registrado` y `simulacro-actualizado`. El criterio de T1-456 no nombra los eventos de simulacro: hay que sumarlos ahí.
- **A la vista:**
  - `eventos.outbox` guarda entero lo que cada evento declara en `reservados`, y la exportación completa saca esa tabla sin filtrar, también sin los datos reservados. Es de antes, vale para todos los módulos y va en otra tarea del plan T1-472.
  - La auditoría de una exportación con los reservados (`exportarSucesos` y `exportarExpedienteParaAutoridad`) guarda el SHA-256 de `contenidos_de_documentos.json` y de cada tabla sin reservar. Quien tenga el resto del archivo podría recuperar un valor corto probando candidatos. Se conserva porque es la constancia de lo que se le entregó a la autoridad.
  - Lo auditado antes de este cambio no se corrige.
  - Las claves del contenido salen, como pide el criterio, y la API acepta cualquiera en minúsculas: un dato personal escrito en una clave quedaría en la auditoría.
  - Sin la huella, la cadena de auditoría ya no sirve para contrastar que el contenido de un documento no se alteró en la base. La huella sigue en la versión y en la firma.
- **Quién leía el contenido desde la auditoría:** ninguna pantalla ni informe; solo tests.
- **Asserts existentes que cambiaron** (cuatro tests):
  - `src/http/comunicaciones.test.ts`, comunicación del hecho relevante: exigía la huella en el evento. Ahora exige que el evento no la lleve y que esté en la fila de cada comunicación enviada.
  - El mismo archivo, colisión con persona: exigía el tipo y la huella en el evento. Ahora exige el tipo, el id de cada comunicación y que la huella no esté.
  - `src/http/investigacion.test.ts`, cierre del suceso: exigía la huella en el evento de la firma. Ahora exige los mismos otros datos y que la huella no esté; el test ya la comprobaba en el informe.
  - `src/http/normalizacion.test.ts`, constancia fundada: exigía el fundamento en la auditoría. Ahora exige «[reservado]» ahí y el fundamento completo en su tabla. Cambió también su título.
- **Tests nuevos:** `src/http/auditoriaSinTextos.test.ts` (el /02 y el /05 por la API, y un recorrido por los demás registros) y `src/dominio/textosEnLaAuditoria.test.ts`. Con el código de aplicación anterior fallan los cuatro de arriba y cinco de los seis del primero; el sexto comprueba que la versión no se borra, que ya era así.
- **Verificación:** con la base real, por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad`, y Vitest sobre `modulos/sucesos` (108 archivos, 1494 tests) y `apps/datos-de-prueba` (9 archivos, 852 tests). `pnpm verificar` entero, con cobertura, queda para el CI. Sin pantallas tocadas, no se corrió Playwright.
- **Revisión:** la sesión no tenía herramienta de subagentes; la revisión de código y de seguridad la hizo el mismo agente sobre el diff. La independiente de la PR #480 encontró tres problemas, corregidos el 2026-12-25: la comparación por elemento, con ocho casos vistos en rojo; el título del test que no nombraba la autoridad de la medida (T1-456), y las dos notas que faltaban. La segunda pasada encontró que «Para la revisión final» decía de más: quedó corregida, con lo que sigue en claro, y se sumó el caso de dos fundamentos iguales editados los dos.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** la auditoría del módulo de sucesos ya no copia los textos que las exportaciones reservan. De un documento del expediente guarda los ids, la versión y los nombres de los campos cargados, sin los valores, el motivo de la corrección ni la huella. De los sucesos, comunicaciones, avisos, evidencias, daños, demandas, informes de investigación, medidas, normalizaciones y padrón guarda «[reservado]» en el lugar de cada uno; de las capacitaciones, solo en el de los legajos de los asistentes. Dos eventos dejaron de llevar la huella. Cambiaron asserts en tres archivos de tests: `src/http/comunicaciones.test.ts` (dos tests) y `src/http/investigacion.test.ts` exigían la huella en el evento y ahora exigen que no esté; `src/http/normalizacion.test.ts` exigía el fundamento en la auditoría y ahora lo exige en su tabla y «[reservado]» en la auditoría.
- **Por qué es sensible:** la auditoría no se puede corregir ni borrar y sale entera en la exportación final de la concesión. Un nombre o un legajo copiado ahí queda para siempre (Ley 25.326). Al revés, lo que se saca de la auditoría queda solo en su tabla, y la cadena ya no sirve para contrastar que ese texto no se alteró.
- **Qué mirar:** quedan cosas en claro. Los textos del plan de respuesta: el instructor, el contenido y la constancia de una capacitación; el motivo, el responsable y las constancias de una versión; los contactos con su teléfono; los simulacros con sus participantes; la descripción de los cambios significativos, y los textos de los recursos de auxilio. Hoy ninguna tarea los saca de la auditoría: se suman a T1-456 en el próximo plan (T1-472), antes de cargar datos reales. El fundamento con que se descarta un hecho relevante, que REQ-SUC-006 pide auditar. Además, el evento `sucesos.arrollamiento-registrado` guarda en el outbox el legajo del conductor: se saca solo al entregarlo a un sistema externo, y la exportación final lo lleva; ya era así y va en otra tarea del mismo plan. Cuando alguien edita un texto, el valor anterior queda completo en la auditoría porque no está en ninguna otra parte, por ejemplo el nombre corregido de una persona del padrón. También quedan la autoridad y el motivo de cada pedido de expediente, y el motivo de cada lectura de datos reservados. Y cuando se exporta con los datos reservados, la auditoría guarda la huella de cada archivo entregado: se conserva porque es la constancia de lo que recibió la autoridad. Quien reciba la exportación final sin los datos reservados tendría esas huellas, porque la auditoría sale entera, y la mayoría de las filas: podría recuperar un dato corto, como un legajo, probando valores; lo evalúa T1-469. ¿Está bien que eso siga ahí, o hay que guardarlo en otro lado y reservarlo?
- **Si está mal:** se cambia qué se reserva en `modulos/sucesos/src/dominio/textosEnLaAuditoria.ts`. Vale para lo que se audite desde entonces: lo ya escrito en la cadena no se puede quitar ni completar, así que conviene decidirlo antes de cargar datos reales.
