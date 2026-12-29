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
- **Cómo quedó.** Las lecturas del ramal (`GET /red/segmentos-de-capa`, `/red/ficha` y `/red/tramos/:tramoId`) devuelven `numeracion`, que cambia cada vez que se corre un tramo, y el pedido con km la manda. Si no es la de ahora, 409 `numeracion-concurrente` y no se guarda nada. Si falta, también, salvo que en el ramal nunca se haya corrido un tramo: el ejemplo, mandado como hoy, da 409. No cambian las reglas de qué versión se corrige.
- **Por qué no alcanza el `versionId`.** El 409 `segmento-concurrente` que ya había mira solo la versión. Darle otra al segmento que cubre el tramo entero resolvía el ejemplo, pero no un pedido que extiende un segmento sobre el tramo de al lado, corrido entre la lectura y el pedido: ese segmento no se toca. Además agregaba filas que mira la regla de T1-517 y T1-556.
- **Las escrituras que leen km, y qué se hizo con cada una:**

  | Escritura | En qué numeración lee los km | Qué se hizo |
  | --- | --- | --- |
  | Corregir un segmento, `mal-cargado` o `cambio` | La de hoy, la de los últimos días de la versión o la de `vigenteDesde` | 409 si trae `kmDesde` o `kmHasta`; sin km, igual que antes |
  | Partir un segmento de clase | Igual | 409 |
  | Cargar un segmento | La de `vigenteDesde` | 409. Si además el km no es de ningún tramo, el 422 de siempre |
  | Asignar un responsable | La de `vigenteDesde` | Igual que al cargar un segmento |
  | Corregir el km de una estación | La de `vigenteDesde` | 409 |
  | Corregir los datos de un paso a nivel o de una obra de arte | La de los días que se corrigen | 409 si trae `km` |
  | Corregir las progresivas de un tramo | La de hoy | 409: un segundo corrimiento parte de lo que dejó el primero |
  | Importar los listados, el anexo III y los activos lineales; cargar estaciones, límites y ejes | La de `vigenteDesde` | Nada: los km salen de un documento y no de una lectura. Límite en `SPEC.md` |
  | Dar de baja un límite mal cargado, también con otro en su lugar | Los km con que se cargó el límite, que no se corre con los tramos | Nada |
  | Corregir o incorporar una fila del listado de ramales | Los de la planilla: definen el tramo, no lo corren | Nada. Sacar un tramo que se había corrido sí cambia la numeración |
  | Cargar la clase recibida, corregir el inicio, dar de baja un segmento, cambiar la situación | No reciben km | Nada |

- **Nadie más manda estos pedidos:** las pantallas de la red solo leen y `apps/datos-de-prueba` no corre tramos. No se tocó otro módulo ni `apps/web`. Una pantalla que corrija km tiene que devolver la `numeracion`.
- **Los dos a la vez.** El test retiene el candado de la línea, espera en `pg_locks` a que los dos pedidos lo estén esperando y lo suelta, en los dos órdenes, para corregir y para partir. Si la corrección llega antes, se guarda y se corre con el tramo; si llega después, 409.
- **Los pasos de un 422** se mandan uno tras otro con la `numeracion` leída una sola vez: corregir no la cambia.
- **Visto en rojo** contra `desarrollo` (cafb7f18): de los 16 tests de `src/http/pedidosConNumeracionVieja.test.ts`, por ruta y con `crm_app`, fallan 14. En 13 el pedido armado antes de correr el tramo daba 201 y se guardaba; el otro pide que las lecturas digan la `numeracion`. Los dos que ya pasaban son el pedido sin km y los pasos de un 422.
- **Un test existente cambió, porque la tarea lo pide.** `correrCapasDeUnTramo.test.ts`, «correr el mismo tramo dos veces a la vez»: exigía 201 y 422, y exige 201 y 409. El segundo pedido se armó con los km de antes del primero. Lo demás que exige, que las capas se corran una sola vez, queda igual.
- **El entorno de los tests** (`entorno.test-utils.ts`) agrega la `numeracion` de ahora a los pedidos con km que no la dicen, como quien acaba de leer: sin eso daban 409 unos 250 tests de ramales con un tramo corrido. Ningún otro assert cambió. El test nuevo la manda siempre a mano o la saca a propósito.
- Sin migración.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Cuando la AC cambia los km de un tramo, el mismo número pasa a ser otro punto de la vía. Si una persona leía los km, otra corría el tramo y la primera mandaba después su corrección, el sistema la tomaba con los km nuevos y quedaba en otra vía, sin avisar. Ahora la rechaza, no guarda nada y pide volver a leer. Vale para corregir, partir y cargar segmentos de las capas de la vía, para los responsables, y para corregir el km de estaciones, pasos a nivel y obras de arte y las progresivas de un tramo.
- **Por qué es sensible:** El Acta de Toma de Posesión congela la clase y el estado de cada km a su fecha (contrato 5.4.2). Esa copia es la defensa del concesionario por el estado en que recibió la vía (contrato 9.6.7).
- **Qué mirar:** ¿Está bien pedir que se vuelva a leer cuando se corrió cualquier tramo del ramal, aunque sea otro que el que se corrige? ¿Alcanza con avisar, sin controlarlo, que un listado o un anexo con los km viejos se carga con una fecha posterior al cambio de km?
- **Si está mal:** Si dejara pasar un pedido viejo, unos días quedarían con los datos de otra vía, y un acta registrada después los congelaría así. Lo ya congelado no cambia. Si rechazara de más, hay que volver a leer y mandar de nuevo: no se pierde nada.
