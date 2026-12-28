---
id: T1-498
titulo: Ambiente: prioridad alta: la auditoría no lleva datos de personas en claro
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-473, T1-501]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. Ambiente guarda ahí el nombre y el contacto de cada persona que hace un reclamo (`gestionSocial.ts`), aunque la migración 0010 los marca como reservados. **Tiene que estar antes de cargar datos reales de ambiente.** Lo encontró un barrido por lectura del código el 2026-12-25, a partir de la PR #514; hay que volver a revisar el módulo, porque no se leyó entero.

## Criterio de aceptación

- Van a la tabla reservada, por lo menos: `reclamante`, `contacto`, `descripcion` y `respuesta` de un reclamo; `partes` de los registros sociales; `responsable` del SGAS, de las inspecciones, las acciones correctivas, las remediaciones y las medidas de contención; `requirente` de un pedido de información; `destinatario` de un aviso de seguridad; la razón social y el CUIT de un legajo; y el transportista de un retiro, que además sale en el evento.
- El valor va a una tabla reservada del módulo y la auditoría lleva su id, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Al editar no se pierde el valor anterior.
- La columna de origen queda marcada `reservado` en la base, para que la exportación final pedida sin los reservados la deje afuera.
- Los eventos no llevan el dato. Si otro módulo lo necesita, el evento lo declara reservado.
- Los fundamentos, los motivos y las observaciones técnicas quedan en claro, como límite declarado. La ayuda del campo dice que no se escriban nombres ni datos de personas.
- Si un campo no entra claro en ninguno de los dos grupos, va a la tabla.
- La nota de la tarea lista todos los campos del módulo revisados y qué se hizo con cada uno.
- Un test carga cada campo por la API y lo busca en la auditoría y en los eventos: no aparece.
- La exportación del módulo hecha con los reservados (`exportacion.ts`) no deja las huellas de sus tablas en claro en la auditoría: usa el compromiso con sal de T1-501.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** lo que entra en la auditoría no se puede sacar.
- Cambia solo la auditoría, los eventos y la exportación sin los reservados. Quién ve en las pantallas el transportista, la razón social y el CUIT queda como está.
- Depende de T1-501 porque usa su compromiso con sal.
- Si no entra en una PR, se frena y se propone cómo partirla. Los reclamos van primero.
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.

### Qué se hizo (2026-12-28)

- `ambiente.textos_de_la_auditoria` (migración 0015): guarda cada texto que la auditoría no copia. La base rechaza cambiar o borrar una fila; `crm_app` solo lee y agrega; `texto` está marcada `reservado`. La auditoría lleva «[reservado]» en el campo y, en `textosGuardados`, su lugar y el id de la fila.
- Un único caso de uso, `auditarSinTextos`, tapa, guarda y audita en la transacción del cambio. `antes` y `despues` llevan los dos sus ids: el valor que se pisa no se pierde, tampoco el de un registro cargado antes de la tabla, que se guarda en su primera edición.
- **Huellas de lo que se envió a la AC:** la huella de un texto corto se adivina probando, y la del conjunto también, porque lo demás que entra en ella está a la vista. La auditoría y los eventos de la respuesta a un pedido y de la comunicación de un pasivo llevan un compromiso con sal, con el mismo formato de T1-501, y el id de su fila en `ambiente.huellas_de_la_auditoria`, una tabla entera reservada. Las huellas enteras quedan con el envío como prueba, con `texto_huella` y `huella` marcadas `reservado`. También se quitan de la auditoría cuando el pedido o el pasivo se edita después del envío.
- La migración solo agrega dos tablas y comentarios: no toca filas, eventos ni auditoría existentes. `src/http/registrosAnteriores.test.ts` carga un reclamo y un pedido ya respondido con la base en la 0014 y los datos en claro, la migra, comprueba que nada cambió y los edita: la auditoría nueva no repite ni los datos ni las huellas.
- Nueve eventos pasan a la versión 2: los tres de retiro de residuos (sin obra, transportista ni destino), los dos de licencias y los dos de asignación de un legajo (sin el objeto) y los dos envíos a la AC (con el compromiso en vez de las huellas). Ninguno tiene consumidores fuera del módulo. Los ya publicados con la versión 1 quedan como estaban.
- El nombre de la obra sigue en los dos eventos de una inspección, porque el libro de obra lo toma de ahí (REQ-AMB-009): va declarado reservado, así que no sale en una entrega externa ni en la exportación final sin los reservados.
- La ayuda de cada campo está en su descripción de OpenAPI, y la de la descripción de un punto o de un pasivo también en la pantalla de captura, la única del módulo que carga uno de estos textos. `SPEC.md` y una línea agregada en `docs/arquitectura.md`.

