---
id: T1-124
titulo: DB: rol de solo lectura crm_exportacion con SELECT en todos los esquemas y en las bases de prueba
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Primera consecuencia del ADR 0015: un rol de base que lee todo y no escribe nada, y que usa solo el worker para la exportación completa.

## Criterio de aceptación

- No es un archivo de migración: `plataforma/db` no tiene `db/migraciones/` y, si lo tuviera, correría antes que todos los paquetes que dependen de `@crm/db` (`monorepo.ts`), cuando todavía no existen sus esquemas ni sus tablas. Es un paso del migrador de `plataforma/db` (como `SQL_DE_OTORGAMIENTOS` en `prepararRegistro`), idempotente, que corre en cada `migrar` **después** de aplicar todas las fuentes y solo si el rol existe:
  - `grant usage` a `crm_exportacion` en cada esquema migrado y `grant select` en sus tablas padre (`relkind in ('r','p') and not relispartition`, lo mismo que lee `exportarEsquemaCompleto`); las particiones no necesitan grant propio porque se leen por la padre.
  - En `auditoria`, grants explícitos en `auditoria.registro` y `auditoria.cabeza`, otorgados con el rol dueño (`crm_auditoria`, del que `crm_migrador` es miembro con SET). Ningún privilegio por defecto en `auditoria` (ADR 0011, `otorgamientos.ts`).
  - Ningún `alter default privileges` para `crm_exportacion`, ni por esquema ni global: uno sin `in schema` alcanzaría a las tablas que `crm_migrador` crea en `auditoria` antes de pasarlas a `crm_auditoria`. Lo que se cree entre dos corridas lo cubre el paso explícito, que se repite en cada `migrar`.
  - No le da ningún DML.
- Las bases de prueba (plantilla de `plataforma/db`) crean el rol `crm_exportacion` como `LOGIN` con una clave de prueba fija (en `asegurarRolesDePrueba` y `clavesDePrueba`, como los otros roles de prueba; nunca una clave de un despliegue), para que los tests de T1-126 se conecten con él; si el rol ya existe, el paso es idempotente. Un test se conecta como `crm_exportacion` con esa clave y comprueba que no es superusuario, no tiene `CREATEROLE` ni `BYPASSRLS` y no es miembro de `crm_app`, `crm_migrador` ni `crm_auditoria`.
- Tests, sobre una base con todas las migraciones del monorepo aplicadas:
  - con `crm_exportacion`, `has_table_privilege(..., 'SELECT')` da verdadero en todas las tablas padre de la aplicación, incluidas `auditoria.registro` y `auditoria.cabeza`, e `INSERT`, `UPDATE` y `DELETE` dan falso;
  - una tabla agregada por una migración posterior (fuente de prueba que corre después) también queda legible para `crm_exportacion`;
  - `pg_default_acl` no tiene ninguna entrada que otorgue algo a `crm_exportacion`;
  - con `crm_exportacion`, un `select` sobre `auditoria.registro` devuelve filas de una partición creada después por `auditoria.crear_particiones()`.
- `crm_app` no cambia (ADR 0011).

## Fuentes

- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md).

## Notas

- Creada por T1-123 (2026-11-30). La integra una persona porque cambia los permisos de la base.
- El rol en `infra/` y en CI lo crea una persona (archivos de control).
- Revisión de la PR #143 (T1-123): el criterio pedía «una migración de plataforma», que no se puede escribir en `plataforma/db` (corre antes que los demás esquemas y no alcanza `auditoria`). Pasó a ser un paso del migrador posterior a todas las fuentes. Si una persona prefiere que los grants de `auditoria` vivan en una migración de `plataforma/auditoria` (como los de `0003-dueno-propio.sql`), eso es otra tarea de ese módulo, de la que dependería T1-126; la abre el orquestador.
- Revisión de la PR #143 (segunda vuelta): se sacó la opción del privilegio por defecto global (contradecía «ningún privilegio por defecto en `auditoria`») y se suma el test sobre `pg_default_acl`.
- Revisión de la PR #143 (tercera vuelta): el rol en las bases de prueba es `LOGIN` con clave de prueba (antes solo decía «crean el rol», que podía quedar `NOLOGIN` y dejar a T1-126 sin cómo conectarse). Crearlo en `infra/`, `docker-compose.yml` y CI con su `DATABASE_URL_EXPORTACION` sigue pendiente de una persona (Notas de T1-123).
