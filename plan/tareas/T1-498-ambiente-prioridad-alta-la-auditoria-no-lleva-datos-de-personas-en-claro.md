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
- La migración solo agrega la tabla y comentarios: no toca filas ni auditoría existentes. `src/http/registrosAnteriores.test.ts` carga un reclamo con la base en la 0014 y los datos en claro, la migra y comprueba que nada cambió.
- Los tres eventos de retiro de residuos pasan a la versión 2, sin transportista ni destino. Era el único dato de esta tarea que salía en los eventos. No tienen consumidores fuera del módulo.
- La ayuda de cada campo está en su descripción de OpenAPI, y la de la descripción de un punto o de un pasivo también en la pantalla de captura, la única del módulo que carga uno de estos textos. `SPEC.md` y una línea agregada en `docs/arquitectura.md`.

### Todos los campos revisados

Se siguió cada llamada a `auditar` y a `publicar` del módulo. «A la tabla» es: fuera de la auditoría y con la columna de origen marcada `reservado`.

| Registro | Campo | Qué se hizo |
| --- | --- | --- |
| Reclamo | `reclamante`, `contacto`, `descripcion`, `respuesta` | A la tabla (los dos primeros ya tenían la columna marcada) |
| Reunión, convenio o permiso | `partes[]` | A la tabla |
| Reunión, convenio o permiso | `asunto` | Dudoso (puede nombrar a las partes): a la tabla |
| Versión del SGAS | `responsable` | A la tabla |
| Versión del SGAS | `normasDeReferencia` | En claro, con la ayuda |
| Legajo | `razonSocial`, `cuit` | A la tabla |
| Documento de legajo | `descripcion` | Dudoso: a la tabla |
| Asignación de un legajo | `objeto`, también en el evento | La obra o el inmueble: en claro, con la ayuda |
| Licencia | `autoridad`, `numero`, `alcance.objeto` | En claro, con la ayuda |
| Inspección | `responsable` | A la tabla |
| Inspección | `evidencias[].descripcion` | Dudoso: a la tabla |
| Inspección | `observaciones`, también en el evento, y `sitioNombre` | Observación técnica y nombre de una obra: en claro, con la ayuda |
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
| Retiro de residuos | `obra`, `manifiesto`, también en el evento | En claro, con la ayuda |
| Pedido de información | `requirente` | A la tabla |
| Pedido de información | `asunto`, `documentos[].descripcion`, el texto de la respuesta | Dudosos: a la tabla |
| Pedido de información | `referencia` y la de la respuesta, también en los eventos | Número de nota o expediente: en claro, con la ayuda |
| Pasivo detectado | texto de la comunicación a la AC | Dudoso: a la tabla |
| Pasivo detectado | `descripcion`, también en el evento, y `fundamento` | En claro, con la ayuda |
| Pasivo detectado | `referencia` de la comunicación, también en el evento | En claro, con la ayuda |
| Punto y pasivo de la línea de base | `descripcion`, también en sus eventos | Observación técnica: en claro, con la ayuda |
| Versión de la línea de base | contenido congelado | Puntos y pasivos: lo mismo que la fila anterior |
| Presentación y acto de la AC | `referencia`, `observaciones` | En claro, con la ayuda |
| Envíos a la AC | huella del texto y del conjunto | En claro: es la prueba de qué se envió (REQ-AMB-007 y REQ-AMB-017) |
| Avisos y alertas, relojes, exportación | todos | Ids, fechas, estados, cantidades y huellas |
| Todos | `actor`, `registradoPor` y los demás autores | Id del usuario: es la prueba de quién lo hizo |

### Límites, sin cumplir o sin probar

- **Compromiso con sal en la exportación del módulo:** la tarea habla de una exportación «hecha con los reservados», y ambiente no la tiene: `exportacion.ts` nunca los incluye. Las huellas que quedan en claro en la auditoría son de archivos sin esos datos, así que no hay nada que comprometer. No se agregó la opción, porque nadie la usa; el código y `SPEC.md` dicen que, si algún día se agrega, usa el compromiso de T1-501.
- **La exportación de antecedentes (`GET /ambiente/exportacion`) lleva menos:** con las columnas marcadas dejan de salir también ahí el responsable, la razón social, el CUIT, el transportista y los textos de la tabla de arriba. Quien los necesita los ve en las pantallas y en la exportación completa con los reservados.
- La huella de un texto enviado a la AC sigue en la auditoría y en el evento: quien tenga casi todo el texto puede comprobar un dato supuesto.
- Un nombre escrito en un texto en claro no se detecta.
- Lo auditado y los eventos publicados antes de la 0015 no se corrigen. Hoy no hay datos reales.
- La tabla no está encadenada: si alguien con la dueña de la base cambiara una fila, la verificación de la cadena no lo detectaría.
- Un texto que se audita primero solo y después dentro de su incidente o su acción correctiva se guarda dos veces, con dos nombres de campo.
- Falta la revisión independiente. `pnpm verificar` entero, con cobertura, y Playwright quedan para el CI.