### Todos los campos revisados

Se siguió cada llamada a `auditar` y a `publicar` del módulo. «A la tabla» es: fuera de la auditoría y con la columna de origen marcada `reservado`.

| Registro | Campo | Qué se hizo |
| --- | --- | --- |
| Reclamo | `reclamante`, `contacto`, `descripcion`, `respuesta` | A la tabla (los dos primeros ya tenían la columna marcada) |
| Reunión, convenio o permiso | `partes[]` | A la tabla |
| Reunión, convenio o permiso | `asunto` | Dudoso (puede nombrar a las partes): a la tabla |
| Versión del SGAS | `responsable` | A la tabla |
| Versión del SGAS | `normasDeReferencia`, también en el evento | En claro, con la ayuda |
| Legajo | `razonSocial`, `cuit` | A la tabla |
| Documento de legajo | `descripcion` | Dudoso: a la tabla |
| Asignación de un legajo | `objeto` | Texto libre, un inmueble puede llevar el nombre de su dueño: a la tabla y fuera de los dos eventos |
| Licencia | `alcance.objeto` | Dudoso, como el de una asignación: a la tabla y fuera de los eventos, con `objeto_clave`, que dice lo mismo, también marcada |
| Licencia | `autoridad`, `numero`, también en los eventos | Un organismo y un número: en claro, con la ayuda |
| Inspección | `responsable` | A la tabla |
| Inspección | `evidencias[].descripcion` | Dudoso: a la tabla |
| Inspección | `sitioNombre` | Dudoso, el nombre de una obra: a la tabla; en el evento, declarado reservado |
| Inspección | `observaciones`, también en el evento | Observación técnica: en claro, con la ayuda |
| Desvío | `descripcion` | La copia de las observaciones de la inspección: en claro |
| Acción correctiva | `responsable` | A la tabla |
| Acción correctiva | `analisisDeCausa`, `descripcion`, `evidencias[].descripcion`, observaciones de la verificación | Dudosos (pueden nombrar a quien causó el desvío o a quien lo corrige): a la tabla |
| Remediación | `responsable` | A la tabla |
| Remediación | `acciones`, `evidencias[].descripcion` | Dudosos: a la tabla |
| Remediación | `observaciones` del cierre | Observación técnica: en claro, con la ayuda |
| Incidente | `evaluacion.descripcion` | Dudoso (puede nombrar a un afectado): a la tabla |
| Incidente | fundamento del cierre | En claro, con la ayuda |
| Medida de contención | `responsable` | A la tabla |
| Medida de contención | `descripcion`, `evidencias[].descripcion` | Dudosos: a la tabla |
| Aviso de seguridad | `destinatario` | A la tabla |
| Aviso de seguridad | `constancia` | Dudoso (puede decir quién atendió): a la tabla |
| Retiro de residuos | `transportista` | A la tabla y fuera del evento |
| Retiro de residuos | `destino` | Dudoso (el operador puede ser una persona): a la tabla y fuera del evento |
| Retiro de residuos | `obra` | Dudoso, el nombre de una obra: a la tabla y fuera del evento |
| Retiro de residuos | `manifiesto`, también en el evento | Un número: en claro, con la ayuda |
| Pedido de información | `requirente` | A la tabla |
| Pedido de información | `asunto`, `documentos[].descripcion`, el texto de la respuesta | Dudosos: a la tabla |
| Pedido de información | `referencia` y la de la respuesta, también en los eventos | Número de nota o expediente: en claro, con la ayuda |
| Pasivo detectado | texto de la comunicación a la AC | Dudoso: a la tabla |
| Pasivo detectado | `descripcion` y `fundamento`, también en los eventos | En claro, con la ayuda |
| Pasivo detectado | `referencia` de la comunicación, también en el evento | En claro, con la ayuda |
| Punto y pasivo de la línea de base | `descripcion`, también en sus eventos | Observación técnica: en claro, con la ayuda |
| Versión de la línea de base | contenido congelado | Puntos y pasivos: lo mismo que la fila anterior |
| Presentación y acto de la AC | `referencia`, también en los eventos | En claro, con la ayuda |
| Presentación y acto de la AC | `observaciones` | En claro, con la ayuda |
| Envíos a la AC | huella del texto y del conjunto, también en los eventos | Fuera de la auditoría y de los eventos, con las columnas marcadas: va un compromiso con sal |
| Envíos a la AC | huella de cada foto y documento, también en los eventos | De un archivo, no de un texto: en claro |
| Avisos y alertas, relojes, exportación | todos | Ids, fechas, estados, cantidades y huellas |
| Todos | `actor`, `registradoPor` y los demás autores | Id del usuario: es la prueba de quién lo hizo |

