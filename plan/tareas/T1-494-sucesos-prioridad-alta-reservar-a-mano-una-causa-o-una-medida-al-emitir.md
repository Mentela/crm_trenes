---
id: T1-494
titulo: Sucesos: prioridad alta: reservar a mano una causa o una medida al emitir
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-465]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

Antes de mandar un registro a la CNRT, el sistema tapa en las causas y las medidas a las personas cargadas en el suceso ([T1-465](T1-465-sucesos-afinar-el-filtro-de-personas-en-los-textos-que-se-mandan-a-la-cnrt.md)). A quien no está cargado no lo reconoce, y hoy lo único que se puede hacer es cargarlo, aunque no haya participado. **Tiene que estar antes del primer registro o envío real.**

## Criterio de aceptación

- Al emitir, quien presenta puede marcar una causa o una medida para que salga entera como «[reservado]». El motivo es obligatorio.
- Se guarda quién la reservó y cuándo. El texto original no cambia, y se sigue leyendo con el permiso de datos reservados.
- La CNRT ve que ese texto se reservó a mano, sin el motivo ni quién fue.
- El motivo no va en claro en la auditoría ni en los eventos: va en una tabla reservada, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md).
- La pantalla dice qué hacer cuando un texto nombra a alguien. Si la pantalla no entra en esta PR, se propone otra tarea.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta:** decide qué datos personales salen hacia la autoridad.
- Pedida por la sesión de revisión en la PR #505, 2026-12-25.

### Qué se hizo

- `POST /sucesos/documentos-a-la-cnrt` acepta `reservas`: por cada texto, el campo, el id, la versión que se leyó, el texto y el motivo. El texto sale entero como «[reservado] a mano». Cómo se usa está en `modulos/sucesos/SPEC.md`, «Reservar a mano».
- Migración `0038-reservas-a-mano.sql`: la tabla `reservas_a_mano` (toda `reservado`; `crm_app` solo agrega y lee) y los tipos `motivo_de_reserva` y `motivo_de_envio_en_claro` en `textos_de_la_auditoria`. No cambia ninguna fila; con test sobre una base con un registro ya emitido y textos cargados.
- El motivo va a la tabla reservada, como en T1-532. La auditoría de la emisión lleva qué se reservó, el id de la fila y el compromiso con sal. El evento no cambió: sigue en la versión 1.

### Lo que había que resolver

| Punto | Cómo quedó |
| --- | --- |
| A qué texto se refiere la marca | A la medida o al informe, por id y versión. Una causa no tiene id propio: la identifica su texto entero, no su lugar en la lista |
| El texto cambia entre que se lee y se emite | 409 `texto-cambiado` y no se emite. Se comprueba en la misma foto de la base de la que sale el documento |
| La marca es sobre un texto que no entra en el documento | 422 `reserva-invalida`, que dice qué medidas y qué causas salen. No distingue si el id no existe o es de otra línea |
| Reemitir el mismo corte | Sin marcas o con las mismas, devuelve el ya emitido. Con otras, 409 `ya-emitido-con-otras-reservas`: si no, quien presenta creería reservado un texto que salió en claro |
| Corregir con otro corte | Lo reservado antes no se hereda en silencio ni vuelve a salir por descuido: si la emisión no lo nombra, 409 `reserva-anterior-sin-decidir`, con el suceso y el id. Se marca otra vez, o se manda con `enClaro` y su motivo |
| Registrar el envío de un corte anterior que lo lleva en claro | 409 `envio-con-textos-reservados`: dice qué documento y, de cada texto, el suceso y el campo. Si ya se mandó, se confirma con `confirmaEnClaro` y un motivo |
| Volver a generar el PDF igual | La marca es parte del contenido emitido, que se guarda. La verificación lo regenera con la misma huella |

- **Por qué «[reservado] a mano» y no «[reservado]» solo.** El criterio pide que la CNRT vea que se reservó a mano, y el PDF es lo que recibe. Así se ve en el lugar del texto, sin cambiar la plantilla, que es inmutable: sigue en la versión 1 y lo ya emitido se regenera igual.
- **`enClaro` no estaba en el criterio.** Hace falta para corregir una marca puesta por error: sin eso, un texto marcado una vez no podría volver a salir nunca. Exige motivo, queda guardado igual que una reserva y no saltea el filtro de personas.

### Los envíos de un corte anterior (corregido tras la revisión)

