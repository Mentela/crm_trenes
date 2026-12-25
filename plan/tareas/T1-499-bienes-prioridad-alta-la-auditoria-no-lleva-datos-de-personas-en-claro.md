---
id: T1-499
titulo: Bienes: prioridad alta: la auditoría no lleva datos de personas en claro
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-473]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. Bienes guarda ahí nombres de personas, y algunos salen también en los eventos. **Es condición de la primera toma de posesión:** los datos reales del inventario se cargan antes. Lo encontró un barrido por lectura del código el 2026-12-25, a partir de la PR #514; hay que volver a revisar el módulo, porque no se leyó entero.

## Criterio de aceptación

- Cubre las tablas, la auditoría y los eventos.
- Van a la tabla reservada, por lo menos: `responsable` de un relevamiento y `autor` de una foto; `detalle` de una ocupación; y el motivo de leer la identidad de un ocupante. Los tres primeros salen hoy también en los eventos.
- El representante de cada parte en el acta del inventario se escribe hoy como «Nombre y documento», en un solo texto. Se separa en dos campos: el documento va a la tabla.
- Quien firma el acta del inventario inicial y quien constata un reclamo quedan en la auditoría, declarados: es la prueba de quién lo hizo, y la verificación lo compara con el registro. Solo su nombre, su cargo y a quién representa. El documento, el teléfono, el correo y el domicilio van a la tabla.
- La verificación del acta y la de la constatación siguen dando lo mismo, también con lo ya registrado.
- El valor va a una tabla reservada del módulo y la auditoría lleva su id, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Al editar no se pierde el valor anterior.
- La columna de origen queda marcada `reservado` en la base, para que la exportación final pedida sin los reservados la deje afuera.
- Los eventos no llevan el dato. Si otro módulo lo necesita, el evento lo declara reservado.
- Los fundamentos, los motivos y las observaciones técnicas quedan en claro, como límite declarado. La ayuda del campo dice que no se escriban nombres ni datos de personas.
- Si un campo no entra claro en ninguno de los dos grupos, va a la tabla.
- La nota de la tarea lista todos los campos del módulo revisados y qué se hizo con cada uno.
- Un test carga cada campo por la API y lo busca en la auditoría y en los eventos: no aparece.
- El comentario de `src/aplicacion/bienes.ts` que dice «congelarlo» se corrige.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** lo que entra en la auditoría no se puede sacar.
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.

### Qué se hizo (2026-12-25)

- `bienes.textos_de_la_auditoria` (migración 0021): guarda cada texto que la auditoría no copia. La base rechaza cambiar o borrar una fila; `crm_app` solo lee y agrega; `texto` está marcada `reservado`. La auditoría lleva «[reservado]» en el campo y, en `textosGuardados`, su lugar y el id de la fila.
- Un único caso de uso, `auditarSinTextos`, tapa, guarda y audita en la transacción del cambio. `antes` y `despues` llevan los dos sus ids: el valor que se pisa no se pierde, tampoco el de un registro cargado antes de la tabla, que se guarda en su primera edición.
- La migración solo agrega la tabla y comentarios: no toca filas ni auditoría existentes. `src/http/registrosAnteriores.test.ts` carga una base en la 0020 con los datos en claro, la migra y comprueba que nada cambió y que las dos verificaciones dan lo mismo.
- El representante del acta tiene un campo `documento`, optativo. Va a la tabla; el acta y su registro llevan `documentoId`. Ninguna ruta devuelve el documento.
- El nombre y el cargo de quien firma o constata se rechazan (422) si llevan un correo o un dato anunciado, o si el nombre lleva seis cifras o más. Se detectan «DNI», «CUIL», «CUIT», «tel.», «teléfono» o «celular» seguidos de una cifra; «documento», «doc.», «pasaporte», «L.E.», «L.C.» o «libreta» cívica o de enrolamiento seguidos de seis cifras o más. En el nombre las seis cifras se cuentan con lo que sea en el medio; en el cargo, con cualquier separador que no sea una letra ni la barra («documento 12/2027» pasa). Valen con puntos entre las letras, en plural y con «N.º», «N°», «nro.» o «número» en el medio. El CUIT de una empresa en el cargo también se rechaza, y el mensaje lo dice. Es una red para el error común, no una garantía.
- En la importación de anexos el nombre del archivo va a la tabla una sola vez, con la importación; la auditoría de cada bien que da de alta lleva el id de la importación.
- Los eventos de relevamiento, ocupación y observación pasan a la versión 2, sin esos textos. Los de reclamo y el de anexo importado siguen en la versión 1, con la misma forma y `descripcion` o `archivo` siempre «[reservado]»: cambiar su versión dejaba en conflicto a la PR #441, que suma un evento al lado. No hay consumidores fuera del módulo.
- Corregido el comentario «congelarlo» de `src/aplicacion/bienes.ts`. OpenAPI, `SPEC.md` y una línea agregada en `docs/arquitectura.md`.