### Límites, sin cumplir o sin probar

- **Compromiso con sal en la exportación del módulo:** la tarea habla de una exportación «hecha con los reservados», y ambiente no la tiene: `exportacion.ts` nunca los incluye. Las huellas que quedan en claro en la auditoría son de archivos sin esos datos ni la huella de un texto reservado, así que no hay nada que comprometer. No se agregó la opción, porque nadie la usa; el código y `SPEC.md` dicen que, si algún día se agrega, usa el compromiso de T1-501.
- **La exportación de antecedentes (`GET /ambiente/exportacion`) lleva menos:** con las columnas marcadas dejan de salir también ahí el responsable, la razón social, el CUIT, el transportista, el objeto de cada licencia y asignación, el nombre de cada obra, la huella del texto y del conjunto de cada envío a la AC y los textos de la tabla de arriba. Quien los necesita los ve en las pantallas y en la exportación completa con los reservados. Lo confirmó la sesión de revisión, por delegación de Lorenzo, el 2026-12-28 (interpretación: validar con el asesor): ni el pliego ni la normativa piden que la AC reciba esos datos por esta vía. El contrato 24.3.3 obliga a conservarlos; lo que la AC pida se contesta con el pedido de información (19.6.8 y 24.1.5.1; REQ-AMB-017), y los datos del transportista van en el manifiesto del residuo (Ley 24.051, arts. 12 y 13). El reporte mensual del 19.6.2 (REQ-AMB-015) es otra salida, y tiene que leer las tablas y no esta exportación.
- **La descripción de un punto o de un pasivo queda en claro**, como observación técnica, igual que lo encontrado en una inspección. La de la línea de base es además parte de lo que se congela con su huella y se presenta a la AC.
- El compromiso se comprueba con la sal, que está en la base: si se perdiera esa fila, no se podría probar con la auditoría qué se envió, aunque el texto y sus huellas siguen con el envío.
- El formato del compromiso está copiado de `modulos/sucesos`, porque un módulo no puede importar el dominio de otro. Los dos tests usan el mismo vector fijo. Pasarlo a la plataforma sería otra tarea.
- Un nombre escrito en un texto en claro no se detecta.
- Lo auditado y los eventos publicados antes de la 0015 no se corrigen. Hoy no hay datos reales.
- La tabla de los textos no está encadenada: si alguien con la dueña de la base cambiara una fila, la verificación de la cadena no lo detectaría. En la de las huellas sí se nota, comprobando el compromiso.
- Un texto que se audita primero solo y después dentro de su incidente o su acción correctiva se guarda dos veces, con dos nombres de campo.
- Falta la revisión independiente. `pnpm verificar` entero, con cobertura, y Playwright quedan para el CI.

### Asserts existentes que cambiaron

Ninguno se afloja. Los nuevos se vieron en rojo antes del cambio.

- **`apps/worker/src/exportacion/textosDeSucesos.test.ts` (fuera del módulo).** Exigía que las columnas de ambiente que la exportación final sin los reservados deja afuera fueran exactamente 2: `reclamos_comunidad.contacto` y `reclamos_comunidad.reclamante`. Ahora exige que sean exactamente 43, también por igualdad: las 2 de antes y las 41 que marca la 0015. El mismo test exigía que quien reclama y su contacto no estuvieran en ningún archivo salvo la auditoría. Ahora exige que no estén en ninguno, tampoco en la auditoría, y que con los reservados salgan en `ambiente/textos_de_la_auditoria.csv`, también los valores que se editaron. El título cambió igual. En `exportacionCompleta.ts` se corrigió solo el comentario. La PR sale de su módulo por esos dos archivos, y por eso la integra una persona.
- `comunicaciones.test.ts`: los eventos de los dos envíos llevaban `huella` y `textoHuella`. Ahora tienen que llevar el id de la fila y el compromiso exacto, calculado con la sal guardada, y no llevar ninguna de las dos. La exportación de esos envíos exigía la huella del conjunto: ahora exige la de cada foto y documento, y que no estén el texto, su huella ni la del conjunto.
- `documentos.test.ts`: el evento de un tercero no habilitado llevaba `objeto`. Ahora tiene que no llevarlo, y la API sí.
- `contratos.test.ts`: exigía que ningún evento declarara datos reservados. Ahora exige exactamente uno, `sitioNombre`, en los dos eventos de una inspección, y ninguno en los demás.

