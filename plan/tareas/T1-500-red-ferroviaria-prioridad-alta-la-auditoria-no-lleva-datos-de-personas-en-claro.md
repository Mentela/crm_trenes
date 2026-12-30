---
id: T1-500
titulo: Red ferroviaria: prioridad alta: la auditoría no lleva datos de personas en claro
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-473]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. La red guarda ahí, y en un evento, el nombre de quien inspeccionó una obra de arte. **Es condición de la primera toma de posesión:** los datos reales de la red se cargan antes. Lo encontró un barrido por lectura del código el 2026-12-25, a partir de la PR #514; hay que volver a revisar el módulo, porque no se leyó entero.

## Criterio de aceptación

- Cubre las tablas, la auditoría y los eventos.
- Van a la tabla reservada, por lo menos, el `inspector` de una calificación de obra de arte y el `titular` de un desvío particular, que puede ser una persona. Los dos salen hoy también en los eventos.
- El representante que firma una conformidad se escribe hoy como «Nombre y documento», en un solo texto. Se separa en dos campos: el documento va a la tabla.
- El representante que firma una conformidad y su cargo quedan en la auditoría, declarados: es la prueba de quién la dio. El documento, el teléfono, el correo y el domicilio, si están, van a la tabla.
- El valor va a una tabla reservada del módulo y la auditoría lleva su id, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Al editar no se pierde el valor anterior.
- La columna de origen queda marcada `reservado` en la base, para que la exportación final pedida sin los reservados la deje afuera.
- Los eventos no llevan el dato. Si otro módulo lo necesita, el evento lo declara reservado.
- Los fundamentos, los motivos y las observaciones técnicas quedan en claro, como límite declarado. La ayuda del campo dice que no se escriban nombres ni datos de personas.
- Si un campo no entra claro en ninguno de los dos grupos, va a la tabla.
- La nota de la tarea lista todos los campos del módulo revisados y qué se hizo con cada uno.
- Un test carga cada campo por la API y lo busca en la auditoría y en los eventos: no aparece.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** lo que entra en la auditoría no se puede sacar.
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.

### Qué se hizo (2026-12-29)

- `red_ferroviaria.textos_de_la_auditoria` (migración 0029) guarda cada texto que la auditoría no copia, con la línea y quién hizo el cambio, en la misma transacción que el cambio, su auditoría y su evento. La base rechaza cambiar o borrar una fila; `crm_app` solo lee y agrega; `texto` está marcada `reservado`. La auditoría lleva «[reservado]» y, en `textosGuardados`, el lugar y el id de la fila. Es el patrón de bienes ([T1-499](T1-499-bienes-prioridad-alta-la-auditoria-no-lleva-datos-de-personas-en-claro.md)), copiado porque un módulo no importa el dominio de otro.
- La migración agrega una tabla, una columna optativa (`conformidades_de_correcciones.documento_id`) y comentarios. No toca filas ni auditoría: `src/db/textosDeLaAuditoria.test.ts` carga una base en la 0028, la migra y compara.
- La conformidad separa el representante de su documento, que es un campo optativo (`constancia.documento`) y va a la tabla. El nombre o el cargo que llevan documento, teléfono o correo se rechazan (422). Las conformidades ya cargadas quedan como estaban, con el documento dentro del nombre: partirlas era adivinar.
- Al dar de baja un desvío, el titular no se pierde: `antes` y `despues` llevan el id de su fila, y si el desvío es anterior a la 0029 la fila se crea ahí.
- El nombre del archivo importado lo escribe quien importa, así que va a la tabla. Se repetía en más lugares de los que decía la tarea: la auditoría de la baja, la corrección, la partición, el corrimiento y el cambio de clase de lo importado; el evento del cambio de clase; el fundamento que escribe el importador y el evento de la situación. Ahora dicen «[reservado]» o el id de la importación.
- Eventos: `obra-de-arte-calificada`, `desvio-particular-registrado`, `desvio-particular-dado-de-baja`, `accion-legal-de-paso-registrada`, `senal-de-paso-colocada` y `discrepancia-registrada` pasan a la versión 2, sin el dato. Los seis de importación y `clase-de-via-cambiada` siguen en la versión 1, con la misma forma y `archivo` siempre «[reservado]». No hay consumidores de esos campos fuera del módulo (se buscó en `apps`, `modulos` y `plataforma`).

### Todos los campos de texto revisados

