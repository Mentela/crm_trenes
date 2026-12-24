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

- El concesionario puede dar por perdidas fotos `pendiente` de su empresa, elegidas una por una, con un motivo escrito obligatorio. Otro rol recibe 403; las de otra empresa o fuera de su línea, 404.
- **El sistema comprueba antes de cerrar:** primero el almacén, con la misma comprobación previa de la conciliación, y después cada foto. Solo cierra la que el almacén dice que no está o que no cumple la retención. Una que está bien se rechaza y sigue `pendiente`, para que la asiente la conciliación. Si el almacén no responde o no se pudo comprobar, no cierra ninguna.
- No se puede cerrar una foto con un reintento de subida en curso: mismo plazo que usa la conciliación.
- Cada cierre queda en la auditoría, en la misma transacción: quién, cuándo, el motivo escrito y lo que respondió el almacén. Se distingue de lo que marca el worker.
- El concesionario puede listar, paginadas, las fotos `pendiente` de su empresa que la conciliación ya no resuelve sola, con su línea, el bien y desde cuándo.
- Con las perdidas cerradas, la corrida siguiente de la conciliación asienta las sanas de esa línea si su informe sigue abierto. Un test lo recorre de punta a punta.
- Dos pedidos a la vez sobre la misma foto dejan un solo cierre. Hay un tope de fotos por pedido, con su test.
- `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.1.5 y 6.3.5; ADR 0002; REQ-BIE-005 ([plan/requisitos/BIE.md](../requisitos/BIE.md)). El pliego no prevé el cierre a mano: la regla es del sistema.

## Notas

- **Sensible, prioridad alta:** una foto `fallida` no vuelve atrás y respalda el estado del bien. Va antes del primer despliegue a producción.
- La cierra una sola persona. Es la prueba del propio concesionario, el sistema comprueba que de verdad falte y queda en la auditoría que lee la CNRT.
- La pantalla no entra acá.
