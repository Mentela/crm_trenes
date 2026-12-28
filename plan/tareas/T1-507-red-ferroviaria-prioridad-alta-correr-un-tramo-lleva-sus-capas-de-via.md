---
id: T1-507
titulo: Red ferroviaria: prioridad alta: correr un tramo lleva sus capas de vía
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-434]
requisitos: [REQ-RED-003, REQ-RED-009, REQ-RED-010, REQ-RED-011]
requiere_humano: true
---

## Objetivo

Al corregir las progresivas de un tramo, la clase de vía, la velocidad, la carga por eje y la superestructura quedan en los km viejos, sin aviso ([T1-434](T1-434-red-ferroviaria-prioridad-alta-correr-un-tramo-no-deja-colgado-lo-que-tiene-encima.md)). La clase recibida es la base del 9.6.7 y el Acta de TdP la congela por km: quedaría la de otra parte de la vía. Tampoco se las puede mover antes, porque sus km solo se corrigen dentro de los tramos que rigen. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- El tramo y sus capas se corren juntos, en la misma transacción. Se mueve el número, no la vía, con la misma cuenta que usa T1-434 para los responsables. Vale también si el tramo se invierte.
- Un segmento que cubre más de un tramo se parte, y se mueve solo la parte del que se corre.
- Vale para todos los días en que rijan los km nuevos, también para los segmentos que empiezan o cambian después. La lectura a una fecha anterior sigue dando los km viejos.
- Lo congelado en un acta no se toca, con test.
- Si algo no se puede mover, responde 409 con la lista y no guarda nada.
- La auditoría dice los km de antes y de después de cada segmento.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Técnico 24.1.3; contrato 5.4.2 y 9.6.7; REQ-RED-003, REQ-RED-009, REQ-RED-010 y REQ-RED-011.

## Notas

- **Sensible, prioridad alta:** cambia qué clase recibida congela el acta.
- Mientras no esté, rige la instrucción de operación del [handoff](../handoff-cierre.md), sección c: corregir las progresivas antes de cargar las capas.
- Pedida por la sesión de revisión en la PR #520, 2026-12-25.
- **Qué se hizo:** `POST /red/correcciones/progresivas` corre el tramo y, en la misma transacción, los segmentos de las seis capas (clase, velocidad, carga por eje, superestructura, intervención y régimen) que lo cubren. La regla vive en `cambiarProgresivas`, así que vale también para quien lo llame sin la ruta. No hay migración ni ruta nuevas. Hay un evento nuevo, `red-ferroviaria.segmentos-de-capa-corridos`, sin el motivo ni quién lo hizo; todavía no lo usa nadie.
- **Plan seguido:** la decisión pura en `src/dominio/corrimientoDeCapas.ts` y la escritura en `src/aplicacion/corrimientoDeCapas.ts`. Lo que ya guardaba correcciones y particiones de segmentos pasó, sin cambiar lo que hace, de `capasDelInventario.ts` a `versionesDeSegmento.ts`, para usarlo desde los dos lados.
- **Un segmento que cubre más que el tramo** se parte como en T1-468, con toda su historia: los km menores siguen en el mismo segmento y los mayores van a uno nuevo. A una fecha anterior se leen los mismos km con los mismos valores, pero en dos partes.
- **Qué conserva:** el acto y la fecha de la clase exigida, el fundamento de la recibida, el autor de cada dato y la fila del listado. Los km nuevos quedan respaldados por el acto que corre el tramo.
- **Al invertir,** el segmento que cubre el tramo entero queda igual, sin versión nueva. La vía ascendente no pasa a llamarse descendente.
- **Cuándo responde 409,** con cada segmento como `segmentos-de-capa/9` en la lista de T1-434: un segmento que no es del tramo ocupa sus km nuevos, de cualquier capa o vía; un segmento cruza un hueco entre tramos y su otra parte quedaría empezando en un km sin tramo; o habría que partir un segmento de clase, velocidad, carga por eje o superestructura y la línea ya tiene su Acta de TdP confirmada.
- **Lo que un operador todavía no puede hacer:**
  - **Después del acta, correr un tramo que comparte un segmento con otro, o con un segmento que cruza un hueco.** Lo congelado se compara por el id de cada segmento, y la parte nueva quedaría fuera de esa comparación (la misma regla de T1-468). Hace falta otra tarea que diga de qué segmento salió cada parte al comparar. Antes del acta no pasa.
  - **Correr un tramo con un segmento de intervención o de régimen que cruza un hueco.** Esas dos capas no tienen ruta de corrección ni de baja; el 409 lo dice, con un test. La baja va en T1-514.
  - **Correr un tramo a km donde quedó un segmento de un tramo desafectado.** Un segmento no se da de baja: solo se le pueden corregir los km a los de algún tramo.
