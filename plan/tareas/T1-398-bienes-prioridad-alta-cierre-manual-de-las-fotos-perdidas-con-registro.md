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
- La comprobación del almacén usa los mismos controles que la conciliación, sin duplicarlos: de `comprobacionDelAlmacen.ts` se exportan la última guardada (`ultimaGuardada`), el control de una guardada (`comprobarLaGuardada`) y la consulta de una foto (`mirarLaFoto`). Lo que hace la conciliación no cambió y sus tests pasan sin tocarlos.
- Decisiones de esta tarea: tope de 20 fotos por pedido, todas de una línea; confirmar es todo o nada; quien pidió tampoco puede rechazar su pedido; «ya no la resuelve sola» es más de 2 horas desde el último intento de subida.
- Cambiaron asserts de tests existentes, solo para sumar lo nuevo: la lista exacta de rutas en `modulos/bienes/src/http/plugin.test.ts` y la de columnas de empresa y línea en `modulos/bienes/src/db/migraciones.test.ts`.
- La revisión independiente se hizo sobre `860388a`: código, seguridad y UI en contexto limpio, más la sesión de revisión. La corrección que sigue es posterior a esa revisión.
- La corrección, `42a8720`, también pasó la revisión en contexto limpio, sin hallazgos, y la de la sesión de revisión.

### Corrección de la revisión (2026-12-24)

- Se podía dar por perdida una foto que existe: la comprobación miraba solo la última guardada, y si la API había pasado por error a otro bucket y ya guardado ahí, daba bien. Ahora se comprueba además, por cada foto pedida, la guardada más cercana anterior a su último intento o, si no hay, la más cercana posterior. Los tests recorren esa secuencia con dos buckets reales de MinIO, al pedir y al confirmar, y se vieron en rojo antes. La auditoría guarda qué fotos de control se usaron (`fotosDeControl`); la respuesta no las nombra ni dice qué falló. La migración 0017 suma el índice de esa consulta.
- Si al confirmar el almacén responde por una foto otra cosa que al pedir, 409 `foto-con-otro-hallazgo` y no se cierra ninguna. También se vio en rojo antes.
- Tests nuevos de concurrencia y transacción: confirmar y rechazar a la vez, en los dos órdenes (cada uno queda en rojo si se saca `tomarPedido` de la segunda respuesta), y la falla del outbox al confirmar, que no cierra ninguna foto.
- La conciliación del worker sigue mirando solo la última guardada: eso lo cambia T1-400.

### Límites conocidos

- Sin ninguna foto `guardada`, o si a una de las de control (la última guardada o la más cercana a una pedida) le falta el archivo, el almacén no se puede comprobar y tampoco se cierra a mano (503).
- **Sin ninguna foto guardada anterior a la pedida**, se comprueba con la más cercana posterior. Si para entonces la API ya usaba el almacén equivocado, la comprobación da bien y se puede cerrar una foto que existe en el otro.
- Lo mismo pasa si el almacén cambió entre la guardada anterior y el último intento de la pedida. Cuenta el último intento: si el primero dejó el archivo en un almacén y el reenvío falló contra otro donde ya había fotos guardadas, tampoco se detecta.
- Una foto cuyo archivo está con la retención exigida, pero con otro contenido, no se cierra a mano; una cuyo archivo no tiene huella tampoco, cumpla o no la retención. Quedan para la conciliación.
- Un pedido abierto que ya no se puede confirmar traba un pedido nuevo sobre esas fotos hasta que otra persona lo rechace. Los pedidos abiertos no vencen.
- La base impide confirmar un pedido propio, pero no que la aplicación marque `fallida` una foto sin pedido: `crm_app`, el usuario de la API, puede hacer ese cambio desde la migración 0008 de bienes. En producción el worker, que las marca al conciliar, usa otro usuario, `crm_worker`, con `DATABASE_URL_WORKER` (ADR 0018).
- Los seguimientos de estos límites son [T1-416](T1-416-bienes-la-base-exige-un-pedido-abierto-para-que-la-aplicacion-de-por-perdida-una-foto.md) (la base exige el pedido) y [T1-417](T1-417-bienes-el-pedido-de-cierre-de-fotos-le-llega-a-quien-lo-confirma-y-se-puede-retirar.md) (aviso y retiro).
- No hay aviso a la segunda persona cuando se abre un pedido: se publica el evento y se ve en el listado.
- No se probó contra S3 de AWS, solo contra MinIO.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** un usuario del concesionario puede pedir, con un motivo escrito, que se den por perdidas hasta 20 fotos pendientes de una línea, elegidas una por una. Otro usuario del concesionario lo confirma o lo rechaza; el que pidió no puede hacer ninguna de las dos cosas, y la base también lo impide. Al pedir y al confirmar, el sistema comprueba el almacén y cada foto: solo cierra las que no están o no tienen la retención exigida. Para saber que el almacén es el correcto busca en él la última foto guardada y, por cada foto pedida, la guardada más cercana en el tiempo, primero la anterior. Si una no se puede cerrar, o el almacén responde al confirmar otra cosa que al pedir, no cierra ninguna del pedido. El pedido, la confirmación y el rechazo quedan en la auditoría con las dos personas, la fecha, los motivos y lo que respondió el almacén; en los dos primeros, también con qué fotos se lo comprobó.
  Queda un caso sin cubrir: si no hay ninguna foto guardada anterior a la pedida, o el almacén configurado cambió entre las dos, se puede cerrar una foto que existe en el otro almacén.
  En `modulos/bienes/src/http/plugin.test.ts` cambió la lista exacta de rutas del módulo: antes exigía las que había y ahora exige esas más las seis nuevas, con su permiso.
  En `modulos/bienes/src/db/migraciones.test.ts` cambió la lista exacta de columnas de empresa, línea y ramal: antes exigía las que había y ahora exige esas más las tres de las dos tablas nuevas.
- **Por qué es sensible:** las fotos respaldan las observaciones sobre el estado de los bienes recibidos, que solo se pueden hacer hasta cerrar el informe inicial (contrato 6.3.5). Una foto cerrada queda fallida y no vuelve a pendiente.
- **Qué mirar:** ¿alcanza con que confirmen dos usuarios del concesionario, sin que intervenga la CNRT ni se le avise, para cerrar hasta 20 fotos en cada pedido? ¿Se acepta el caso sin cubrir?
- **Si está mal:** se pueden dar por perdidas fotos que están en otro almacén o que todavía se podían conseguir por otro medio, y con el informe inicial cerrado ya no se vuelven a cargar. El registro de quién las cerró y por qué se conserva. Para frenarlo hay que quitar la ruta de confirmación; las fotos ya cerradas siguen fallidas.
