---
id: T1-565
titulo: Bienes: el cierre manual guarda siempre la huella del archivo encontrado
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-557]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Seguimientos de [T1-536](T1-536-bienes-salida-para-una-foto-que-esta-en-el-almacen-y-no-se-puede-asentar.md). Si el archivo que está en el almacén no tiene metadato y es más largo que el registrado, el cierre manual no calcula su huella y la auditoría no dice qué archivo se encontró. Además hay textos inexactos y cinco controles que se pueden quitar sin que falle un test.

## Criterio de aceptación

- **La huella no falta.** En la rama `sin-huella`, `buscarEnElAlmacen` (`conciliacionDePdfsDelActa.ts`) lee con el tope de `intencion.tamano`: que lea hasta el máximo, como la otra rama, también para los PDF. La auditoría lleva la huella y el tamaño. No cambia qué se cierra.
- **Textos** de `SPEC.md`, OpenAPI y la nota de T1-536: las causas de una huella en `null`; que con más de 100 versiones da siempre 503; que con otro contenido y metadato no se mira el historial y se cierra bien.
- **Un test que falle si se quita cada uno de estos controles:** la huella recalculada, y no el metadato, en `porQueNoSeAsienta`; `metadato !== foto.huella`; que la versión leída sea la que se miró; `esTextoGuardable` en el motivo; el plazo de 30 segundos por pedido y no por foto.
- «Qué queda sin cubrir» dice que siguen trabadas la foto que tiene otro contenido con una sola guardada sana al lado, y todas mientras la perdida sea la más reciente. Esto último se destraba al guardar una foto en cualquier línea con el informe abierto.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.1.5 y 6.3.5; REQ-BIE-005.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Decidida por la sesión de revisión en la PR #570, 2026-12-28, por delegación. Sin condición de fecha.

### Qué se hizo

