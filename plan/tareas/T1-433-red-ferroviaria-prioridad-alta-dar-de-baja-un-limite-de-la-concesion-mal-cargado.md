---
id: T1-433
titulo: Red ferroviaria: prioridad alta: dar de baja un límite de la concesión mal cargado
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-379]
requisitos: [REQ-RED-007, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Un límite de la concesión se carga por la aplicación ([T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md)), pero si está mal no hay cómo sacarlo. Decide qué tramos, estaciones y obras quedan marcados fuera de la concesión. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442).

## Criterio de aceptación

- Antes del Acta de TdP de la línea, el rol `concesionario` con alcance sobre el ramal da de baja un límite, con motivo obligatorio (422 si falta). Los demás roles solo leen (403).
- No se borra: quedan la versión, la auditoría y el evento. No hay ruta `DELETE`.
- Lo que se cargó con ese límite no puede quedar contradiciéndolo: las marcas de «fuera de la concesión» de tramos, estaciones y obras se recalculan en la misma transacción, o responde 409 y dice qué hay que corregir antes.
- Después del acta responde 409: es un cambio de extensión, con acto y confirmación de otro usuario ([T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md)).
- El inventario congelado no cambia, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; contrato 5.4.2 y 6.2.1; REQ-RED-007 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** mueve qué queda dentro de la concesión.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24.
- **Qué se hizo:** `POST /red/carga-inicial/bajas-de-limites` da de baja un límite, nombrado por ramal, km y desde cuándo rige (ninguna ruta lista los límites; la va a dar [T1-443](T1-443-red-ferroviaria-leer-las-lineas-sin-ramales-y-los-limites-de-la-concesion.md)). La migración 0026 agrega `limites.baja_cambio_id` y la tabla `incorporaciones_del_listado` (el tramo con que entró cada fila, o el que se lo impidió), y no toca ninguna fila cargada. El límite deja de contar a toda fecha, también anterior: nunca valió.
- **Plan seguido:** los controles, los candados (acta e importación, en ese orden) y el cierre con el acta de la carga inicial (T1-379); la marca con el cambio que la respalda, de T1-444.
- **Recalcular y no solo responder 409:** ninguna ruta puede cambiar una marca ya cargada, así que un 409 a secas no tendría salida. El alcance de una estación ya se calculaba al leer; el de una obra de arte se guardaba, y ahora también se calcula al leer. Una fila del listado fuera de la concesión no tiene tramo: se le da de alta con la regla de la importación. Eso no se deshace desde la aplicación, así que responde 409 con la lista hasta que se pide con `incorporarTramos`. Mandar el límite correcto en `enSuLugar` puede achicar la lista; si con él todavía entran tramos, también hace falta `incorporarTramos`.
- **Filas que se superponen:** dos filas fuera de la concesión pueden ocupar los mismos km, porque la importación solo mira superposiciones en lo que es de la concesión. Al dar de baja el límite entra la que se cargó primero (la importación más vieja y, en cada una, el orden del archivo), como habría pasado sin ese límite. La superpuesta con ella o con un tramo ya cargado queda afuera. El 409 previo lo avisa, también si no entra ninguna.
- **Cómo queda la marca de esas filas:** `tramos_del_listado.alcance` no se pisa, dice con qué alcance se cargó. En `incorporaciones_del_listado` queda `superpuesta_con`, el tramo que le impide entrar. Así su motivo pasa a ser la superposición y no un límite que ya no vale. Es definitivo: otra baja no la vuelve a mirar. Al importar otra vez el archivo sale rechazada por `superposicion`.
- **Quiénes leen límites:**
  - Dejan de contar el dado de baja, cada uno con un test que falla si vuelve a contarlo: `limitesALaFecha` (alcance de estaciones y obras a una fecha, y la importación de obras), `limitesDelRamal` (cruces y todas las correcciones de km y de progresivas), `limitesVigentes` (importación del listado de ramales), la huella del acta pendiente y el trigger de la base que rechaza un tramo que cruza un límite.
  - Salen bien sin tocarlos, porque leen lo anterior: los elementos que se congelan y la comparación con el inventario de inicio, y las obras cercanas (el puerto para otros módulos).
  - Un paso a nivel no lleva marca de fuera de la concesión.
  - La exportación lleva la tabla entera, con el dado de baja, su cambio y las filas que entraron. Ningún otro módulo lee la tabla.
