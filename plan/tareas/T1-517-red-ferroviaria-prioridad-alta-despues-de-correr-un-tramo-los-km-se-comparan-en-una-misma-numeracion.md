---
id: T1-517
titulo: Red ferroviaria: prioridad alta: después de correr un tramo, los km se comparan en una misma numeración
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-507]
requisitos: [REQ-RED-003, REQ-RED-008, REQ-RED-009, REQ-RED-010, REQ-RED-011]
requiere_humano: true
---

## Objetivo

Desde [T1-507](T1-507-red-ferroviaria-prioridad-alta-correr-un-tramo-lleva-sus-capas-de-via.md), correr un tramo lleva sus capas de vía a los km nuevos, y cada segmento queda con versiones en dos numeraciones: la de antes y la de después. Las demás operaciones comparan los números tal como están guardados, sin pasarlos de una a la otra. Así pueden dejar, en los días anteriores al corrimiento, la clase de otra vía; si después se registra un acta con una de esas fechas, la congela. **Tiene que estar antes de la primera toma de posesión.**

La sesión de revisión lo reprodujo por las rutas:

| Qué se hace después de correr | Qué pasa hoy |
| --- | --- |
| Partir el segmento y cargar la recibida de una parte | Los días anteriores quedan con la clase de otra vía. Un acta con fecha anterior al corrimiento la congela |
| Corregir el inicio de un segmento que empezaba después, para que empiece antes | Los días viejos reciben los km nuevos, o responde 422 |
| Cargar una capa con vigencia anterior al corrimiento | Queda en los km viejos también después |
| Cargar una velocidad mayor donde hubo una menor, recortada como mal cargada | Entra sin el acto del anexo IV 5.2 |
| Corregir como `mal-cargado` un extremo | No llega a la otra numeración o, si el número coincide, la cambia mal |
| Cargar en km que antes eran de otro tramo, o corregir un inicio hacia adelante | Pide un acto que no corresponde |

## Criterio de aceptación

- Partir, corregir los km o el inicio, cargar e importar capas, y los controles de autorización llevan los km a una misma numeración, según las versiones del tramo, antes de comparar o de copiar.
- Un test por ruta por cada fila de la tabla, atendido con `crm_app` y visto en rojo antes.
- Un test al azar: correr y después partir o corregir da lo mismo, todos los días, que partir o corregir y después correr.
- Después de cada caso no queda ningún segmento sobre km sin tramo, ni dos encimados en la misma capa y vía.
- Lo congelado por un acta no cambia.
- `SPEC.md` y el OpenAPI al día: se quita la tabla de límites que dejó T1-507. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo IV 5 y 5.2; técnico 24.1.3; REQ-RED-003 y REQ-RED-008 a REQ-RED-011.

## Notas

