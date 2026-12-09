---
id: T1-227
titulo: Eventos: crm_app publica en el outbox, con USAGE en el esquema e INSERT en eventos.outbox y nada más
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: []
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Permisos de `crm_app` sobre el outbox»), a partir de lo que reportó la PR #236 (T1-61, Notas de `plan/tareas/T1-61-api-exportacion-completa.md` en `origin/tarea/T1-61`, `c1a97f7`: «`plataforma/eventos` no otorga nada a `crm_app` (ni USAGE en el esquema): aprobar un pedido como `crm_app` falla con "permission denied for schema eventos" al publicar en el outbox, igual que cualquier módulo que publique desde la API»).

Toda escritura de un módulo publica su evento en la misma transacción (ADR 0003; `CLAUDE.md`, «Arquitectura»): `publicar` (`plataforma/eventos/src/publicar.ts`, líneas 53 a 87) hace un único `insert into eventos.outbox` dentro de la transacción del caso de uso. La aplicación atiende como `crm_app`, que solo tiene el DML que cada migración le otorga (ADR 0011; `plataforma/db/src/otorgamientos.ts`, líneas 1 a 16), y la única migración de eventos (`plataforma/eventos/db/migraciones/0001-eventos.sql`) no otorga nada: no hay ningún `otorgar_a_app` ni `grant` en `plataforma/eventos`. Los tests de rutas lo esquivan con la credencial dueña de la base de prueba (Notas de T1-61, T1-02 y T0-41), así que en producción, con `crm_app`, ningún caso de uso que publique llega a confirmar.

## Criterio de aceptación

- Migración nueva `plataforma/eventos/db/migraciones/0002-…sql` (las migraciones aplicadas no se editan) que otorga a `crm_app`, con las funciones de `plataforma/db/src/otorgamientos.ts` (`otorgar_a_app`, que además da USAGE sobre el esquema), **solo** `insert` sobre `eventos.outbox`: `select plataforma.otorgar_a_app('eventos.outbox', array['insert']);` (lo que hace `publicar`, que no lee ni usa `returning`). Ni `select`, ni `update`, ni `delete` sobre el outbox, ni nada sobre `recepciones`, `suscripciones` ni `entregas` (con `suscripciones.secreto`, la clave de la firma HMAC): las lee y escribe el despachador del worker, que hoy corre con la credencial dueña (T0-41) y cuyos permisos son otra tarea. Sin `otorgar_por_defecto_a_app` en el esquema: una tabla nueva de eventos no queda abierta a la aplicación sin que su migración lo diga (ADR 0011).
- **Secuencia:** `seq` es `generated always as identity` (`0001-eventos.sql`, línea 5). PostgreSQL no pide USAGE sobre la secuencia de una columna identity para insertar; el test lo confirma. Si no alcanzara, se otorga solo `usage` sobre esa secuencia con `otorgar_a_app` (que acepta `usage` y `select` en secuencias), nunca `select` ni `update`, y se anota en Notas.
- Tests de integración en `plataforma/eventos/src/` con REQ-PLA-004 en el título, contra una base migrada como `crm_migrador` (`base.migrar()` de `@crm/db/pruebas`, `plataforma/db/src/pruebas.ts`, líneas 10 a 12) y con la conexión de la aplicación (`base.poolApp` o `base.urlApp`, líneas 45 a 50):
  - `publicar` dentro de `enTransaccion` como `crm_app` confirma y el evento queda en `eventos.outbox` (se lee con la credencial dueña); revertida la transacción, no queda (lo mismo que ya prueba `publicar.test.ts`, ahora con `crm_app`).
  - como `crm_app`, `select`, `update` y `delete` sobre `eventos.outbox` y cualquier operación sobre `recepciones`, `suscripciones` y `entregas` fallan con permiso denegado (`42501`); así se prueba que no se otorgó de más.
  - el catálogo confirma lo otorgado: `has_schema_privilege('crm_app', 'eventos', 'USAGE')` verdadero, `has_table_privilege('crm_app', 'eventos.outbox', 'INSERT')` verdadero y `SELECT`, `UPDATE`, `DELETE`, `TRUNCATE` falsos.
- Los tests existentes de `plataforma/eventos` (que migran con la credencial dueña) y los de los módulos que publican siguen pasando sin aflojarse. `SPEC.md` de eventos (o el comentario de la migración) dice qué tiene `crm_app` y por qué.
- `pnpm verificar` pasa.

## Fuentes

