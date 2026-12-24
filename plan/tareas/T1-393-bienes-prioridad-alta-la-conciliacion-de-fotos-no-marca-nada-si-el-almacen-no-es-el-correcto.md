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
  - **Tope de falla sistémica:** rige desde 11 fotos ausentes o sin retención (una más que las de un pedido) y si son más de la mitad de las que el almacén respondió. No se marca ninguna, tampoco las que están.
  - **Lo que ya valía:** al mirar el lote no hay filas ni candados tomados. Después cada foto va en su transacción, con `skip locked`, y vuelve a mirar el almacén con la fila bloqueada. Por eso cada pendiente se consulta dos veces por corrida.
- **Cambian dos tests que ya existían en `apps/worker/src/conciliarFotos.test.ts`**, fuera de `modulos/bienes`, con el acuerdo de la sesión de revisión (2026-12-24): ninguna de las dos partes pasa el CI sin la otra. No se quitó ningún `expect`.
  - **Antes:** sembraban una foto pendiente, ninguna guardada, y un almacén que respondía «no está» a todo. Exigían que se consultara una sola clave, la de la pendiente. El primero exigía que quedara `fallida`; el segundo, que con la escritura rota la corrida quedara `failed`, sin reintento, y que la siguiente corriera.
  - **Ahora:** siembran además una foto `guardada`, que el almacén de prueba devuelve con su versión y en COMPLIANCE. La lista de claves sigue siendo exacta: la guardada, la pendiente al mirar el lote y la pendiente al conciliarla. Todo lo demás se exige igual.
  - **Test nuevo:** la situación de antes. Sin ninguna guardada, la pendiente que no está sigue `pendiente`, el trabajo termina `completed` y queda un aviso en el log con la cantidad.
- **Tests existentes de `modulos/bienes`:** ninguno cambió.
- **Límites conocidos:**
  - Si una caída del almacén pierde 11 o más fotos (dos pedidos), quedan `pendiente` y el trabajo falla cada hora hasta que alguien las reenvía o hay suficientes sanas en el lote. **Con el informe inicial de su línea ya cerrado, el reenvío se rechaza** (contrato 6.3.5): solo queda juntar suficientes sanas, y mientras tanto tampoco se asientan las fotos sanas de otras líneas. No hay una pantalla ni un comando para cerrarlas a mano: queda para una tarea aparte, con un cierre manual auditado.
  - Con menos de 11 perdidas, lo único que protege es la comprobación previa.
  - Si a la foto guardada más reciente le ponen una marca de borrado en el almacén, la conciliación se detiene hasta que haya otra guardada más nueva.
  - El aviso y los errores van al log del worker y a pg-boss: nada le avisa a una persona.
- **Sin probar:** un S3 que no sea MinIO, un lote de 500 fotos y un bucket sin bloqueo de objetos (el caso probado es un bucket con bloqueo y las fotos copiadas sin retención).
- **Revisión:** la hicieron dos revisores en contexto limpio (código y seguridad). Encontraron los dos tests del worker en rojo y el límite del informe cerrado, que se corrigió en este texto. Antes, quien implementó comprobó que cuatro cambios a propósito en los controles hacen fallar los tests.
- **Verificación:** lint, tipos, límites y trazabilidad en verde. La suite completa había dado 6016 en verde y los dos tests del worker en rojo; con el ajuste, los de `apps/worker` pasan. La corrida completa de esta versión es la del CI.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** antes de marcar fotos como fallidas, el worker comprueba que la última foto guardada esté en su almacén. Si no está, o si 11 o más de las pendientes, y la mayoría, faltan o no tienen la retención exigida, no marca ninguna y el trabajo queda fallido. Si todavía no hay ninguna foto guardada, no marca fallida ninguna y avisa en el log cuántas hay pendientes.
  En `apps/worker/src/conciliarFotos.test.ts` cambiaron dos tests: antes exigían que se consultara solo la foto pendiente, sin ninguna guardada; ahora hay una guardada y exigen que se consulte primero esa y después dos veces la pendiente. El resto de lo que exigían no cambió, y se sumó un test para el caso sin ninguna guardada.
- **Por qué es sensible:** las fotos respaldan las observaciones sobre el estado de los bienes, que solo se pueden hacer hasta cerrar el informe inicial (contrato 6.3.5), y una foto marcada fallida no vuelve a pendiente.
- **Qué mirar:** ¿está bien que hasta 10 fotos perdidas en una corrida se cierren solas y que desde 11, si son la mayoría, el trabajo falle cada hora hasta que una persona lo mire?
- **Si está mal:** con un número muy alto, un almacén equivocado que pase la comprobación puede dar por perdidas hasta 10 fotos por corrida; con uno muy bajo, una caída corta del almacén detiene la conciliación. Se cambia una constante; las fotos ya marcadas fallidas hay que volver a cargarlas antes del cierre del informe inicial.