- **Qué sigue sin moverse:** lo que ya decía T1-434 (el punto que sigue dentro de algún tramo con un km que no es el suyo, las zonas, la jurisdicción, los desvíos, el eje y los límites de un patio).
- **REQ-RED-010 sigue `pendiente`:** pide también que un aumento de velocidad sin autorización se rechace, y eso no es de esta tarea. Los otros tres ya estaban hechos.
- **Límite: lo que se hace después de correr todavía no traduce los km.** Un segmento corrido tiene versiones con dos numeraciones, y las demás operaciones comparan los números tal como están guardados. Lo encontró la sesión de revisión, por las rutas. No lo resuelve esta tarea: va en otra, antes de la primera toma de posesión.

  | Qué se hace después de correr | Qué pasa |
  | --- | --- |
  | Partir el segmento y cargar la recibida de una parte | Los días anteriores al corrimiento quedan con la clase de otra vía. Un acta con una fecha anterior al corrimiento la congela |
  | Corregir el inicio de un segmento que empezaba después del corrimiento, para que empiece antes | Los días anteriores reciben los km nuevos, o responde 422 |
  | Cargar una capa con vigencia anterior al corrimiento | Queda en los km viejos también después |
  | Cargar una velocidad mayor donde hubo una menor, recortada como mal cargada | Entra sin el acto del anexo IV 5.2 |
  | Corregir un extremo como `mal-cargado` | No llega a la otra numeración o, si el número coincide, la cambia mal |
  | Cargar en km que antes eran de otro tramo, o corregir un inicio hacia adelante | Pide un acto que no corresponde |

  La segunda fila la crea esta tarea, porque antes las capas no se corrían. En la tercera y la cuarta, el error ya estaba.
- **Qué hacer mientras tanto:** partir los segmentos y cargar la clase recibida antes de correr el tramo. Si ya se corrió, cargar con vigencia desde el corrimiento, y no registrar un acta con una fecha anterior sin revisar las clases de ese día. La instrucción del handoff, sección c (corregir las progresivas antes de cargar las capas), se cambia en la próxima PR de plan; esta tarea no toca ese archivo.
- **Asserts que cambian en tests existentes:** ninguno. Ninguno exigía que las capas quedaran en los km viejos.
- **Tests agregados en la revisión:** el rechazo de un segmento de intervención; el orden de los dos eventos; y que no quede nada guardado si falla la auditoría o el evento de las capas.
- **Verificación:** los 25 tests por ruta de `correrCapasDeUnTramo.test.ts` se vieron en rojo antes del código. Después cambió uno de esos 25, el del segmento que se parte en tres: por la ruta no hay un caso que lo pida (el tramo entre dos vecinos no puede cambiar de largo), así que llama a `cambiarProgresivas` directo; su versión final no se vio en rojo. Después de cada caso se busca en la base, para todos los días desde el cambio, un segmento sobre km sin tramo o dos encimados en la misma capa y vía. Ocho partes del código rotas a propósito hicieron fallar cada una al menos un test. Por separado y en verde: lint, tipos, límites, trazabilidad, `modulos/red-ferroviaria` y `apps/api` completos (142 archivos, 1407 tests). La corrida completa con cobertura queda para el CI.
- **Sin probar:** un acta preparada y sin confirmar mientras se corre el tramo. Por lectura del código, confirmarla responde 409 `red-cambiada` si cambió lo que rige ese día; no hay un test con capas corridas. Tampoco se probó con `cambiarClaseDeVia` a la vez, que no tiene ruta: las filas se bloquean, pero ningún test lo muestra.
- **Revisión:** primero la hizo quien escribió el código, sin hallazgos graves. Después lo leyeron revisores en contexto limpio sobre `387382b`, tampoco con hallazgos graves, y encontraron uno medio que se corrigió: el 409 decía que al segmento que no se puede partir había que corregirle los km. Con el acta confirmada eso lo recorta, el resto ya no se puede cargar y la vía del tramo vecino queda sin clase. Ahora el mensaje dice que no se recorte, con un test por la ruta visto en rojo antes. Nada impide recortarlo igual con `correcciones/segmentos-de-capa`: ya se podía antes de esta tarea.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Al corregir los km de un tramo, su clase de vía, su velocidad, su carga por eje, su superestructura, su intervención y su régimen pasan a los km nuevos en la misma operación. Antes quedaban en los km viejos sin aviso. Si un segmento cubre también otro tramo, se parte y se mueve solo la parte del que se corre. Si alguno no se puede mover, el sistema lo rechaza con la lista y no guarda nada.
- **Por qué es sensible:** La clase recibida es la base para reclamar o defenderse por el estado de la vía (contrato 9.6.7), y el Acta de Toma de Posesión la congela con el km que tiene ese día (contrato 5.4.2). Este cambio decide qué clase queda en cada km.
- **Qué mirar:** Después de correr un tramo, partir un segmento, corregirlo o cargar uno con una fecha anterior todavía no pasa los km de una numeración a la otra, y puede dejar en los días anteriores la clase de otra vía. Hay una tarea para eso: ¿está hecha antes de la primera toma de posesión? Además, con el acta confirmada, un tramo que comparte un segmento de clase con el de al lado no se puede correr; la sesión de revisión lo aceptó para la primera toma de posesión, porque no se pierde nada.
- **Si está mal:** Una clase recibida quedaría en km que no son los suyos y el acta la congelaría así (también si el acta lleva una fecha anterior al corrimiento y después se partió el segmento); corregir la red después no cambia la copia congelada. Si rechazara de más, el tramo y sus capas siguen juntos en los km viejos. Los km de antes quedan guardados y en la auditoría, segmento por segmento.