### Verificación

Con desarrollo ya integrado en la rama, una base y un MinIO locales: `pnpm lint`, `pnpm -r typecheck`, `pnpm limites` y `pnpm trazabilidad` en verde. Vitest: `modulos/ambiente` entero, 52 archivos y 572 tests en verde; `apps/api` y `apps/worker` enteros, 48 archivos y 623 tests en verde; `apps/datos-de-prueba`, 1311 tests (ocho de `cargar.test.ts` fallan si su bucket ya existe, y contra un único MinIO lo crean los otros archivos de la misma corrida; ese archivo solo, con un MinIO vacío, pasa entero: 480).

El test de la fuga carga más de 40 textos por la API y los busca, con las dos huellas de cada envío, en la auditoría, los eventos y las dos exportaciones sin los reservados. Otro test comprueba hasta cuándo se conservan las dos tablas nuevas (REQ-AMB-021): se vio fallar con una fecha fija en cada una. El de la fuga se vio fallar con el código anterior: en la exportación del módulo salía el objeto de una asignación, y en la auditoría y en los eventos, las huellas.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** en ambiente, la auditoría ya no lleva quién hizo un reclamo, su contacto, qué dijo ni qué se le contestó; tampoco las partes de un convenio o una reunión, los responsables, la razón social y el CUIT de un tercero, a quién se avisó de un derrame, quién pidió información ni quién transportó un residuo. Esos textos van a una tabla que no se puede cambiar ni borrar, y la auditoría lleva su id. Tampoco lleva el nombre de una obra o de un inmueble, ni la huella de lo que se envió a la AC, con la que se podía probar qué decía un texto corto: va un compromiso con sal. Los mismos datos salieron de los eventos, salvo el nombre de la obra en los de una inspección, que va declarado reservado.
  - **Agregado: la PR toca dos archivos fuera de `modulos/ambiente`, y por eso la integra una persona.** `apps/worker/src/exportacion/textosDeSucesos.test.ts` exigía que las columnas de ambiente excluidas de la exportación final sin los reservados fueran exactamente 2 (`reclamos_comunidad.contacto` y `reclamos_comunidad.reclamante`). Ahora exige que sean exactamente 43, en una lista cerrada: es igual de estricto. También admitía a quien reclama y su contacto en la auditoría, y ya no los admite: ahí es más estricto. En `apps/worker/src/exportacion/exportacionCompleta.ts` cambió solo un comentario, que decía «ambiente, hasta T1-498». Suma además líneas en `docs/arquitectura.md`, sin cambiar las que había.
  - **Asserts de ambiente que cambiaron:** tres archivos, explicados en «Asserts existentes que cambiaron».
- **Por qué es sensible:** esos textos pueden nombrar a una persona (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final de la concesión, también cuando se pide sin los datos reservados. Tiene que estar antes de cargar datos reales de ambiente.
- **Qué mirar:** la exportación de antecedentes ambientales y la exportación final pedida sin los reservados ya no llevan la razón social ni el CUIT de los terceros, el transportista y el destino de cada residuo, ni los responsables; tampoco el objeto de cada licencia, el nombre de cada obra ni la huella del texto de cada envío a la AC. La sesión de revisión no encontró una norma que pida entregarlos por esa vía: ¿lo confirma el asesor legal? Mirar también la lista de lo que quedó en claro.
- **Si está mal:** los datos siguen en sus tablas y la exportación completa con los reservados los lleva, así que no se pierde nada; para que uno vuelva a salir alcanza con sacarle la marca a su columna en una migración nueva. En cambio, un nombre escrito en un campo que quedó en claro (una observación de una inspección, el fundamento de una clasificación o de un cierre, la descripción de un punto o de un pasivo, las normas de referencia, la autoridad o el número de una licencia, o una referencia) queda en la auditoría y no se puede sacar. Salvo el fundamento de un cierre y las observaciones de una presentación, un acto o el cierre de una remediación, queda además en el evento.
