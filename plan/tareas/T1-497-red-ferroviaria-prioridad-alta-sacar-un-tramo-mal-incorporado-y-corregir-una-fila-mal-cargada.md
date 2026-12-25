---
id: T1-497
titulo: Red ferroviaria: prioridad alta: sacar un tramo mal incorporado y corregir una fila mal cargada
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-433]
requisitos: [REQ-RED-004, REQ-RED-007]
requiere_humano: true
---

## Objetivo

Al dar de baja un límite mal cargado se pueden incorporar las filas del listado que habían quedado afuera ([T1-433](T1-433-red-ferroviaria-prioridad-alta-dar-de-baja-un-limite-de-la-concesion-mal-cargado.md)). Si una se incorporó por error, no hay ruta para sacarla. Tampoco la hay para corregir una fila del listado mal cargada. **Tiene que estar antes de la primera toma de posesión:** lo que congela el acta no se edita.

## Criterio de aceptación

- Hay una ruta para sacar un tramo incorporado por error.
- Hay una ruta para corregir una fila mal cargada, también si cruza otro límite que vale.
- De dos filas superpuestas entra la que se cargó primero. Se puede elegir la otra.
- Si después de la baja se importó otra vez el listado y entró un tramo que cruza el km del límite, se puede llegar a volver a cargar ese límite. Hoy responde 409 `tramo-cruza-limite` y no hay salida.
- Solo antes del acta, con motivo y sin borrar nada: queda qué decía y quién lo cambió. Con un acta pendiente responde 409.
- Repetir la importación no deshace lo corregido ni lo duplica.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; circular 5, C62; REQ-RED-004 y REQ-RED-007.

## Notas

- **Sensible, prioridad alta:** cambia qué se congela con el acta.
- [T1-434](T1-434-red-ferroviaria-prioridad-alta-correr-un-tramo-no-deja-colgado-lo-que-tiene-encima.md) trata otra cosa: qué pasa con lo que un tramo tiene encima cuando se corre. Conviene hacerla antes.
- Pedida por la sesión de revisión en la PR #513, 2026-12-25.
- **Qué se hizo:** tres rutas de la carga inicial, con motivo, para el concesionario con alcance sobre el ramal, y migración `0027`.
  - `POST /red/carga-inicial/bajas-de-tramos` saca un tramo incorporado por error. Deja de contar a toda fecha y sigue en la base con quién lo sacó y por qué.
  - `POST /red/carga-inicial/incorporaciones-de-filas` hace entrar una fila cargada que no tiene tramo. Sirve para elegir la otra de dos superpuestas (`enLugarDe`) y para deshacer una baja.
  - `POST /red/carga-inicial/correcciones-de-filas` corrige una fila. Lo que decía queda y cada corrección se agrega aparte. Si cambian el ramal, los km o la situación y tenía tramo, ese tramo sale y entra otro con otro `tramoId`.
- **Plan seguido:** reglas en `src/dominio/filasDelListado.ts` y `src/dominio/elementosEncima.ts`; lectura de las filas como valen hoy en `src/aplicacion/filasDelListado.ts` (la usan la importación y la baja de un límite); casos de uso en `src/aplicacion/tramosMalCargados.ts`; tests por ruta en `src/http/tramosYFilasMalCargados.test.ts`.
- **El límite que el tramo cruza:** se corrige la fila hasta el km del límite, o se saca el tramo, y el límite se vuelve a cargar con `volverACargar`. Si más allá hay estaciones u obras, frenan la baja del tramo, y el tramo frena el límite: por eso los dos pedidos aceptan `limite`, que se carga en la misma transacción.
- **Lo que tiene encima:** 409 `tramo-con-elementos-encima` con la lista, todos los días en que el tramo regía, si queda sin tramo una parte de una asignación o de un segmento de capa, una estación, un paso o una obra. Al elegir otra fila o corregirla se mira igual, con el tramo nuevo ya puesto. Sin nombres.
- **Decisiones tomadas, por lo conservador:**
  - Un tramo que entró por un acto, que ya se desafectó o que estuvo en un pedido de desafectación, aunque el Concedente lo haya rechazado, no se saca por acá (409).
  - Si después de cargarlo se le cambiaron las progresivas o la situación, hay que mandar `descartarCambios`: el tramo nuevo no los hereda.
  - El motivo no va en los eventos. Queda en `cambios` y en la auditoría en texto claro, como los demás (T1-500); la ayuda de las rutas dice que no hace falta nombrar a nadie.
  - Sin acta, pero con una pendiente, solo frenan estas tres rutas; las demás de la carga inicial siguen como estaban.
- **Qué queda sin cubrir:**
  - Una fila que la importación rechazó no está guardada, así que no se corrige ni se elige (404): se arregla la planilla, o se saca el tramo con que se superpone, y se importa otra vez. Si ese tramo tiene algo encima que quedaría sin tramo, la salida es corregir su fila con los datos de la otra.
  - Un responsable, un paso o una capa que de verdad está en los km que sobran frena, y hoy no hay ruta para darlos de baja (T1-422 pide la de los responsables). Lo mismo una estación o una obra que no queda más allá de un límite.
  - No se miran las zonas, la jurisdicción, los desvíos, los otros activos, el eje ni los límites de un patio, ni lo que otros módulos guardan con el `tramoId`: nadie consume todavía los eventos nuevos.
  - Un límite cargado después del listado sigue sin sacar solo los tramos de más allá: se sacan de a uno.
  - No hay pantalla.
