---
id: T2-102
titulo: Tráfico: prioridad alta: la hora de la toma de posesión dice qué trenes cambian de lado y se puede volver atrás
etapa: 2
modulo: modulos/trafico
estado: hecha
depende: [T2-05, T2-88]
requisitos: [REQ-TRA-001]
requiere_humano: true
---

## Objetivo

Si dos personas confirman por error una hora de toma de posesión demasiado temprana, los trenes que ya operaba BCyL pasan a ser del concesionario y no hay vuelta: atrasarla da 409 para siempre. Es al revés de lo que pide el contrato 5.5.2. **Va antes de la primera toma de posesión real.**

Ejemplo comprobado en la revisión de la PR #633: con la toma a las 12:00 y un tren de BCyL de 09:10 a 09:40, se acepta un cambio a las 09:00, el tren pasa a propio y volver a las 12:00 da 409. Pasa también en la primera carga, con 01:30 en lugar de 13:30.

## Criterio de aceptación

- Al pedir una hora y al confirmarla, la respuesta dice cuántos trenes y cuántos hechos cambian de lado, y de cuál a cuál. Vale también para la primera carga, y cuenta también los hechos que el 409 exime (tests por ruta).
- Si no se dice nada, el 409 sigue como hoy (test). Se puede seguir solo si quien pide lo acepta expresamente, con motivo y respaldo, y otra persona lo confirma viendo esos números (tests: sin motivo, sin respaldo y confirmado por la misma persona se rechaza).
- El ejemplo de arriba se puede deshacer, en un cambio y en la primera carga (tests).
- Si los números cambiaron entre el pedido y la confirmación, la confirmación da 409 y se pide de nuevo (test).
- La auditoría y el evento llevan los números y la aceptación (test). `SPEC.md` lo dice.
- Mismo candado por línea que las transiciones, con la carrera probada entre confirmar la hora e informar un paso.
- **Textos.** Con pasos de 14:05, 10:10, 10:20 y 10:30 y la toma a las 10:00, un cambio a las 10:20 pasa a BCyL el hecho de las 10:10, que tenía la hora bien. `SPEC.md` dice «esa hora está corrida», y el comentario del código, que los demás frenan igual: se corrigen los dos.
- **Sumados por la sesión de revisión al dar el apta a la PR #637 ([T2-88](T2-88-trafico-hora-oficial-y-desfases.md)), 2026-12-30:**
  - Una salida programada con fracción de segundo distinta de cero se rechaza con 422, sin truncarla en silencio. Las que ya estaban se conservan como vinieron (tests).
  - La respuesta lee la marca de la columna `desfase_segundos` en vez de recalcularla: con microsegundos cargados por SQL no coincidía con el filtro (test).
  - El listado de desfases de un día futuro responde 422, comparando con el día de hoy en la Argentina (test).
  - Un test del mayor adelanto con dos adelantos de la misma fuente: cambiar `max` por `min` lo hace fallar.
  - `SPEC.md` dice como límite que la marca supone el reloj del servidor sincronizado con la hora oficial, y dónde está pendiente hacerlo.
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 5.5.2

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, en la revisión de la PR #633. Orden en tráfico: T2-88, esta y [T2-101](T2-101-trafico-prioridad-alta-corregir-la-hora-de-un-paso-entre-dos-personas.md).
- **Hecha (2026-12-30, corrida autónoma).** Migración `0007-cambios-de-lado-y-salida-al-segundo.sql`, reglas en `src/dominio/tomaDePosesion.ts`, cuenta en `contarCambios` de `src/aplicacion/tomaDePosesion.ts` y tests en `src/http/cambiosDeLado.test.ts`. No hay rutas, tablas ni eventos nuevos: los tres eventos de la toma suman dos campos y siguen en la versión 1.
  - El pedido y la toma traen `cambianDeLado`: cuántos trenes y hechos pasan a propios y a BCyL, y desde qué lado (`pendiente` en la primera hora). Se cuentan con el candado de la línea al pedir y otra vez al confirmar. Si no son los mismos, 409 `cambiaron-los-numeros`.
  - `aceptaPropiasAntes: true` en el pedido es la aceptación expresa. Sin él, el 409 `circulaciones-propias-antes` sigue igual, con el mismo texto.
