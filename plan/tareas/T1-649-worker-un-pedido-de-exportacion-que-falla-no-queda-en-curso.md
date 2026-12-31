---
id: T1-649
titulo: Worker: un pedido de exportación que falla con la auditoría ocupada no queda en curso
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-640]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Si una exportación falla y tampoco se puede anotar que falló, porque la auditoría está ocupada ([T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md)), solo lo dice el log y el pedido queda «en curso» hasta que lo levanta la tarea que cierra los pedidos sin terminar.

## Criterio de aceptación

Tests vistos en rojo antes.

- Si `fallar()` no pudo por `auditoria-ocupada`, el trabajo se reintenta y el pedido termina «fallido», también con la cadena rota o el trabajo vencido. En el último intento, `fallar()` prueba unas pocas veces antes de rendirse.
- **Con la auditoría ocupada al marcarla lista, se reintenta solo ese paso** antes de borrar el paquete ya subido. Hoy, por lo que se leyó en el código, lo borra y genera todo de nuevo (test).
- Un pedido no queda anotado dos veces como fallido ni se exporta de nuevo por esto.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-011 y REQ-PLA-003; técnico 9.2.6
- `apps/worker/src/exportacion/exportacionCompleta.ts` (`fallar`)

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- La encontró la revisión de la PR #641, 2026-12-30.
- Ajustada el 2026-12-31 por [T2-112](T2-112-plan-seguimientos-de-las-pr-641-a-667.md): suma el reintento de «marcarla lista» (revisión de la PR #641).

### Lo hecho (2026-12-31)

Todo en `apps/worker/src/exportacion/exportacionCompleta.ts`. No hizo falta tocar `modulos/exportacion` ni `plataforma/`.

- **Marcarla lista:** con el paquete ya subido se reintenta solo ese paso, siete veces en menos de 2 minutos (`ESPERAS_PARA_MARCARLA_LISTA_MS`: 2, 4, 8, 16, 30 y 30 s, más los 2 s de cada intento). No se genera ni se sube de nuevo. Agotados, o si el trabajo vence o el worker se apaga mientras espera, borra el paquete y sigue como antes.
- **Anotar que falló:** si no se pudo y queda otro intento del trabajo, el intento falla y el siguiente **solo lo anota**, con el mismo motivo. En el último intento prueba cuatro veces en unos 22 s (`ESPERAS_PARA_ANOTAR_LA_FALLA_MS`: 2, 4 y 8 s) y, si no se pudo, queda en el log y lo cierra la tarea diaria.
- Si el trabajo **venció** prueba esas cuatro veces en cualquier intento.
- Si el apagado ya cortó el trabajo no insiste: quedan 5 s hasta que el proceso se cierra. Es como hoy.
- **La carpeta con los CSV en claro se borra antes de anotar la falla**, en todos los casos (Ley 25.326, art. 9). El `catch` solo decide el motivo, el `finally` borra y recién después se llama a `fallar()`. Si la carpeta no se puede borrar, queda en el log y el pedido igual se anota fallido.
- Cualquier otro error sigue como antes: no se reintenta ninguno de los dos pasos (tests).
- **Dos corridas del mismo pedido no lo marcan a la vez:** el pedido se bloquea y solo pasa a `listo` una vez. La otra recibe un 409 y borra su paquete (test con las dos esperando juntas).

**Las copias.** Mientras espera, el log ya nombra la clave y la versión del paquete. Si el proceso muere ahí, esa copia queda en el almacén hasta que la vence su ciclo de vida (`ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS`, en los días siguientes). Antes podía pasar lo mismo si moría justo entre subir y marcar; ahora esa ventana llega a 2 minutos y queda anotada. Los archivos en claro del disco no esperan a la auditoría en ningún caso: se borran apenas se subió el paquete y, si algo falló, antes de anotarlo. Solo siguen si ese borrado falla: queda en el log, se vuelve a intentar al terminar y, si tampoco se puede, los borra la limpieza de restos.

**Qué queda sin cubrir:**

- El motivo que falta anotar está en la memoria del proceso. Si el siguiente intento lo toma otro worker, o el mismo reiniciado, la cadena rota se vuelve a encontrar antes de exportar nada, pero **un trabajo vencido se exporta otra vez**, como antes. Hace falta que la auditoría siga ocupada más de 22 s justo al vencer las 6 h. Guardarlo fuera del proceso pide tocar la cola o `modulos/exportacion`: si se quiere, va en otra tarea.
- Un paquete que no se pudo borrar queda anotado en el log con su clave, como antes. No genera un aviso del ADR 0024, que hoy es solo para restos en el disco.

**Tests:** `auditoriaOcupada.test.ts`, 16, con la auditoría tomada de verdad por otra conexión, el pedido avanzado con `crm_app` y la cola real con `crm_worker`. Contra el código anterior fallaron 11 de los primeros 15; los otros cuatro cuidan lo que no tiene que cambiar. El 16 (vencido, en cualquier intento) se escribió después, junto con su cambio, y se vio en rojo sacando ese cambio. Uno mata el proceso con `SIGKILL` mientras espera y comprueba que la tarea de cierre deja el pedido `fallido`. Ningún assert existente cambió.

**Corrección de la revisión (2026-12-31).** Con el trabajo vencido o la cadena rota, `fallar()` se llamaba sin esperarla dentro del `catch`. Si fallaba por la auditoría antes de que terminara el borrado de la carpeta, nadie atendía esa promesa y el worker se cerraba con los CSV a medio borrar. Un `return await` no alcanzaba: los dejaba en claro mientras se insiste, unos 22 s; así pasaba en el último intento, que ya esperaba. Cinco tests más en el mismo archivo (21 en total), con el borrado controlado desde el test:

- Vencido y con la cadena rota, con el borrado más lento que `fallar()`: en rojo contra el código anterior, por la promesa sin atender.
- Los CSV ya no están mientras se espera a la auditoría: en el último intento, en rojo contra el código anterior; vencido, en rojo contra la variante con `return await`.
- Si no se puede borrar la carpeta, el pedido igual queda fallido y se avisa. Cuida lo que ya andaba: contra el código anterior no fallaba.

Los 16 anteriores no cambiaron. El archivo ahora pasa `rm` por un doble que por omisión es el de siempre, como `motivoDeLaFalla.test.ts`.

**Verificación de la corrección:** `apps/worker` entero (601 tests, Node 24, dos procesos), lint y tipos de `apps/worker`, límites y trazabilidad, en verde.

**Segunda corrección de la revisión (2026-12-31).** Con el paquete ya subido, la carpeta en claro (los CSV y `paquete.tar`) seguía en el disco mientras se esperaba para marcarla lista, y si el proceso moría ahí quedaba entre 6 y 7 h. Ahora se borra apenas termina la subida: nada la vuelve a leer después (el manifiesto, el tamaño y las huellas ya se calcularon). Si ese borrado falla, queda en el log, la exportación sigue y el `finally` lo vuelve a intentar. Si salió bien, no se repite.

Dos tests más (23 en total), vistos en rojo contra el código anterior: mientras espera no queda ninguna carpeta y se borra una sola vez; y, si ese primer borrado falla, la exportación igual queda lista, se avisa una vez y la carpeta se borra al terminar. Cambió el final de un test de esta misma PR, el que mata el proceso con `SIGKILL` mientras espera: borraba a mano la carpeta que quedaba, sin exigir nada, y ahora exige que no haya quedado ninguna (también visto en rojo). Los demás no cambiaron.

**Verificación de la segunda corrección:** `apps/worker/src/exportacion` entero (273 tests en 15 archivos, Node 24, dos procesos), lint, tipos de `apps/worker`, límites y trazabilidad, en verde.

**Verificación (primera versión):** `apps/worker` y `modulos/exportacion` enteros (847 tests, Node 24, dos procesos), lint, tipos de `apps/worker`, límites y trazabilidad, en verde. La corrida completa queda para el CI.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** Una exportación completa ya generada y subida se perdía si, al anotarla como lista, la auditoría estaba ocupada más de 2 segundos: se borraba y se generaba todo de nuevo. Ahora se reintenta solo ese paso durante casi 2 minutos. Y una exportación que falló y no se pudo anotar por lo mismo ya no queda figurando «en curso»: el intento siguiente solo la anota como fallida, sin exportar de nuevo. Los archivos en claro se borran del disco apenas se subió el paquete o, si la exportación falló, antes de anotarlo: nunca esperan a la auditoría.
- **Por qué es sensible:** El paquete lleva los datos de toda la concesión, también los personales (técnico 9.2.6; Ley 25.326, art. 9). Este cambio alarga hasta 2 minutos el tiempo en que hay una copia subida que el pedido todavía no nombra. Los archivos en claro del disco del worker no esperan ese tiempo; si no se pudieron borrar, queda en el log y se vuelve a intentar al terminar.
- **Qué mirar:** Si el worker se corta de golpe en esos 2 minutos, la copia queda en el almacén hasta que vence sola, en los días que fija la configuración, y su nombre queda en el log. ¿Alcanza con eso, o tiene que llegarle un aviso a quien opera? ¿Está puesta en producción la regla que vence las exportaciones?
- **Si está mal:** Los tiempos de espera son dos listas en un solo archivo. Si se vuelve atrás, regresa lo de antes: la exportación se genera de nuevo, o el pedido queda «en curso» hasta que lo cierra la tarea diaria. No cambia ningún dato guardado ni qué lleva el paquete.
