---
id: T1-536
titulo: Bienes: salida para una foto que está en el almacén y no se puede asentar
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-423, T1-534]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Una foto que sigue `pendiente`, está en el almacén y no se puede asentar (tiene otro contenido, o le falta la huella) no tiene salida si además se perdió la guardada que sirve de control. [T1-423](T1-423-bienes-prioridad-alta-salida-para-un-archivo-pendiente-cuyo-control-tambien-se-perdio.md) resolvió las que faltan; esta es la otra parte. **Tiene que estar antes de cerrar el primer informe inicial** (contrato 6.3.5). No es condición de la toma de posesión.

## Criterio de aceptación

- Esa foto sale de `pendiente` a mano: la pide una persona, con motivo, y la confirma otra. Quien pidió recibe 403, y también lo impide la base. Nunca es automático.
- El almacén se comprueba con el criterio de [T1-534](T1-534-bienes-prioridad-alta-cierre-manual-de-los-pdf-del-acta-perdidos-con-registro.md) para el PDF huérfano: si en su clave está el contenido registrado, con el SHA-256 recalculado, alcanza con que esté bien la guardada más reciente. Si hay otra cosa, hace falta una sana de cada lado. Con el almacén equivocado no se cierra nada, con test contra dos buckets.
- La nota decide, con su fundamento, en qué estado queda: las fotos no tienen `huerfana`. No puede quedar `guardada` si no lo está. Ningún archivo se borra.
- **Orden al anotar las guardadas que faltan:** un test hace dos pedidos a la vez que saltean las mismas en orden inverso y exige 201 y 201, sin bloqueo entre ellos. Hoy, sacar el orden por id de `registrarLosPerdidos` (T1-534) no hace fallar ningún test.
- Al confirmar se exige que el hallazgo, la versión y la huella sean los del pedido; si no, 409.
- Los textos que puedan nombrar a una persona van a la tabla reservada, no a la auditoría ni a los eventos (T1-499).
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. Ningún assert existente se afloja. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 6.3.5; REQ-BIE-005.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- `comprobarParaElCierre` ya recibe qué archivos se encontraron con su contenido (`encontradas`, T1-534); para las fotos hoy va vacío.
- Pedida por la sesión de revisión en la PR #546, 2026-12-28.
- **Hecho (2026-12-28):** es el mismo pedido y las mismas rutas de T1-398 y T1-423 (`/bienes/cierres-de-fotos`), que ahora aceptan también esta foto. No hay rutas ni eventos nuevos. Caso de uso en `aplicacion/cierreDeFotos.ts`; migración `0024`, que vale con pedidos ya cargados.

### Decisión: en qué estado queda la foto

**`fallida`. No hace falta un estado nuevo.** Interpretación: validar con el asesor.

- Es el que ya le pone la conciliación a esa misma foto, por esos mismos motivos, cuando su control está sano. Que se cierre a mano no cambia qué es: una foto que no se asentó y no se va a asentar (contrato 6.1.5 y 6.3.5).
- Una foto no tiene acta ni documento que la nombre, así que «huérfana» no diría nada distinto. Lo que hay que saber, que en el almacén hay un archivo y cuál es, lo dice el pedido (`fotos[].encontrado`: versión y SHA-256) y la auditoría.
- **No cambia lo que se muestra:** las observaciones, el informe inicial y el inventario ya muestran solo fotos `guardada`; la exportación saca la fila con su estado, que es uno de los que ya había; y ninguna pantalla ni otro módulo lee el estado de una foto (buscado en `modulos/` y `apps/`).
- **Nunca `guardada`:** la base no confirma un pedido si alguna de sus fotos no quedó `fallida` (0017), y una `fallida` no vuelve atrás. Ningún archivo se borra ni se toca.

### Qué se puede cerrar

