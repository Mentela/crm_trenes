---
id: T1-419
titulo: Red ferroviaria: prioridad alta: corregir los datos de un paso a nivel y de una obra de arte
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-379]
requisitos: [REQ-RED-013, REQ-RED-014, REQ-RED-033]
requiere_humano: true
---

## Objetivo

[T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md) corrige la protección, la zona urbana y las señales de un paso a nivel. No corrige su km ni los datos que trae el anexo (denominación, provincia, tipo, carácter), ni nada de una obra de arte: la base no les guarda versiones y pisarlos perdería la historia. Un dato completado a mano tampoco se puede volver a cambiar. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442): ese día se congela el inventario, y un error que no se corrigió antes queda en la línea de base.

## Criterio de aceptación

- Se pueden corregir el km, la denominación, la provincia, el tipo y el carácter de un paso a nivel, también los que se completaron a mano, y los datos de una obra de arte que trae el listado, con su km.
- La condición legal de un paso (autorizado con su antecedente, no autorizado o sin dato) tiene su ruta. Ya guarda versiones: se usa `cambiarCondicionLegalDePasoANivel`. El listado de exposición a la multa refleja la corrección.
- La corrección distingue dos casos. «Estaba mal cargado»: con motivo, vale desde el principio de la versión equivocada. «Cambió tal día»: con fecha, vale desde ese día.
- Nada se pisa ni se borra. Queda registrado qué decía antes, quién lo cambió, cuándo y por qué. La lectura a una fecha anterior a un cambio sigue dando lo que regía ese día, con test.
- El texto que imprime el anexo se conserva. Volver a importar el mismo listado no deshace la corrección ni duplica la fila.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; la AC, la CNRT y los demás roles solo leen (403). Motivo obligatorio (422 si falta). No hay ruta `DELETE`.
- El inventario congelado con el acta no cambia, con test.
- Un km que pasa al otro lado de un límite de la concesión es un cambio de extensión: 422.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; anexo IV 5.3.3 (paso vehicular no autorizado sin acciones legales iniciadas: 10.000 UP); REQ-RED-013, REQ-RED-014 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** el tipo y la autorización de un paso deciden si se expone a la multa.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24. Si no entra en una PR, se parte en pasos a nivel y obras de arte.
- **Qué parte del criterio queda sin cumplir y pasa a T1-446** (prioridad alta, antes de la primera toma de posesión): (1) corregir los datos y el km de una obra de arte, con todo lo que este criterio pide para eso; (2) corregir la condición legal de un paso mal cargada desde el principio. Lo demás del criterio se cumple para el km y los datos del anexo de un paso a nivel.
- **Plan y alcance.** Entraron los pasos a nivel y la ruta de la condición legal. Las obras de arte quedaron afuera: tampoco guardan versiones y sus datos los leen otros casos de uso, así que juntas no entraban en una PR revisable. Se hizo en este orden: tabla, reglas puras, lectura a una fecha en todos los que leen, casos de uso y rutas, documentación.
- **Para T1-446:** los mismos dos casos y el patrón de `0021-correcciones-de-pasos-a-nivel.sql`, con los tramos iguales unidos. Si no está antes del acta, un error en una obra de arte queda en el inventario congelado. La condición legal no va en ese inventario, pero el primer día queda expuesto, o no, a la multa por error. La tarea ya está en el plan (PR #461).
- **Hecho:** `POST /red/correcciones/datos-de-pasos-a-nivel` y `POST /red/correcciones/condicion-legal-de-pasos-a-nivel`. La fila cargada no se toca: cada corrección se agrega en `correcciones_de_pasos_a_nivel`. Leen el valor que regía en la fecha: el listado y su filtro por km, el listado para relevar, los cercanos (uno y en lote), el paso por id, la exposición a la multa, la autoridad vial, los elementos del inventario, el cierre de cruce y la baja.
- **Reglas agregadas en casos de uso que ya existían:** la autoridad vial no se asigna si el paso es peatonal algún día desde que regiría (antes se miraba un solo tipo); la baja de un paso tiene que ser posterior al inicio de su último valor distinto (un cambio deshecho no cuenta); el cierre de un cruce compara el km que regía el día del cierre.
- **Qué no cumple la condición legal.** Con la tabla actual rige solo desde un día posterior al inicio de la vigente: si se cargó mal desde el 1 de febrero, el 1 de febrero queda mal, y no se puede volver a «sin dato». El criterio de «mal cargado desde el principio» se cumple para el km y los datos del anexo, no para la condición legal, que pasa a T1-446. La protección, la zona urbana y las señales tampoco se corrigen desde el principio; eso es de T1-379 y no lo pide este criterio.
- **Límites conocidos.** Un paso dado de baja no se corrige (422), como en las demás correcciones. Un paso cargado por error más allá de un límite de la concesión tampoco se trae por acá (422 `cambio-de-extension`). Un listado se reconoce por cada km y cada denominación que tuvo el paso, en todas las combinaciones, también los que se corrigieron después: si otro paso real tuviera el mismo nombre y uno de esos km, su fila sale rechazada como `duplicado` en el informe y no se carga. Se prefirió ese aviso a un duplicado que quede en el inventario congelado. La repetición con otro paso se mira el día en que empieza la corrección y hoy, no los días del medio.
- **Migración 0021 sin la 0020** (la 0020 es de la PR #456, T1-421): se corrió el migrador sin la 0020 y aplicó la 0021 después de la 0019; al agregar la 0020, la aplicó sola. No exige numeración corrida.
- **Verificación local:** lint, tipos (con `--workspace-concurrency=1`), límites, trazabilidad y los tests de `modulos/red-ferroviaria`, `plataforma/red`, `modulos/sucesos`, `apps/api` y `apps/datos-de-prueba` (230 archivos, 3204 tests), en verde. La corrida completa con cobertura queda para el CI. No se tocó ninguna pantalla y no se corrió e2e.
- **Revisión:** en esa sesión no había herramienta para lanzar revisores aparte. Los roles de código y de seguridad los aplicó el mismo agente que escribió el cambio, así que falta una mirada independiente.
- **Arreglos de la revisión independiente de la PR #460** (cada uno con su test, visto en rojo):
  - Después de deshacer un cambio, los tramos seguidos con el mismo valor se unen: «mal cargado» vale desde el principio y un cambio real se admite ese mismo día. La corrección se agrega también en los inicios del medio, porque las filas viejas no se borran. La lectura y la exposición a la multa se prueban en enero, en febrero, el día del cambio y hoy.
  - Un cambio deshecho ya no frena la baja en una fecha anterior: el cierre del cruce la aplica y el paso deja de estar expuesto.
  - Al reimportar, el km del anexo con la denominación corregida, y los valores intermedios, ya no duplican el paso.
  - Consecuencia de unir los tramos: si una corrección deja un valor igual al que sigue, «mal cargado» los corrige juntos. Si después de una fecha el valor era cierto, se registra con «cambio».
  - Verificación: lint, tipos, límites, trazabilidad y los tests de `modulos/red-ferroviaria`, `plataforma/red`, `modulos/sucesos` y `apps/api`, en verde. La corrida completa queda para el CI.
- **Al unir con T1-421 (PR #456):** corregir el km o los datos de un paso que rigen el día del acta frena la confirmación con 409, porque cambian el inventario. La condición legal no lo hacía: no va en el inventario ni estaba en la otra huella, porque hasta esta tarea no tenía ruta. Ahora entra en `huellaDelResto`. Los tres casos se sumaron al test del acta; el de la condición legal se vio en rojo.
- **Requisitos:** REQ-RED-013, REQ-RED-014, REQ-RED-017 y REQ-RED-033 ya estaban en `hecho` antes de esta tarea y su texto no pide corregir lo cargado; esta tarea no cambió ninguno.
- **Assert cambiado:** `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben. Antes exigía 16; ahora exige esas 16 y las dos nuevas.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** El concesionario puede corregir el km, la denominación, la provincia, el tipo y el carácter de un paso a nivel, y registrar o cambiar su condición legal, siempre con motivo. En los datos del paso elige entre «estaba mal cargado», que vale desde el principio, y «cambió tal día», que vale desde ese día. Lo que decía antes queda guardado. Una parte del criterio no se cumple acá y pasa a T1-446, que tiene que estar antes de la primera toma de posesión: corregir los datos y el km de una obra de arte, y corregir la condición legal de un paso mal cargada desde el principio. En `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista de rutas que escriben exigía 16 y ahora exige esas 16 y las dos nuevas.
- **Por qué es sensible:** El tipo y la condición legal deciden si el paso se expone a la multa del anexo IV 5.3.3 (10.000 UP por paso no autorizado sin acciones legales iniciadas). «Mal cargado» cambia también lo que se lee para fechas pasadas. Los datos y el km que no se corrijan antes del Acta de TdP quedan en el inventario congelado. Con un acta pendiente, corregir también la condición legal obliga a registrarla de nuevo.
- **Qué mirar:** ¿Alcanza con que T1-446 entre antes de la primera toma de posesión, o esta parte no se tiene que usar hasta que esté? Hasta entonces la condición legal se corrige solo desde un día posterior al inicio de la vigente, y ese primer día queda con el valor equivocado.
- **Si está mal:** Un paso puede figurar expuesto a la multa en días en que no lo estaba, o al revés. Los datos del paso se corrigen de nuevo desde el principio; la condición legal del primer día, con T1-446. No se pierde nada de lo registrado.
