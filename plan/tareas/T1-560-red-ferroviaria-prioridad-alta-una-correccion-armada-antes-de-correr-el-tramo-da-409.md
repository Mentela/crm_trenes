---
id: T1-560
titulo: Red ferroviaria: prioridad alta: una corrección armada antes de correr el tramo da 409
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-556]
requisitos: [REQ-RED-010, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Si un segmento cubre un tramo entero, su `versionId` no cambia al invertir el tramo. Quien leyó los km antes manda la corrección en la numeración vieja y el sistema la toma en la de hoy. Apareció con [T1-517](T1-517-red-ferroviaria-prioridad-alta-despues-de-correr-un-tramo-los-km-se-comparan-en-una-misma-numeracion.md): antes esos días quedaban bien. **Tiene que estar antes de la primera toma de posesión y antes de cargar la red real.**

## Criterio de aceptación

- El ejemplo da 409 y no guarda nada: tramo 0-10, A lee, B lo invierte desde el 01-05, A manda `mal-cargado` con `kmHasta` 7. Hoy da 201 y hasta el 01-05 queda 3 a 10, cuando se pidió 0 a 7.
- Vale también al partir, y para toda escritura que lea los km en la numeración de hoy. La nota lista cuáles son y qué se hizo con cada una.
- Quien vuelve a leer y manda el pedido con los km de hoy, puede guardarlo.
- Test de los dos pedidos a la vez: el corrimiento y la corrección.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; anexo IV 5.2; REQ-RED-010 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #543, 2026-12-28.
- **Cómo quedó.** Las lecturas con km (`GET /red/segmentos-de-capa`, `/red/ficha` y cada versión de `/red/tramos/:tramoId`) devuelven `numeracion`, la de las progresivas de los km que devuelven, a su fecha, y el pedido con km la manda. La escritura la compara con la del día en cuyas progresivas toma los km. Si no es esa, 409 `numeracion-concurrente`, no se guarda nada y el error dice a qué fecha leer. Si falta, también, salvo que en el ramal nunca se haya corrido un tramo: el ejemplo, mandado como hoy, da 409. No cambian las reglas de qué versión se corrige.
- **Qué dice la `numeracion`.** El último cambio que corrió un tramo del ramal (o que sacó uno corrido) y, si a la fecha leída ya regía alguno, desde cuándo rige el último. Cualquier corrimiento registrado después de leer la cambia, rija desde cuando rija, y las fechas con otras progresivas tienen otra.
- **Corregido en esta PR después de una revisión.** En f56523d5 la `numeracion` era una sola para todas las fechas: la lectura del 30-04, con los km de antes, traía la de ahora, y el pedido armado con ella pasaba y se guardaba en otra vía (201, y el 30-04 quedaba 3 a 10 cuando se pidió 0 a 7). Ahora esa lectura da 409 al corregir lo mal cargado y al partir, y sigue sirviendo para un `cambio` con `vigenteDesde` en esa numeración. En `/red/tramos/:tramoId` pasó de una para todo el tramo a una por versión. **La descripción de la PR #609 no se puede editar y dice lo anterior: vale esta nota.**
- **Por qué no alcanza el `versionId`.** El 409 `segmento-concurrente` que ya había mira solo la versión. Darle otra al segmento que cubre el tramo entero resolvía el ejemplo, pero no un pedido que extiende un segmento sobre el tramo de al lado, corrido entre la lectura y el pedido: ese segmento no se toca. Además agregaba filas que mira la regla de T1-517 y T1-556.
- **Las escrituras que leen km, y qué se hizo con cada una:**

  | Escritura | Con qué progresivas toma los km, y a qué fecha hay que leerlos | Qué se hizo |
  | --- | --- | --- |
  | Corregir un segmento con `cambio` | Las de `vigenteDesde` | 409 si trae `kmDesde` o `kmHasta` y se leyeron con otras; sin km, igual que antes |
  | Corregir un segmento como `mal-cargado` | Las de hoy; si la versión ya terminó, las de sus últimos días | Igual |
  | Partir un segmento de clase | Las de hoy; si la versión ya terminó, las de sus últimos días | 409 |
  | Cargar un segmento | Las de `vigenteDesde` | 409. Si además el km no es de ningún tramo, el 422 de siempre |
  | Asignar un responsable | Las de `vigenteDesde` o, si falta, las de la fecha del acto | Igual que al cargar un segmento |
  | Corregir el km de una estación | Las de `vigenteDesde` | 409 |
  | Corregir los datos de un paso a nivel o de una obra de arte | Con `cambio`, las de `vigenteDesde`; como `mal-cargado`, las de hoy o, si ese km ya no rige, las de sus últimos días | 409 si trae `km` |
  | Corregir las progresivas de un tramo | Las de hoy: la `numeracion` de la última versión del tramo | 409: un segundo corrimiento parte de lo que dejó el primero |
  | Importar los listados, el anexo III y los activos lineales; cargar estaciones, límites y ejes | Las de `vigenteDesde` | Nada: los km salen de un documento y no de una lectura. Límite en `SPEC.md` |
  | Dar de baja un límite mal cargado, también con otro en su lugar | Los km con que se cargó el límite, que no se corre con los tramos | Nada |
  | Corregir o incorporar una fila del listado de ramales | Los de la planilla: definen el tramo, no lo corren | Nada. Sacar un tramo que se había corrido sí cambia la numeración |
  | Cargar la clase recibida, corregir el inicio, dar de baja un segmento, cambiar la situación | No reciben km | Nada |

- **Siempre queda una lectura que sirve:** leer a la fecha que dice el 409 da la `numeracion` que se acepta. No se encontró ningún pedido legítimo que quede sin ella. Se rechaza de más en dos casos, y alcanza con volver a leer: si se corrió otro tramo del ramal que el que se corrige, y si las progresivas fueron y volvieron a las mismas entre las dos fechas.
- **Límites que quedan** (en `SPEC.md`). El km de una estación, un paso o una obra es un solo número para todos sus días y no se corre con el tramo: el control mira con qué progresivas se leyó, no que sea el mismo punto en las otras. En la ficha por coordenada, el `km` sale del eje, que no se corre con los tramos: hasta que se carga el nuevo puede ser el de antes, y la `numeracion` no lo nota.
- **Nadie más manda estos pedidos:** las pantallas de la red solo leen y `apps/datos-de-prueba` no corre tramos. No se tocó otro módulo ni `apps/web`. Una pantalla que corrija km tiene que devolver la `numeracion`.
- **Los dos a la vez.** El test retiene el candado de la línea, espera en `pg_locks` a que los dos pedidos lo estén esperando y lo suelta, en los dos órdenes, para corregir y para partir. Si la corrección llega antes, se guarda y se corre con el tramo; si llega después, 409.
- **Los pasos de un 422** se mandan uno tras otro, cada uno con la `numeracion` de su lectura: corregir no la cambia. Si el paso nombra una versión por un día con otras progresivas que las que se toman, el 409 dice a qué fecha leer y el paso se manda igual con esa `numeracion`.
- **Visto en rojo.** Contra `desarrollo` (cafb7f18), 14 de los 16 tests con que se abrió la PR. Contra f56523d5, 21 de los 31 que tiene ahora `src/http/pedidosConNumeracionVieja.test.ts`, por ruta y con `crm_app`: la víspera con los segmentos y con la ficha, al corregir y al partir; cada una de las otras escrituras con la fecha que no es; dos corrimientos de fechas distintas; uno que todavía no rige (por el caso de uso: la ruta no admite una fecha futura); una versión cerrada con otra numeración que hoy; y los pasos de un 422 a los dos lados de un corrimiento. El de un corrimiento registrado después con fecha anterior ya pasaba.
- **Lo que no cambió.** Se corrieron los tests del módulo sobre f56523d5 y sobre este cambio y se compararon todos los pedidos y respuestas de las rutas, 14.734, de ellos 4.760 escrituras, sin la `numeracion`: dan lo mismo, salvo quién llega primero en los tests de dos pedidos a la vez, el enlace firmado al PDF del acta, que es otro cada vez, y el texto del 409.
- **Un test de esta misma PR cambió, porque fijaba el error.** «correr un tramo de un ramal no toca la numeración de otro» exigía que la lectura del 30-04 y la de hoy dijeran la misma `numeracion`, y que `/red/tramos/:tramoId` trajera una sola. Ahora exige que sean distintas, que dos fechas con las mismas progresivas digan la misma, y que cada versión del tramo traiga la suya.
- **Un test existente cambió, porque la tarea lo pide.** `correrCapasDeUnTramo.test.ts`, «correr el mismo tramo dos veces a la vez»: exigía 201 y 422, y exige 201 y 409. El segundo pedido se armó con los km de antes del primero. Lo demás que exige, que las capas se corran una sola vez, queda igual.
- **El entorno de los tests** (`entorno.test-utils.ts`) agrega la `numeracion` a los pedidos con km que no la dicen: lee `/red/segmentos-de-capa` a la fecha en que los pide el test (`vigenteDesde`, hoy o el último día de la versión) y manda la que vino. Sin eso daban 409 unos 250 tests de ramales con un tramo corrido. Ningún otro assert cambió. El test nuevo la manda siempre a mano o la saca a propósito.
- Sin migración.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Cuando la AC cambia los km de un tramo, el mismo número pasa a ser otro punto de la vía. Si una persona leía los km, otra corría el tramo y la primera mandaba después su corrección, el sistema la tomaba con los km nuevos y quedaba en otra vía, sin avisar. Lo mismo pasaba si leía los km de una fecha anterior al cambio. Ahora la rechaza, no guarda nada y dice a qué fecha hay que volver a leer. Vale para corregir, partir y cargar segmentos de las capas de la vía, para los responsables, y para corregir el km de estaciones, pasos a nivel y obras de arte y las progresivas de un tramo.
- **Por qué es sensible:** El Acta de Toma de Posesión congela la clase y el estado de cada km a su fecha (contrato 5.4.2). Esa copia es la defensa del concesionario por el estado en que recibió la vía (contrato 9.6.7).
- **Qué mirar:** ¿Está bien pedir que se vuelva a leer cuando se corrió cualquier tramo del ramal, aunque sea otro que el que se corrige? ¿Alcanza con avisar, sin controlarlo, que un listado o un anexo con los km viejos se carga con una fecha posterior al cambio de km?
- **Si está mal:** Si dejara pasar un pedido viejo, unos días quedarían con los datos de otra vía, y un acta registrada después los congelaría así. Lo ya congelado no cambia. Si rechazara de más, hay que volver a leer y mandar de nuevo: no se pierde nada.