### Todos los campos revisados

Se siguió cada llamada a `auditar` y a `publicar` del módulo.

| Registro | Campo | Qué se hizo |
| --- | --- | --- |
| Relevamiento | `responsable` | A la tabla; fuera del evento; columna `reservado` |
| Relevamiento | `estadoJuridico` | Dudoso (puede nombrar a las partes de un litigio): a la tabla; fuera del evento; columna `reservado` |
| Relevamiento | `contratosYGravamenes[].descripcion` y `.referencia` | Dudosos (la otra parte de un contrato): a la tabla; el evento lleva solo `tipo`; columna `reservado` |
| Relevamiento | `estadoFisico` | Observación técnica: en claro, con la ayuda |
| Observación | `fotos[].autor` | A la tabla; fuera del evento; columna `reservado` |
| Observación | `fotos[].nombre` (del archivo) | Dudoso: a la tabla; fuera del evento; columna `reservado` |
| Observación | `texto`, `datoDelAnexo.campo` y `.valor` | Observación técnica: en claro, con la ayuda |
| Ocupación | `detalle` | A la tabla; fuera del evento; columna `reservado` |
| Ocupante | identidad | Ya estaba en su tabla reservada; la auditoría lleva solo el id de la ocupación |
| Lectura de la identidad | `motivo`, también el del cierre del informe conjunto y el de su documento | A la tabla |
| Acta del inventario | `constancias[].documento` (nuevo) | A la tabla |
| Acta del inventario | `constancias[].representante`, `.cargo`, `.parte` | En claro, declarados; con ayuda y rechazo de documento, teléfono y correo |
| Inventario y pedido de congelarlo | `referenciaDelActa` | En claro, con la ayuda |
| Pedido de congelar | `motivo` del rechazo o del retiro | Ya salía «[reservado]» (T1-476) |
| Comunicación de la huella | medio, destinatarios, fecha, archivo | Listas cerradas, claves y huellas: sin datos de personas |
| Reclamo de la AC | `descripcion` | Dudoso (puede nombrar a quien reclama): a la tabla; «[reservado]» en el evento; columna `reservado` |
| Reclamo de la AC | `referencia` | En claro, con la ayuda |
| Constatación | `constatadaPor.nombre` y `.cargo` | En claro, declarados; con ayuda y el mismo rechazo |
| Cierre de fotos | `fotos[].nombre` | «[reservado]» en la auditoría; el valor está en la fila de la foto, que no cambia, y el registro lleva su id |
| Cierre de fotos | motivos del pedido, del rechazo y del retiro | En claro, con la ayuda |
| Bien | `descripcion`, `actoDeAfectacion.referencia` | En claro, con la ayuda |
| Informe conjunto e inventario inicial | `contenido` | La auditoría lleva el resumen y, del inventario inicial, también la huella; la columna, que copia los campos de arriba, queda `reservado` |
| Importación de anexos | `archivo`, también en el origen de cada bien (`origen_archivo`) | Dudoso (lo escribe quien importa): a la tabla; «[reservado]» en el evento; columna `reservado` |
| Importación de anexos | `contenido`: el texto de las filas (`entradas[].texto` y `.detalle`) y `origen_texto` de cada bien | En claro, con la ayuda: es la transcripción de los anexos 1 a 3 del PBCP, públicos y sin columnas de personas |
| Aviso del informe, topes y límites, intenciones y conciliación de fotos y de PDF, historial de los PDF, verificaciones, confirmaciones | todos | Ids, claves, cantidades y huellas |
| Todos | `actor`, `registradoPor` y los demás autores | Id del usuario: es la prueba de quién lo hizo |

### Límites, sin cumplir o sin probar

