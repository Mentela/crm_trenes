---
id: T1-533
titulo: Bienes: bajar el tope de tamaño no marca como distinto un PDF del acta
etapa: 1
modulo: modulos/bienes
estado: bloqueada
depende: [T1-409]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Desde [T1-409](T1-409-worker-pasa-el-tope-de-tamano-a-la-conciliacion-de-los-pdf-del-acta.md) el tope de tamaño de los PDF del acta se puede configurar. Si se baja con cargas cortadas sin conciliar, un PDF que se aceptó con el tope anterior queda `huella-distinta`, con una alerta de posible manipulación. Esa marca es final y queda en la auditoría.

## Criterio de aceptación

- La conciliación usa como tope el mayor entre el configurado y el tamaño registrado en la intención: un archivo del tamaño registrado se decide siempre por su huella.
- Un archivo más grande que los dos sigue quedando `huella-distinta`, con su alerta.
- Un test por caso: el tope se baja con una carga cortada pendiente, y el worker tiene un tope menor que la API. En los dos, el PDF legítimo no queda marcado como distinto (`buscarEnElAlmacen`, que hoy compara primero solo contra `tamanoMaximo`).
- `modulos/bienes/SPEC.md` deja de decir que `apps/worker` no pasa el tope. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; REQ-BIE-006.

## Notas

- **Sensible, prioridad media:** hoy el valor es 50 en todos lados. No es condición de la primera toma de posesión mientras quede fijo. Mientras no esté, el handoff pide no bajarlo.
- Lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Seguimiento de la revisión de la PR #544, 2026-12-28.
- **Bloqueada por un test de `apps/worker` que exige lo contrario (2026-12-28).** El código y los tests de `modulos/bienes` están completos. Falla «REQ-BIE-006: con ARCHIVOS_TAMANO_MAXIMO_MB en %i, ese es el tope con que la conciliación mira cada PDF» (`apps/worker/src/conciliarPdfsDelActa.test.ts`, de T1-409; los casos 1 y 51).
  - **Qué exige:** un PDF de un byte más que el tope, registrado con ese mismo tamaño y con su contenido intacto, queda `huella-distinta`. Es justo lo que esta tarea pide que no pase: ahora queda `huerfana`. No hay código que cumpla las dos cosas.
  - **Qué tendría que exigir:** lo mismo, con una intención registrada por un PDF más chico y en el almacén un archivo de un byte más que el tope (sembrar `excedido` con otro contenido y dejar `pasado` en su clave). Ningún assert se afloja: `huella-distinta` y la alerta con `tamanoEncontrado` quedan iguales. Un revisor lo probó en una copia: los dos casos pasan.
  - **No alcanza solo:** con esa corrección, si el worker deja de pasar el tope falla el caso de 1 MB, pero el de 51 MB sigue en verde, porque un archivo de 51 MiB y un byte también pasa los 50 MiB por omisión. Por eso la corrección va en T1-544 con otro test en el mismo commit: un archivo distinto del registrado, del tamaño exacto del tope, que se baja y deja su huella recalculada.
  - **Por qué no se cambió acá:** esta tarea tenía la indicación de no tocar `apps/worker` hasta que se integre la PR #551. Esa PR no toca este archivo. Con el test corregido y todo en verde, la tarea pasa a `hecha`.
