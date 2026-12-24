---
id: T1-398
titulo: Bienes: prioridad alta: cierre manual de las fotos perdidas, con registro
etapa: 1
modulo: modulos/bienes
estado: hecha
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

### Plan

Spec: una foto `pendiente` que se perdió de verdad se cierra a mano solo si dos personas del concesionario están de acuerdo y el almacén dice las dos veces que no está o que no tiene la retención. Pasos: (1) reglas puras (`dominio/cierreDeFotos.ts`); (2) migración 0017 con el pedido, sus fotos y los controles de la base; (3) la consulta de una foto de `comprobacionDelAlmacen.ts`, compartida con la conciliación; (4) casos de uso, eventos y auditoría; (5) rutas y OpenAPI; (6) tests contra PostgreSQL y MinIO; (7) SPEC y arquitectura.

### Hecho (2026-12-24)

- Pedir, confirmar, rechazar, leer y listar pedidos de cierre, y listar las fotos que la conciliación ya no resuelve sola: seis rutas. El detalle está en `modulos/bienes/SPEC.md`, «Cierre manual de las fotos perdidas».
- La comprobación del almacén es `comprobarElAlmacen`, sin duplicarla. De `comprobacionDelAlmacen.ts` se exporta además la consulta de una foto (`mirarLaFoto`), que ya usaba el tope de la conciliación; su resultado ahí no cambió y sus tests pasan sin tocarlos.
- Decisiones de esta tarea: tope de 20 fotos por pedido, todas de una línea; confirmar es todo o nada; quien pidió tampoco puede rechazar su pedido; «ya no la resuelve sola» es más de 2 horas desde el último intento de subida.
- Cambiaron asserts de tests existentes, solo para sumar lo nuevo: la lista exacta de rutas en `modulos/bienes/src/http/plugin.test.ts` y la de columnas de empresa y línea en `modulos/bienes/src/db/migraciones.test.ts`.
- La revisión del diff la hizo quien implementó, con los criterios de `revisor-codigo` y `revisor-seguridad`: en la sesión no había forma de lanzar subagentes. **Falta la revisión independiente.**

### Límites conocidos

- Sin ninguna foto `guardada`, o si a la última guardada le falta el archivo, el almacén no se puede comprobar y tampoco se cierra a mano (503).
- Una foto cuyo archivo está con la retención exigida, pero con otro contenido o sin huella, no se cierra a mano: queda para la conciliación.
- Un pedido abierto que ya no se puede confirmar traba un pedido nuevo sobre esas fotos hasta que otra persona lo rechace. Los pedidos abiertos no vencen.
- La base impide confirmar un pedido propio, pero no que la aplicación marque `fallida` una foto sin pedido: el worker lo hace con el mismo usuario de la base.
- No hay aviso a la segunda persona cuando se abre un pedido: se publica el evento y se ve en el listado.
- No se probó contra S3 de AWS, solo contra MinIO.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** un usuario del concesionario puede pedir, con un motivo escrito, que se den por perdidas hasta 20 fotos pendientes de una línea, elegidas una por una. Otro usuario del concesionario lo confirma o lo rechaza; el que pidió no puede hacer ninguna de las dos cosas, y la base también lo impide. Al pedir y al confirmar, el sistema comprueba el almacén y cada foto: solo cierra las que no están o no tienen la retención exigida. Si una no se puede cerrar, no cierra ninguna del pedido. El pedido, la confirmación y el rechazo quedan en la auditoría con las dos personas, la fecha, los motivos y lo que respondió el almacén.
  En `modulos/bienes/src/http/plugin.test.ts` cambió la lista exacta de rutas del módulo: antes exigía las que había y ahora exige esas más las seis nuevas, con su permiso.
  En `modulos/bienes/src/db/migraciones.test.ts` cambió la lista exacta de columnas de empresa, línea y ramal: antes exigía las que había y ahora exige esas más las tres de las dos tablas nuevas.
- **Por qué es sensible:** las fotos respaldan las observaciones sobre el estado de los bienes recibidos, que solo se pueden hacer hasta cerrar el informe inicial (contrato 6.3.5). Una foto cerrada queda fallida y no vuelve a pendiente.
- **Qué mirar:** ¿alcanza con que confirmen dos usuarios del concesionario, sin que intervenga la CNRT ni se le avise, para cerrar hasta 20 fotos en cada pedido?
- **Si está mal:** se pueden dar por perdidas fotos que todavía se podían conseguir por otro medio, y con el informe inicial cerrado ya no se vuelven a cargar. El registro de quién las cerró y por qué se conserva. Para frenarlo hay que quitar la ruta de confirmación; las fotos ya cerradas siguen fallidas.