- La que está en el almacén y no se puede asentar, **solo si se perdió su control más cercano**: tiene otro contenido u otro metadato (`otra-huella`), no tiene huella (`archivo-sin-huella`), es de otro tipo (`otro-tipo`), el informe inicial de su línea ya se cerró (`informe-inicial-cerrado`) o su bien ya no es transferido (`bien-no-transferido`). Los dos últimos no estaban en el objetivo, pero quedaban trabados igual: el archivo está bien y no se puede asentar.
- Con el control sano sigue el 422 `foto-en-el-almacen`: la conciliación la marca sola. La que está bien tampoco se cierra: la asienta la conciliación, aunque su control se haya perdido.
- **Con qué se comprueba el almacén:** el criterio de T1-534. Con el contenido registrado en su clave (SHA-256 recalculado, no el del metadato) alcanza con la guardada más reciente; si hay otra cosa, o nada, hace falta una sana de cada lado. Vale también para la que no cumple la retención.
- **Al confirmar** se vuelve a mirar todo: con otro hallazgo, otra versión u otra huella, 409 `foto-con-otro-hallazgo`. Los mismos bytes en otra versión también dan 409. Si el bien o el informe cambian mientras se confirma, lo ve la transacción que cierra.

### Los motivos van a la tabla reservada

El criterio pide que los textos que puedan nombrar a una persona no vayan a la auditoría. **T1-499 había decidido dejar en claro los motivos de este cierre, con una ayuda.** Esta tarea lo cambia y los iguala a los del cierre de un PDF (T1-534): la auditoría lleva «[reservado]» y el id de la fila. Las tres columnas pasan a ser `reservado`, así que **dejan de salir en una exportación sin los datos reservados**; en la completa siguen. Los registros de auditoría anteriores quedan como estaban, porque la auditoría no se corrige.

### El orden al anotar las guardadas que faltan

- Un test para los PDF (`cierreDePdf.test.ts`) y otro para las fotos (`cierreDeFotosEncontradas.test.ts`): dos pedidos a la vez que saltean las mismas tres en orden inverso. El cruce lo fuerza un trigger del test: cada uno espera, antes de insertar la segunda, a que el otro llegue a la suya o esté esperando una fila.
- **Sin el orden falla:** con `salteados.toSorted(…)` cambiado por `salteados` en `registrarLosPerdidos`, el test nuevo dio 500 en todas las corridas en que se probó, con `40P01 deadlock detected`, y ningún otro test del archivo falló. En las fotos, lo mismo. Con el orden, 201 y 201.
- En las fotos el orden estaba en la consulta (`order by`); ahora se ordena en el código, como en los PDF, para que sacarlo se note.

### Qué queda sin cubrir

- Un pedido abierto antes de esta versión por una foto sin la retención no dice qué versión se vio: al confirmarlo da 409, hay que rechazarlo y pedirlo de nuevo.
- Si los archivos de un pedido no se leen en 30 s en total, 503 y no se cierra. Con fotos muy grandes conviene pedir menos por vez.
- Con más de 100 versiones en la clave, 503 solo si hay que mirar su historial: el archivo no tiene metadato, o tiene el contenido registrado y hay que leerlo. Con otro contenido y su metadato no se mira, y se cierra bien.
- La huella encontrada queda en `null` si el archivo no se leyó entero: supera el máximo; no cumple la retención y no hizo falta leerlo; o el almacén no dijo su largo y es más largo que el esperado. Hasta [T1-565](T1-565-bienes-el-cierre-manual-guarda-siempre-la-huella-del-archivo-encontrado.md), también si no tenía metadato y era más largo que el registrado. El pedido dice siempre la versión.
- Sigue trabada la foto que tiene otro contenido con una sola guardada sana al lado: hace falta una antes y otra después. Si la que falta es la de antes, guardar otra foto no la destraba.
- Siguen trabadas todas mientras la guardada perdida sea la más reciente. Se destraba al guardar una foto en cualquier línea con el informe abierto: esa pasa a ser la más reciente.
- Siguen los límites de T1-423: si el sistema usó otro almacén durante un tiempo, dos personas pueden cerrar una foto que está en ese otro.
- Probado contra MinIO, no contra AWS S3. No hay pantalla.

### Tests

- **Asserts que cambian en tests existentes**, ninguno más débil:
  - `src/http/cierreDeFotos.test.ts`, auditoría del pedido, la confirmación, el cierre de cada observación, el rechazo y el retiro: exigía los motivos en claro; exige «[reservado]» y, además, que el id lleve al texto exacto en la tabla reservada. En el pedido y la confirmación exige también que el texto no esté en ningún registro.
  - `src/http/cierreDeFotos.test.ts`, el pedido leído completo: exigía la lista exacta de datos; exige la misma más `encontrado: null`.
  - `src/http/auditoriaSinTextos.test.ts`, los campos guardados aparte: exigía la lista exacta; exige la misma más `motivoDelRechazo` y `motivoDelRetiro`. Los tres motivos de ejemplo ahora nombran a una persona y se exige que no queden en la auditoría ni en los eventos.
  - `src/http/auditoriaSinTextos.test.ts`, la ayuda de los tres motivos: exigía que pidiera no escribir nombres, porque quedaban en claro; exige que diga que se guarda reservado.
  - `src/db/textosDeLaAuditoria.test.ts`, columnas reservadas: exigía la lista exacta; exige la misma más las tres.