### Asserts existentes que cambiaron

Uno, en otro paquete: `apps/worker/src/exportacion/textosDeSucesos.test.ts`, el del reclamo de ambiente sin los reservados. Lo marcó la revisión de la PR y va acá porque, por separado, una de las dos PR quedaría en rojo. Exige más que antes:

- **Columnas de ambiente que la exportación final deja afuera:** exigía exactamente dos, `reclamos_comunidad.contacto` y `reclamos_comunidad.reclamante`. Exige exactamente las 34 que marca la 0015, las mismas de `src/db/textosDeLaAuditoria.test.ts`.
- **Quien reclama y su contacto:** exigía que no estuvieran en ningún archivo salvo la auditoría. Exige que no estén en ninguno, tampoco en la auditoría, y que con los reservados salgan en `ambiente/textos_de_la_auditoria.csv`, también los valores que se editaron. El título cambió igual.

En el mismo paquete, el encabezado de `exportacionCompleta.ts` ya no dice que la auditoría lleva a quien reclama; no cambia código.

### Verificación

Con la base y un MinIO locales: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites` y `pnpm trazabilidad` en verde; Vitest sobre `modulos/ambiente`, 51 archivos y 563 tests en verde; `apps/api`, `apps/worker` y `apps/datos-de-prueba`, en verde salvo el test de `apps/worker` de arriba, que se corrigió después: con el cambio, `apps/worker/src/exportacion` pasa entero (171), y con `modulos/ambiente` anterior a esta tarea ese test falla. Ocho de `apps/datos-de-prueba` fallan si su bucket ya existe en el almacén; con uno vacío pasan los 1311.

El test de la fuga carga más de 40 textos por la API. Se vio fallar durante el desarrollo: mostró que las verificaciones de una acción correctiva seguían saliendo en claro, y al corregirlo se sumaron las medidas y el aviso, que se auditan con el incidente. Con el código hecho, sacar de la lista cualquiera de las 42 rutas lo hace fallar. Los tests de la tabla, del dominio y de los registros anteriores se escribieron junto con el código o después.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** en ambiente, la auditoría ya no lleva quién hizo un reclamo, su contacto, qué dijo ni qué se le contestó; tampoco las partes de un convenio o una reunión, los responsables, la razón social y el CUIT de un tercero, a quién se avisó de un derrame, quién pidió información ni quién transportó un residuo. Esos textos van a una tabla que no se puede cambiar ni borrar, y la auditoría lleva su id. El transportista y el destino de un residuo salieron también de los eventos. No cambió ningún assert existente de ambiente; uno de `apps/worker` exige ahora más que antes, explicado en «Asserts existentes que cambiaron».
- **Por qué es sensible:** esos textos pueden nombrar a una persona (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final de la concesión, también cuando se pide sin los datos reservados. Tiene que estar antes de cargar datos reales de ambiente.
- **Qué mirar:** la exportación de antecedentes ambientales y la exportación final pedida sin los reservados ya no llevan la razón social ni el CUIT de los terceros, el transportista y el destino de cada residuo, ni los responsables. ¿Alcanza así, o la AC necesita recibir alguno de esos datos en la exportación de antecedentes? Mirar también la lista de lo que quedó en claro.
- **Si está mal:** los datos siguen en sus tablas y la exportación completa con los reservados los lleva, así que no se pierde nada; para que uno vuelva a salir alcanza con sacarle la marca a su columna en una migración nueva. En cambio, un nombre escrito en un campo que quedó en claro (una observación de una inspección, el fundamento de una clasificación o de un cierre, la descripción de un pasivo, el nombre de una obra o una referencia) queda en la auditoría y no se puede sacar.
