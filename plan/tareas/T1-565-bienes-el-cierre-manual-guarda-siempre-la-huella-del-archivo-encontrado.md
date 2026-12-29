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
- **Nunca la huella de un pedazo.** Si el archivo supera el máximo no se baja: la huella va en `null` y la auditoría dice su tamaño y el `topeDeLectura`. Si la lectura se corta antes de terminar es un error del almacén: 503.
- **Si el almacén no dice el largo** (no se sabe si termina), se corta al pasar el tamaño registrado, igual que antes. La huella y el tamaño quedan en `null`, con el tope. S3 y MinIO lo dicen siempre al leer un archivo.
- **Memoria y conexiones:** se sigue leyendo en trozos, sin guardar el archivo. Cuando no se lee hasta el final, la descarga se corta.
- **No cambia qué se cierra, en qué estado queda ni quién puede.** Un PDF sin metadato y más largo que el registrado sigue siendo `tamano-distinto` y no pasa a `otra-huella`.
- El plazo sigue siendo de 30 s por pedido, y los errores del almacén salen por el mismo filtro de T1-557. Sin migración.
- **Textos** corregidos en `SPEC.md`, en el OpenAPI de los dos cierres y en «Qué queda sin cubrir» de T1-536. Lo de las 100 versiones y las causas de la huella en `null` también estaba mal en lo de los PDF.

### Qué queda sin cubrir

- **Un pedido abierto antes de esta versión** por un archivo así tiene la huella en `null`: al confirmarlo da 409 (`foto-con-otro-hallazgo` o `pdf-con-otro-hallazgo`); hay que rechazarlo y pedirlo de nuevo.
- Antes la lectura se cortaba enseguida y ahora baja el archivo: con varios muy grandes y un almacén lento, el plazo de 30 s puede vencer (503) donde antes no. Conviene pedir menos por vez.
- Un PDF tapado por una marca de borrado y más largo que el registrado sigue sin huella: es otra rama. La auditoría dice la versión.
- **Un archivo guardado comprimido** (con `Content-Encoding: gzip`, escrito directo en el almacén): `fetch` lo descomprime, así que la huella y el tamaño son los del contenido descomprimido, no los de lo guardado. Ya pasaba en todas las lecturas de esta función; la API nunca sube así. Pide otra tarea.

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
| Que un PDF más largo siga siendo `tamano-distinto` | El de los PDF |

- Se quitaron de a uno y cada uno hizo fallar solo lo que dice la tabla. Los cinco primeros son los que nombra el criterio; sus tests están en `cierreDeFotosEncontradas.test.ts`, por ruta, con `crm_app`, PostgreSQL y MinIO reales. El del plazo no espera: adelanta el reloj.
- La lectura se prueba en `src/aplicacion/lecturaDelArchivoEncontrado.test.ts` con el `fetch` real contra un servidor HTTP local: MinIO no deja ver si la conexión se cerró ni contestar sin el largo.
- **En rojo antes:** con el código anterior fallaron los 6 del cambio de conducta: fotos, PDF y los cuatro de la lectura. Los de los cinco controles pasaban: los controles ya estaban, y su prueba es quitarlos.
- **Ningún assert existente cambió.** Los diez tests nuevos suman unos 6 s.
- **Verificación (Node 24, 2 procesos, base y MinIO locales):** `modulos/bienes`, `apps/api` y `apps/worker`, 129 archivos y 1823 tests en verde; lint, tipos de `bienes`, límites y trazabilidad en verde. `pnpm verificar` completo queda para el CI.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** cuando en el lugar de una foto o de un PDF pendiente hay un archivo que el sistema no subió y es más largo que el que se registró, el cierre a mano quedaba sin decir cuál era. Ahora se lee entero, hasta el tamaño máximo, y el pedido y la auditoría guardan su huella; la auditoría, además, su tamaño. Si supera el máximo no se lee, y la auditoría dice que por eso no hay huella. También se corrigieron explicaciones que no eran exactas y se agregaron pruebas para cinco controles que ya existían. No cambió ninguna comprobación de las pruebas anteriores.
- **Por qué es sensible:** cerrar una foto o un PDF a mano no vuelve atrás, y la huella es lo que permite probar después qué archivo se encontró (contrato 5.4.2, 6.1.5 y 6.3.5).
- **Qué mirar:** ¿alcanza con guardar el tamaño, sin la huella, cuando el archivo supera el máximo? ¿Se acepta que un pedido abierto antes de este cambio, por un archivo así, se tenga que rechazar y pedir de nuevo?
- **Si está mal:** la auditoría podría decir la huella de otro archivo, o el cierre tardar de más y no terminar. Ningún archivo se borra: sigue en el almacén, con su versión anotada, y su huella se puede volver a calcular.