- **El corte anterior no tenía envío.** Registrarlo lo mostraba a la CNRT, y anular el envío no lo volvía a ocultar. Ahora se frena con 409, también si la reserva se confirma mientras se registra el envío.
- **Ya se mandó de verdad.** El registro tiene que ser fiel (contrato 7.6.5.1), así que se puede asentar, confirmándolo con un motivo obligatorio. El motivo va a la tabla reservada; la auditoría lleva la referencia y el compromiso con sal, y el evento no cambia.
- **Asentarlo hace visible el documento.** La CNRT ya lo recibió, así que lo ve en el sistema, como cualquier documento enviado. Lo ven también los subcontratistas y los operadores con toda la línea a la vista, que quizás no lo habían recibido.
- **El corte anterior ya tenía envío cuando se reservó.** No hay nada que frenar. La CNRT sigue viendo ese documento tal como lo recibió: el PDF lleva el texto en claro. El detalle no lleva los textos: muestra los `textosReservados` de cuando se emitió, sin decir que después se reservó otro. En el registro, el informe y las medidas del sistema ya lee «[reservado]». Vale también si ese envío se cargó por error y se anuló: el documento nunca se mandó, la CNRT no lo recibió y lo ve igual, porque un envío anulado también cuenta (T1-495). Al reservar, el sistema no avisa que otro documento ya visible lleva ese texto en claro.
- Qué lleva en claro un documento se saca de los datos con que se emitió, no de los sucesos, que pueden haber cambiado. `@crm/informes` no tiene cómo devolver esos datos y no se tocó: se leen al pasar por la plantilla, sin generar el PDF.
- **Orden al guardar.** Las reservas se guardan en orden de suceso y de texto. Antes iban en el orden del pedido y se podían trabar con la corrección de ubicaciones, que terminaba en un error 500.

### Quién ve qué

| Lugar | «[reservado] a mano» o `aMano` | Motivo, quién reservó y huella del texto |
| --- | --- | --- |
| PDF, detalle, listado y verificación | Sí. A la CNRT, desde que hay un envío registrado (T1-495) | No |
| Exportación del módulo, con y sin el rol `datos_reservados` | Sí, en `documentos_a_la_cnrt.textos_reservados` | No: la tabla figura en `excluidos.tablas` |
| Expediente, con y sin reservados | No lleva los documentos | No |
| Exportación final sin los reservados | Sí | La tabla no sale. Del motivo sale la fila sin el texto, con quién la registró, como las demás de `textos_de_la_auditoria` |
| Exportación final con los reservados | Sí | Sí |
| Auditoría | Campo, id y versión de cada uno | «[reservado]», la referencia y el compromiso. Quién emitió, como siempre. La huella del texto no está |
| Evento | No | No |

El texto original, en las rutas que lo leen (corregido tras la revisión de la PR: antes lo leía entero cualquiera que viera el suceso):

| Lugar | Concesionario, con el rol `datos_reservados` o sin él | CNRT, subcontratista y operador |
| --- | --- | --- |
| Registro semestral, del semestre y de un suceso | El original | «[reservado]» en lo reservado a mano; la huella es la de lo que ven |
| Informe de investigación (por suceso, por id y listado) | El original | «[reservado]» en la causa y en la medida del cronograma; la huella firmada sale nula |
| Medidas (por suceso, por id y listado) | El original | «[reservado]» |
| Lo que devuelven las escrituras del informe y de la medida | El original | «[reservado]» |
| Exportación del módulo y expediente | Como antes: solo con los reservados | «[reservado]», como antes |

- Vale desde que se emite, y deja de valer al emitir otro corte con `enClaro`, aunque ese corte no se mande nunca (aceptado por la sesión de revisión, 2026-12-28). El rol `datos_reservados` solo se admite en la empresa concesionaria y sin un rol externo: por eso no abre nada más.
- El concesionario ve en `emitidoPor` quién emitió, que es quien reservó. Ninguna ruta muestra el motivo: se lee en la base o en la exportación final con los reservados.

### Asserts existentes

No cambió ninguno. En el test de las dos emisiones a la vez se agregó un paso final: según cuál ganara, quedaba reservada otra medida y fallaban los que siguen.

### Sin cubrir

- **La pantalla no entró en esta PR.** Se propone una tarea nueva, «Sucesos: marcar en la pantalla las causas y las medidas que se reservan a mano», de prioridad alta y también anterior al primer envío real: mostrar los textos antes de emitir, marcarlos con su motivo, decir qué hacer cuando uno nombra a alguien y resolver los 409, también el del envío. Mientras tanto se hace por la API. Un registro con textos reservados a mano en un corte anterior no se puede volver a emitir desde la pantalla: recibe el 409.
- La pantalla de la remisión muestra el 409 de un corte anterior, pero no deja confirmarlo: asentar uno ya mandado se hace por la API hasta que esté la tarea de la pantalla.
- En las rutas se tapan las causas y las medidas reservadas a mano, y nada más. Las conclusiones del informe, la evaluación de la eficacia y el responsable de una medida se leen enteros, y también las causas y las medidas que en el documento tapó solo el filtro de personas: es anterior a esta tarea. Se propone otra, «Sucesos: qué textos libres del suceso leen la CNRT, los subcontratistas y los operadores», de prioridad alta y anterior al primer envío real.
- **Un documento con todos sus envíos anulados que nunca salió** se sigue viendo con el texto en claro, aunque después se reserve. Se propone una tarea de prioridad alta, anterior al primer envío real: que los externos no vean un documento cuyos envíos estén todos anulados por haberse cargado por error o con el documento equivocado.
- El pedido admite hasta 200 marcas y hay que repetir las anteriores: con más de 200 textos reservados que sigan saliendo en un semestre, no se podría emitir otro corte. Es poco probable; lo resuelve la tarea de la pantalla.
- La pantalla del registro dice que el mismo corte da siempre la misma huella. Para quien no es del concesionario cambia si después se reserva un texto a mano.
- El sistema no avisa si un texto nombra a alguien que no está cargado: lo tiene que ver quien emite.

