---
id: T1-147
titulo: Exportación: esqueleto del módulo, pedido con estados y cuatro ojos en la base y contrato del evento
etapa: 1
modulo: modulos/exportacion
estado: hecha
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
  - `0002`: tabla `exportacion.pedidos` con id, `empresa_id`, quién lo pidió (`pedido_por`, usuario), alcance (`completa`, todos los esquemas), si incluye los reservados, motivo del pedido, estado, quién aprobó o rechazó (`resuelto_por`, usuario, y su empresa) con su motivo y fecha, intentos, clave y versión del archivo, cuándo vence el archivo (`vence_el`, para `marcarVencido` de T1-149), manifiesto (`jsonb`), motivo de falla y fechas de cada cambio de estado. `crm_app` tiene `select, insert, update` (sin `delete`), con `plataforma.otorgar_a_app(...)`.
  - Estados: `pedido`, `aprobado`, `rechazado`, `en-curso`, `listo`, `fallido` y `vencido` (`check` sobre el texto o un `enum`).
- Controles de la base (no solo del dominio):
  - `check`: quien aprueba o rechaza es de la misma empresa; todo pedido que ya no está en `pedido` tiene `resuelto_por`; `listo` tiene clave, versión, `vence_el` y manifiesto; `fallido` tiene motivo de falla; `rechazado` tiene motivo de resolución. El `check` `resuelto_por <> pedido_por` **no alcanza**: con `resuelto_por` nulo da `null` y pasa. Por eso la regla de cuatro ojos va en el trigger (abajo), con `resuelto_por is not null and resuelto_por is distinct from pedido_por`.
  - Trigger `before insert`: un pedido solo nace en estado `pedido`, con `resuelto_por`, su empresa y fecha, clave, versión, `vence_el`, manifiesto y motivo de falla nulos e intentos en 0. Un `insert` en cualquier otro estado (p. ej. directo en `aprobado` o `listo`) falla.
  - Trigger `before update`: solo las transiciones válidas, nunca hacia atrás: `pedido` → `aprobado` | `rechazado`; `aprobado` → `en-curso` | `fallido`; `en-curso` → `en-curso` (reintento, suma un intento) | `listo` | `fallido`; `listo` → `vencido`. `rechazado`, `fallido` y `vencido` son finales. Ningún otro estado pasa a sí mismo: `listo` → `listo` (p. ej. para cambiar la clave o el manifiesto) falla.
  - **Fallido solo desde aprobado o en curso.** Un pedido `aprobado` o `en-curso` puede pasar a `fallido` guardando su motivo de falla (no vacío). Un pedido sin aprobar (`pedido`), `rechazado`, `listo` o `vencido` no puede pasar a `fallido`: el trigger lo rechaza. Es la misma regla de T1-126 (un pedido sin aprobar termina sin cambiar) y de `marcarFallido` (T1-149).
  - **Al resolver** (`pedido` → `aprobado` | `rechazado`): el trigger exige `resuelto_por` no nulo y distinto de `pedido_por` (`is distinct from`), de la misma empresa, con su fecha; al rechazar exige además el motivo de resolución no vacío.
  - **Campos congelados.** No cambian nunca `empresa_id`, `pedido_por`, el alcance, `incluye_reservados` ni la fecha del pedido. Una vez fijados (no nulos), tampoco cambian `resuelto_por` (ni su empresa, su fecha y su motivo), `clave` ni `version`.
  - Tests de SQL directo como `crm_app` (`base.poolApp`, sin pasar por el dominio), uno por caso: un `insert` en `aprobado`, en `listo` o con `resuelto_por` ya puesto falla; un `update` que aprueba con `resuelto_por` igual a `pedido_por` falla, y uno que aprueba o rechaza con `resuelto_por` nulo también; un rechazo sin motivo falla; uno que pasa de `listo` a `en-curso`, de `listo` a `listo`, de `rechazado` a `aprobado` o de `pedido` a `listo` falla; `pedido` → `fallido` y `rechazado` → `fallido` fallan, y `aprobado` → `fallido` y `en-curso` → `fallido` con motivo pasan (sin motivo, fallan); uno que cambia `pedido_por`, `incluye_reservados`, o `resuelto_por`, `clave` o `version` ya fijados, falla; un `delete` falla; las transiciones válidas pasan.
  - Tests de SQL directo de los congelados que faltaban: un `update` que cambia `empresa_id` falla (en `pedido` y en un estado posterior); y la empresa de `resuelto_por` queda congelada: al resolver tiene que ser la del pedido (`empresa_id`; otra empresa falla) y, ya fijada, un `update` que la cambia falla aunque `resuelto_por` no cambie.