- **Un archivo sin metadato se lee hasta el máximo**, el mayor entre el configurado y el tamaño registrado, como en la otra rama. Vale para las fotos y los PDF, y para la conciliación de los PDF, que usa la misma función. El pedido lleva su huella; la auditoría, su huella y su `tamano`.
- **Nunca la huella de un pedazo.** Si el archivo supera el máximo no se baja: la huella va en `null` y la auditoría dice su tamaño y el `topeDeLectura`.
- **Uno más largo que el registrado que no se termina de bajar se cierra igual** (pedido de la revisión de la PR #589). La primera versión de esta PR lo dejaba en 503, y en la conciliación de los PDF, pendiente y sin alerta hasta la tercera corrida; antes, si pasaba el tamaño registrado antes de cortarse, se cerraba. El largo que declara ya prueba que es otro: si vence el plazo o se corta la conexión se cierra (`tamano-distinto` en un PDF, `archivo-sin-huella` en una foto), con la huella en `null` y, en la auditoría, su `tamano` y `lecturaIncompleta` (`plazo-vencido` o `cortada`). Sin esa prueba sigue siendo un error. Tampoco prueba nada el largo de uno que `fetch` descomprime (`Content-Encoding` con solo `gzip`, `x-gzip`, `deflate`, `br` o `zstd`), que es el de lo que viaja: cuenta como si no lo dijera, tampoco para no bajarlo. La relectura encontró que uno sano, comprimido y apenas más largo que el tope se daba por otro sin leerlo. Con otro valor (`identity`, `aws-chunked`, vacío) `fetch` entrega lo que viaja y el largo vale.
- **Con metadato, lo que se lee tiene que ser del tamaño que dijo el almacén al consultarlo** (segunda revisión de la PR #589). Si el largo que declara la lectura o los bytes leídos son otros, alguna de las dos respuestas está mal: es un error (`TamanoInconsistente`), queda pendiente y no se cierra. Antes de esta PR un cuerpo de otro tamaño se cerraba como `otra-huella`. No se compara si viene comprimido ni si el almacén no dijo el tamaño. Uno que no declara su largo y pasa el esperado se sigue cortando ahí y se cierra como `tamano-distinto`: lo exige un test de T1-533, que no cambia. S3 y MinIO declaran siempre el largo.
- **Solo vale una respuesta 200,** con o sin metadato. Un 206 es un pedazo: antes se cerraba como otro archivo.
- **Una cancelación no cierra nada.** Si el worker se apaga en medio de la lectura, la intención queda como estaba y no suma una lectura vencida, aunque el largo ya sea otro.
- **Pedir y confirmar:** una de las dos lecturas puede quedar sin huella. Se confirma si son la misma versión y el mismo tamaño, sabido en las dos. Dos huellas presentes tienen que ser iguales, y el tamaño, si se sabe en las dos, también: antes no se comparaba. Para eso el pedido guarda `tamano_encontrado` (`0026-tamano-del-archivo-encontrado.sql`: dos columnas nulas y el trigger que no deja cambiar lo pedido; no toca ninguna fila). Las rutas no lo muestran.
- **Varias fotos en un pedido:** el plazo sigue siendo uno solo. Si una lenta lo gasta, las siguientes se intentan leer con 1 ms y el pedido da 503.
- **Si el almacén no dice el largo** (no se sabe si termina), se corta al pasar el tamaño registrado, igual que antes. La huella y el tamaño quedan en `null`, con el tope. S3 y MinIO lo dicen siempre al leer un archivo.
- **Memoria y conexiones:** se sigue leyendo en trozos, sin guardar el archivo. Cuando no se lee hasta el final, la descarga se corta.
- **Cambia qué se cierra, en tres casos.** No cambian los estados ni quién puede cerrar.
  - Sin metadato, uno que declara más que el registrado y se corta, o vence, antes de pasar ese tamaño: quedaba pendiente y ahora se cierra. Vale también para la conciliación automática de los PDF, sin que lo pida una persona. La revisión lo aceptó.
  - Con metadato, uno que se lee con otro tamaño que el que dijo el almacén: se cerraba y ahora queda pendiente.
  - Una respuesta que no es 200: se cerraba y ahora queda pendiente.
- Un PDF sin metadato y más largo que el registrado sigue siendo `tamano-distinto` y no pasa a `otra-huella`.
- El plazo sigue siendo de 30 s por pedido, y los errores del almacén salen por el mismo filtro de T1-557.
- **Textos** corregidos en `SPEC.md` y en el OpenAPI de los dos cierres. El cambio en la nota de T1-536 se sacó de esta PR, porque una tarea no toca otra: ese texto, con lo que el criterio pide para «Qué queda sin cubrir», va en la próxima PR de plan. Lo de las 100 versiones y las causas de la huella en `null` también estaba mal en lo de los PDF.

### Qué queda sin cubrir

- **Un pedido abierto antes de esta versión** por un archivo así tiene la huella en `null` y no dice el tamaño: al confirmarlo da 409 (`foto-con-otro-hallazgo` o `pdf-con-otro-hallazgo`); hay que rechazarlo y pedirlo de nuevo.
- Antes la lectura se cortaba enseguida y ahora baja el archivo: con varias fotos grandes en un pedido y un almacén lento, la primera puede gastar los 30 s y las demás dar 503 donde antes no. Hay que pedirlas de a una: sola, la que es más larga que la registrada se cierra.
- Un PDF tapado por una marca de borrado y más largo que el registrado sigue sin huella: es otra rama. La auditoría dice la versión.
- **Un archivo guardado comprimido** (con `Content-Encoding: gzip`, escrito directo en el almacén): `fetch` lo descomprime, así que la huella y el tamaño son los del contenido descomprimido, no los de lo guardado. Ya pasaba en todas las lecturas de esta función; la API nunca sube así. Pide otra tarea.
- **Una respuesta sin largo que se corta sin error.** Si algo entre el almacén y el sistema saca el largo y cierra la conexión antes de tiempo, la lectura parece completa y quedan la huella y el tamaño de un pedazo. Ya pasaba con la huella. S3 y MinIO dicen siempre el largo. Lo encontró la relectura. Con metadato ya no pasa.
- **Una página de error con estado 200, sin metadato:** no hay con qué compararla y se cierra como otro archivo. Con metadato, uno comprimido que pasa el máximo y uno más largo que el registrado que nunca se termina de bajar quedan como estaban: el segundo, siempre pendiente. La revisión los deja para otra tarea.

### Tests

| Control que se quita | Test que falla |
| --- | --- |
| La huella recalculada en `porQueNoSeAsienta` (sacarla, o comparar el metadato en su lugar) | «es otra huella si no coincide el contenido…» |
| `metadato !== foto.huella` | El mismo |
| Que la versión leída sea la que se miró | «si el archivo cambia entre que se mira su retención y se lee…» |
| `esTextoGuardable` en el motivo | «un motivo que la base no puede guardar da 422…» |
| El plazo por pedido (30 s para cada foto) | «el plazo de 30 segundos es del pedido y no de cada foto…» |
| Leer hasta el máximo (como estaba) | «sin metadato y más larga que la registrada…», el de los PDF y tres de la lectura |
| No bajar uno que declara más que el máximo | Los mismos dos, y el de la lectura |
| Cortar la descarga | «uno que declara más que el máximo no se baja, y la descarga no queda abierta» |
| No dar la huella de un pedazo | «si no se sabe el largo…» |
| Cortar en el registrado si no se sabe el largo | El mismo |
| Cerrar por el tamaño uno que no se termina de leer | «uno más largo que el registrado que se corta…», «…no se termina de bajar en el plazo…», los dos de los cierres por ruta y el de la conciliación |
| Que una cancelación no cierre | «si la corrida se cancela…» y el de la conciliación |
| No usar el largo de uno comprimido | «si el largo no pasa el registrado…», «se lee y se reconoce…» y «también debajo de una marca de borrado» |
| Que valga el largo de lo que `fetch` no descomprime | «el largo de uno con un Content-Encoding que no se descomprime…» |
| Comparar con lo que dijo el almacén al consultarlo, lo declarado y lo leído | «uno que declara más o menos, o que resulta más corto sin declararlo…» |
| Aceptar solo un 200 | «solo vale una respuesta 200…» |
| Comparar el tamaño, y pedirlo en las dos si falta una huella | «si en una de las dos lecturas no se llegó a la huella…» y los dos de los cierres |
| `tamano_encontrado >= 0`, en las dos tablas | El de la 0024 y «la base también impide…» |
| `tamano_de_lo_encontrado`, en el pedido de un PDF | «la base también impide…» |
| Que un PDF más largo siga siendo `tamano-distinto` | El de los PDF |

- Se quitaron de a uno y cada uno hizo fallar solo lo que dice la tabla. Los cinco primeros son los que nombra el criterio; sus tests están en `cierreDeFotosEncontradas.test.ts`, por ruta, con `crm_app`, PostgreSQL y MinIO reales. El del plazo no espera: adelanta el reloj.
- La lectura se prueba en `src/aplicacion/lecturaDelArchivoEncontrado.test.ts` con el `fetch` real contra un servidor HTTP local: MinIO no deja ver si la conexión se cerró ni contestar sin el largo.
- **En rojo antes:** con el código anterior fallaron los 6 del cambio de conducta: fotos, PDF y los cuatro de la lectura. Los de los cinco controles pasaban: los controles ya estaban, y su prueba es quitarlos.
- **En rojo antes del pedido de la revisión:** 7 tests de esa conducta: tres de la lectura y del dominio, los tres de los cierres y el de la conciliación. Usan un servidor local lento y plazos de 200 y 500 ms, y suman unos 7 s.
- **Se sacó código que no se usaba:** el tamaño de una foto sin la retención exigida. Solo se lee si hizo falta su contenido para comprobar el almacén, y entonces es el registrado: el tamaño quedaba siempre en `null`.
- **Los cortes de la lectura no dependen de un tiempo fijo:** se aborta cuando llegan las cabeceras, con la lectura empezada. Cambió también en el de las lecturas vencidas de T1-354, sin tocar lo que exige.
- **En rojo antes de la relectura:** los dos del archivo sano guardado comprimido. **De la segunda revisión:** los tres de la tabla.
- **Asserts que cambiaron, sin aflojarse:** en `lecturaDelArchivoEncontrado.test.ts`, el de la lectura cortada, que era de esta misma PR, esperaba un error con un archivo que declaraba más que el registrado: ahora espera el resultado entero, y el error se prueba con uno que no lo pasa. En `cierreDeFotosSinAsentar.test.ts`, la comparación exacta de las filas suma la columna nueva en `null`. Ninguno más.
- **Verificación (Node 24, 2 procesos, base y MinIO locales):** `modulos/bienes`, `apps/api` y `apps/worker`, 129 archivos y 1831 tests en verde; lint, tipos de `bienes`, límites y trazabilidad en verde. `pnpm verificar` completo queda para el CI. Después de la segunda revisión se repitieron `modulos/bienes` y `apps/worker`: 101 archivos y 1485 tests en verde.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** cuando en el lugar de una foto o de un PDF pendiente hay un archivo que el sistema no subió y es más largo que el que se registró, el cierre a mano quedaba sin decir cuál era. Ahora se lee entero, hasta el tamaño máximo, y el pedido y la auditoría guardan su huella; la auditoría, además, su tamaño. Si supera el máximo no se lee, y la auditoría dice que por eso no hay huella. Si no se termina de bajar a tiempo, se cierra igual, porque el tamaño que declara ya prueba que es otro: la auditoría dice el tamaño y que no se terminó de leer. Antes, si se cortaba muy pronto, quedaba pendiente; ahora se cierra, también cuando lo revisa el sistema solo, sin que lo pida una persona. En cambio, ya no se cierra lo que el almacén contesta mal: si el archivo se lee con otro tamaño que el que el almacén dijo, o la respuesta es solo un pedazo, queda pendiente. El pedido guarda ese tamaño (dos columnas nuevas en la base y el control que impide cambiar lo pedido), y al confirmar se compara. También se corrigieron explicaciones que no eran exactas y se agregaron pruebas para cinco controles que ya existían. De las pruebas anteriores cambió una comprobación, que suma la columna nueva.
- **Por qué es sensible:** cerrar una foto o un PDF a mano no vuelve atrás, y la huella es lo que permite probar después qué archivo se encontró (contrato 5.4.2, 6.1.5 y 6.3.5).
- **Qué mirar:** ¿se acepta cerrar uno más largo que el registrado que no se terminó de bajar, también cuando lo hace el sistema solo, y confirmarlo aunque una de las dos lecturas no tenga la huella, si la versión y el tamaño son los mismos? ¿Alcanza con guardar el tamaño, sin la huella, cuando el archivo supera el máximo? ¿Se acepta que un pedido abierto antes de este cambio, por un archivo así, se tenga que rechazar y pedir de nuevo?
- **Si está mal:** la auditoría podría decir la huella de otro archivo, o el cierre tardar de más y no terminar. Ningún archivo se borra: sigue en el almacén, con su versión anotada, y su huella se puede volver a calcular.