- **Asserts que cambian en tests existentes:** uno, `src/http/cargaInicial.test.ts`, «el OpenAPI documenta cada ruta que escribe». Exigía la lista exacta de rutas que escriben; ahora exige la misma más las tres nuevas.
- **Verificación:** los 22 primeros tests por ruta se vieron en rojo porque las rutas no existían (404). Parte del código (la migración, la lectura de filas y el control de lo que tiene encima) ya estaba escrita cuando se corrieron, así que ese rojo no prueba por sí solo cada regla. Por eso se rompieron a propósito quince partes: trece hicieron fallar al menos un test, y para las otras dos (la situación de un tramo sacado y el pedido de desafectación) se agregó el que faltaba. En verde y por separado: lint, tipos, límites, trazabilidad, `modulos/red-ferroviaria` completo (118 archivos, 1128 tests) y `red.spec.ts` de Playwright (20). No se corrieron los demás módulos, `apps/` ni la cobertura: quedan para el CI.
- **Revisión:** la primera la hizo quien escribió el código, con las listas de los revisores de código y de seguridad. Encontró que la importación había dejado de distinguir «U2» de «u2» en una fila ya cargada; se corrigió con su test. Después lo leyeron dos revisores en contexto limpio, uno de código y uno de seguridad, sobre `aaa6b1d`, y el de código otra vez sobre la corrección (`f020051`).
- **Corrección de la revisión independiente (PR #527):** al elegir una fila en lugar de dos o más tramos con distinta vigencia, no se miraba el día en que empezó el más nuevo, y una estación, un paso o una obra que ya regían de antes podían quedar sin tramo (201 en vez de 409). Ahora se mira el día en que empezó cada tramo que sale, con un test por la ruta que se vio en rojo antes de corregir. Después de la corrección, `pnpm verificar` completo en verde (586 archivos, 8947 tests, con cobertura).
- **Otras correcciones de esa revisión, de gravedad baja:** al repetir la importación, una fila corregida que nunca tuvo tramo les ocupaba los km a las demás del archivo, y una que ya no se superponía seguía saliendo como superpuesta. El error estaba en el informe y en que una fila nueva podía no entrar. Tres tests por la ruta, vistos en rojo antes; `modulos/red-ferroviaria` completo en verde (118 archivos, 1132 tests). Se precisó además cómo se deshace, en «Para la revisión final».
- **Correcciones de la sesión de revisión (PR #527), de gravedad baja:**
  - La base rechaza reabrir un tramo sacado, con otra versión o cambiándole hasta cuándo rige. Ninguna ruta lo hacía.
  - Dar de baja un límite no trae de vuelta un tramo sacado, pero ahora nombra la fila en `filasQueNoEntran`, con el motivo `fila-sin-tramo` y cómo incorporarla. Antes la respuesta no decía nada y lo que hubiera en esos km quedaba sin tramo.
  - Al repetir la importación, una fila con el tramo sacado que hoy está más allá de un límite sale «fuera de la concesión», como dice `SPEC.md`, y no rechazada.
  - Tests para reglas que se podían romper sin que nada fallara: vale la última corrección, el evento de incorporar una fila no lleva el motivo y la auditoría sí, el ramal nuevo es de la misma línea, y algo puede quedar sin tramo recién el día en que termina un límite o empieza un segmento de capa. Se rompieron a propósito trece partes: doce hicieron fallar un test; la otra es una condición que hoy ya cubre la que tiene al lado. En verde: `modulos/red-ferroviaria` y `apps/api` completos (140 archivos, 1374 tests), tipos, lint, límites y trazabilidad.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Antes del Acta de Toma de Posesión, el concesionario puede sacar un tramo que se incorporó por error, elegir cuál de dos filas superpuestas del listado entra y corregir una fila mal cargada. Siempre con motivo, y queda qué decía y quién lo cambió. Con un acta registrada, aunque falte confirmarla, el sistema no lo permite. Tampoco lo permite si un responsable, una estación, un paso a nivel, una obra de arte o una capa de la vía quedaría sin tramo; la excepción son las estaciones y las obras que quedan más allá de un límite de la concesión.
- **Por qué es sensible:** El acta congela los tramos que hay ese día (contrato 5.4.2 y 9.6.7). Estas rutas cambian cuáles son, y también lo que el sistema responde sobre fechas pasadas.
- **Qué mirar:** ¿Alcanza con que una sola persona del concesionario saque un tramo o corrija una fila, con su motivo, o hace falta que otra lo confirme, como en el acta?
- **Si está mal:** Un tramo de la concesión podría quedar fuera del inventario que congela el acta, o entrar uno que no es. Antes del acta se puede deshacer. Si en el mismo pedido se cargó un límite, primero hay que darlo de baja; y los cambios de km o de situación que se descartaron se cargan de nuevo. Después del acta, lo congelado no se edita.
