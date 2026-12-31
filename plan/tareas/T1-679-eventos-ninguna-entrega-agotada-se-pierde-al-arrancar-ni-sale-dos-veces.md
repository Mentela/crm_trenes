---
id: T1-679
titulo: Eventos: ninguna entrega agotada se pierde al arrancar ni sale dos veces
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: [T1-656]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-656](T1-656-eventos-una-entrega-agotada-queda-a-la-vista-y-se-puede-reencolar.md) registra las entregas que agotaron sus intentos. Al probarla con cortes, demoras y tablas bloqueadas, la revisión encontró casos poco comunes en que una se pierde sin registro, el arranque o el cierre se demoran de más, o un envío externo sale dos veces.

## Criterio de aceptación

Tests con PostgreSQL y pg-boss reales, vistos en rojo antes.

- **Un envío externo no sale dos veces.** En una secuencia al azar con cortes del worker salió uno doble, y no se sabe la causa. Se reproduce el corte con la externa `fallida` y su trabajo todavía vivo: mientras viva no se registra como agotada, y un reenvío no deja dos trabajos. Si la causa es otra, se dice.
- **La limpieza de pg-boss se aplaza antes de la primera revisión,** no después. Con el worker parado más de siete días y la base muy lenta, pg-boss borró una entrega sin registrarla.
- **El tope de diez segundos del arranque es total,** y no por consulta. Con tablas bloqueadas, `iniciar` tardó 16 segundos sin avisar.
- **La revisión periódica tiene un tope.** Con estadísticas viejas la consulta pasó los 40 segundos y `detener()` gastó sus 30. Se revisa también la consulta, con volumen.
- **Si el candado queda tomado, avisa** pasado un tiempo, sin repetirlo en cada pasada. Hoy no se registra ni se reenvía nada, y nadie se entera.
- Tienen test propio cuatro reglas que hoy se pueden sacar con todo en verde: `devolverLasPerdidas` mira `retry` y `active`; `devolverLasPerdidas` mira `recepciones`; `atenderReenvios` filtra el estado de la entrega; `externasSinTrabajo` excluye la que tiene otro trabajo vivo.
- El `SPEC.md` dice lo que de verdad cubren los diez segundos, y que va un solo `pedirReenvio` por transacción: dos pueden bloquearse con otro pedido (`40P01`).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004
- `plataforma/eventos/src/revisionDeAgotadas.ts` y `despachador.ts`

## Notas

- **Sensible, prioridad media, antes de producción y antes de la primera suscripción externa.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión al leer la PR #663, 2026-12-31. No la frenó.
- El resto va en [T1-680](T1-680-eventos-ajustes-de-la-lista-de-entregas-agotadas.md). Que la señal de apagado corte la primera revisión va en [T1-657](T1-657-worker-avisar-a-quien-opera-que-una-entrega-se-agoto.md) si pide tocar el worker.

### Qué se hizo (2026-12-31)

- **La causa del envío doble quedó demostrada,** y es la que se sospechaba, con una condición más: tiene que ser el segundo reenvío.
  1. Un reenvío agota sus intentos. El worker guarda la entrega `fallida` y se corta antes de que pg-boss dé el trabajo por terminado.
  2. La revisión la registraba agotada sin mirar ese trabajo. Una persona pide otro reenvío, y se crea un segundo trabajo.
  3. A los quince minutos el primero vuelve a la cola. Los dos vienen de un reenvío, así que los dos podían enviar. Dos workers los toman a la vez, y al receptor le llegan dos.

  El trabajo del primer despacho no alcanza: no lleva `intentosPrevios`, y una `reencolada` no lo deja enviar.
- **Arreglo:** una `fallida` no se registra mientras tenga un trabajo vivo (`created`, `retry` o `active`), y un pedido espera a que ese trabajo termine en lugar de crear otro. La espera no frena a los demás pedidos.
- **La limpieza de pg-boss se aplaza al entrar a `iniciar`,** antes que todo. Al completar una revisión se devuelve: si no, un worker que se reinicia todos los días no dejaría borrar nunca los trabajos viejos.
- **Topes, siempre en total:** diez segundos la primera revisión, contados desde que empieza `iniciar`; diez cada revisión y cada pasada de reenvíos, que son dos transacciones con un solo límite; tres aplazar la limpieza. Si la primera no termina, ahora avisa siempre: antes, si se pasaba en una consulta, salía solo el error.
- **La consulta no lee los trabajos terminados,** y lee los vivos una sola vez, sean cuantos sean. El detalle y las mediciones están en «Con mucho atraso». Sin índices ni migración.
- **El candado tomado cinco minutos seguidos avisa una vez,** hasta que se suelte.
- `SPEC.md`: qué cubren los diez segundos, un solo `pedirReenvio` por transacción (`40P01`) y la sección «Un envío externo: una vez, salvo que se pierda el acuse».

