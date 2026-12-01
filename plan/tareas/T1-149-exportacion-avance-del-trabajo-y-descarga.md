---
id: T1-149
titulo: Exportación: avance del pedido por el trabajo y descarga por URL firmada para quien lo pidió
etapa: 1
modulo: modulos/exportacion
estado: lista
depende: [T1-148]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Lo que el trabajo de `apps/worker` (T1-126) necesita del módulo para avanzar el pedido sin escribir la tabla directo, y la descarga del archivo entregado (ADR 0016).

## Criterio de aceptación

- Casos de uso en `src/aplicacion/`, cada uno en una transacción que audita: `cargarPedidoParaExportar(pedidoId)` (devuelve el pedido solo si está `aprobado` o `en-curso` y lo resolvió una persona distinta de quien lo pidió; si no, un error con motivo), `marcarEnCurso` (suma un intento; un reintento sobre un pedido `en-curso` es válido), `marcarListo` (clave, versión, manifiesto y `venceEl`, la fecha en que vence el archivo, que le pasa el trabajo según el vencimiento del almacén de T1-125), `marcarFallido` (motivo) y `marcarVencido` (el archivo venció; un archivo que falta antes de vencer no es un vencimiento: ver «Archivo no disponible» abajo). Reciben una transacción o una `Kysely` del llamador; `apps/worker` los usa con `crm_app`.
- Exportados por una entrada del módulo que solo importa `apps/worker` (por ejemplo `@crm/exportacion/worker`, junto a `suscriptores` y `tareas`), no por `contratos`.
- **Fallido solo desde aprobado o en curso** (la misma regla del trigger de T1-147 y de T1-126): `marcarFallido` pasa a `fallido` un pedido `aprobado` o `en-curso` y guarda su motivo de falla (obligatorio); sobre un pedido sin aprobar (`pedido`), `rechazado`, `listo` o `vencido` falla con un `ErrorDeDominio` y el pedido no cambia (el trabajo lo deja en el log y en la auditoría, sin reintentar).
- Tests: un pedido `pedido` o `rechazado` no se carga para exportar (motivo registrado); `marcarListo` sin manifiesto o sin `venceEl` falla; `listo` → `vencido` pasa y `vencido` → `listo` falla; un reintento suma un intento sin cambiar de estado; `marcarFallido` sobre un pedido `aprobado` y sobre uno `en-curso` lo deja `fallido` con su motivo; sobre uno `pedido` o `rechazado` falla y el pedido sigue igual (los dos casos, también por SQL directo contra el trigger).
- **Quién llama a `marcarVencido`** (las dos, para que un pedido vencido no quede `listo`):
  - una tarea programada `exportacion.vencer-pedidos` (diaria, con su cron y la zona horaria por omisión del worker) en `tareas` de `@crm/exportacion/worker`, con la forma de `TareaProgramada` escrita en el módulo como en los demás `worker.ts` (p. ej. `modulos/acceso/src/worker.ts`). Barre los pedidos `listo` con `vence_el` igual o anterior a ahora y los marca `vencidos`, uno por transacción auditada. `apps/worker` la registra con lo demás que exporta `@crm/exportacion/worker` (T1-126; no hace falta otra tarea de `apps/worker`). El criterio es en instante (`vence_el <= ahora`), no por día. Test con el reloj inyectado: un pedido con `vence_el` igual a ahora y uno con `vence_el` un instante antes pasan a `vencido`, uno con `vence_el` un instante después sigue `listo`, y correrla dos veces da lo mismo;
  - la descarga: **recién después** de los controles de acceso de la descarga (abajo: rol, empresa y `pedido_por`), antes de firmar la URL compara `vence_el` con el reloj; si venció, marca el pedido `vencido` (en su transacción, auditado) y responde 409 con el código `pedido-vencido`, sin llamar al almacén. Test con el reloj inyectado y el almacén falso (que no registra ninguna llamada).
