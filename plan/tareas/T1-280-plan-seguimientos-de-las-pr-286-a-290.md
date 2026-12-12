---
id: T1-280
titulo: Plan: seguimientos de la revisión de las PR #286 a #290
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en el plan los seguimientos que dejó la sesión de revisión sobre las PR humanas #286 (T1-204, bienes), #287 (T1-248, eventos), #288 (T1-259, API), #289 (T1-256, auditoría) y #290 (T1-263, exportación), ninguna integrada todavía:

- en las tareas que todavía no están hechas y a las que el hallazgo les toca, sumarlo a su Objetivo, Criterio y Notas (T1-206 por la #286, T1-267 por la #290);
- corregir la nota de [T1-212](T1-212-auditoria-verificacion-de-la-cadena-para-terceros-solo-con-el-estado.md) que T1-256 debía corregir (#289), como T1-279 hizo con T1-210;
- en `plan/handoff-cierre.md`, la condición de integración de la #287 (crear `crm_worker`) en las secciones c y d, la decisión por delegación en la a, y los bajos en la e (corte de alcance del 2026-12-10, `plan/decisiones.md`);
- en `plan/decisiones.md`, la decisión sobre la instalación de pg-boss cuando el esquema no es del migrador, y la tarea que la implementa, [T1-281](T1-281-eventos-la-instalacion-de-pg-boss-es-idempotente-cuando-el-duenio-es-el-migrador-y-la-recuperacion-queda-escrita.md).

No toca código ni archivos de control.

## Criterio de aceptación

- [T1-206](T1-206-bienes-conciliar-fotos-pendientes.md) (lista; #286, bajo): Objetivo, criterio «La marca del reintento avanza o el reintento no sigue» y Notas. `reintentarIntenciones` no mira `numUpdatedRows`; con relojes desfasados `intentada_en` no avanza (la base solo la deja avanzar) y la auditoría registra igual. Arreglo: `greatest(intentada_en + 1 ms, ahora)` o 409 si no se actualizaron todas, con test.
- Sección c, fila de `crm_worker` en «Roles de base en infra, compose y CI»: la condición para integrar la #287 (la 0003 aborta sin el rol y tiene que seguir fallando, porque `crm_migrador` es `nocreaterole`), el SQL y los volúmenes de desarrollo existentes; CI no es condición pendiente (los tests ya crean el rol) y la base gestionada es condición del despliegue, no de la integración. Sección d: «Roles en la base gestionada» y «Worker de producción con `crm_worker`» actualizadas, sin filas duplicadas.
- `plan/decisiones.md`, «Aceptadas por delegación»: fila del 2026-12-12 «Instalación de pg-boss cuando el esquema no es del migrador» (#287, medio): idempotente cuando el dueño es `crm_migrador`, y la recuperación (`drop schema pgboss cascade` y volver a migrar) en `SPEC.md` de `plataforma/eventos` con test del mensaje. La misma decisión en la sección a del handoff, como la del ADR 0019.
- T1-281 (`plataforma/eventos`, depende de T1-248, `requiere_humano: true`) la implementa.
- Sección e, filas con fecha 2026-12-12: los cinco bajos de la #287 (membresía de `crm_worker` en `crm_app`; `partition` y `table_name` de `pgboss.queue`; el `revoke` a PUBLIC en cada actualización, en `SPEC.md`; el candado antes de los chequeos de la 0004; los grants previos en el camino idempotente), el comentario de `almacen` de la #288 y el aviso del límite de `findJobs` en el puerto de exportación de la #290.
- [T1-212](T1-212-auditoria-verificacion-de-la-cadena-para-terceros-solo-con-el-estado.md), nota de la línea 54: ya no dice que el test de pedidos en paralelo falla sin el candado; remite al test de T1-256 con dos copias del módulo.
- [T1-267](T1-267-worker-el-barrido-de-exportacion-pregunta-a-pg-boss-por-el-trabajo-del-pedido.md) (lista; #290, bajo): Objetivo, criterio «Paginación de `findJobs`» y Notas.
- `node herramientas/tareas.mjs`, `node herramientas/trazabilidad.mjs` y `pnpm lint` pasan.

## Fuentes

- Revisión de las PR #286 a #290, sesión del 2026-12-12; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`b7ccb14`): `modulos/red-ferroviaria/src/http/index.ts` (líneas 45 a 51), `infra/postgres/01-roles.sh`, las tareas T1-206, T1-212 (línea 54), T1-248 y T1-267, y `plan/handoff-cierre.md` (secciones a, c, d y e).
- `origin/tarea/T1-204` (`46e7c6e`, PR #286): `modulos/bienes/src/aplicacion/observaciones.ts` (`reintentarIntenciones`, líneas 574 a 606, JSDoc desde la 570; el `update`, 587 a 598; la auditoría, 599 a 604) y `db/migraciones/0011-ultimo-intento-de-las-fotos.sql` (línea 60).
- `origin/tarea/T1-248` (`63a6101`, PR #287): `plataforma/db/src/migrador.ts` (líneas 36 y 199, el candado de sesión que serializa migradores); `plataforma/eventos/db/migraciones/0003-worker-despacha.sql` (líneas 14 a 20), `0004-pg-boss.sql` (líneas 23 a 27, 39 a 53, 57, 99 y 100, 549 y 569 a 578), `SPEC.md` (líneas 17 a 23), `src/pgBoss.test.ts` (líneas 138, 148 y 178 a 191) y las Notas de la tarea («Revisión de la PR #287» y «Segunda revisión»).
- `origin/tarea/T1-259` (`48b56d9`, PR #288): `modulos/red-ferroviaria/src/http/index.ts` (líneas 48 y 49, iguales que en `desarrollo`) y `apps/api/src/registro.ts` (líneas 63 a 68).
- `origin/tarea/T1-256` (`1a51ff6`, PR #289): `plataforma/auditoria/src/terceros.test.ts` (líneas 383 y 466 a 498), `src/terceros.ts` (línea 165) y las Notas de la tarea.
- `origin/tarea/T1-263` (`754f4bb`, PR #290): `modulos/exportacion/src/aplicacion/avance.ts` (líneas 368 a 378) y `SPEC.md` (línea 71); pg-boss 12.38.1 (`dist/attorney.js` línea 575, `dist/manager.js` líneas 2741 a 2770, `dist/plans.js` líneas 4635 y 4636).

## Notas

- Creada el 2026-12-12; `hecha` al integrarse. Los ids T1-280 y T1-281 estaban libres en `origin/desarrollo` y en todas las ramas `origin/tarea/*` (la más alta, T1-279 en `origin/tarea/T1-279`).
- **Orden de integración (una sola regla):** esta PR se integra después de las PR #286, #288, #289 y #290, y **no espera a la #287**. Las filas y los criterios citan líneas de esas ramas, y la nota de T1-212 describe el test que trae la #289. La #287 queda frenada hasta que una persona cree `crm_worker` en `infra/`, compose y los volúmenes de desarrollo existentes (sección c), y las filas de c y d que describen esa condición tienen que estar en `desarrollo` antes que ella. Por eso, al integrarse esta PR, las filas e de la #287 y la Fuente de `origin/tarea/T1-248` citan archivos que todavía no existen en `desarrollo` (`plataforma/eventos/db/migraciones/0003-worker-despacha.sql` y `0004-pg-boss.sql`, y las líneas de `plataforma/eventos/SPEC.md` y `src/pgBoss.test.ts` de la rama): cada cita lleva «(rama de T1-248)», y T1-281 revisa las líneas cuando la #287 se integre.
- Revisión de esta PR (2026-12-12): una sola regla de integración (arriba); la fila e del candado de la 0004 reescrita (dos migradores ya se serializan en `migrador.ts:199`; la carrera es contra un worker con `migrate: true` y desaparece con T1-249) y bajada de prioridad; rangos de `reintentarIntenciones` corregidos; aclaración de rama para `modulos/exportacion/SPEC.md:71`; CI fuera de las condiciones de la #287 (ya crea `crm_worker` en `@crm/db/pruebas`, `ci.yml:31` y `:67`, `plataforma/db/src/rolesDePrueba.ts:27` y `:143`); `crm_worker` en la base gestionada, antes del despliegue en todas las filas.
- T1-281 queda **humana**: depende de T1-248, humana y sin integrar (instrucción 9 de T0-30). El criterio «Instalación idempotente» de T1-248 no se reescribe en su archivo, para no chocar con la #287: lo ajustan la fila de `plan/decisiones.md` y T1-281.
- T1-206 y T1-267 están `lista`, así que los hallazgos de la #286 y de la #290 (el adaptador) van a ellas y no a la sección e. El aviso en el JSDoc y en `SPEC.md` de `modulos/exportacion` es de otro módulo que T1-267 (`apps/worker`): va a la sección e.
- Las filas nuevas de la sección e van al final de la tabla para no chocar con las de la PR de T1-279, que suma las suyas al principio.
- No toca código, archivos de control ni `docs/fuentes/`.