- Dominio puro (`src/dominio/pedido.ts`): los estados, la tabla de transiciones (la misma que el trigger, con un test que recorre todas las combinaciones) y la regla de cuatro ojos, con el `ErrorDeDominio` que corresponde y el comentario que cita su fundamento (técnico 9.2.6; cuatro ojos, `plan/decisiones.md`).
- Contrato (`src/contratos.ts`): `EVENTOS_DE_EXPORTACION.pedidoAprobado = { tipo: "exportacion.pedido-aprobado", version: 1 }`, el tipo del payload `{ pedidoId }` y su esquema de validación (que rechaza un payload sin `pedidoId`, con un `pedidoId` que no es uuid o con campos que no se esperan), y el nombre del trabajo pg-boss `exportacion.completa` que usa `apps/worker`. `SPEC.md` documenta el evento con nombre, versión, forma y quién lo consume; `contratos.test.ts` verifica que esté documentado (como en `modulos/sucesos`).
- Deja REQ-PLA-011 como está (`en-curso`); los tests que lo cubren lo nombran en el título.

## Fuentes

- [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md); [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md).
- Técnico 9.2.6; [plan/requisitos/PLA.md](../requisitos/PLA.md); revisión de la PR #143.

## Notas

- Creada por T1-146 (2026-11-30).
- `pnpm-lock.yaml` cambia solo por el paquete nuevo. Montar el plugin en `apps/api` es de T1-61 y registrar el suscriptor y la tarea en `apps/worker` es de T1-126.
- Ajustada por T1-150 (2026-12-01, puntos f y g de la revisión de la PR #166): trigger `before insert` que solo admite nacer en `pedido`; `resuelto_por`, `clave` y `version` congelados una vez fijados; `listo` → `listo` rechazado; al resolver, `resuelto_por` no nulo y distinto de `pedido_por` (el `check` con `<>` no alcanza con `null`) y motivo al rechazar; `fallido` solo desde `aprobado` o `en-curso`, con motivo; y `vence_el` para el vencimiento del archivo (T1-149).
- Ajustada por T1-157 (2026-12-01, revisión de la PR #171): tests de SQL directo de que `empresa_id` no cambia y de que la empresa de `resuelto_por` es la del pedido y queda congelada.
- Vencimiento de un pedido que nunca se aprueba: no se pidió. Si hace falta, es un estado más desde `pedido` en otra tarea.
- Hecha (2026-12-01): `modulos/exportacion` con `package.json` (`@crm/exportacion`; entradas `./contratos`, `./http`, `./worker` y `./migraciones`), `tsconfig.json`, `SPEC.md` y `src/{dominio,aplicacion,http,db}`. Migraciones `0001-inalterabilidad.sql` (`exportacion.rechazar_borrado()`) y `0002-pedidos.sql` (tabla `exportacion.pedidos`, `check` por estado, triggers `pedido_nace_pedido` y `pedido_sin_retroceso`, grants `select, insert, update` a `crm_app`). Dominio puro en `src/dominio/pedido.ts` (estados, transiciones, `validarCuatroOjos`) y `src/dominio/eventos.ts` (evento, trabajo `exportacion.completa` y esquema estricto del payload), expuestos por `src/contratos.ts`. `crearPluginDeExportacion` sin rutas y `suscriptores`/`tareas` vacías. `docs/arquitectura.md`: el módulo en la estructura y el ejemplo de máquina de estados con cuatro ojos en la base.
- Tests: `src/db/migraciones.test.ts` (SQL directo como `crm_app`, un caso por criterio, incluidos `empresa_id` y la empresa de `resuelto_por` congelados), `src/dominio/pedido.test.ts` (recorre las 49 combinaciones de estados), `src/dominio/eventos.test.ts`, `src/contratos.test.ts` (documentado en `SPEC.md`) y `src/http/plugin.test.ts`. REQ-PLA-011 sigue `en-curso` (lo cierran T1-148, T1-149, T1-126 y T1-61).
- Más estricto que lo pedido: el motivo del pedido también queda congelado, y entrar en `en-curso` exige sumar exactamente un intento.
- Verificación: `pnpm verificar` en verde (373 archivos, 3566 tests; límites y trazabilidad ok). Corridas anteriores fallaron solo por el entorno compartido: tests de tiempo (`plantilla.test.ts` 1,8 s contra 1 s, `ubicacion.test.ts` 551 ms contra 300 ms) y reinicios del Postgres compartido por otros agentes (57P01); los archivos afectados pasan solos.