- **`marcarVencido` idempotente.** Pasa a `vencido` con un `update` condicional por estado (`where id = ... and estado = 'listo' and vence_el <= ahora`) y audita solo si actualizó una fila; si no actualizó ninguna (otro ya lo venció, o todavía no vence), termina sin error y sin auditar. Test concurrente: la tarea programada y la descarga sobre el mismo pedido vencido a la vez (dos conexiones) dejan una sola transición a `vencido` y un solo registro de auditoría de la transición.
- REQ-PLA-011 sigue `en-curso`: esta tarea no lo pasa a `hecho` (lo cierra T1-61 con su test de punta a punta); los tests que lo cubren lo nombran en el título.
- **Descarga** (`GET /exportacion/pedidos/:id/descarga`, ruta del plugin): solo para quien pidió un pedido `listo`, con el rol `administracion` vigente; devuelve una URL firmada de vida corta (5 min por omisión) por un puerto `AlmacenDeExportaciones` que define el módulo (`urlFirmada(clave, version, segundos)`) y que `apps/api` le pasa (T1-61, con el almacén de T1-125). Otro administrador de la misma empresa (incluido quien aprobó) recibe 404, como si el pedido no existiera; otra empresa, 404; quien perdió el rol, 403; un pedido no listo, 409.
  - **Orden de los controles (seguridad):** 1) autorización (rol `administracion` vigente; si no, 403); 2) empresa del pedido (otra empresa: 404, como si no existiera); 3) `pedido_por` (solo quien lo pidió; otro usuario de la misma empresa: 404, no 403, para no revelar que el pedido existe); 4) recién después, el vencimiento (`marcarVencido` y 409 `pedido-vencido`) y el estado `listo`. Ninguno de los rechazos de 1 a 3 escribe nada: ni cambio de estado ni auditoría a nombre de quien no tiene acceso.
  - Tests del orden: un usuario de otra empresa sobre un pedido `listo` ya vencido recibe 404, el pedido sigue `listo` y no hay auditoría nueva a su nombre (ni de la transición ni de la descarga); otro usuario de la misma empresa con rol `administracion` que no lo pidió, sobre el mismo pedido vencido, recibe 404 sin escritura; un usuario sin el rol, 403 sin escritura; y quien lo pidió recibe 409 `pedido-vencido` y el pedido pasa a `vencido`. En todos los casos el almacén falso no registra llamadas.
- **Archivo no disponible** (distinto del vencimiento): si el pedido está `listo` y no venció, pero el almacén no encuentra el archivo (la versión se borró o falta antes de `vence_el`), la descarga no firma la URL, responde **410** con el código `archivo-no-disponible`, y en su transacción pasa el pedido a `fallido` con el motivo `archivo-no-disponible` y lo audita (la transición, no una descarga). Para saberlo, el puerto `AlmacenDeExportaciones` del módulo suma `existe(clave, version)` (que `apps/worker` no usa; en `apps/api` lo implementa el almacén de T1-125 con lo que agrega T1-164, conectado por T1-61), y la descarga lo consulta después de los controles de acceso y del vencimiento y antes de `urlFirmada`. Es la única transición `listo` → `fallido`: la migración de esta tarea la suma al trigger de T1-147 solo con motivo, y `marcarFallido` sigue sin aceptarla (el trabajo no falla un pedido ya entregado). Tests con el reloj inyectado y el almacén falso sin el archivo: quien lo pidió recibe 410 `archivo-no-disponible`, el pedido queda `fallido` con ese motivo y hay un registro de auditoría de la transición; no se llamó a `urlFirmada`; un pedido vencido sin archivo sigue dando 409 `pedido-vencido` y queda `vencido` (el vencimiento se mira antes); por SQL directo, `listo` → `fallido` sin motivo falla.
- Cada descarga queda auditada con el usuario, el pedido y quién lo aprobó. Tests con un almacén falso que registra las llamadas.
- El manifiesto lo ve solo quien pidió (en la consulta de T1-148 cuando el pedido está `listo`).

## Fuentes

- [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md).
- Técnico 9.2.6; revisión de la PR #143.

## Notas

- Creada por T1-146 (2026-11-30). T1-126 y T1-61 dependen de esta tarea.
- Ajustada por T1-150 (2026-12-01, puntos g, h y j de la revisión de la PR #166): `marcarFallido` solo desde `aprobado` o `en-curso`, como el trigger de T1-147 y T1-126; `marcarVencido` lo llaman la tarea programada `exportacion.vencer-pedidos` del módulo y la descarga; `marcarListo` recibe `venceEl`; REQ-PLA-011 sigue `en-curso`.
- Ajustada por T1-157 (2026-12-01, revisión de la PR #171): la descarga verifica rol, empresa y `pedido_por` antes del vencimiento, sin escribir nada al rechazar (hallazgo medio de seguridad: antes, un usuario de otra empresa podía disparar `marcarVencido` y una auditoría a su nombre); `marcarVencido` idempotente con `update` condicional por estado y test concurrente; el barrido usa el criterio en instante (`vence_el <= ahora`).
- Ajustada por T1-158 (2026-12-01, revisión de la PR #175): el archivo que falta antes de vencer ya no se trata como vencimiento: la descarga responde 410 `archivo-no-disponible` y pasa el pedido a `fallido` con motivo y auditoría (con `existe` en el puerto del almacén, T1-164); se quitó «se borró» de `marcarVencido`. Otro usuario de la misma empresa que no lo pidió recibe 404 (no 403).