- **Importar otra vez la misma planilla:** ninguna importación carga límites, así que no lo trae de vuelta. El alta a mano en ese punto, si no hay otro límite que valga a la vez, responde 409 `limite-dado-de-baja` hasta que se manda `volverACargar`, y queda auditada en el límite dado de baja. Con `enSuLugar` en otro km es igual; en el mismo km no hace falta, porque lo da de baja ese pedido. Las filas ya incorporadas no se duplican.
- **Acta pendiente:** la baja de un límite que rige el día del acta frena la confirmación (409 `red-cambiada`) aunque el inventario quede igual. La de uno que no rige ese día, no, salvo que con ella entren tramos que sí rigen: un tramo rige desde la fecha de su importación, no desde la del límite, y cambia el inventario. Los dos casos tienen test.
- **Asserts que cambian en tests existentes:** en `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben no tenía `post /red/carga-inicial/bajas-de-limites` y ahora la exige. Ningún otro de los que ya estaban en `desarrollo`. En `src/http/actaDeTdP.test.ts` se suman dos pruebas. En la corrección cambió uno de esta misma PR: en `src/db/bajaDeLimites.test.ts`, la lista exacta de columnas comentadas de `incorporaciones_del_listado` era `fila_id`, `tramo_id` y `cambio_id`, y ahora exige también `superpuesta_con`.
- **Límites:**
  - No hay ruta para sacar un tramo mal incorporado a la concesión. Por eso no se puede reemplazar un límite por otro que deje más allá tramos ya cargados como de la concesión (409 `tramos-mas-alla-del-limite`), y un límite cargado después del listado no los saca. Hace falta otra tarea, con prioridad alta y antes de la primera toma de posesión: la pidió la sesión de revisión en la PR #513 y la carga la próxima PR de plan.
  - Volver a cargar el límite puede quedar cerrado: si después de la baja se importa otra vez el listado y entra un tramo que cruza ese km, el alta responde 409 `tramo-cruza-limite`. Lo resuelve la tarea que falta.
  - Ver la lista antes no es obligatorio: `incorporarTramos` mandado de entrada incorpora sin el 409, y si entre el aviso y el segundo pedido se importaron más filas, entran también. Lo aceptó la sesión de revisión en la PR #513: otra persona confirma después el acta. También aceptó que de dos filas superpuestas entre la que se cargó primero.
  - Si entre dos filas superpuestas la primera cargada es la equivocada, entra esa. Se sabe antes por el 409; no hay ruta para elegir la otra ni para corregir la fila (es la misma tarea que falta).
  - Una fila que entraría y cruza otro límite frena la baja (409 `fila-cruza-limite`). Si ese otro límite está bien y lo mal cargado es la fila, hoy no hay ruta para corregirla.
  - Las filas que la importación rechazó por cruzar el límite entran al importar otra vez el archivo; las del anexo III que no encontraron tramo, igual (esto último, sin un test propio).
  - El informe de una importación anterior sigue diciendo lo que se vio ese día.
  - El evento nuevo `red-ferroviaria.limite-dado-de-baja` todavía no lo consume nadie.
  - Desde ahora un límite cargado después de las obras de arte también las marca al leer, como ya pasaba con las estaciones.
- **De la revisión de la PR #506:** `SPEC.md` dice, en los límites conocidos, que una obra distinta en el km del que se corrigió otra del mismo tipo sale como duplicado y no entra; con un paso a nivel pasa si coincide la denominación.
- **Revisión:** dos revisores en contexto limpio sobre f0543eb. Encontraron tres problemas, los tres corregidos en la misma PR:
  - Media: con dos filas superpuestas fuera de la concesión, la baja respondía siempre 409 `tramo-superpuesto` y no había salida. Ahora entra una y la otra queda anotada.
  - Baja: `enSuLugar` volvía a cargar sin pedirlo un límite dado de baja en otro km. Ahora pide `volverACargar`.
  - Baja: la nota «Acta pendiente» no decía qué pasa si con la baja entran tramos. Corregida, con test.
  - Otros dos, sobre ecf7331, encontraron tres más, también corregidos: la auditoría de un límite corregido en el mismo km decía que se lo había vuelto a cargar (visto en rojo), y dos frases de esta nota y del OpenAPI, sobre `enSuLugar` y sobre ver la lista antes, no eran exactas.
  - La sesión de revisión, sobre 8ba7bb9, pidió cinco cosas más, corregidas con test visto en rojo las dos de código: el límite dado de baja volvía sin aviso si en ese km valía otro en otras fechas, y un límite se podía cargar con una fecha futura. Las otras tres eran frases de «Para la revisión final».
- **Verificación:** los tests se escribieron junto con el código y no antes. Para verlos en rojo se rompieron a propósito diez partes, de a una (cada lectura de límites, el trigger, la huella, la auditoría, los avisos), y falló algún test en cada caso; la del reimportar obras cargadas antes de esta tarea no fallaba y se le agregó el caso. Se corrieron `modulos/red-ferroviaria` y los tests de `apps/` que leen la red (128 archivos, 1323 tests en verde); después de la corrección, `modulos/red-ferroviaria` completo (113 archivos, 1053 tests en verde). Antes de la corrección se sumó el test de volver a cargar un límite bien puesto y se corrió de nuevo su archivo. Para la corrección, los tests de filas superpuestas y el de `enSuLugar` se escribieron antes y se vieron en rojo. El del acta describe lo que ya pasaba: salió en verde de entrada, y falla si la huella cuenta un límite que no rige ese día. La corrida completa con cobertura queda para el CI.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Antes del Acta de TdP, el concesionario puede dar de baja un límite de la concesión mal cargado, siempre con motivo. El límite no se borra, pero deja de contar para todas las fechas. Las estaciones y las obras de arte que dejaba afuera pasan a ser de la concesión, y los tramos también, si se pide a propósito con `incorporarTramos`. Si dos filas del listado ocupan los mismos km entra la que se cargó primero; la otra, o la que se superpone con un tramo ya cargado, no entra y queda anotada con el motivo. Si hay tramos por decidir y no se lo pide, la aplicación no hace nada y los lista; quien lo manda de entrada no ve la lista antes. Si más allá hay solo estaciones u obras, la baja se aplica enseguida y lo que cambió se ve recién en la respuesta; la lista tampoco las nombra. Aunque nadie dé de baja nada, un límite cargado después de las obras de arte ahora las saca del inventario que congela el acta: antes conservaban la marca de cuando se cargaron. Un límite ya no se puede cargar con una fecha posterior a hoy. En la misma operación se puede cargar el límite correcto. Con un acta pendiente, dar de baja un límite que rige ese día, o con el que entran tramos que rigen ese día, impide confirmarla. En `modulos/red-ferroviaria/src/http/cargaInicial.test.ts`, la lista exacta de rutas que escriben no incluía la baja de límites y ahora la exige.
- **Por qué es sensible:** Mueve qué tramos y obras son de la concesión y entran en el inventario que congela el Acta de TdP, la línea de base del contrato 9.6.7. Cambia también lo que se lee para fechas pasadas.
- **Qué mirar:** ¿Está bien que, antes del acta, el concesionario pueda dar de baja un límite solo con un motivo y sin que lo apruebe otra persona, y que con eso entren tramos y obras a la concesión, aunque no haya visto antes la lista? Si dos filas del listado se superponen, ¿está bien que entre la que se cargó primero?
- **Si está mal:** Se pueden congelar en el inventario del acta tramos y obras que no son de la concesión, o faltar los que sí son. También puede quedar como origen de un tramo la fila equivocada de dos que se superponen, con sus km y su situación. Antes del acta el límite se puede volver a cargar, y las estaciones y las obras vuelven a quedar afuera, salvo que después de la baja se haya importado otra vez el listado y haya entrado un tramo que cruza ese km: ahí el alta responde 409 y hoy no hay salida; los tramos que entraron, no: hoy no hay ruta para sacarlos, ni para que entre la fila que quedó afuera por superponerse. Después del acta la baja responde 409 y lo congelado no cambia. Quedan guardados el límite, quién lo dio de baja y por qué, y qué pasó con cada fila.