- **Sensible, prioridad alta:** decide qué clase de vía queda en cada km los días anteriores a un corrimiento.
- Si no entra en una PR, se frena y se propone cómo partirla: primero partir, corregir el inicio y cargar.
- Mientras no esté, rige la instrucción de operación del [handoff](../handoff-cierre.md), sección c.
- Pedida por la sesión de revisión en la PR #530, 2026-12-25.
- **Qué se hizo:** una sola cuenta pura, `src/dominio/numeraciones.ts`, lleva los km de la numeración de un día a la de otro según las versiones de cada tramo. La usan partir, corregir los km y el inicio (de un segmento y de una importación), cargar, importar el anexo III y los activos lineales, el corte que hace correr un tramo y los controles del acto.
- **Las seis filas de la tabla**, por ruta y con `crm_app`, en `src/http/kmDespuesDeCorrer.test.ts`.
- **Decisiones:**
  - **En qué numeración van los km de un pedido.** Al cargar o importar, la de `vigenteDesde`. Al partir y al corregir como `mal-cargado`, la que rige hoy; si la versión leída ya terminó, la de sus últimos días. Con `cambio`, la de su `vigenteDesde`. Está en el OpenAPI.
  - **Km que algún día fueron dos pedazos de vía separados.** Un segmento es uno solo, así que cargar, extender, partir o adelantar el inicio se rechaza (422), dice en qué km cortarlo y no guarda nada. En una importación la fila se carga igual, con un segmento por pedazo: si se rechazara, la intervención no se podría cargar por ninguna otra ruta.
  - **Cargar desde antes del corrimiento deja el segmento como si se lo hubiera cargado antes de correr.** Los km de después quedan respaldados por el acto que corrió el tramo. Por eso, igual que a cualquier segmento corrido, no se lo da de baja solo con el motivo (T1-514).
  - **Los controles del acto comparan la vía y no el número.** Un tramo incorporado donde estaba uno ya desafectado se toma como la misma vía: si no, desafectar y volver a incorporar borraría lo que se había cargado y una velocidad mayor entraría sin acto.
  - **Partir uno que rige a los dos lados de una inversión** guarda antes una copia por numeración (cambio de tipo `numeracion-de-segmento`, con el motivo), porque la base pide que cada parte rija los mismos días que la versión partida.
  - **Corregir un extremo es corregir antes y correr después** (`src/dominio/correccionTrasCorrer.ts`). Si en el ramal no se corrió nada, es el camino de siempre. Si se corrió, todas las versiones del segmento y el pedido se llevan a una sola numeración, se decide ahí con la misma función (`decidirCorreccionDeSegmento`) y lo que cambia vuelve a la de cada día, como al correr el tramo.
  - **En qué numeración se decide.** La del día en que empieza el segmento: a las versiones de antes de correr no hay que traducirlas, y las de después se llevan para atrás. Si ahí no se puede leer el pedido o una versión que está al lado de las que cambian, se prueba con las que siguen. Si ya se decidió y el resultado no entra algún día, se rechaza sin probar otra: probar otra dejaría días sin corregir.
  - **En qué difiere a propósito de un ramal sin correr.** Si en una versión de antes el extremo corregido pasa para el otro lado del que sigue igual, sin correr esa versión queda dada vuelta; con un tramo corrido, 422.
  - **Si se pidió un solo extremo,** en la numeración en que se decide cambia uno solo, siempre que así dé la misma vía. Si tienen que cambiar los dos, a otra versión solo se le agrega o se le saca la vía que el pedido agrega o saca; si no, 422. Nunca se guarda un km que nadie pidió.
  - **Qué se rechaza (422) al corregir km, y cómo se carga entonces.** Que algún día el segmento quede en pedazos separados o sin vía, que a otra versión le lleguen km que no se pidieron, o que en ninguna numeración se lo pueda leer de una sola manera. El mensaje dice los días y los km que lo impiden, y los pasos para cargarlo o dónde cortarlo. Los pasos se prueban antes de decirlos.
  - **Lo publicado dice los km de cada numeración.** `corregidos` sigue igual, con los km en la numeración del pedido; se agregan `kmPorNumeracion` (corrección), `cortes` (partición) y, al corregir el inicio para atrás, `corrimientos` (un segmento) o `corridos` (una importación). Vienen solo si esos días hubo más de una numeración. No se partió `corregidos` porque habría que cambiar un assert que ya estaba.
- **Segunda revisión (2026-12-28), cinco hallazgos reales, cada uno con su test en rojo antes:**
  - **Correr un tramo daba 400 si un segmento cruzaba el hueco que lo separa del anterior,** y partirlo a mano en el borde del hueco lo cortaba en el otro borde. El corte va ahora en el km pedido, que está en el hueco.
  - **Una corrección que pasa al tramo de al lado y cambia los dos extremos** le agregaba km a la versión anterior, o no le llegaba. Se decide siempre en la primera numeración: si los tramos cambiaron de orden, los extremos son el menor y el mayor.
  - **El 422 mandaba a un `cambio` desde un día posterior,** que dejaba mal uno o más días. Ahora dice el primer día de la versión y los km de ese día, y antes de decirlo prueba que se pueda. Para eso cambió el texto que miraba el test «cambio-despues-del-422», que es de esta misma tarea: pedía la indicación equivocada.
  - **Dos versiones que guardó la propia corrección quedaban en sentidos opuestos** si después se invertía un tramo con la misma fecha en que se había corrido otro. La inversión se mira ahora tramo por tramo.
  - **Corregir los km podía entrar sin el acto del anexo IV 5.2** (o pedirlo de más) si el valor menor se había corregido antes de registrar el corrimiento y empezaba después de su fecha. El acto se decide por la vía en que se cargó cada valor, que ya calculaba `loQueRegiaEn`, y no por sus números.
- **Decisión de la sesión de revisión (2026-12-28).** Interpretación: validar con el asesor.
  - **Se aceptan los 422 en casos que antes se guardaban** (contrato 5.4.2 y 9.6.7), con tres condiciones: que no se guarde nada, que el mensaje diga qué km y qué días lo impiden, y que lo que indica funcione. Los tests siguen los mensajes hasta que se guarda, también en un caso de tres pasos y en uno en que el segundo da 422.
  - **Versiones del mismo segmento en sentidos opuestos:** alcanza con declararlo, sin 422, si la respuesta y el evento dicen todos los días que cambiaron. No se agregó un rechazo porque el caso no se reconoce sin duda: al invertir un tramo, el segmento que lo cubre entero conserva los números y el que cubre una parte los da vuelta, así que dos versiones seguidas quedan opuestas sin que nadie las haya cargado así.
  - **El acto del anexo IV 5.2 con versiones vecinas idénticas** no se pide, porque no hay aumento de carga ni de velocidad. Se juntan solo si coinciden la vía, los km, la capa y el valor, y un valor menor en esa vía cualquier otro día que abarque el pedido lo sigue exigiendo.