- **Exportación final sin los reservados:** el `contenido` del informe conjunto y del inventario inicial sale afuera entero, no solo sus nombres, porque es una sola columna. Sacar solo los campos reservados se puede con una regla en `apps/worker` (T1-479); es otro paquete y va en otra tarea.
- **Las pantallas del módulo son de solo lectura:** ninguna carga estos campos. La ayuda está en la descripción de cada campo en OpenAPI, y en el acta y la constatación también en el error.
- El comentario «bienes, hasta T1-499» de `apps/worker/src/exportacion/exportacionCompleta.ts` queda viejo: está fuera de este módulo y no se tocó.
- Lo auditado y los eventos publicados antes de la 0021 no se corrigen: siguen con esos datos en claro. Hoy no hay datos reales. Las actas ya cargadas conservan el documento dentro del nombre.
- **PR #441 (T1-400):** `git merge-tree` no da conflicto con ella. Su test `conciliacionDePdfsConElAlmacenEquivocado.test.ts` cargaba «Juan Gómez, DNI 20111222» como representante, que con esta tarea da 422; se corrigió en esa PR y anda con las dos versiones, así que no importa cuál se integre primero.
- Un nombre o un domicilio escritos en un texto en claro no se detectan. Tampoco un documento sin anunciar en el cargo («Apoderado, 20111222»), porque puede ser el número de su poder o su escritura, ni uno escrito de una forma que no está en la lista.
- Que la planilla importada sea la del PBCP no se controla: si alguien escribe datos de una persona en una fila, quedan en la auditoría.
- La tabla no está encadenada: si alguien con la dueña de la base cambiara una fila, la verificación de la cadena no lo detectaría.
- La huella del contenido del inventario sigue en la auditoría: quien tenga el resto del contenido puede comprobar un dato supuesto.
- `pnpm verificar` entero, con cobertura, y Playwright quedan para el CI.

### Asserts existentes que cambiaron

Ninguno se quitó: el valor que pedían en la auditoría ahora lo piden en la tabla, por el id que lleva la auditoría.

- `src/http/relevamientos.test.ts` (alta y edición): exigía en la auditoría el relevamiento entero en claro y, en el evento, el responsable, el estado jurídico y los contratos enteros. Ahora «[reservado]» con los ids, cada texto exacto en la tabla y el evento, versión 2, sin ellos.
- `src/http/ocupaciones.test.ts` (alta): exigía el detalle en claro. Ahora, el id y el texto en la tabla. El test de la identidad ordena por `secuencia`: esperaba un orden que la consulta no pedía.
- `src/http/observaciones.test.ts` (alta): exigía autor y nombre de la foto en la auditoría y en el evento. Ahora, los ids, los textos en la tabla y el evento, versión 2, solo con huella y hora.
- `src/http/ocupantes.test.ts` (dos) y `src/http/informesConjuntos.test.ts` (cinco): exigían el motivo en claro. Ahora «[reservado]» con el id donde comparaban el registro entero, y el mismo motivo leído de la tabla en todos.
- `src/http/actaDelInventario.test.ts` (carga): exigía «Juan Gómez, DNI 20111222» como representante en la respuesta y en la auditoría. Ahora el nombre solo, con `documentoId`, el documento en la tabla y que no esté en la respuesta ni en la auditoría.
- `src/http/importaciones.test.ts` (evento de la importación): exigía el nombre del archivo en claro. Ahora «[reservado]», en la misma versión; `auditoriaSinTextos.test.ts` exige el nombre en la tabla. El de la respuesta y el de la columna del bien no cambiaron.
- `src/http/reclamos.test.ts` (alta): además exige que la descripción salga «[reservado]» en el evento.
- `src/db/migraciones.test.ts`: la lista exacta de columnas de alcance suma `textos_de_la_auditoria.empresa_id`.

Sin cambiar asserts, los datos de `verificacionDelInventario`, `historialDeLosPdfDelActa` y `conciliacionDePdfsDelActa` separan el documento del nombre, e `inventarioSinPedido`, que corre sobre la 0019, carga su relevamiento por SQL.

### Verificación

Con la base y el almacén reales, por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `modulos/bienes`, `apps/api`, `apps/worker` y `apps/datos-de-prueba` (117 archivos, 2143 tests). Después de traer lo nuevo de la rama de integración y de dejar en la versión 1 los eventos de reclamo se repitieron `modulos/bienes` (62, 713), `apps/datos-de-prueba` y la composición de la API y del worker. Los tests nuevos de la tabla y de la fuga se vieron fallar antes del código; los de los registros anteriores a la migración y los del dominio se escribieron después. Con el código hecho, volver a dejar en claro el responsable y el nombre de la foto hizo fallar otra vez el de la fuga.

