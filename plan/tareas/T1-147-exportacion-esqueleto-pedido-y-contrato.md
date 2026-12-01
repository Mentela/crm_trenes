---
id: T1-147
titulo: Exportación: esqueleto del módulo, pedido con estados y cuatro ojos en la base y contrato del evento
etapa: 1
modulo: modulos/exportacion
estado: lista
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Primera tarea del ADR 0016 (opción A): crear `modulos/exportacion` con la tabla del pedido de exportación completa del final de la concesión (técnico 9.2.6), sus estados, el control de cuatro ojos en la base y el contrato del evento que hace correr el trabajo. La integra una persona porque el pedido es el que entrega todos los datos reservados de la concesión.

## Criterio de aceptación

- Crea `modulos/exportacion` con el patrón de los esqueletos (T1-18, T1-81): `package.json` (`@crm/exportacion`, script `typecheck`), `tsconfig.json`, `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db` y `src/contratos.ts`; entradas `./contratos`, `./http` (fábrica `crearPluginDeExportacion(dependencias)` sin rutas todavía), `./worker` (`suscriptores` y `tareas`, vacías) y `./migraciones`. Suma el módulo a la estructura de `docs/arquitectura.md` (sin pantallas: no tiene `src/web` por ahora).
- El módulo no importa otros módulos ni lee tablas de otros esquemas (`pnpm limites`). La lectura completa de la base la hace `apps/worker` con `crm_exportacion` (ADR 0015), no el módulo.
- Migraciones del esquema `exportacion`:
  - `0001`: inalterabilidad, con `exportacion.rechazar_borrado()` para DELETE y TRUNCATE (como `modulos/sucesos`).
  - `0002`: tabla `exportacion.pedidos` con id, `empresa_id`, quién lo pidió (`pedido_por`, usuario), alcance (`completa`, todos los esquemas), si incluye los reservados, motivo del pedido, estado, quién aprobó o rechazó (`resuelto_por`, usuario, y su empresa) con su motivo y fecha, intentos, clave y versión del archivo, manifiesto (`jsonb`), motivo de falla y fechas de cada cambio de estado. `crm_app` tiene `select, insert, update` (sin `delete`), con `plataforma.otorgar_a_app(...)`.
  - Estados: `pedido`, `aprobado`, `rechazado`, `en-curso`, `listo`, `fallido` y `vencido` (`check` sobre el texto o un `enum`).
- Controles de la base (no solo del dominio):
  - `check`: quien aprueba o rechaza no es quien pidió (`resuelto_por <> pedido_por`) y es de la misma empresa; un pedido `aprobado` o posterior tiene `resuelto_por`; `listo` tiene clave, versión y manifiesto; `fallido` tiene motivo.
  - Trigger `before update`: solo las transiciones válidas, nunca hacia atrás: `pedido` → `aprobado` | `rechazado`; `aprobado` → `en-curso` | `fallido`; `en-curso` → `en-curso` (reintento, suma un intento) | `listo` | `fallido`; `listo` → `vencido`. `rechazado`, `fallido` y `vencido` son finales. Tampoco cambian `empresa_id`, `pedido_por`, el alcance, `incluye_reservados` ni la fecha del pedido.
  - Tests de SQL directo como `crm_app` (`base.poolApp`, sin pasar por el dominio): un `update` que aprueba con `resuelto_por` igual a `pedido_por` falla; uno que pasa de `listo` a `en-curso`, de `rechazado` a `aprobado` o de `pedido` a `listo` falla; uno que cambia `pedido_por` o `incluye_reservados` falla; un `delete` falla; las transiciones válidas pasan.
- Dominio puro (`src/dominio/pedido.ts`): los estados, la tabla de transiciones (la misma que el trigger, con un test que recorre todas las combinaciones) y la regla de cuatro ojos, con el `ErrorDeDominio` que corresponde y el comentario que cita su fundamento (técnico 9.2.6; cuatro ojos, `plan/decisiones.md`).
- Contrato (`src/contratos.ts`): `EVENTOS_DE_EXPORTACION.pedidoAprobado = { tipo: "exportacion.pedido-aprobado", version: 1 }`, el tipo del payload `{ pedidoId }` y su esquema de validación (que rechaza un payload sin `pedidoId`, con un `pedidoId` que no es uuid o con campos que no se esperan), y el nombre del trabajo pg-boss `exportacion.completa` que usa `apps/worker`. `SPEC.md` documenta el evento con nombre, versión, forma y quién lo consume; `contratos.test.ts` verifica que esté documentado (como en `modulos/sucesos`).
- Deja REQ-PLA-011 como está (`en-curso`); los tests que lo cubren lo nombran en el título.

## Fuentes

- [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md); [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md).
- Técnico 9.2.6; [plan/requisitos/PLA.md](../requisitos/PLA.md); revisión de la PR #143.

## Notas

- Creada por T1-146 (2026-11-30).
- `pnpm-lock.yaml` cambia solo por el paquete nuevo. Montar el plugin en `apps/api` es de T1-61 y registrar el suscriptor y la tarea en `apps/worker` es de T1-126.
- Vencimiento de un pedido que nunca se aprueba: no se pidió. Si hace falta, es un estado más desde `pedido` en otra tarea.