- **En rojo antes:** los tests por ruta se escribieron primero: con el código anterior, 12 de los 14 que tenía `cierreDeFotosEncontradas.test.ts` fallaron y 2 pasaron. De los 12, el del cruce no vale como rojo: falló porque el escenario no cruzaba bien los dos pedidos, y se corrigió después (el orden de las fotos ya existía; su prueba es sacarlo, arriba). El del bien que cambia mientras se confirma y el de la migración se escribieron con el código hecho.
- **Controles quitados de a uno**, doce, y cada uno hizo fallar al menos un test: los dos órdenes, comparar la versión, comparar la huella, los tres usos del contenido encontrado (nunca, siempre y por el metadato), exigir el control perdido, volver a mirar el motivo en la transacción, releer lo que el pedido dice, que responda otra persona y el tope de perdidas por lado.
- **Verificación (Node 24, 2 procesos, base y MinIO locales):** `modulos/bienes`, 67 archivos y 842 tests; `apps/api` y `apps/worker`, 53 archivos y 694 tests; lint, tipos de `bienes`, límites y trazabilidad en verde. Después de sacar los controles de a uno se ajustó la lectura del almacén (la versión leída tiene que ser la misma que se miró); la corrida del módulo es posterior. `pnpm verificar` completo queda para el CI.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** una foto que está en el almacén pero no se puede aceptar (el archivo es otro, no tiene huella, es de otro tipo, o el informe inicial de su línea ya se cerró) quedaba «pendiente» para siempre si además se había perdido la foto con la que el sistema comprueba el almacén. Ahora sale por el mismo cierre manual que las fotos perdidas: una persona del concesionario lo pide, con motivo, y otra lo confirma. Queda «fallida», igual que si la marcara la tarea automática, y nunca «guardada». Ningún archivo se borra; el pedido y la auditoría dicen qué archivo se encontró. Además, los motivos de estos cierres ya no se copian en la auditoría, porque pueden nombrar a una persona: van a la tabla reservada.
  Cambiaron comprobaciones de tests que ya existían. En `modulos/bienes/src/http/cierreDeFotos.test.ts` se exigían los motivos escritos en la auditoría y ahora se exige que figuren como reservados y que el texto exacto esté en la tabla reservada; y el pedido leído completo exigía sus datos y ahora exige esos más el archivo encontrado. En `modulos/bienes/src/http/auditoriaSinTextos.test.ts` la lista exacta de textos guardados aparte exigía los que había y ahora exige esos más dos; y la ayuda de los tres motivos tenía que pedir que no se escribieran nombres y ahora tiene que decir que se guardan reservados. En `modulos/bienes/src/db/textosDeLaAuditoria.test.ts` la lista exacta de columnas reservadas exigía las que había y ahora exige esas más tres.
- **Por qué es sensible:** las fotos prueban el estado en que se recibieron los bienes (contrato 6.1.5), y una foto fallida no vuelve atrás. Además afloja un control de las fotos: si en el almacén está el mismo contenido que se registró, no se exige otra foto sana antes y otra después.
- **Qué mirar:** ¿está bien que quede «fallida» y no en un estado propio, si el pedido dice que el archivo existe y cuál es? ¿Se acepta para las fotos lo que ya se aceptó para los PDF: que haber encontrado el contenido registrado alcance para saber que el almacén es el correcto, junto con la foto guardada más reciente? ¿Se acepta que los motivos dejen de salir en una exportación sin los datos reservados, cuando antes se había decidido dejarlos a la vista?
- **Si está mal:** una foto cuyo archivo existe puede quedar como fallida y no figurar en el informe inicial ni en el inventario. El archivo no se borra y queda registrado quién lo pidió, quién lo confirmó y qué se encontró. Para frenarlo alcanza con volver a rechazar las fotos que están en el almacén: lo que ya hacía la conciliación no cambia.