Se siguió cada llamada a `auditar` y a `publicar` del módulo. **Fuga** es `src/http/textosDeLaAuditoria.test.ts`: carga cada valor y lo busca en toda la auditoría, en todos los eventos y en la exportación con y sin reservados. **Ayuda** es el caso de ese archivo que recorre el OpenAPI.

| Dónde | Campo | Grupo y qué se hizo | Test |
| --- | --- | --- | --- |
| Calificación de una obra de arte | `inspector` | Nombra a una persona: a la tabla; fuera del evento; columna `reservado` | Fuga |
| Desvío particular (alta y baja) | `titular` | Puede ser una persona: a la tabla; fuera de los dos eventos; columna `reservado` | Fuga; `src/db/textosDeLaAuditoria.test.ts` |
| Desvío particular (alta y baja) | `descripcion` | Dudoso: igual que el titular | Fuga |
| Acción legal por un paso | `tipo` y `constancia` | Dudosos (contra quién, la carátula): a la tabla; fuera del evento; columnas `reservado` | Fuga |
| Señal colocada en un paso | `constancia` | Dudoso (la orden o el acta, y quién la firmó): a la tabla; fuera del evento; columna `reservado`. Lo encontró la revisión en contexto limpio | Fuga |
| Discrepancia | `fuente.fotos[].nombre` | Dudoso: a la tabla; fuera del evento; columna `fotos` `reservado` | Fuga |
| Conformidad | `constancia.documento` (nuevo) | Nombra a una persona: a la tabla; la conformidad lleva `documentoId` | `conformidades.test.ts`, `conformidad.test.ts` |
| Conformidad | `constancia.representante` y `.cargo` | Declarados en claro: prueba de quién la dio. Rechazo de documento, teléfono y correo. No van en el evento | `conformidad.test.ts`, `conformidades.test.ts` |
| Importaciones (6) | `archivo` | Dudoso: a la tabla, una vez; «[reservado]» en el evento; columna `reservado` en `importaciones` (también `informe`), `tramos_del_listado`, `filas_del_anexo_iii`, `filas_de_activos_lineales`, `coordenadas_de_puntos`, `pasos_a_nivel` y `obras_de_arte` | Fuga |
| Baja, corrección, partición, corrimiento, clase recibida y cambio de clase de lo importado | `archivo` y `origen.archivo` | «[reservado]», sin fila nueva: el valor sigue en la fila de origen, que no cambia, y el registro dice línea, página y fila | Fuga; `particionDeSegmentos.test.ts` |
| Fundamento u observación que escribe el importador | el nombre del archivo | Reemplazado por el id de la importación (en la situación, la página y la fila) | Fuga; `listados`, `pasosANivel` y `obrasDeArte.test.ts` |
| Inventario congelado y su evento | `atributos.origen.archivo` | Se saca de lo que se congela: quedan línea, página y fila | Fuga (exportación) |
| Importaciones (6) | `contenido`: el texto de las filas, la denominación de un paso, el nombre de una estación, `entre` | En claro, con la ayuda: transcripción de los anexos del pliego, públicos | Ayuda |
| Límites | `fuente`, `descripcion` | En claro, con la ayuda | Ayuda |
| Estaciones y patios | `fuente`, `nombre` | En claro (`fuente`, con la ayuda): referencia y nombre de un lugar | Ayuda |
| Situaciones | `causa`, `acto`, `fundamento`, `habilitacion.obra` y `.acto` | En claro, con la ayuda | Ayuda |
| Responsables | `acto`, `fundamento`, `autorizacion.acto` | En claro, con la ayuda; `empresa` es un código | Ayuda |
| Capas, clase recibida, partición, progresivas, inicio de una importación | `acto`, `fundamento`, `motivo`, textos del valor | En claro, con la ayuda (los textos del valor, sin ella: son los del listado) | Ayuda |
| Corrección de los datos de una obra de arte | `observaciones`, `material` | En claro, con la ayuda: lo que se ve en la obra y de qué es. Los encontró el revisor | Ayuda |
| Completar o corregir los datos de un paso | `denominacion` | En claro, con una ayuda propia (la calle, la ruta o el lugar del cruce; en uno particular, no el nombre del propietario): identifica al paso | Ayuda |
| Corrección de una fila del listado | `corregida.entre` | En claro, con la ayuda: entre qué estaciones | Ayuda |
| Alta de línea y de ramal, y corrección de nombres | `nombre` | En claro, sin ayuda: el nombre de una línea, un ramal o una estación | Ayuda (excepción declarada) |
| Correcciones (nombres, km, pasos, obras, condición legal) y bajas por mal cargado | `motivo`, `acto` | En claro, con la ayuda | Ayuda |
| Condición legal | `antecedente` | En claro, con la ayuda, que pide no poner la carátula: es la referencia del acto o del expediente | Ayuda |
| Acta de TdP y su descarte | `referenciaDelActa`, `motivo` | En claro, con la ayuda. El PDF no se audita: van su clave y su huella | Ayuda |
| Sin ruta: calificación y discrepancia | `observaciones`, `observacion`, `fuente.acta`, `valorNuevo` | Observación técnica y referencia: en claro; `SPEC.md` lo pide | Sin test |
| Sin ruta: jurisdicción, zona, eje, desafectación, activo, autoridad vial, desvío | `acto`, `fundamento`, `fuente`, `comunicacion`, `razones`, `respuesta`, `obrasAdicionalesEnCurso[].obra`, `descripcion` de un activo, nombre de la autoridad (un organismo) | En claro; `SPEC.md` lo pide | Sin test |
| Conformidad rechazada | errores | Solo códigos y claves del almacén, sin lo que se escribió | `conformidades.test.ts` |
| Todos | `actor`, `autor`, `cargadaPor` | Id del usuario: es la prueba de quién lo hizo | |

