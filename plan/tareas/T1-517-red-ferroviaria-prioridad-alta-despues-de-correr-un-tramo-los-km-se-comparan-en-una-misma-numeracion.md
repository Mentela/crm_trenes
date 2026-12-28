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
- **Tamaño:** antes de escribir código se estimó en 1500 a 2000 líneas y se decidió que entraba en una PR (T1-497 fueron 2659). Quedó en unas 2100, y más de la mitad son tests.
- **Qué se hizo:** una sola cuenta pura, `src/dominio/numeraciones.ts`, lleva los km de la numeración de un día a la de otro según las versiones de cada tramo. La usan partir, corregir los km y el inicio (de un segmento y de una importación), cargar, importar el anexo III y los activos lineales, el corte que hace correr un tramo y los controles del acto.
- **Las seis filas de la tabla**, por ruta y con `crm_app`, en `src/http/kmDespuesDeCorrer.test.ts`.
- **Decisiones:**
  - **En qué numeración van los km de un pedido.** Al cargar o importar, la de `vigenteDesde`. Al partir y al corregir como `mal-cargado`, la que rige hoy; si la versión leída ya terminó, la de sus últimos días. Con `cambio`, la de su `vigenteDesde`. Está en el OpenAPI.
  - **Km que algún día fueron dos pedazos de vía separados.** Un segmento es uno solo, así que cargar, extender, partir o adelantar el inicio se rechaza (422), dice en qué km cortarlo y no guarda nada. En una importación la fila se carga igual, con un segmento por pedazo: si se rechazara, la intervención no se podría cargar por ninguna otra ruta.
  - **Cargar desde antes del corrimiento deja el segmento como si se lo hubiera cargado antes de correr.** Los km de después quedan respaldados por el acto que corrió el tramo. Por eso, igual que a cualquier segmento corrido, no se lo da de baja solo con el motivo (T1-514).
  - **Los controles del acto comparan la vía y no el número.** Un tramo incorporado donde estaba uno ya desafectado se toma como la misma vía: si no, desafectar y volver a incorporar borraría lo que se había cargado y una velocidad mayor entraría sin acto.
  - **Partir uno que rige a los dos lados de una inversión** guarda antes una copia por numeración (cambio de tipo `numeracion-de-segmento`, con el motivo), porque la base pide que cada parte rija los mismos días que la versión partida.
  - **Un extremo se sigue como punto de la vía, no por su número** (`src/dominio/extremosDeSegmentos.ts`). Corregirlo llega a las versiones que terminaban en ese punto, aunque entonces el segmento cruzara a otro tramo, y no a las que solo comparten el número. Si a una de antes no le quedaría vía, o le quedaría en pedazos, 422.
  - **Lo publicado dice los km de cada numeración.** `corregidos` sigue igual, con los km en la numeración del pedido; se agregan `kmPorNumeracion` (corrección) y `cortes` (partición), que vienen solo si en otros días el número era otro. No se partió `corregidos` porque habría que cambiar un assert que ya estaba.
