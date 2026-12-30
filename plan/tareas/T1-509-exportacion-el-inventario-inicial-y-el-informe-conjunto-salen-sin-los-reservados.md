---
id: T1-509
titulo: Exportación: el inventario inicial y el informe conjunto salen también sin los reservados
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-499, T1-563, T1-564]
requisitos: [REQ-PLA-011, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Desde [T1-499](T1-499-bienes-prioridad-alta-la-auditoria-no-lleva-datos-de-personas-en-claro.md), la exportación completa sin los datos reservados deja afuera el contenido del inventario inicial y el de los informes conjuntos, porque adentro llevan nombres de personas. El inventario es la línea de base de la concesión (contrato 5.4.2 y 9.6.7), y quien reciba los datos al final lo necesita entero (técnico 9.2.6). **Tiene que estar antes de la primera exportación final.** No condiciona la primera toma de posesión: el contenido queda guardado y la exportación con los reservados lo lleva.

## Criterio de aceptación

- Sin los reservados, los dos contenidos salen con «[reservado]» solo en los campos que nombran personas, y todo lo demás igual. Con los reservados no cambia nada.
- El manifiesto dice qué campos se taparon.
- La huella del contenido completo sigue saliendo, y dice que es la del original, no la del texto tapado.
- El valor secreto que suma [T1-564](T1-564-bienes-prioridad-alta-la-huella-del-inventario-inicial-no-deja-probar-nombres.md) (`sal`) va en la lista de lo que se tapa: sin él, la huella no sirve para probar nombres.
- Los tests buscan cada valor reservado en todos los archivos del paquete, no solo en los dos contenidos.
- Ante un contenido con una forma que no espera, la regla devuelve «[reservado]» y no lanza: una fila rara no puede frenar la entrega completa.
- Un inventario sin `sal` sale entero como «[reservado]», igual que el contenido de su informe conjunto, y el manifiesto lo dice. No hay un mínimo de textos tapados.
- Un campo nuevo que nombre a una persona no puede salir sin que un test lo detecte.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; técnico 9.2.6; Ley 25.326, art. 4; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media:** decide qué datos de personas salen al terminar la concesión.
- Si hace falta que bienes diga qué campos nombran personas, va en sus contratos y en otra tarea.
- Decidida por la sesión de revisión en la PR #522, 2026-12-25. El límite de la huella lo sumó en la PR #523.

### Decidido por la sesión de revisión (PR #574, 2026-12-28)

- **Lo que frenaba** se resuelve en [T1-563](T1-563-base-una-columna-reservada-puede-salir-en-parte-con-una-regla-declarada.md), con la opción `reglasDeReservadas` como está propuesta abajo.
- **El límite de la huella** no se resuelve con un mínimo de textos: con los datos que salen en otras tablas se puede rearmar el contenido aunque la columna salga entera como «[reservado]». Se resuelve en [T1-564](T1-564-bienes-prioridad-alta-la-huella-del-inventario-inicial-no-deja-probar-nombres.md), y reemplaza la «Decisión propuesta» de abajo.
- **Los textos que T1-499 dejó en claro siguen en claro.** La lista blanca y el test guardián, como están propuestos.

### Qué se hizo (2026-12-30)

- **La regla**: `apps/worker/src/exportacion/contenidosDeBienes.ts`, que entra por `reglasDeReservadas` (T1-563). Es la lista blanca propuesta abajo, con el tipo de cada campo: también sale «[reservado]» un texto donde se esperaba un número, o al revés. Se siguió la tabla de abajo sin cambios, más `sal`.
- **Sin el valor al azar**: el inventario y su informe salen enteros como «[reservado]». Antes de exportar se busca, en la misma foto, qué informes tienen una huella calculada sin él.
- **Un caso que la decisión no nombraba**: una línea con un pedido viejo sin `sal`, rechazado o retirado, y un inventario nuevo que sí la lleva. La huella del pedido viejo sale en su tabla, y con ella se pueden probar los nombres. Esa línea también sale tapada entera, para no facilitarlo. Es el mismo criterio, aplicado a la otra huella pública.
- **Si quien exporta no puede leer alguna de las dos tablas**, no se sabe qué huellas hay: los contenidos que salgan van tapados enteros.
- **El manifiesto** suma `contenidosTapados`, con los campos y los ids de las filas que salieron enteras de cada columna, y una nota sobre la huella, que vale también para la de `pedidos_de_congelamiento`. Los dos, solo sin los reservados.
- **Una clave que la exportación no conoce** sale con su nombre y «[reservado]» como valor.
- **Los criterios, uno por uno**, en `contenidosDeBienes.test.ts` (16 tests). El escenario se carga por las rutas de bienes con `crm_app`, y cada valor se busca en todos los archivos del paquete, tal cual, en hexadecimal y en base64. Lo que ninguna ruta deja cargar (lo de antes de T1-564 y un contenido de otra forma) lo siembra la dueña de la base.
- **El campo nuevo**: el test compara las rutas del contenido guardado, y también las que declara la API, con dos listas escritas en el test. Un campo opcional que el escenario no cargue igual se detecta por la API. Aunque el test faltara, saldría tapado. Lo que ningún test ve es que alguien escriba un nombre en un campo que ya sale en claro.

### Tiempo y memoria, con la exportación real

El trabajo entero (leer la base, exportar, armar el tar y subirlo), con Node 24, contenidos inventados de 2,2 kB por bien y todas las migraciones. La memoria es el pico del proceso; en reposo usa unos 110 a 140 MB. La máquina estaba compartida, así que los tiempos son aproximados.

| Bienes por línea | Líneas | Cada contenido | Sin los reservados | Con los reservados |
| --- | --- | --- | --- | --- |
| 100 | 3 | 0,2 MB | 2,0 s, 194 MB | 1,4 s, 161 MB |
| 10.000 | 1 | 22 MB | 5,3 s, 614 MB | sin medir |
| 10.000 | 3 | 22 MB | 9,5 s, 1,2 GB | 11,2 s, 1,3 GB |
| 50.000 | 1 | 111 MB | 19,8 s, 1,9 GB | 20,5 s, 2,0 GB |
| 50.000 | 3 | 111 MB | 55,9 s, 3,2 GB | 44,6 s, 4,5 GB |

- **La regla no agrega memoria** frente a la exportación con los reservados, que ya leía y escribía los dos contenidos enteros. Sí la usa ahora la que va sin ellos, que antes los dejaba afuera.
- **El límite es de antes y es de `@crm/db`**: las tres líneas entran en un solo lote y su CSV se arma en un solo texto. Node no admite un texto de más de unos 512 MB, así que por encima de unos 200.000 bienes en total la exportación fallaría, con y sin los reservados. No se probó ese tamaño. El worker necesita unos 1,5 GB libres con 10.000 bienes por línea. Si se esperan más, conviene que `@crm/db` escriba fila por fila, en otra tarea.

### Lo que pidió la revisión de la PR #639 (2026-12-30)

Solo textos y dos tests; la exportación hace lo mismo.

- **Tapar entero no protege los nombres de una línea con una huella sin el valor al azar.** Se pueden seguir probando con el resto del paquete. Es anterior a esta tarea, y tapar no lo empeora. Lo que lo resuelve es el valor de T1-564, y solo en las huellas que se calculan con él. La cabecera de `contenidosDeBienes.ts`, el título y un comentario del test del inventario sin ese valor, y la nota del manifiesto daban a entender que quedaba cubierto. Los asserts de ese test no cambiaron.
- **La nota del manifiesto** dice ahora que en esas líneas reservar el contenido no alcanza. Suma el tercer motivo por el que una fila sale entera: que la exportación no pueda leer los inventarios o los pedidos. Remite a `excluidos.tablasSinPermiso`.
- **Dos tests nuevos**, con el trabajo entero y el rol de la exportación sin un permiso: sin SELECT en `inventarios_iniciales` y sin USAGE en el esquema `bienes`. En los dos la exportación termina, y el manifiesto no habla de la columna que no salió. Cada control se sacó por separado y falló su test; sin el filtro por `columnasTratadas` fallaron los dos.
- **Ningún assert existente cambió**, tampoco los que miran el texto de la nota.

### Asserts existentes que cambiaron

- `exportacionCompleta.test.ts` («el legajo de un arrollamiento…»): exigía la lista exacta de columnas tratadas de eventos, exportación y sucesos. Ahora exige la misma lista con las dos de bienes. Sigue siendo exacta.
- `textosDeSucesos.test.ts`: ningún assert cambia ni se mueve. Las funciones que exportan y buscan en el paquete pasaron a `buscarEnElPaquete.test-utils.ts`, para usar la misma búsqueda en los dos tests.

### Verificación de esta entrega

Con Node 24, la base y el almacén reales: lint, límites, trazabilidad y los tipos de `apps/worker`, sin errores; Vitest sobre `apps/worker`, 32 archivos y 505 tests en verde. Después de lo que pidió la revisión, y con desarrollo unido, se repitió todo: 32 archivos y 507 tests en verde. Ningún otro paquete importa `apps/worker`. Antes de escribir la regla fallaban 6 de los 10 tests escritos primero. Con ella hecha, siete cambios a propósito hicieron fallar cada uno algún test: `responsable` y `sal` en claro, un campo desconocido en claro, un texto de más tapado, no mirar los pedidos, no mirar los inventarios y no controlar el permiso. `pnpm verificar` entero, con cobertura, queda para el CI. **No se hizo una revisión independiente**: solo la de quien lo escribió.

### Por qué se bloqueó (2026-12-28): `@crm/db` no deja sacar una parte de una columna marcada `reservado`

No hay código en esta PR. Desde `apps/worker` no se puede cumplir el primer criterio:

- La migración 0021 de bienes marcó `informes_conjuntos.contenido` e `inventarios_iniciales.contenido` con el comentario `reservado`, así que `exportarEsquemaCompleto` las deja afuera enteras.
- La forma de sacar una parte es una regla (T1-479). Con una regla sobre cualquiera de las dos, la exportación falla. Se probó con la base migrada: «La columna con regla "inventarios_iniciales.contenido" ya está reservada: no sale ninguna parte», y lo mismo con la otra.
- Es un control a propósito, con su test (`plataforma/db/src/exportacionConReglas.test.ts`, «una columna reservada»), y no se afloja.

**No hace falta que bienes exporte nada.** La lista de campos puede vivir en `apps/worker`: un test guardián puede armar el contenido por las rutas de `@crm/bienes/http`, como ya hace `sucesosPorLaApi.test-utils.ts` con sucesos.

#### Qué hace falta, en otra tarea

**Propuesta: una opción nueva en `plataforma/db`.** En `exportarEsquemaCompleto`, `reglasDeReservadas`, con la misma forma que `reglas`:

- Vale solo para una columna que la migración marca `reservado`. Falla, antes de escribir nada, si la columna no existe, no está marcada, es una credencial, es parte de la clave primaria o es de una tabla reservada entera, o si está también en `reglas`.
- Sin `incluirReservados`, la columna sale con lo que devuelve la regla, está en `columnasTratadas` y no en `excluidos.columnas`. La regla recibe esa columna además de las que hoy recibe, y ninguna otra reservada. Si lanza o no devuelve un texto o `null`, la exportación falla sin citar el valor, como hoy.
- Con `incluirReservados`, la regla no se aplica y el archivo es el de hoy.
- `reglas` no cambia: sobre una columna reservada sigue fallando, y ningún assert existente cambia. Una columna marcada sin regla propia sigue afuera.

Cuando esté, esta tarea pasa a `lista` y depende de esa.

Se descartaron dos caminos:

- **Quitar la marca `reservado` en una migración de bienes.** Alcanza para que `reglas` funcione, pero la protección pasa a depender solo del worker: si falta la regla, o la migración llega antes que ella, los nombres salen en claro.
- **Que el worker lea la columna por su cuenta y agregue otro archivo al paquete.** Se puede escribir hoy, pero esquiva el control de `@crm/db`, y el manifiesto del esquema diría que la columna quedó afuera mientras su contenido sale en otro archivo.

#### Campos de los dos contenidos

Se siguieron los tipos y lo que los arma: `armarContenido` (`informesConjuntos.ts`) y `contenidoDelInventario` (`inventarioInicial.ts`). El inventario es una copia de los bienes del informe, con `version`, `km` y `estado` de cada uno, más `empresaId`, `linea`, `informeConjuntoId`, `fechaDelActa` y `referenciaDelActa`. Las rutas son desde `bienes[]`.

| Campo | Qué se propone |
| --- | --- |
| `relevamiento.responsable` | Tapar: nombre de quien relevó |
| `relevamiento.estadoJuridico` | Tapar: puede nombrar a las partes de un litigio |
| `relevamiento.contratosYGravamenes[].descripcion` y `.referencia` | Tapar: pueden nombrar a la otra parte |
| `observaciones[].fotos[].autor` | Tapar: nombre de quien sacó la foto |
| `observaciones[].fotos[].nombre` | Tapar: nombre del archivo, puede nombrar a alguien |
| `ocupaciones[].detalle` | Tapar: puede nombrar a quien ocupa |
| `ocupaciones[].identidad` | Tapar: hoy no se guarda (solo está en el documento para el Concedente), pero el tipo la admite |
| `descripcion`, `relevamiento.estadoFisico`, `observaciones[].texto`, `observaciones[].datoDelAnexo.campo` y `.valor`; `referenciaDelActa` del inventario | En claro, **a confirmar en la revisión**: son textos libres donde alguien pudo escribir un nombre. Pero T1-499 los dejó en claro con su ayuda, y hoy salen en claro, sin los reservados, en sus propias tablas (`versiones_bien`, `relevamientos`, `observaciones`, `inventarios_iniciales`) y en la auditoría. Taparlos solo acá no protege nada; si se tapan, tiene que ser también allá, en una tarea de bienes |
| `registradoPor`, `actualizadoPor`, `registradaPor`, `actualizadaPor` (relevamiento, observación, foto y ocupación) | En claro: id de usuario, que ya sale en cada tabla |
| Ids, `empresaId`, `linea`, `ramal`, `tipo`, `existencia`, `enDiscrepancia`, versiones, `km`, `estado`, fechas y horas, `contratosYGravamenes[].tipo`, `pideDesafectacion`, `fotos[].huella`, `caracter`, `zona` (polígono y tramo), `informeConjuntoId` | En claro: códigos, números, fechas y ubicaciones |

La regla va por lista blanca: sale en claro solo la ruta que está en la lista. Una clave que no está sale «[reservado]» con todo lo que tenga adentro, y lo mismo un objeto o una lista donde se esperaba un valor simple. Un nulo sigue nulo. El test guardián arma un contenido con todos los campos y falla si aparece una ruta que no está en ninguna de las dos listas. T1-536 no cambia estos tipos: marca otros motivos, que quedan afuera como columnas enteras.

En el manifiesto del paquete, solo sin los reservados, un campo nuevo dice por columna qué rutas se taparon y que `inventarios_iniciales.huella` es la del contenido original, no la del que sale. El informe conjunto no tiene huella.

#### El límite de la huella

- **No alcanza con no publicar la huella del inventario.** Sale también en `pedidos_de_congelamiento.huella`, en el evento del congelamiento y en la auditoría, que no se puede cambiar, y se imprime en el acta. El criterio, además, pide que siga saliendo.
- **El informe conjunto tapado permite la misma prueba:** con sus bienes, y con la versión, el km y el estado de cada uno, que salen en otras tablas, se rearma el contenido del inventario. La decisión tiene que valer para los dos a la vez.
- **Lo que cuenta son los textos distintos, no los lugares.** Si una misma persona relevó mil bienes, se prueba un solo nombre.
- **El margen es chico.** Una huella de un inventario de un bien (2 kB) se calcula en 0,0026 ms en esta máquina. Con una lista de mil nombres, un solo texto distinto se prueba en milisegundos; dos, en unos 3 segundos; tres, en unos 45 minutos. Un inventario grande lo encarece, pero no lo impide. Lo que protege es que haya textos libres difíciles de adivinar, como `estadoJuridico` o un detalle.

**Decisión propuesta para la revisión:** si un contenido tiene un solo texto tapado distinto, sale entero como «[reservado]», que es lo que pasa hoy, y el manifiesto lo dice. Vale igual para el inventario y para su informe, porque los dos tienen los mismos textos. Se pierde el detalle de ese caso, que con datos reales es raro: cada bien relevado lleva responsable, y cada verificado, además, su estado jurídico. La exportación con los reservados lo lleva. Es una excepción al primer criterio, así que hay que aceptarla. La otra salida es no hacer excepción y declarar el límite. La revisión puede además subir el mínimo de uno a tres.

#### Memoria

Medido con Node 24 y contenidos inventados de 1,8 kB por bien, solo leer, tapar y volver a escribir el JSON:

| Bienes | Tamaño | Tiempo | Memoria de más |
| --- | --- | --- | --- |
| 10.000 | 18 MB | 0,2 s | 114 MB |
| 50.000 | 88 MB | 0,9 s | 374 MB |
| 100.000 | 176 MB | 1,7 s | 600 MB |

La regla trata una fila por vez, pero `@crm/db` lee hasta 1000 filas por lote, y todos los inventarios (uno por empresa y línea) entran en uno. Con los tamaños esperables alcanza. La tarea que siga tiene que repetir la medida con la exportación real, porque acá no se midió la lectura de la base.

#### Verificación

Se corrió la prueba de las dos reglas y se leyó el manifiesto real del esquema `bienes` con un test temporal, que no queda en la PR. No hay código que probar: los tests guardianes de credenciales y reservados no se tocaron.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** la exportación completa sin los datos reservados ahora lleva el inventario inicial y el informe conjunto de cada línea. Antes los dejaba afuera enteros. Salen con «[reservado]» en lo que nombra a una persona (quién relevó, quién sacó cada foto y el nombre del archivo, el estado jurídico, los contratos y gravámenes, y el detalle de cada ocupación) y en el número al azar que protege la huella. Lo demás sale igual. Si alguna huella de la línea se calculó antes de que existiera ese número, los dos contenidos de esa línea salen tapados enteros. Eso no alcanza para proteger los nombres de esas líneas: se pueden seguir probando con el resto del paquete, como ya pasaba antes de este cambio. Hoy no hay datos reales así. El manifiesto dice qué se tapó, que en esas líneas no alcanza y que la huella es la del contenido original. Con los datos reservados no cambia nada. Cambió una comprobación de un test que ya existía: `exportacionCompleta.test.ts` exigía la lista exacta de columnas que salen con una parte tapada, y ahora esa lista suma estas dos y sigue siendo exacta.
- **Por qué es sensible:** decide qué datos de personas salen al terminar la concesión (Ley 25.326, art. 4). Lo que sale en un paquete entregado no se puede recuperar.
- **Qué mirar:** ¿está bien que la descripción del bien, su estado físico, el texto de cada observación, el dato del anexo y la referencia del acta salgan en claro? Son textos escritos a mano donde alguien pudo poner un nombre. Ya salían en claro en sus propias tablas, y la pantalla pide no escribir nombres ahí. Taparlos solo acá no protegería nada.
- **Si está mal:** antes de entregar un paquete se corrige `apps/worker/src/exportacion/contenidosDeBienes.ts` y se exporta de nuevo, sin migración. Si se saca esa regla, los dos contenidos vuelven a quedar afuera enteros. Un paquete ya entregado con un nombre de más no se puede corregir.
