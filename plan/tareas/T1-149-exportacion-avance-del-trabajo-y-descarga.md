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

- Casos de uso en `src/aplicacion/`, cada uno en una transacción que audita: `cargarPedidoParaExportar(pedidoId)` (devuelve el pedido solo si está `aprobado` o `en-curso` y lo resolvió una persona distinta de quien lo pidió; si no, un error con motivo), `marcarEnCurso` (suma un intento; un reintento sobre un pedido `en-curso` es válido), `marcarListo` (clave, versión, manifiesto y `venceEl`, la fecha en que vence el archivo, que le pasa el trabajo según el vencimiento del almacén de T1-125), `marcarFallido` (motivo) y `marcarVencido` (el archivo venció o se borró). Reciben una transacción o una `Kysely` del llamador; `apps/worker` los usa con `crm_app`.
- Exportados por una entrada del módulo que solo importa `apps/worker` (por ejemplo `@crm/exportacion/worker`, junto a `suscriptores` y `tareas`), no por `contratos`.
- **Fallido solo desde aprobado o en curso** (la misma regla del trigger de T1-147 y de T1-126): `marcarFallido` pasa a `fallido` un pedido `aprobado` o `en-curso` y guarda su motivo de falla (obligatorio); sobre un pedido sin aprobar (`pedido`), `rechazado`, `listo` o `vencido` falla con un `ErrorDeDominio` y el pedido no cambia (el trabajo lo deja en el log y en la auditoría, sin reintentar).
- Tests: un pedido `pedido` o `rechazado` no se carga para exportar (motivo registrado); `marcarListo` sin manifiesto o sin `venceEl` falla; `listo` → `vencido` pasa y `vencido` → `listo` falla; un reintento suma un intento sin cambiar de estado; `marcarFallido` sobre un pedido `aprobado` y sobre uno `en-curso` lo deja `fallido` con su motivo; sobre uno `pedido` o `rechazado` falla y el pedido sigue igual (los dos casos, también por SQL directo contra el trigger).
- **Quién llama a `marcarVencido`** (las dos, para que un pedido vencido no quede `listo`):
  - una tarea programada `exportacion.vencer-pedidos` (diaria, con su cron y la zona horaria por omisión del worker) en `tareas` de `@crm/exportacion/worker`, con la forma de `TareaProgramada` escrita en el módulo como en los demás `worker.ts` (p. ej. `modulos/acceso/src/worker.ts`). Barre los pedidos `listo` con `vence_el` igual o anterior a ahora y los marca `vencidos`, uno por transacción auditada. `apps/worker` la registra con lo demás que exporta `@crm/exportacion/worker` (T1-126; no hace falta otra tarea de `apps/worker`). Test con el reloj inyectado: un pedido que vence hoy pasa a `vencido`, uno que vence mañana sigue `listo`, y correrla dos veces da lo mismo;
  - la descarga: antes de firmar la URL compara `vence_el` con el reloj; si venció, marca el pedido `vencido` (en su transacción, auditado) y responde 409 con el código `pedido-vencido`, sin llamar al almacén. Test con el reloj inyectado y el almacén falso (que no registra ninguna llamada).
- REQ-PLA-011 sigue `en-curso`: esta tarea no lo pasa a `hecho` (lo cierra T1-61 con su test de punta a punta); los tests que lo cubren lo nombran en el título.
- **Descarga** (`GET /exportacion/pedidos/:id/descarga`, ruta del plugin): solo para quien pidió un pedido `listo`, con el rol `administracion` vigente; devuelve una URL firmada de vida corta (5 min por omisión) por un puerto `AlmacenDeExportaciones` que define el módulo (`urlFirmada(clave, version, segundos)`) y que `apps/api` le pasa (T1-61, con el almacén de T1-125). Otro administrador (incluido quien aprobó), otra empresa o quien perdió el rol reciben 403 o 404; un pedido no listo, 409. Cada descarga queda auditada con el usuario, el pedido y quién lo aprobó. Tests con un almacén falso que registra las llamadas.
- El manifiesto lo ve solo quien pidió (en la consulta de T1-148 cuando el pedido está `listo`).

## Fuentes

- [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md).
- Técnico 9.2.6; revisión de la PR #143.

## Notas

- Creada por T1-146 (2026-11-30). T1-126 y T1-61 dependen de esta tarea.
- Ajustada por T1-150 (2026-12-01, puntos g, h y j de la revisión de la PR #166): `marcarFallido` solo desde `aprobado` o `en-curso`, como el trigger de T1-147 y T1-126; `marcarVencido` lo llaman la tarea programada `exportacion.vencer-pedidos` del módulo y la descarga; `marcarListo` recibe `venceEl`; REQ-PLA-011 sigue `en-curso`.
