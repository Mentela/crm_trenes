---
id: T1-463
titulo: Bienes: el motivo correcto cuando dos personas confirman a la vez un cierre de fotos
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-398]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Si dos personas confirman a la vez el mismo pedido de cierre de fotos, se cierra una sola vez, pero la segunda puede recibir 409 `foto-no-pendiente` en lugar de `cierre-ya-respondido`. `confirmarCierreDeFotos` (`src/aplicacion/cierreDeFotos.ts`) controla antes de la transacción: lee el pedido todavía abierto y después las fotos, que la otra confirmación ya cerró. Con ese motivo la persona busca un problema en la foto que no existe. Además hace fallar el CI de vez en cuando.

## Criterio de aceptación

- Antes de responder `foto-no-pendiente`, tanto al confirmar como en cualquier otra respuesta al pedido que haga ese control previo, se vuelve a leer el pedido. Si ya no está abierto, responde `cierre-ya-respondido` o `cierre-retirado`, el que corresponda.
- Si el pedido sigue abierto y la foto dejó de estar pendiente por otra causa, sigue respondiendo `foto-no-pendiente`.
- Un test fuerza el orden, sin depender de la carga de la máquina, y se ve en rojo antes del cambio.
- El test «dos confirmaciones a la vez» de `src/http/cierreDeFotos.test.ts` no cambia. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.3.5; REQ-BIE-005.

## Notas

- **Sensible:** cierre de evidencias. Prioridad media. No cambia qué se cierra, solo el motivo que se informa.
- Visto en el CI de la PR #468 (`cierreDeFotos.test.ts:858`), que no toca bienes. Acordada con la sesión de revisión, 2026-12-25.
- **Hecho (2026-12-25):** si el control previo a la transacción de `confirmarCierreDeFotos` encuentra una foto que no se puede cerrar, vuelve a leer el pedido con los mismos permisos y, si ya no está abierto, responde `cierre-ya-respondido` o `cierre-retirado`. Si sigue abierto, responde el motivo de la foto, como antes. Rechazar y retirar no miran las fotos: ahí no hacía falta.
- Se relee también antes de `foto-con-carga-en-curso` y `foto-con-pedido-abierto`, los otros dos motivos del mismo control, porque tenían el mismo defecto: un pedido rechazado cuya foto ya entró en otro pedido daba `foto-con-pedido-abierto`. `foto-con-carga-en-curso` pasa por el mismo código, sin un test propio de ese orden.
- El orden se fuerza con un plugin de Kysely sobre la base real, que corre la otra operación entre la lectura del pedido y la de sus fotos. Antes del cambio, tres de los cuatro casos daban rojo; el cuarto (pedido abierto, `foto-no-pendiente`) ya pasaba y cuida que no cambie.
- **Sin cubrir:** los errores que salen de consultar el almacén (422, 503 y `foto-con-otro-hallazgo`) no releen el pedido. Si otra persona responde justo durante esa consulta y además el almacén falla, se informa el problema del almacén.
- La revisión del diff la hizo el mismo agente: en esa sesión no había subagentes para una revisión independiente. La corrida completa de los tests queda para el CI; acá se corrieron los de `modulos/bienes`.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** cuando dos personas responden a la vez el mismo pedido de cierre de fotos perdidas, la que llega segunda a confirmar recibe que el pedido ya se respondió o se retiró, y no un problema de la foto. No cambia qué fotos se cierran, quién puede cerrarlas ni lo que queda en la auditoría. No se cambió ningún assert que ya existía.
- **Por qué es sensible:** confirmar el pedido da las fotos por perdidas, y eso no vuelve atrás. Esas fotos respaldan el estado de los bienes recibidos (contrato 6.3.5).
- **Qué mirar:** si otra persona ya respondió o retiró el pedido, ¿está bien que a quien confirma se le diga solo eso, aunque la foto también haya cambiado?
- **Si está mal:** la persona lee un motivo que no le sirve y tiene que abrir el pedido para ver qué pasó; no se cierra ninguna foto de más ni se pierde ninguna. Se pide una tarea que cambie el mensaje.
