---
id: T1-398
titulo: Bienes: prioridad alta: cierre manual de las fotos perdidas, con registro
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-393]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Desde [T1-393](T1-393-bienes-prioridad-alta-la-conciliacion-de-fotos-no-marca-nada-si-el-almacen-no-es-el-correcto.md), si en una línea faltan más de 10 fotos la conciliación no da por perdida ninguna y falla cada hora. Se destraba reenviándolas, pero con el informe inicial de la línea cerrado el reenvío se rechaza (contrato 6.3.5). En ese caso no hay salida: si esas fotos son la mayoría de la línea en la corrida, también quedan esperando las sanas. Una persona tiene que poder cerrarlas, y tiene que quedar registrado.

## Criterio de aceptación

- El concesionario puede pedir que se den por perdidas fotos `pendiente` de su empresa, elegidas una por una, con un motivo escrito obligatorio. Otro rol recibe 403; las de otra empresa o fuera de su línea, 404.
- **Lo confirma otro usuario del concesionario**, con alcance sobre esa línea. Quien pidió el cierre no puede confirmarlo: 403, y también lo impide la base. Quien confirma ve el motivo y puede rechazarlo, con el suyo.
- Un pedido sin confirmar o rechazado no cambia el estado de la foto: se puede reenviar y la conciliación la puede asentar. Si dejó de estar `pendiente`, el pedido ya no se puede confirmar.
- **El sistema comprueba al pedir y de nuevo al confirmar:** primero el almacén, con la misma comprobación previa de la conciliación, y después cada foto. Solo cierra la que el almacén dice que no está o que no cumple la retención. Una que está bien se rechaza y sigue `pendiente`, para que la asiente la conciliación. Si el almacén no responde o no se pudo comprobar, no cierra ninguna.
- No se puede cerrar una foto con un reintento de subida en curso: mismo plazo que usa la conciliación.
- El pedido, la confirmación y el rechazo quedan en la auditoría, cada uno en su transacción: las dos personas, cuándo, el motivo escrito y lo que respondió el almacén. Se distingue de lo que marca el worker.
- El concesionario puede listar, paginadas, las fotos `pendiente` de su empresa que la conciliación ya no resuelve sola, con su línea, el bien y desde cuándo.
- Con las perdidas cerradas, la corrida siguiente de la conciliación asienta las sanas de esa línea si su informe sigue abierto. Un test lo recorre de punta a punta.
- Dos pedidos a la vez sobre la misma foto dejan uno solo abierto, y dos confirmaciones a la vez, un solo cierre. Hay un tope de fotos por pedido, con su test.
- `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.1.5, 6.3.5 y 9.6.7; ADR 0002; REQ-BIE-005 ([plan/requisitos/BIE.md](../requisitos/BIE.md)). El pliego no prevé el cierre a mano: la regla es del sistema.

## Notas

- **Sensible, prioridad alta:** una foto `fallida` no vuelve atrás y respalda el estado del bien. Va antes del primer despliegue a producción.
- La confirmación de otro usuario la decidió la sesión de revisión, 2026-12-24 ([plan/decisiones.md](../decisiones.md)): el cierre no vuelve atrás y lo que se cierra es evidencia del estado de los bienes recibidos.
- La pantalla no entra acá.