- **Sin migración y sin ADR:** los controles de la base alcanzan y no hay una decisión de arquitectura nueva.
- **Asserts que cambian en tests existentes:** ninguno. No se tocó ningún test que ya estuviera.
- **Límites:**
  - **Un cambio de largo del tramo (hallazgo descartado).** La cuenta reparte los km cuando el largo cambia (una remedición), y al achicarlo un pedazo de pocos metros puede quedar de largo cero al cargar desde antes. Por la ruta no se llega: cambiar el largo se rechaza con 422, y lo muestra el test «REQ-RED-003: otro largo es un cambio de extensión (422)» de `src/http/correcciones.test.ts`. Si algún día se admite, antes hay que resolver esto: rechazar el pedazo sin largo y probar la cuenta con el redondeo al metro.
  - **Un tramo desafectado que vuelve como otro y después se corre.** Los km no se siguen de los días de uno a los del otro: cargar, adelantar el inicio o partir un segmento que rija a los dos lados se rechaza (422; la fila de una importación, también), y se carga con vigencia desde que el tramo volvió. Antes quedaba en los km viejos, sin tramo debajo. Si el tramo se había corrido antes de salir, también se rechaza empezar en los días de antes de que volviera, aunque los km fueran los mismos. Desafectar y afectar no tienen ruta todavía: se probó con sus operaciones y la carga por la ruta.
  - **Una versión cargada después de correr y llevada a otro tramo.** Con ella no hay un «antes de correr» para comparar. A las versiones de al lado se les mueve el extremo que comparten con los números que tienen las dos el día en que se tocan.
  - Lo que se guardó antes de esta tarea no se revisa ni se corrige solo. Si en alguna base ya se partió, se corrigió o se cargó un segmento después de correr su tramo, hay que mirarlo antes de registrar un acta con una fecha anterior al corrimiento.
  - Con el Acta de TdP confirmada sigue sin poder correrse un tramo que comparte un segmento con el de al lado (T1-518).
  - REQ-RED-010 sigue `pendiente` por lo mismo que en T1-507: pide también que se rechace un aumento de velocidad sin autorización, y el primer valor de cada km no se compara con nada.
- **Para otra PR de plan:** la instrucción de operación del handoff, sección c, dice cómo cargar y partir «hasta que esté T1-517»; al integrar esto se puede acortar a lo de las estaciones, los pasos y las obras, y a revisar lo que se haya partido o corregido antes. Esta tarea no toca ese archivo.
- **Tests vistos en rojo antes del código:** de los 23 primeros por ruta, 22. El otro es el que pidió la sesión principal (partir, extender con un acto y volver a partir: la baja de las partes responde 409) y ya pasaba: queda para que no se rompa. El 24, una velocidad recortada antes de registrar el corrimiento, se agregó después y se vio en rojo quitando la parte del código que lo cubre.
- **El test al azar** (`src/http/kmDespuesDeCorrerAlAzar.test.ts`): 56 casos de semilla fija, unos 15 a 25 segundos según la máquina. Dos ramales iguales por caso; en uno se corre y después se opera, en el otro al revés, y se compara lo que se lee de todas las capas en nueve días repartidos antes, entre y después de los corrimientos. Hay tramos invertidos, descendentes, con hueco y corridos dos veces. Los km de cada orden los calcula el test sin usar `src/dominio`. Con otras cuatro semillas y 180 casos cada una también pasó; esas corridas no quedan en el repo.
- **Segunda revisión, independiente (2026-12-28):** encontró cinco puntos. Se reprodujeron en rojo por la ruta y se corrigieron el extremo que se confundía (1), los km de una sola numeración en lo publicado (2) y el tramo vuelto a incorporar (4), en `src/http/extremosDespuesDeCorrer.test.ts`. El pedazo de largo cero (3) no se alcanza por la ruta y queda en los límites. Se reforzaron los dos tests flojos (5): los km congelados por el acta y extender después de correr el inicio. El test al azar suma ocho casos de un segmento que antes cruzaba a otro tramo, y tarda casi lo mismo (un segundo más) porque ahora lee los días en paralelo; tres de los ocho fallaban con el código anterior, y con otras tres semillas y 25 casos por operación (525) pasó.
- **Verificación de esa vuelta:** en verde `pnpm lint`, `pnpm limites`, `pnpm trazabilidad`, los tipos del módulo y sus tests, salvo `actaDeTdP.test.ts` y `conformidades.test.ts`, que piden MinIO y no había en la máquina: los cubre el CI.
- **Tercera revisión, independiente (2026-12-28):** la corrección anterior había metido dos regresiones, que también pasaban en ramales donde nunca se corrió un tramo. Se vieron en rojo por la ruta (14 casos en `src/http/extremosDespuesDeCorrer.test.ts`) y se corrigieron:
  - **Los dos extremos a la vez.** Una versión anterior que compartía uno solo podía quedar con km que nadie pidió: con enero 10–20 y marzo 10–15, corregir marzo a 16–18 dejaba enero en 15–20 y no en 16–20.
  - **Al otro lado de un hueco.** Llevar entero un segmento de dos versiones daba 422.
  - **Cómo quedó.** Si en el ramal no se corrió nada, `decidirCorreccionEnCadaNumeracion` usa el camino de siempre. Si se corrió, la corrección va de una versión a la de al lado (`seguirCorreccion`), con los km leídos y los pedidos en la numeración del día en que se tocan. Reemplaza a la cuenta que sumaba y restaba vía, y `moverComo` pasa a ser `moverComoLaDeAlLado`: su test conserva los asserts y arma la llamada con una función propia.
  - **Test al azar.** Suma 16 casos de los dos extremos a la vez, con una versión anterior que comparte uno, los dos o ninguno, y con huecos. Además de comparar los dos órdenes, calcula cómo tiene que quedar la de antes, porque los dos podrían equivocarse igual. Ocho fallaban con el código anterior.
  - **Comprobación aparte, que no queda en el repo.** Sin corrimientos, el resultado o el error es idéntico al de `desarrollo` en 150.000 casos. Con corrimientos, unos 78.000 pedidos dieron lo mismo todos los días que corregir antes y correr después; los demás eran inválidos, no tenían un «antes» igual o dieron el 422 documentado (sin vía o en pedazos). Mira versiones cargadas antes de correr; las cargadas después están en los límites.