### Con mucho atraso (corrección de la revisión de la PR #681)

- **La primera versión de la PR traía una regresión.** Descartaba las que tienen un trabajo vivo con `not in`. PostgreSQL arma ahí una tabla de hash solo si estima que entra en `work_mem`; con unos 100.000 vivos y las estadísticas al día ya no entra, y vuelve a leerlos por cada entrega. La revisión se cortaba siempre a los diez segundos y no registraba ninguna mientras durara el atraso.
- **Ahora no cruza las dos listas: las junta y agrupa** (`sinTrabajo`). Primero saca las candidatas a una lista. Si no hay ninguna, no lee los vivos. Si hay, los lee una vez y descarta las que aparecen en los dos lados. Agrupar no puede volverse un cruce de todas contra todos, digan lo que digan las estadísticas, y si no entra en memoria usa disco.
- **Por qué no un `not exists` por candidata:** pg-boss no tiene índice por lo que lleva el trabajo (`data`), así que cada búsqueda leería todos los vivos. El tiempo sigue creciendo con los vivos, pero en proporción: una lectura por consulta.
- **Sin tocar `work_mem`:** con 64 MB no mejoró con 200.000 vivos, así que no se agregó.

Milisegundos de la consulta más lenta, y de la pasada entera en los reenvíos, que atiende de 5.000 a 7.200 pedidos. Por cola: 3.500 fallidos y los vivos y terminados que dice la fila. Primero la versión anterior de la PR, después la de ahora.

| Vivos | Terminados | Estadísticas | Internas | Externas | Reenvíos |
| --- | --- | --- | --- | --- | --- |
| 1.000 | 50.000 | viejas | 78 → 132 | 64 → 91 | 833 → 841 |
| 1.000 | 50.000 | al día | 10 → 204 | 50 → 154 | 779 → 1.283 |
| 100.000 | 50.000 | viejas | 169 → 287 | 93 → 241 | 999 → 718 |
| 100.000 | 50.000 | al día | **cortada** → 210 | no llegó → 216 | 2.307 → 724 |
| 200.000 | 50.000 | viejas | 408 → 709 | 140 → 594 | 706 → 1.513 |
| 200.000 | 50.000 | al día | **cortada** → 448 | 7.588 → 578 | **cortada** → 1.279 |
| 1.000 | 400.000 | viejas | 56 → 75 | 34 → 43 | 1.009 → 681 |
| 1.000 | 400.000 | al día | 19 → 190 | 61 → 103 | 1.024 → 673 |
| 100.000 | 400.000 | viejas | 165 → 254 | 176 → 163 | 2.345 → 1.010 |
| 100.000 | 400.000 | al día | **cortada** → 402 | no llegó → 577 | 1.301 → 1.050 |
| 200.000 | 400.000 | viejas | 585 → 413 | 570 → 273 | 3.663 → 1.478 |
| 200.000 | 400.000 | al día | **cortada** → 492 | 4.505 → 609 | **cortada** → 1.367 |

«Cortada»: pasó los diez segundos. «No llegó»: la pasada se cortó en las internas, antes de buscar las externas agotadas. La máquina estaba compartida: sirven para comparar órdenes de magnitud, no décimas. Con pocos vivos la forma nueva tarda algo más, siempre menos de un cuarto de segundo.

### Lo que queda