- **Sin migración y sin ADR:** los controles de la base alcanzan y no hay una decisión de arquitectura nueva.
- **Asserts que cambian en tests existentes:** ninguno. No se tocó ningún test que ya estuviera.
- **Límites:**
  - **Un cambio de largo del tramo (hallazgo descartado).** La cuenta reparte los km cuando el largo cambia (una remedición), y al achicarlo un pedazo de pocos metros puede quedar de largo cero al cargar desde antes. Por la ruta no se llega: cambiar el largo se rechaza con 422, y lo muestra el test «REQ-RED-003: otro largo es un cambio de extensión (422)» de `src/http/correcciones.test.ts`. Si algún día se admite, antes hay que resolver esto: rechazar el pedazo sin largo y probar la cuenta con el redondeo al metro.
  - **Un tramo desafectado que vuelve como otro y después se corre.** Los km no se siguen de los días de uno a los del otro: cargar, adelantar el inicio o partir un segmento que rija a los dos lados se rechaza (422; la fila de una importación, también), y se carga con vigencia desde que el tramo volvió. Antes quedaba en los km viejos, sin tramo debajo. Si el tramo se había corrido antes de salir, también se rechaza empezar en los días de antes de que volviera, aunque los km fueran los mismos. Desafectar y afectar no tienen ruta todavía: se probó con sus operaciones y la carga por la ruta.
  - **Versiones cargadas en sentidos opuestos.** Un segmento que cubre el tramo entero, o que está justo en el medio, queda en los mismos km al invertirlo, y por los números no se sabe cuál de sus puntas es `kmDesde`. Una versión así que empieza después del corrimiento se toma en el sentido de la que la precede. Si alguien cargó a propósito una versión 10 a 20 y la siguiente 20 a 10, la corrección puede llegar a días a los que, sin correr, no llegaría: los que terminan en el mismo punto de la vía. Partir un segmento de dos tramos que cambiaron de orden también puede dejar sus versiones en sentidos opuestos: después hay que corregir cada una. La respuesta y el evento dicen todos esos días.
  - **Un `cambio` después de una inversión puede guardarse con `kmDesde` y `kmHasta` en el orden inverso al mandado.** La vía es la correcta. Ejemplo: segmento del 10 al 20, tramo invertido en mayo, `cambio` desde junio con `kmHasta` 15: guarda 15 a 10. Hay que releer antes de la corrección siguiente, o se corrige la otra punta.
  - **Correcciones que piden más de un paso.** El 422 dice los pasos: dos si los días que estaban bien son los de antes, tres si son los de después. Entre un paso y otro queda un km de paso que no es el bueno, así que no hay que registrar un acta hasta terminar. En unos pocos casos el segundo paso también da 422, y ese mensaje dice en qué km cortar o cómo seguir. Si la versión del medio comparte el mismo punto con la de antes y la de después, el mensaje solo dice que hay que separarlas, sin los km.
  - **Un hueco entre tramos, sin ningún corrimiento.** Si un segmento termina en el borde lejano del hueco, puede cambiar si se pide el acto, porque el hueco no es vía. Ejemplos: con tramos 5-14 y 17-25, una exigida III registrada solo del 17 al 14 ya no lo hace pedir a una II del 12 al 25; con tramos 0-5 y 8-13, llevar para adelante el inicio de una importación, de una velocidad 30 en 0-9 a una 20 en 9-5, ahora lo pide.
  - Lo que se guardó antes de esta tarea no se revisa ni se corrige solo. Si en alguna base ya se partió, se corrigió o se cargó un segmento después de correr su tramo, hay que mirarlo antes de registrar un acta con una fecha anterior al corrimiento.
  - Con el Acta de TdP confirmada sigue sin poder correrse un tramo que comparte un segmento con el de al lado (T1-518).
  - REQ-RED-010 sigue `pendiente` por lo mismo que en T1-507: pide también que se rechace un aumento de velocidad sin autorización, y el primer valor de cada km no se compara con nada.