- PR #236 (T1-61): Notas de T1-61 en `origin/tarea/T1-61` (`c1a97f7`), «Pendiente fuera de esta tarea».
- REQ-PLA-004 (`plan/requisitos/PLA.md`: el evento se publica en la misma transacción que el cambio); técnico 9.2.1 inc. 4 y 9.3.1; ADR 0003 (outbox) y ADR 0011 (roles de base separados; `crm_app` solo con lo que cada migración le otorga).
- Verificado contra `origin/desarrollo` (`8913201`): `plataforma/eventos/db/migraciones/0001-eventos.sql` (única migración; `outbox` con `seq` identity, línea 5; sin grants), `plataforma/eventos/src/publicar.ts` (`publicar`, líneas 53 a 87: solo `insertInto("eventos.outbox")`, línea 76), `plataforma/db/src/otorgamientos.ts` (`otorgar_a_app`, líneas 23 a 55, y su comentario de uso, líneas 1 a 16), `plataforma/db/src/pruebas.ts` (`base.migrar()` y `poolApp`), `plataforma/auditoria/db/migraciones/0003-dueno-propio.sql` (línea 130, el mismo patrón para `auditoria.registro`). Búsqueda de `grant` y `otorgar` en `plataforma/*/db` y `modulos/*/db`: nada para `eventos`. Ya lo anotaban T1-02 (Notas: «`crm_app` todavía no tiene USAGE sobre los esquemas `red`, `auditoria` ni `eventos`») y T0-41 (Notas: «tampoco hay todavía grants a `crm_app` sobre `eventos`»), sin tarea abierta.

## Notas

- Creada por T1-226 (2026-12-09). **Humana** (opción conservadora): toca los permisos de la base de la aplicación (ADR 0011) y la cadena de eventos de todos los módulos (ADR 0003; ADR 0012 para los contratos de eventos que cruzan tareas humanas). Las tareas anteriores de `plataforma/eventos` (T0-04, T0-17) y T2-86 son automáticas, pero ninguna tocó permisos de base; las que sí (T0-42 en `plataforma/auditoria`) son humanas. Ninguna automática depende de esta.
- No toca `infra/` (el rol `crm_app` y su `connect` ya existen: `infra/postgres/01-roles.sh`) ni el despachador del worker: cuando el worker deje la credencial dueña (T0-41), sus permisos sobre `recepciones`, `suscripciones`, `entregas` y el `update` del outbox van en otra tarea.
- **Hecha (2026-12-09).** Plan: (1) test de integración en rojo como `crm_app`; (2) migración `0002`; (3) verde y `pnpm verificar`.
  - `plataforma/eventos/db/migraciones/0002-app-publica-en-outbox.sql`: `select plataforma.otorgar_a_app('outbox', array['insert']);` (corre con `search_path` en `eventos`), con el comentario de qué tiene `crm_app` y por qué. Sin `otorgar_por_defecto_a_app` ni nada sobre `recepciones`, `suscripciones` ni `entregas`.
  - `plataforma/eventos/src/permisos.test.ts` (REQ-PLA-004, migrado con `base.migrar()` como `crm_migrador`, atendido con `base.dbApp`/`base.poolApp`): `publicar` como `crm_app` confirma y el evento se lee con la credencial dueña; revertida, no queda; `select`, `update`, `delete` y `truncate` sobre el outbox y `select`/`insert`/`update`/`delete` sobre `recepciones`, `suscripciones` y `entregas` fallan con `42501`; el catálogo muestra USAGE en el esquema (sin CREATE), INSERT en el outbox y SELECT (ni por columna), UPDATE, DELETE y TRUNCATE falsos; ningún `pg_default_acl` en `eventos`.
  - **Secuencia:** confirmado que la columna identity `seq` no pide USAGE sobre su secuencia para insertar: el test afirma que `crm_app` no la tiene y aun así publica. No se otorgó nada sobre la secuencia.
  - Los tests existentes de `plataforma/eventos` (migran con la credencial dueña) siguen pasando sin cambios. REQ-PLA-004 ya estaba `hecho`. Verificación: `pnpm verificar` en verde (420 archivos, 4213 tests).
  - Revisión: en esta sesión no había herramienta para lanzar subagentes, así que la revisión con los roles `revisor-codigo` y `revisor-seguridad` se hizo en el mismo contexto, sin hallazgos. Conviene que la persona que aprueba (tarea humana) la mire con ese ojo.
  - Pendiente fuera de esta tarea (sin cambios): los permisos del despachador del worker cuando deje la credencial dueña (T0-41).