- **Confirmadas por la sesión de revisión (2026-12-30, PR #646):** las dos primeras de la lista que sigue, no contar lo que pasó y se recibió después del pedido, y descartar y pedir de nuevo un pedido anterior a la 0007. El subcontratista queda como está.
- **Decisiones tomadas, por lo conservador** («Interpretación: validar con el asesor» en la primera):
  - Los números no cuentan lo que pasó **y** se recibió después del pedido. Con cualquier hora que se pudiera cargar, eso es del concesionario. Si contara, la primera hora de una línea con trenes en marcha no se podría confirmar nunca. Un hecho anterior al pedido que llega tarde sí cuenta.
  - Un pedido sin confirmar anterior a la migración 0007 no tiene números que mostrar: se descarta y se pide de nuevo.
  - La aceptación va con motivo también en la primera carga, aunque ahí no haya nada propio que aceptar.
  - Un tren guardado con fracción de segundo cuenta como el mismo que otro nuevo a ese segundo: en pantalla se ven iguales.
  - `desfaseEnSegundos` queda en el dominio como regla escrita, comparada con la base en su test; las respuestas ya no la usan.
- **Para [T2-101](T2-101-trafico-prioridad-alta-corregir-la-hora-de-un-paso-entre-dos-personas.md):** hoy los pasos solo se agregan, así que con los mismos números son los mismos hechos. Cuando una hora se pueda corregir, dos correcciones podrían compensarse y dejar los números iguales: esa tarea tiene que mirarlo, y contar por la hora corregida.
- **Para la pantalla ([T2-50](T2-50-web-montar-trafico.md)):** quien confirma tiene que ver `cambianDeLado` y `aceptaPropiasAntes` antes de confirmar. La API los da en el pedido y no recibe un acuse de que se miraron.
- **Asserts existentes que cambiaron,** los tres en `src/http/tomaDePosesion.test.ts` y solo por los campos nuevos: la respuesta al cargar la hora, la respuesta al confirmarla y los datos de `trafico.toma-de-posesion-fijada` exigían la lista exacta de campos de antes; ahora exigen la misma lista más `cambianDeLado` (los dos lados en cero) y `aceptaPropiasAntes: false`. En los demás tests que ya estaban no cambió ningún valor: en `src/dominio/desfases.test.ts` se sumó el día futuro.
- **El reloj del servidor:** el pedido decía que sincronizarlo era la tarea T2-105. [T2-106](T2-106-plan-seguimientos-de-las-pr-625-637-639-y-640.md), integrada mientras se hacía esta, no la cargó: lo dejó como condición en `plan/handoff-cierre.md`, porque lo hace una persona. `SPEC.md` apunta ahí, y no a una tarea que no existe.
- **Quién ve los números (2026-12-30, por la lectura de seguridad de la PR #646).** Un operador con la concesionaria en su alcance leía cuántos trenes y hechos hay en toda la línea, también los de sus competidores, aunque el listado de circulaciones no le mostraba ninguno.
  - Ahora lo decide `soloVeLasSuyas` (`src/aplicacion/comun.ts`), la misma función que decide qué circulaciones ve cada uno (contrato 7.2.10.2). El operador recibe la hora con `cambianDeLado: null`, en las cuatro lecturas de pedidos y tomas. No va en cero.
  - **Al subcontratista no se lo recorta**, porque la regla de las circulaciones tampoco lo hace: con toda la línea en su alcance ya ve cada tren, y limitado a un ramal no ve la hora (404). Si además es operador, se lo recorta.
  - **Por otros lados no salen.** Los 409 que dicen números llegan solo a la concesionaria: a los demás los frena antes un 403 sin números (test). La auditoría los guarda, y tráfico no tiene ruta que la muestre.
  - **Los tres eventos de la toma llevan los números**, y hoy no los recibe nadie: ningún módulo está suscripto y no están declarados externos, así que no salen por webhook aunque una suscripción pida `trafico.*` (test). Si alguna tarea los declara externos ([T2-26](T2-26-trafico-otras-redes-y-operadores.md) trabaja con los webhooks de los operadores), no pueden llegarle a un operador.
- **Tampoco ve la aceptación ni los motivos (2026-12-30, pedido por la sesión de revisión en la PR #646).** Al operador le alcanza con la hora, la versión y el respaldo, y el texto libre puede repetir los números del 409.
  - `aceptaPropiasAntes`, `motivo` y `motivoDelDescarte` le van en `null` junto con `cambianDeLado`, con la misma función `soloVeLasSuyas`, en el detalle y en el listado, de pedidos y de tomas. Para él, `null` quiere decir «no se muestra», no «no hay», y va siempre, haya o no motivo; para quien ve todo, un motivo nulo es que no hay. Lo dicen `SPEC.md` y el esquema OpenAPI.
  - La ayuda de `motivo`, al pedir y al descartar, dice que lo leen todos los que ven los trenes de la línea, también el subcontratista y la CNRT.
  - **Lo demás de esas respuestas** no los dice: ids, fechas, estado, versión, quién cargó y quién respondió (sin decir si aceptó) y la diferencia con la configuración. No hay filtro por aceptación ni por motivo. Queda un texto libre que el operador sí lee, el `respaldo`, como pidió la revisión: su ayuda pide el documento, y nada impide que alguien escriba ahí un número.
  - Ningún test que ya estaba en desarrollo exigía que el operador leyera el motivo, y no cambió ninguno. Cambiaron dos de los tests de esta misma PR, para exigir más: el de quien solo ve sus trenes, que pedía `aceptaPropiasAntes` y los motivos iguales a los de la concesionaria y ahora los pide en `null`, y el de quien ve todo, que ahora mira también esos campos.
- **Un pedido anterior a la 0007** no se puede confirmar porque lo impide la aplicación, no la base: ahora lo dicen `SPEC.md` y el comentario de la migración.
- **Verificación, con Node 24:** lint, límites, trazabilidad y tipos (tráfico, API, worker y datos de prueba) en verde; `modulos/trafico` (246 tests), `apps/api` y `apps/worker` (897, sin tocarlos) en verde. De los tests nuevos y ampliados, 22 se vieron en rojo antes. El del mayor adelanto no podía estarlo, porque la cuenta ya estaba bien: se cambió `max` por `min` y falló. También se rompieron a propósito, de a una, la comparación de los números, el candado al confirmar, lo que queda fuera de la cuenta, la salida vieja con fracción y el 409 sin aceptación, y cada una hizo fallar sus tests.
- **Verificación del cambio de quién ve los números, con desarrollo unido:** lint, límites, trazabilidad y tipos (tráfico, API y worker) en verde; `modulos/trafico` entero (256 tests), `apps/api` y `apps/worker` (913) en verde. Los cuatro casos de quien no ve los números se vieron en rojo antes; los demás tests nuevos comprueban lo que ya estaba bien. No cambió ningún assert existente.
- **Verificación del pedido de la sesión de revisión, con desarrollo unido:** lint, límites, trazabilidad y tipos (tráfico, API y worker) en verde; `modulos/trafico` entero (260 tests), `apps/api` y `apps/worker` (913) en verde. Los cuatro casos de quien solo ve lo suyo y el de OpenAPI se vieron en rojo antes. Los dos tests que pidió la revisión sobre la cuenta comprueban lo que ya estaba bien, así que se rompió el código para verlos fallar:
  - Un tren ya contado que informa tarde otro paso, para los dos lados: con la comparación solo por trenes fallan los dos, y sin comparar los hechos de un lado falla el de ese lado.
  - Un hecho con la hora adelantada, recibido antes del pedido: falla al sacar la condición sobre la hora de recepción.
- **Pedidos simultáneos:** cuatro cambios de hora seguidos en dos líneas a la vez, cada uno mientras se informan pasos y se programan trenes, sin interbloqueos ni errores 500; repetido seis veces. Además, los dos órdenes entre confirmar una hora aceptada e informar un paso, con la espera del candado comprobada en la base.
- La corrida completa queda para el CI. `/delta4c-dev:revision` no se pudo correr: no está disponible en esta sesión.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** Al pedir y al confirmar la hora de la toma de posesión de una línea, el sistema dice cuántos trenes y cuántos hechos pasan de BCyL al concesionario o al revés. Una hora confirmada por error demasiado temprano ahora se puede deshacer: quien la pide lo acepta expresamente, con motivo y respaldo, y otra persona lo confirma viendo esos números. Si los números cambiaron mientras tanto, hay que pedirla de nuevo. Un operador ve la hora, la versión y el respaldo, pero no esos números, ni si se aceptó, ni los motivos escritos, porque hablan de los trenes de todos. Si nadie acepta nada, el sistema sigue rechazando el cambio como antes. Todo queda en la auditoría. Además, no se programa un tren con fracciones de segundo, y no se pide el listado de horas corridas de un día futuro. Todavía no se usa: las rutas se conectan en otra tarea. Cambiaron tres tests existentes, solo por los dos campos nuevos.
- **Por qué es sensible:** Esa hora decide de quién es cada tren y cada hecho, y con eso quién responde (contrato 5.5.2). Ahora dos personas pueden pasarle a BCyL hechos que el sistema ya daba por propios.
- **Qué mirar:** ¿Alcanza con dos personas de la concesionaria, el motivo y el respaldo, o hace falta también un acuerdo con BCyL o con la autoridad? Los números no cuentan lo que pasó y llegó después del pedido, porque es del concesionario con cualquier hora: la sesión de revisión lo confirmó. Los motivos los leen todos los que ven los trenes de la línea, también el subcontratista y la CNRT; un operador, no. Sí lee el respaldo, que también se escribe a mano: ¿está bien así? Un subcontratista con toda la línea a la vista sí ve los números, porque ya ve cada tren: ¿corresponde? La interfaz tiene que mostrar los números antes de confirmar. Interpretación: validar con el asesor.
- **Si está mal:** Nada se borra ni se reescribe: se pide otra hora por el mismo camino y todo se vuelve a calcular. El historial guarda cada pedido, con sus números y su aceptación. Los avisos ya publicados a otros módulos no se retiran: hay que volver a calcular con la hora nueva.