- **Qué se hizo (2026-12-28):** `buscarEnElAlmacen` compara el tamaño del archivo con el mayor entre el tope configurado y el tamaño registrado en la intención. Es una sola condición; `decidir`, la comprobación del almacén y las fotos no cambian. Uno del tamaño registrado se baja y se decide por su SHA-256 recalculado.
- **El cierre manual de [T1-534](T1-534-bienes-prioridad-alta-cierre-manual-de-los-pdf-del-acta-perdidos-con-registro.md) queda corregido por el mismo cambio**, porque usa la misma función al pedir y al confirmar. Sin él, con el tope bajado, un PDF legítimo se cerraba como `huella-distinta`; si se bajaba entre el pedido y la confirmación, daba 409; y el anterior a la primera acta asentada, 503. Cada caso tiene su test por ruta.
- **Ese 409 queda corregido solo para el PDF legítimo.** Con uno adulterado, más grande que lo registrado, cambiar el tope entre el pedido y la confirmación todavía puede dar 409 `pdf-con-otro-hallazgo`, aunque el almacén no haya cambiado: con un tope entra y se informa su huella (`otra-huella`), y con el otro no se baja (`tamano-distinto`). No se cierra nada mal: el PDF sigue pendiente. Hay que rechazar el pedido y pedirlo de nuevo con el tope ya fijo; los dos hallazgos terminan en `huella-distinta`, con su alerta.
- **La lectura sigue teniendo límite.** Se corta al pasar el tamaño que informa el almacén o el registrado, y el primero ya no pasa del mayor de los dos topes. Además vence a los 2 minutos en la conciliación y a los 30 segundos en el cierre manual.
- **Máximo que se puede registrar en una intención:** el tope que tenía la API al recibir ese PDF, 50 MiB por omisión. Se registran los bytes recibidos, no un dato que declare quien sube, después de rechazar con 413 los que lo pasan; la base no deja cambiarlos después (`0012`). `ARCHIVOS_TAMANO_MAXIMO_MB` no tiene un máximo propio. Por alto que se ponga, el PDF viaja en base64 dentro de un texto JSON, y Node no admite textos de más de 536.870.888 caracteres: unos 384 MiB de PDF. Ese número es una cuenta, no se probó. La columna solo exige que sea mayor que cero.
- **Tests:** seis nuevos de la conciliación en `src/aplicacion/conciliacionDePdfsDelActa.test.ts` (el del worker con un tope menor corre la tarea como `crm_worker`; el sexto es el del punto siguiente) y cuatro del cierre manual en `src/http/cierreDePdf.test.ts`, por ruta y con `crm_app`. En `modulos/bienes` no cambió ningún assert existente.
- **Un test de T1-400 perdió parte de su efecto:** «un PDF de más de 50 MiB no queda huella-distinta si la tarea recibe un tope mayor» sigue pasando, pero ya no detecta que la tarea deje de pasar el tope, porque ahora vale el tamaño registrado. No se cambió. Lo cuida el sexto test, «con un tope %s que el de omisión, la tarea lee otro archivo del tamaño del tope y no baja uno de un byte más», con un tope de 1 MiB y otro de 51 MiB. Quitando el paso del tope en `src/worker.ts` fallan los dos casos, y ningún otro de los dos archivos de tests de la conciliación.
- **Rojo antes del código:** siete de los primeros nueve. Los otros dos, los del archivo más grande que los dos topes, cuidan algo que ya andaba y por eso nacieron en verde: se vieron en rojo quitando la comparación. También se probó con `>=`, solo con el registrado y con la suma de los dos: cada una hizo fallar al menos un test.
- **Qué queda para otras PR:**
  - `plan/handoff-cierre.md` todavía pide no bajar `ARCHIVOS_TAMANO_MAXIMO_MB` hasta que esté esta tarea: esa instrucción la saca otra PR de plan.
  - T1-544: el test de `apps/worker` de arriba, con el que lo acompaña. También quedan tres comentarios (`registro.ts`, `configuracionDeLosModulos.ts` y ese mismo test) que dicen que con otro tope un PDF válido queda marcado como distinto. Ya no es así.
- **Lo que ya se haya marcado `huella-distinta` por un tope bajado no se corrige:** la marca es final. Con 50 en todos lados no debería haber ninguna.
- **Verificación del primer commit, por separado y con dos procesos:** lint, tipos, límites y trazabilidad en verde. `modulos/bienes`, `apps/api` y `apps/worker` completos: 1497 de 1499 tests; los dos que fallan son los casos del test de arriba. La corrida completa con cobertura queda para el CI.
- **Verificación del segundo commit** (un test, un comentario y esta nota): lint, tipos del módulo, límites y trazabilidad en verde; los tests de conciliación, historial y cierre de los PDF, 138 de 138.
- **Revisión:** dos revisores independientes leyeron el primer commit. No encontraron ningún archivo distinto que pase por legítimo ni uno legítimo que siga marcado como distinto. Sus hallazgos, uno medio (el test de T1-400) y tres bajos (el 409, el caso de 51 MB y el comentario del plazo de lectura), quedaron corregidos o explicados acá. Falta la sesión de revisión.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** si se baja el tamaño máximo de archivo, o el worker tiene uno menor que la API, un PDF del acta que ya se había aceptado deja de quedar marcado como distinto, con una alerta de posible manipulación. Ahora se lee y se decide por su contenido, tanto en la revisión automática de cada hora como en el cierre a mano. Uno más grande que el máximo y que lo que se registró al subirlo sigue marcado, con su alerta. En `modulos/bienes` no cambió ningún test que ya existiera; falta corregir uno de `apps/worker` que exigía la marca falsa (está en la nota).
- **Por qué es sensible:** esa marca es final y queda en la auditoría, sobre el acta firmada o las comunicaciones de su huella (contrato 5.4.2). Una marca falsa acusa una manipulación que no hubo.
- **Qué mirar:** ¿está bien que un PDF aceptado con un máximo anterior siga valiendo después de bajarlo? El máximo nuevo rige solo para lo que se sube desde entonces.
- **Si está mal:** un PDF legítimo puede quedar marcado como distinto, y esa marca no vuelve atrás; el archivo no se borra. Mientras el máximo siga en 50 en la API y en el worker, nada cambia respecto de antes.