- **Para otra PR de plan:** la instrucción de operación del handoff, sección c, dice cómo cargar y partir «hasta que esté T1-517»; al integrar esto se puede acortar a lo de las estaciones, los pasos y las obras, y a revisar lo que se haya partido o corregido antes. Esta tarea no toca ese archivo.
- **Tests por ruta de los km de un extremo:** `src/http/extremosDespuesDeCorrer.test.ts`. Los del borde entre dos tramos, los pasos que indica el 422 y lo que se publica: `src/http/correccionesEnElBorde.test.ts`. Los primeros tienen, entre otros, el segmento de tramo entero que se invierte (corregir `kmHasta` y corregir `kmDesde`), el que está justo en el medio, los dos extremos a la vez, el paso al otro lado de un hueco, dos tramos que antes estaban separados y el `cambio` que sigue al 422.
- **El test al azar** (`src/http/kmDespuesDeCorrerAlAzar.test.ts`), de semilla fija y con los km calculados por el test, sin `src/dominio`. Una parte hace cada operación antes y después de correr, en dos ramales iguales, y compara lo que se lee todos los días. La otra son 40 segmentos con una historia cualquiera: varias versiones, muchas de tramo entero o justo en el medio, y dos o tres corrimientos (inversiones en el lugar, cambios de orden entre los tramos, mudanzas) mezclados con correcciones, así que hay versiones cargadas antes y después de correr. Después de cada paso compara todos los días con lo que da corregir puntos de la vía.
- **Comparación grande, que no queda en el repo** (2026-12-28). Las dos primeras se hicieron antes del último cambio, que no toca lo que comparan; las demás, sobre la versión final.
  - **Sin corrimientos:** 480.000 correcciones y 480.000 particiones, con y sin huecos entre tramos, dieron el mismo resultado o el mismo error que `desarrollo`.
  - **Correr un tramo con un segmento que lo cruza:** en unos 360.000 casos, 13.300 con cortes, ninguno dio 400 y las partes cubren todos los días la misma vía. Antes de esta corrección, una parte de los que cruzaban un hueco daba 400.
  - **Con corrimientos en la historia,** incluidos los que cambian el orden de los tramos y los registrados entre una corrección y otra, unos 655.000 pedidos dieron todos los días lo mismo que corregir antes y correr después. Otros 421 dieron otra cosa porque el segmento empezaba después de un corrimiento: ahí vale lo que da `desarrollo` con los números de hoy. Los 101 restantes tenían versiones en sentidos opuestos (el límite de arriba).
  - **En el borde entre tramos vecinos, uno invertido en el lugar,** 717.000 pedidos guardados dieron lo mismo que corregir antes, y ninguno dejó a otra versión con km que nadie pidió. La versión anterior de esta rama guardaba mal unos 100 de cada 60.000 casos generados.
  - **El acto:** con valores menores cargados antes en la misma vía o en otra, coincidió con el de sin correr salvo en 95 casos con versiones vecinas iguales, donde no se pide y sin correr sí (ver la decisión de la sesión de revisión).
  - **Los pasos que indica el 422:** se siguieron en 61.471 casos. En 61.334 dejaron bien todos los días. En los otros 137 el segundo paso dio 422, y ese mensaje dijo en qué km cortar (58) o cómo seguir en tres pasos (79). En otros 30.816 el 422 no da pasos: dice en qué km cortar, o que hay que separar las versiones.
  - **422 que sin correr no se dan:** 434 pedidos que se extienden sobre un hueco que cambió, o sobre tramos que ya no están en el mismo orden. Corregido antes, correr el tramo habría partido el segmento; hay que cortarlo.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Después de corregir los km de un tramo, el mismo número de km es otra vía según la fecha. Ahora, al partir un segmento, corregirlo, cargarlo o importarlo, el sistema pasa los km a los de cada día. Antes comparaba los números tal como estaban guardados, y los días anteriores podían quedar con la clase de otra vía. Los controles que piden un acto también miran la vía y no el número. Al corregir el km de una punta, la corrección llega a los días de antes en los que el segmento terminaba en ese mismo punto de la vía, y el aviso a los demás módulos dice el km de cada época.
- **Por qué es sensible:** El Acta de Toma de Posesión congela la clase recibida de cada km a su fecha (contrato 5.4.2), y esa clase es la base para reclamar o defenderse por el estado de la vía (contrato 9.6.7). Además decide cuándo hace falta el acto para cambiar la clase exigida o subir la velocidad (contrato 9.6.7; anexo IV 5.2).
- **Qué mirar:** Al cargar o importar una capa con fecha anterior a una corrección de km, los km se toman como los de esa fecha, y al corregir o partir, como los de hoy. ¿Es así como los va a leer quien carga los listados del pliego y el relevamiento? Al corregir una punta mal cargada, ¿está bien que cambie también los días de antes, si el segmento terminaba en el mismo punto? Después de corregir un extremo en un ramal corrido, hay que mirar los días que informa la respuesta antes de registrar un acta: si las versiones se cargaron en sentidos opuestos, pueden ser más de los esperados. Y si alguna línea ya tenía segmentos partidos o corregidos después de correr un tramo, ¿se revisaron antes de registrar el acta?
- **Si está mal:** Una clase recibida quedaría en km que no son los suyos y el acta la congelaría así; corregir la red después no cambia la copia congelada. En los controles, una velocidad mayor podría entrar sin su acto, o se pediría uno de más. Las versiones anteriores quedan guardadas, con su motivo y en la auditoría.
