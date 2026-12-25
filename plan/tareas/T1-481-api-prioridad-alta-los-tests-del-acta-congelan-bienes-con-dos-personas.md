---
id: T1-481
titulo: API: prioridad alta: los tests del acta congelan bienes con dos personas
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-454, T1-476]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Los tests de la aplicación armada congelan el inventario inicial de bienes con la ruta de un solo paso: `congelarBienes`, en `apps/api/src/actaDeTdPDeLaRed.test.ts`, y los que suma [T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md). [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md) saca esa ruta y los rompería.

## Criterio de aceptación

- Todos los tests de `apps/api` que congelan bienes lo hacen con el pedido de una persona y la confirmación de otra ([T1-476](T1-476-bienes-prioridad-alta-otra-persona-confirma-el-congelamiento-del-inventario-inicial.md)). Ninguno usa la ruta de un paso.
- Comprueban lo mismo que hoy, sin asserts más débiles, y la PR los lista uno por uno.
- Con la aplicación armada: quien pidió no puede confirmar, y con otra acta que la de la red responde 409 al pedir y al confirmar.
- `montar`, en `apps/api/src/actaDeLaRedEnBienes.test.ts`, cierra las aplicaciones y borra la base también si falla a mitad de camino.
- `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** va en la cadena de la primera toma de posesión.
- Pedida por la sesión de revisión en la PR #484, 2026-12-25.

### Plan (2026-12-25)

- Un ayudante común, `congelarBienesEntreDos` (`src/pruebas.test-utils.ts`): pide con una persona y confirma con otra. Lo usan los tres archivos de `apps/api` que congelan bienes.
- Donde un test esperaba un rechazo, se prueba por separado al pedir y al confirmar.
- `montar` cierra las aplicaciones y borra la base si falla.

### Resultado

- **Hecho.** Los archivos que congelaban bienes con la ruta de un paso eran tres, no dos: también `src/limiteDeSubidasDeLasActas.test.ts`. Se buscó en todo `apps/api`: ninguno la usa ya. Las rutas del PDF del acta, `/bienes/inventarios-iniciales/:id/acta`, y la de comunicaciones siguen, porque T1-478 no las saca.
- **Solo cambiaron tests y ayudantes de test.** Ningún archivo de la aplicación.
- **Nuevo con la aplicación armada** (`src/actaDeLaRedEnBienes.test.ts`):
  - quien pidió intenta confirmar: 403 `separacion-de-funciones`, no congela nada y no queda ni un registro. Se prueba con un acta distinta de la de la red antes de que la red confirme, y con la misma acta después. Otra persona confirma el segundo pedido y se congela;
  - si la red confirma otra acta después del pedido, confirmar responde 409 `acta-distinta-de-la-de-la-red` y no congela nada. En la empresa concesionaria se prueba con otra fecha y con otra referencia; en la otra empresa, con otra referencia;
  - pedir con otra fecha o con otra referencia cuando la red ya confirmó: el mismo 409, y no queda el pedido.
- **`montar`:** se lo hizo fallar de tres formas: al armar la segunda aplicación, al cargar la tercera línea, y en ese mismo punto con las aplicaciones fallando también al cerrar. En las tres se cerraron las aplicaciones ya armadas, no quedó ninguna base y el error que se ve es el del montaje. Con el código anterior, el mismo fallo al cargar dejó dos bases, una por grupo de tests; se borraron a mano. Es una comprobación hecha a mano, no un test que quede en el repo.

### Asserts cambiados

En `src/actaDeLaRedEnBienes.test.ts`:

- **Congelar anda** (cinco tests). Antes: un pedido que responde 201. Ahora: pedir responde 201, con el pedido abierto y sin inventario, y confirmar con otra persona responde 200. En los dos tests de las dos a la vez, el 201 de bienes pasa a ser el 200 de la confirmación, que es lo que responde esa ruta.
- **Qué quedó congelado** (`bienesCon`). Antes: el acta, un registro de auditoría y un evento. Ahora: lo mismo, más quién pidió y quién confirmó.
- **Un rechazo no deja rastro** (`rastros`). Antes: la misma cantidad de registros de auditoría, de eventos y de inventarios. Ahora: también la misma cantidad de pedidos y de pedidos abiertos.
- **Primero la red.** Antes: congelar con otra fecha y con otra referencia da 409. Ahora: lo dan al pedir, y además al confirmar un pedido anterior con otra fecha.
- **Otra empresa.** Antes: congelar con otra acta da 409. Ahora: lo da al pedir. Al confirmar lo exige el test nuevo de quien pidió.
- **No se puede leer el acta de la red.** Antes: congelar da 500 y no congela nada. Ahora: lo dan pedir y confirmar, cada uno por separado.

En `src/actaDeTdPDeLaRed.test.ts` y en la preparación de `src/limiteDeSubidasDeLasActas.test.ts`: antes congelar respondía 201; ahora pedir responde 201 con el pedido abierto y sin inventario, y confirmar con otra persona responde 200 con el inventario. Los demás asserts de los dos archivos no cambiaron.

### Verificación

- Se rompió a propósito el código de bienes de cuatro formas, sin guardarlo, y los tests dieron rojo en las cuatro: sin exigir otra persona, sin comparar con la red al confirmar, sin comparar al pedir, y auditando antes de esperar a la red (PostgreSQL corta una de las dos).
- Local: lint, tipos, límites, trazabilidad y los tres archivos de test que cambiaron, en verde. **La corrida completa de `pnpm verificar` queda para el CI.**
- **Sin probar acá:** pedir, no confirmar, justo mientras la red confirma. Los tests de las dos a la vez usan la confirmación, que es la que congela.
- **Revisión:** la hizo la misma sesión con los criterios del revisor de código, porque no tenía cómo lanzar subagentes. No es una revisión en contexto limpio. Sin problemas pendientes.
- REQ-BIE-006 ya estaba en `hecho`: no se tocó.

## Para la revisión final

- **Tema:** 11. Asserts cambiados en tests existentes
- **Prioridad:** alta
- **Qué cambió:** los tests de la API que congelan el inventario inicial de bienes lo hacen con dos personas, una que pide y otra que confirma. Antes lo hacía una sola, por la ruta que saca T1-478. La aplicación no cambió. Asserts cambiados:
  `apps/api/src/actaDeLaRedEnBienes.test.ts`: antes exigía que congelar respondiera 201, o 409 con otra acta, o 500 si no se podía leer la de la red. Ahora exige 201 al pedir y 200 al confirmar, y el 409 y el 500 en los dos pasos. También exige quién pidió y quién confirmó, y que un rechazo no deje un pedido ni lo cierre.
  `apps/api/src/actaDeTdPDeLaRed.test.ts` y `apps/api/src/limiteDeSubidasDeLasActas.test.ts`: antes exigían 201 al congelar. Ahora, 201 al pedir, sin congelar nada, y 200 al confirmar otra persona.
  Se suma un test: quien pidió no puede confirmar.
- **Por qué es sensible:** son los tests que cuidan que la red y los bienes de una línea no queden congelados con actas distintas, y eso no tiene vuelta atrás (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** si la red confirma un acta distinta cuando ya hay un pedido de congelar bienes, el pedido queda abierto y nadie lo puede confirmar. Hay que rechazarlo o retirarlo y pedir de nuevo. ¿Está bien así, o debería cerrarse solo?
- **Si está mal:** un test más débil dejaría pasar un error en el congelamiento sin que nadie lo note. Los datos no corren riesgo por este cambio: se vuelve atrás y los tests quedan como estaban, hasta que T1-478 saque la ruta de un solo paso.