### Verificación

- Los tests por ruta (`src/http/reservasAMano.test.ts`) se escribieron antes del código y se vieron en rojo: 22 de 26. Los otros cuatro fijan cosas que ya valían. Los de dominio y el de la migración se escribieron después.
- Lo de las rutas que leen el original se agregó tras la revisión, también con los tests antes: 8 rutas, la huella, el cambio de decisión y las escrituras, en rojo.
- Se probó que los tests por ruta fallan si se saca el segundo control con el período bloqueado, la comparación con las marcas del ya emitido, la exclusión de la tabla en las exportaciones o el compromiso de los motivos.
- Lo de los envíos y el orden al guardar, igual: los tests por ruta de los envíos (seis de ocho en rojo por la falta; los otros dos fijan qué ve la CNRT, que ya valía), el de concurrencia (error `40P01` de la base sin el orden) y el de la migración, antes del código. Los de dominio de esa parte se escribieron después. Sin el segundo control con el período bloqueado, el test de la reserva simultánea falla.
- Con Node 24, la base y S3 reales y `--maxWorkers=2`: `modulos/sucesos`, `apps/api` y `apps/worker`, 181 archivos y 2920 tests en verde (con todo lo corregido tras la revisión). `pnpm lint`, tipos, `pnpm limites` y `pnpm trazabilidad`, en verde.
- La corrida completa de `pnpm verificar`, con cobertura, queda para CI. Sin pantallas tocadas, no se corrió Playwright. Dos revisores independientes leyeron el primer commit y otros dos, cada corrección: el hallazgo alto y el del envío se corrigieron en esta PR; lo que quedó está en «Sin cubrir».

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** al emitir el registro semestral para la CNRT, quien lo presenta puede marcar una causa o una medida para que no salga, con un motivo obligatorio. En el documento aparece «[reservado] a mano». Quién lo reservó, cuándo y por qué queda en dos tablas reservadas que no se pueden cambiar ni borrar; la auditoría solo las menciona. Si después se corrige el registro, el sistema no deja que ese texto vuelva a salir sin que alguien lo decida. Tampoco deja anotar como enviada una versión anterior que lo muestra, salvo que se confirme, con un motivo, que ya se mandó. Mientras un texto está reservado a mano, la CNRT, los subcontratistas y los operadores tampoco lo leen en el registro, el informe de investigación ni las medidas del sistema. Por ahora se hace por la API: la pantalla es otra tarea.
- **Por qué es sensible:** decide qué datos personales salen hacia la autoridad (Ley 25.326, arts. 4 y 10). Si falla, la CNRT recibe el nombre de una persona ajena al hecho. Y si se reserva de más, el registro puede contar como incompleto, que es como no presentado (contrato 24).
- **Qué mirar:** la CNRT lee «[reservado] a mano» en el lugar del texto, sin el motivo. ¿Alcanza así, o conviene que el documento explique qué quiere decir? ¿Está bien que cualquiera que puede emitir pueda también volver a dejar en claro un texto reservado, con un motivo y sin que lo apruebe otra persona? Todo usuario del concesionario sigue leyendo el original, aunque no tenga el permiso de datos reservados, porque lo tiene que leer para marcarlo: ¿alcanza? Si se confirma que una versión anterior ya se mandó con el nombre a la vista, la CNRT la ve también en el sistema, porque ya la recibió, y con ella los subcontratistas y los operadores que ven toda la línea: ¿está bien que ellos también? Una versión que ya figuraba como enviada antes de reservar se sigue viendo igual, con el nombre, también si ese envío se había cargado por error y se anuló: ahí la CNRT lee en el sistema algo que nunca se le mandó. Se propone una tarea para taparlo antes del primer envío real. Y los otros textos libres (conclusiones, evaluación de la eficacia) los sigue leyendo la CNRT enteros en el sistema.
- **Si está mal:** un documento ya enviado no se puede corregir: se emite otro con otro corte y se manda ese. Para dejar de aceptar marcas alcanza con quitar `reservas` de la ruta, pero no el control de lo ya reservado: sin él, el siguiente corte lo mandaría en claro. Una versión anterior confirmada como enviada queda a la vista de la CNRT: anular el envío no la oculta. Los motivos guardados no se pueden borrar; si una persona pide suprimir su nombre de ahí, hace falta una migración.