### Límites, sin cumplir o sin probar

- **«Por la API»:** la calificación, el desvío, la acción legal, la señal colocada, la discrepancia y la conformidad no tienen ruta. Se prueban por su caso de uso, con `crm_app`; lo demás, por la ruta. Cuando tengan ruta, la ayuda tiene que ir en su esquema. El inventario lo congela la dueña de la base, porque con `crm_app` hace falta un acta pendiente de otra persona.
- **La auditoría no se corrige:** lo auditado, publicado y congelado antes de la 0029 sigue con esos datos. Hoy son datos de prueba.
- **Una base con listados importados antes de la 0029 sigue copiando el nombre del archivo en registros nuevos:** el importador de entonces lo escribía en el fundamento, y el cambio de clase, el de situación y el inventario lo repiten en la auditoría, en los eventos y en lo congelado. Lo reprodujeron las dos revisiones. Los datos reales van en una base nueva (`plan/decisiones.md`); una base de prueba que se quiera limpia se carga otra vez.
- **Acta de TdP pendiente al desplegar:** lo que se congela cambia (sin el nombre del archivo) y su huella también, así que confirmarla responde 409 `red-cambiada`: hay que descartarla y registrarla de nuevo.
- **El control del cargo rechaza algunos válidos,** como «Firmante según documento N.º 2027-12345», «Coordinador DNI 3» o «Jefe de Tel. 2». No se afloja: dejaría pasar documentos de verdad. El mensaje dice que el papel se cita como «instrumento 2027/12345».
- Un nombre o un domicilio escritos en un texto en claro no se detectan, ni un documento sin anunciar en el cargo. Que la planilla importada sea la del pliego tampoco se controla.
- La tabla no está encadenada: si alguien con la dueña de la base cambiara una fila, la cadena no lo detectaría.
- La exportación sin reservados deja afuera la columna `fotos` entera de una discrepancia y el `informe` entero de una importación, no solo los nombres.
- El comentario «la red, hasta T1-500» de `apps/worker/src/exportacion/exportacionCompleta.ts` queda viejo: es otro paquete y no se tocó.
- Dos agentes revisaron 2ec3d6cf en contexto limpio: ninguna crítica ni alta. La media (la constancia de la señal) y las dos bajas están corregidas o declaradas acá. La corrección no tuvo otra relectura.
- El revisor encontró después textos en claro sin la ayuda (`observaciones` y `material` de una obra, `denominacion` de un paso, `entre` de una fila) y sin declarar. El test comparaba contra una lista de nombres escrita a mano: ahora recorre todos los textos libres que se pueden mandar por cualquier ruta del módulo, y falla con uno que no lleve la ayuda ni figure en la lista de excepciones, cada una con su porqué. Antes de corregir el esquema marcó `entre`, `material` y `observaciones`; la denominación tiene su propio control.
- El revisor mostró además que cinco reglas de qué fila nombra cada registro no tenían un test que las cuidara (el recurso, el dato, los textos repetidos de una lista, la foto con su número y la línea en la baja de un desvío anterior). Están en `src/aplicacion/textosDeLaAuditoria.test.ts` y en el caso de la baja de `src/db/textosDeLaAuditoria.test.ts`. El código no cambió: ya las cumplía.