Después de la revisión independiente se repitieron, con código de salida 0, lint, tipos, límites, trazabilidad, `modulos/bienes` completo (62 archivos, 717 tests) y `apps/worker`, `apps/api` y `apps/datos-de-prueba` (55, 1853). Los tests de las formas del documento, del nombre del archivo importado y de su columna se vieron fallar antes de la corrección.

**Revisión:** dos revisores, uno de código y uno de seguridad, en contexto limpio sobre 5bd94feb. Encontraron tres problemas de gravedad media, corregidos los tres:

- El rechazo de documentos y teléfonos en el cargo dejaba pasar «DNI N.º…», «documento…», «C.U.I.L.», pasaporte, libretas y plurales. Ahora se detectan, y la nota y `SPEC.md` dicen qué formas son.
- La importación de anexos auditaba y publicaba el nombre del archivo, y esta nota decía que no llevaba textos. El nombre va a la tabla; el texto de las filas queda en claro, declarado.
- La línea de `docs/arquitectura.md` chocaba con la de la PR #521. Se movió después de la de T1-456.

La segunda pasada, sobre c76cbf9f, no encontró nada grave. Se corrigió un rechazo de más: «documento del 10.03.2027» en el cargo daba 422, porque las letras delante del número valían para todas las palabras; ahora valen solo para el pasaporte (test visto en rojo). Queda para después que leer las identidades de un informe guarda los motivos de a uno por ocupación, con la cabeza de la auditoría tomada: es una demora, no un error.

La sesión de revisión, sobre `4ed7bb3`, encontró una de gravedad media: el nombre dejaba pasar un documento con las cifras separadas por coma, guion largo, punto medio o apóstrofo, y el cargo también. Se corrigió, con cada separador en el test, visto en rojo. Además, el mensaje del cargo aclara que el CUIT de la empresa tampoco va, y se corrigieron tres textos de esta nota y de `SPEC.md`.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** en bienes, la auditoría y los eventos ya no llevan quién relevó un bien, su estado jurídico, el texto de sus contratos, quién sacó una foto ni cómo se llama el archivo, el nombre del archivo de un anexo importado, el detalle de una ocupación, lo que dice un reclamo ni para qué se leyó la identidad de un ocupante. Esos textos van a una tabla que no se puede cambiar ni borrar, y la auditoría lleva su id. En el acta del inventario el documento del representante se carga aparte y va a esa tabla. Cambiaron asserts en nueve archivos de tests. `relevamientos.test.ts`, `ocupaciones.test.ts`, `observaciones.test.ts`, `ocupantes.test.ts`, `informesConjuntos.test.ts` y `actaDelInventario.test.ts` exigían el dato en claro en la auditoría; ahora exigen el id y el dato en la tabla. `importaciones.test.ts` exigía el nombre del archivo en el evento y ahora exige «[reservado]». `migraciones.test.ts` suma la tabla a su lista y `reclamos.test.ts` suma que el evento no lleve la descripción.
- **Por qué es sensible:** esos textos pueden nombrar a una persona (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final de la concesión, también cuando se pide sin los datos reservados. Los datos reales del inventario se cargan antes de la primera toma de posesión.
- **Qué mirar:** la exportación final pedida sin los datos reservados ya no lleva el contenido del informe conjunto ni el del inventario inicial, porque adentro tienen esos nombres; de los dos lleva cuántos bienes tienen, y del inventario también la huella. Con los reservados sale todo. ¿Alcanza así, o hace falta que el inventario salga también sin los reservados, solo sin los nombres?
- **Si está mal:** el contenido sigue guardado en la base y la exportación con los datos reservados lo lleva, así que no se pierde nada; para que salga sin los nombres hay que agregar una regla en la exportación del worker, sin tocar lo guardado. En cambio, un nombre escrito en un campo que quedó en claro (el estado físico, una observación, la descripción de un bien, la referencia de un acta o de un reclamo, el motivo de un cierre de fotos, o una fila de un anexo importado, que tiene que ser la transcripción del anexo público del PBCP) queda en la auditoría y no se puede sacar.