- **Verificación de la primera vuelta:** por separado y en verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y `modulos/red-ferroviaria` completo (127 archivos, 1316 tests). También `apps/api`, `apps/worker`, `apps/datos-de-prueba` y los módulos bienes, sucesos y ambiente (279 archivos): 48 se cortaron cuando se reinició la base de la máquina y pasaron al repetirlos. Cinco partes del código rotas a propósito hicieron fallar cada una al menos un test. La corrida completa con cobertura queda para el CI.
- **Revisión:** la hizo quien escribió el código, siguiendo los roles de revisor de código y de seguridad del plugin, porque en esta sesión no se pueden lanzar revisores aparte. Encontró dos cosas, corregidas: ningún test cubría una versión recortada antes de registrar el corrimiento (ahora sí), y el lugar de cada tramo al comparar la vía dependía del orden de lectura (ahora va por id). La lectura en contexto limpio es la segunda revisión, de arriba.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Después de corregir los km de un tramo, el mismo número de km es otra vía según la fecha. Ahora, al partir un segmento, corregirlo, cargarlo o importarlo, el sistema pasa los km a los de cada día. Antes comparaba los números tal como estaban guardados, y los días anteriores podían quedar con la clase de otra vía. Los controles que piden un acto también miran la vía y no el número. Al corregir el km de una punta, la corrección llega a los días de antes en los que el segmento terminaba en ese mismo punto de la vía, y el aviso a los demás módulos dice el km de cada época.
- **Por qué es sensible:** El Acta de Toma de Posesión congela la clase recibida de cada km a su fecha (contrato 5.4.2), y esa clase es la base para reclamar o defenderse por el estado de la vía (contrato 9.6.7). Además decide cuándo hace falta el acto para cambiar la clase exigida o subir la velocidad (contrato 9.6.7; anexo IV 5.2).
- **Qué mirar:** Al cargar o importar una capa con fecha anterior a una corrección de km, los km se toman como los de esa fecha, y al corregir o partir, como los de hoy. ¿Es así como los va a leer quien carga los listados del pliego y el relevamiento? Al corregir una punta mal cargada, ¿está bien que cambie también los días de antes, si el segmento terminaba en el mismo punto? Y si alguna línea ya tenía segmentos partidos o corregidos después de correr un tramo, ¿se revisaron antes de registrar el acta?
- **Si está mal:** Una clase recibida quedaría en km que no son los suyos y el acta la congelaría así; corregir la red después no cambia la copia congelada. En los controles, una velocidad mayor podría entrar sin su acto, o se pediría uno de más. Las versiones anteriores quedan guardadas, con su motivo y en la auditoría.