- **Un pedido de reenvío que espera a un trabajo vivo lee los vivos de esa cola en cada pasada,** una por segundo, hasta que ese trabajo termina. Con 200.000 vivos es cerca de un cuarto de segundo por pasada. No se agregó otra espera: es un caso raro y dura minutos.
- **Un envío ya recibido cuyo acuse se perdió se repite.** De este lado no se puede saber: la garantía es «al menos una vez», y el receptor lo reconoce por `x-crm-entrega`. Hay que decírselo al dar de alta la primera suscripción externa.
- **Un proceso suspendido más de quince minutos en el medio de un envío** también puede repetirlo: pg-boss le da el mismo trabajo a otro worker. Se vio solo forzando el vencimiento con el worker vivo. Un envío tarda diez segundos como mucho, así que no se agregó otro control.
- **Los diez segundos no cubren** lo que tarde pg-boss en comprobar sus colas: sin ellas no hay nada que atender.
- **Para [T1-657](T1-657-worker-avisar-a-quien-opera-que-una-entrega-se-agoto.md), en `apps/worker`:** el aviso del candado es otro `AvisoDelDespachador`. Hasta que esa tarea lo reconozca por su clase, sale en el log como «falló el despacho de los eventos». Que la señal de apagado corte la primera revisión también pide tocar el worker, que espera a que termine el arranque.

### Verificación

- **La corrección no cambia qué entregas se registran ni cuáles se reenvían:** los trece tests de la primera versión siguen iguales y en verde.
- **Cortes de verdad:** el worker corre en otro proceso y se mata con SIGKILL, con PostgreSQL y pg-boss reales, los roles de producción y un receptor HTTP que cuenta lo que recibe.
- **En rojo contra el código anterior:** ocho de los trece primeros tests de `revisionDeAgotadas.test.ts`. El receptor recibió dos envíos; pg-boss borró la entrega sin registrar; `iniciar` tardó 19 segundos; `detener` no terminó en 30; el aviso del candado no salió; y la revisión leyó 52 millones de filas de la cola con 50.000 trabajos terminados.
- **Tres tests más, de la corrección,** también vistos en rojo. Dos miran el plan que PostgreSQL usó de verdad (`auto_explain`), con 100 entregas de cada clase, y cuentan filas, no segundos:
  - **100.001 vivos por cola, con las estadísticas al día:** la versión anterior de la PR recorrió 10.274.002 filas en una consulta, y la de ahora, 504.707. Baja `work_mem` a 1 MB en la base de prueba, para que también las externas dejen de entrar con esa cantidad: con los 4 MB de siempre harían falta 200.000.
  - **50.000 terminados y 1.000 vivos, con las estadísticas viejas:** el código de `desarrollo` recorrió 103.400, y el de ahora, 8.702.
  - **Una pasada de reenvíos con dos tablas bloqueadas, una detrás de la otra:** tardaba 18 segundos; ahora se corta a los diez.
- **Los otros cinco cubren algo que ya andaba.** Las cuatro reglas sin test se vieron en rojo sacando cada una. El quinto muestra el acuse perdido: no es una falla, es el límite.
- **Al azar, con cortes:** con el código anterior, un envío doble en 150 corridas, con la causa de arriba. Con el nuevo, ninguno en 450, que incluyen las mismas semillas. Se repitió igual sobre el código corregido: ninguno en 450. No se subió: tarda minutos, y el caso está fijo en un test.
- Ningún assert existente cambió.
- En verde, con Node 24: lint, límites, trazabilidad, los tipos de `plataforma/eventos`, `apps/worker` y `apps/api`, y Vitest sobre `plataforma/eventos`, `plataforma/operacion`, `apps/worker` y los tests de `apps/api` que usan eventos. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** media
- **Qué cambió:** un aviso a un sistema externo podía llegarle dos veces a la vez si el worker se cortaba en un momento preciso y alguien pedía reenviarlo. Ahora el reenvío espera a que termine el intento anterior. Además, al arrancar, el worker frena primero el borrado de los trabajos viejos y después registra lo que no se entregó. El arranque y el apagado ya no quedan esperando a una base lenta, el registro sigue andando aunque haya cientos de miles de avisos en espera, y si otro proceso traba el registro más de cinco minutos, se avisa.
- **Por qué es sensible:** si una entrega se borra sin quedar registrada, dos módulos dicen cosas distintas y nadie lo sabe (REQ-PLA-004). Y un aviso repetido puede hacer que el otro sistema registre dos veces el mismo suceso.
- **Qué mirar:** si el sistema externo recibió el aviso y se cortó la comunicación antes de que nos contestara, se lo volvemos a mandar con el mismo número de entrega. ¿Está bien pedirle a cada sistema externo que descarte los repetidos por ese número, antes de conectarlo?
- **Si está mal:** se pausa la suscripción y no sale nada más hacia ese sistema. Lo que ya recibió dos veces lo tiene que corregir quien lo recibió, buscando el número de entrega repetido. Una entrega borrada sin registrar no se recupera de la lista, pero el evento sigue guardado.
