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

- Casos de uso en `src/aplicacion/`, cada uno en una transacción que audita: `cargarPedidoParaExportar(pedidoId)` (devuelve el pedido solo si está `aprobado` o `en-curso` y lo resolvió una persona distinta de quien lo pidió; si no, un error con motivo), `marcarEnCurso` (suma un intento; un reintento sobre un pedido `en-curso` es válido), `marcarListo` (clave, versión y manifiesto), `marcarFallido` (motivo) y `marcarVencido` (el archivo venció o se borró). Reciben una transacción o una `Kysely` del llamador; `apps/worker` los usa con `crm_app`.
- Exportados por una entrada del módulo que solo importa `apps/worker` (por ejemplo `@crm/exportacion/worker`, junto a `suscriptores` y `tareas`), no por `contratos`.
- Tests: un pedido `pedido` o `rechazado` no se carga para exportar (motivo registrado); `marcarListo` sin manifiesto falla; `listo` → `vencido` pasa y `vencido` → `listo` falla; un reintento suma un intento sin cambiar de estado.
- **Descarga** (`GET /exportacion/pedidos/:id/descarga`, ruta del plugin): solo para quien pidió un pedido `listo`, con el rol `administracion` vigente; devuelve una URL firmada de vida corta (5 min por omisión) por un puerto `AlmacenDeExportaciones` que define el módulo (`urlFirmada(clave, version, segundos)`) y que `apps/api` le pasa (T1-61, con el almacén de T1-125). Otro administrador (incluido quien aprobó), otra empresa o quien perdió el rol reciben 403 o 404; un pedido no listo, 409. Cada descarga queda auditada con el usuario, el pedido y quién lo aprobó. Tests con un almacén falso que registra las llamadas.
- El manifiesto lo ve solo quien pidió (en la consulta de T1-148 cuando el pedido está `listo`).

## Fuentes

- [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md).
- Técnico 9.2.6; revisión de la PR #143.

## Notas

- Creada por T1-146 (2026-11-30). T1-126 y T1-61 dependen de esta tarea.