### Asserts existentes que cambiaron

- `src/aplicacion/conformidades.test.ts` (corrección conforme): exigía «Pedro Ruiz, DNI 20333444» como representante. Ahora el nombre solo, el cargo y un `documentoId`; un caso nuevo exige el documento en la tabla y que no esté en la respuesta, la auditoría ni los eventos. Además el caso de uso corre con `crm_app`; antes, con la dueña.
- `src/dominio/conformidad.test.ts` (acta válida): exige además `documento: null` cuando no se manda.
- `src/aplicacion/listados.test.ts`, `pasosANivel.test.ts` y `obrasDeArte.test.ts` (un caso cada uno): el fundamento o la observación exactos terminaban con el nombre del archivo entre paréntesis. Ahora exigen el texto exacto sin él: con el id de la importación, o con la página y la fila en el listado de ramales.
- `src/http/particionDeSegmentos.test.ts` (partir): exigía en la auditoría las versiones con el nombre del archivo. Ahora exige las mismas versiones con «[reservado]», y el nombre en la respuesta.

### Verificación

Con la base y MinIO locales: `pnpm lint`, `pnpm -r typecheck`, `pnpm limites` y `pnpm trazabilidad` con código de salida 0; Vitest sobre `modulos/red-ferroviaria`, 136 archivos y 1501 tests, todos bien; `apps/api`, `apps/worker` y `apps/datos-de-prueba`: 2067 tests bien y 8 fallan, todos de `cargar.test.ts`, en el paso que pide que el bucket `crm-pruebas-datos` no exista. MinIO acá es compartido y ya lo tenía de una corrida anterior; en el CI es nuevo. `pnpm verificar` entero y Playwright quedan para el CI.

Después de corregir la constancia de la señal se corrió otra vez el módulo entero (136 archivos y 1501 tests, bien), Biome, tipos, límites y trazabilidad. Sus casos se vieron en rojo antes: 5 de 14.

Después de corregir lo que encontró el revisor: el módulo entero otra vez (137 archivos y 1505 tests, bien), Biome, tipos, límites y trazabilidad. Cada una de las cinco reglas sin test se rompió a propósito, de a una, y cada vez falló uno.

El código se escribió antes que el test de fuga. Para verlo en rojo se guardó el código aparte y se corrió contra el anterior: fallaron 6 de 7 casos, y mostró el nombre del archivo en la auditoría y en el evento de la situación. El cambio de clase, que faltaba tapar, se encontró al repasar cada llamada y se sumó al test. El test que da el `documento` y la migración sobre una base con filas no se vieron en rojo.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** en la red ferroviaria, la auditoría y los eventos ya no llevan quién inspeccionó una obra de arte, el titular ni la descripción de un desvío particular, qué acción legal se inició por un paso y contra quién, la constancia de una señal colocada, el nombre del archivo de una foto ni el de una planilla importada. Esos textos van a una tabla que no se puede cambiar ni borrar, y la auditoría lleva su id. El documento de quien da una conformidad se carga aparte y va a esa tabla. Cambiaron asserts en seis archivos de tests: `conformidades.test.ts` exigía el documento junto al nombre y ahora lo exige en la tabla; `conformidad.test.ts` exige además el campo vacío si no se manda; `listados.test.ts`, `pasosANivel.test.ts` y `obrasDeArte.test.ts` exigían el nombre del archivo en el fundamento y ahora el texto exacto sin él; `particionDeSegmentos.test.ts` lo exigía en la auditoría y ahora exige «[reservado]».
- **Por qué es sensible:** esos textos pueden nombrar a una persona (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final de la concesión, también cuando se pide sin los datos reservados. Los datos reales de la red se cargan antes de la primera toma de posesión.
- **Qué mirar:** el nombre y el cargo de quien da una conformidad, y el acto o expediente que habilita un paso a nivel, siguen a la vista en la auditoría; los campos piden no escribir otros datos. ¿Está bien que queden así? Y si hay un acta de toma de posesión registrada sin confirmar al instalar este cambio, hay que descartarla y registrarla otra vez.
- **Si está mal:** nada se pierde, porque cada valor está en su tabla y la exportación con los datos reservados lo lleva. Para reservar otro campo hay que sumarlo a la lista, pero solo vale desde ese día: un nombre escrito antes en un campo a la vista queda en la auditoría y no se puede sacar.
