---
id: T1-393
titulo: Bienes: prioridad alta: la conciliación de fotos no marca nada si el almacén no es el correcto
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-207]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

La conciliación da por `fallida`, sin vuelta atrás, una foto que no encuentra en el almacén. Si el worker apunta a otro bucket que la API, o a uno sin retención COMPLIANCE, ninguna foto está: marcaría hasta 500 por hora que sí se subieron. **Tiene que estar antes del primer despliegue a producción** (condición de la sesión de revisión para la PR #416).

## Criterio de aceptación

- **Comprobación previa:** al empezar cada corrida se toma una foto `guardada` reciente y se comprueba que su versión esté en el almacén del worker, con `bloqueadoHasta` no anterior a `retencionMinimaDesde(modificadoEn)`, con la tolerancia que ya usa la conciliación. Si falla, la corrida no marca ninguna foto y el trabajo termina `failed` en pg-boss, con el motivo en el log.
- Sin ninguna foto `guardada` no hay con qué comprobar: la corrida no marca `fallida` ninguna, lo dice en el log y las deja `pendiente`.
- **Tope de falla sistémica:** si la mayoría de las fotos de una corrida da «no está» o `sin-retencion-compliance`, no se marca ninguna y el trabajo termina `failed`. Esto obliga a mirar el lote antes de escribir. El mínimo de fotos desde el que rige el tope es una constante con nombre y motivo: una sola foto perdida se tiene que poder cerrar.
- Tests contra MinIO: bucket equivocado, bucket sin COMPLIANCE, sin fotos guardadas, falla sistémica con la comprobación previa en verde, y una foto perdida entre varias sanas, que sí queda `fallida`.
- Se conserva lo que ya vale: E/S al almacén sin el candado de la línea, cada foto en su transacción, y las que otra corrida tiene tomadas.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.1.5 y 6.3.5; ADR 0002; REQ-BIE-005 ([plan/requisitos/BIE.md](../requisitos/BIE.md)).

## Notas

- **Sensible, prioridad alta:** una foto marcada `fallida` por error se pierde como prueba del estado del bien.
- Si cambia un assert existente (por ejemplo, un test que concilia sin ninguna foto guardada), la PR lo lista y lo explica.
- Hecha (2026-12-24, agente autónomo). Plan seguido: tests de cada criterio contra PostgreSQL y MinIO (con un segundo bucket), dominio puro (`dominio/fallaSistemica.ts`), los dos controles (`aplicacion/comprobacionDelAlmacen.ts`) y su uso en `conciliacionDeFotos.ts`.
  - **Comprobación previa:** va en toda corrida, aunque no haya pendientes. Si la foto guardada más reciente no está, tiene otra versión, no está retenida, o el almacén da error, la corrida lanza `AlmacenSinComprobar`. Un almacén caído ahora deja el trabajo `failed`; antes terminaba en verde.
  - **Sin fotos guardadas:** `warn` con la cantidad de pendientes (pedido de la sesión de revisión), solo si hay alguna. Ninguna queda `fallida`, por ningún motivo. Una que está en el almacén y pasa todos los controles sí queda `guardada`: es la lectura elegida de «no marca `fallida` ninguna».
  - **Tope de falla sistémica:** rige desde 11 fotos ausentes o sin retención (una más que las de un pedido) y si son más de la mitad de las que el almacén respondió.
  - **Cambio pedido por la sesión de revisión (2026-12-24): el tope va por línea de cada empresa.** El criterio de aceptación habla de las fotos de una corrida, y así se había hecho: 11 perdidas de una línea frenaban las sanas de todas, que podían encontrar cerrado su informe y terminar `fallida`. Ahora la línea que supera el tope no marca ninguna foto, tampoco las que están, y queda un error en el log que la nombra; las demás se concilian. Se conserva el tope sobre el lote entero: si se supera, ninguna ausente o sin retención se marca `fallida` en ninguna línea, y las sanas de las líneas que no superaron el suyo se guardan. La corrida lanza al terminar, con las cuentas por línea y los errores de las demás fotos.
  - **Tope absoluto, también pedido por la sesión de revisión (2026-12-24):** con más de 10 ausentes o sin retención en una línea, aunque no sean la mayoría, no se marca ninguna de esas, la corrida termina con error y las sanas de la línea se guardan. Protege de un almacén equivocado solo en parte, que con «la mayoría» podía dar por perdidas hasta 250 fotos en una corrida.
  - **Lo que ya valía:** al mirar el lote no hay filas ni candados tomados. Después cada foto va en su transacción, con `skip locked`, y vuelve a mirar el almacén con la fila bloqueada. Por eso cada pendiente se consulta dos veces por corrida.
- **Cambian dos tests que ya existían en `apps/worker/src/conciliarFotos.test.ts`**, fuera de `modulos/bienes`, con el acuerdo de la sesión de revisión (2026-12-24): ninguna de las dos partes pasa el CI sin la otra. No se quitó ningún `expect`.
  - **Antes:** sembraban una foto pendiente, ninguna guardada, y un almacén que respondía «no está» a todo. Exigían que se consultara una sola clave, la de la pendiente. El primero exigía que quedara `fallida`; el segundo, que con la escritura rota la corrida quedara `failed`, sin reintento, y que la siguiente corriera.
  - **Ahora:** siembran además una foto `guardada`, que el almacén de prueba devuelve con su versión y en COMPLIANCE. La lista de claves sigue siendo exacta: la guardada, la pendiente al mirar el lote y la pendiente al conciliarla. Todo lo demás se exige igual.
  - **Test nuevo:** la situación de antes. Sin ninguna guardada, la pendiente que no está sigue `pendiente`, el trabajo termina `completed` y queda un aviso en el log con la cantidad.
- **Tests existentes de `modulos/bienes`:** ninguno cambió. Tampoco cambió ningún assert de los tests de esta PR con el tope por línea: tienen las fotos en una sola línea. Se sumaron seis; los dos últimos los pidió la sesión de revisión: tres líneas con diez perdidas cada una, y una línea con 12 perdidas de 100. En el de las perdidas repartidas, una de ellas ahora tiene además otro contenido.
- **Límites conocidos:**
  - 11 o más fotos perdidas de verdad en una línea quedan `pendiente` y el trabajo falla cada hora hasta que alguien las reenvía. **Con el informe inicial de esa línea ya cerrado, el reenvío se rechaza** (contrato 6.3.5) y no hay forma de cerrarlas: hace falta la tarea de cierre manual auditado, que se abre en la próxima PR de plan. Si además son la mayoría de su línea en el lote, también esperan las sanas de esa línea (y, si su informe se cierra antes, terminan `fallida`); las sanas de las otras líneas se guardan.
  - Mientras el lote entero supere el tope, las fotos perdidas de las demás líneas tampoco se cierran: siguen `pendiente`.
  - Las frenadas siguen ocupando lugar en el lote de 500, que va de la más vieja a la más nueva: con 500 o más frenadas, las sanas más nuevas de otras líneas no entrarían.
  - Con 10 perdidas o menos en una línea, y sin que el lote entero supere su tope, lo único que protege es la comprobación previa: ese es el peor caso, 10 por línea de cada empresa y por corrida.
  - Si a la foto guardada más reciente le ponen una marca de borrado en el almacén, la conciliación se detiene hasta que haya otra guardada más nueva. Lo mismo si alguien escribe otra versión encima directo en el almacén (la carga normal no pisa una clave que ya existe).
  - El aviso y los errores van al log del worker y a pg-boss: nada le avisa a una persona.
- **Sin probar:** un S3 que no sea MinIO, un lote de 500 fotos y un bucket sin bloqueo de objetos (el caso probado es un bucket con bloqueo y las fotos copiadas sin retención).
- **Revisión:** la hicieron dos revisores en contexto limpio (código y seguridad). Encontraron los dos tests del worker en rojo y el límite del informe cerrado, que se corrigió en este texto. Antes, quien implementó comprobó que cuatro cambios a propósito en los controles hacen fallar los tests.
- **Verificación:** lint, tipos, límites y trazabilidad en verde. La suite completa había dado 6016 en verde y los dos tests del worker en rojo; con el ajuste, los de `apps/worker` pasan. La corrida completa de esta versión es la del CI.
- **Verificación del tope por línea:** tres de los cuatro tests nuevos fallaron contra el tope global porque las sanas no se guardaban o el error no traía las cuentas; el cuarto, porque la línea con 11 perdidas no se detectaba. Con el cambio, lint, tipos, límites, trazabilidad y la suite completa con cobertura (6023 tests, incluidos los de `apps/worker` sin tocarlos) en verde, corridos por separado. La revisión independiente encontró después que una foto sin retención y con otra huella se marcaba `fallida` con el tope del lote entero superado: corregido, con test. La corrida completa de esta versión es la del CI.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** antes de marcar fotos como fallidas, el worker comprueba que la última foto guardada esté en su almacén. Si no está, no marca ninguna y el trabajo queda fallido. Si en una línea de una empresa faltan o no tienen la retención exigida 11 o más de las pendientes, y son la mayoría, no toca ninguna foto de esa línea y sigue con las demás. Si eso pasa sumando todas las líneas, no da por perdida ninguna, pero guarda las sanas de las líneas que no superaron su tope. Y si en una línea faltan más de 10, aunque no sean la mayoría, tampoco da por perdida ninguna de esas y guarda las sanas. En los tres casos el trabajo queda fallido al terminar. El tope por línea lo pidió la sesión de revisión el 2026-12-24; antes, una línea con 11 perdidas frenaba a todas. Si todavía no hay ninguna foto guardada, no marca fallida ninguna y avisa en el log cuántas hay pendientes.
  En `apps/worker/src/conciliarFotos.test.ts` cambiaron dos tests: antes exigían que se consultara solo la foto pendiente, sin ninguna guardada; ahora hay una guardada y exigen que se consulte primero esa y después dos veces la pendiente. El resto de lo que exigían no cambió, y se sumó un test para el caso sin ninguna guardada.
- **Por qué es sensible:** las fotos respaldan las observaciones sobre el estado de los bienes, que solo se pueden hacer hasta cerrar el informe inicial (contrato 6.3.5), y una foto marcada fallida no vuelve a pendiente.
- **Qué mirar:** ¿está bien que hasta 10 fotos perdidas de una línea se cierren solas y que desde 11 el trabajo falle cada hora hasta que una persona lo mire? Si esas 11 son además la mayoría de la línea, mientras tanto también esperan sus fotos sanas, y si el informe inicial se cierra antes no se guardan.
- **Si está mal:** con un número muy alto, un almacén equivocado que pase la comprobación puede dar por perdidas más fotos (con el número actual, hasta 10 por línea de cada empresa y por corrida); con uno muy bajo, una caída corta del almacén detiene la conciliación de esa línea. Se cambia una constante; las fotos ya marcadas fallidas hay que volver a cargarlas antes del cierre del informe inicial.
