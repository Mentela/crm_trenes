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

- Una migración de plataforma le da a `crm_exportacion` `SELECT` en cada esquema de la aplicación, con `alter default privileges` donde se usa y grants explícitos en `auditoria.registro` y `auditoria.cabeza`. No le da ningún DML.
- Las bases de prueba (plantilla de `plataforma/db`) crean el rol, para que los tests lo puedan usar.
- Test: con `crm_exportacion`, `has_table_privilege(..., 'SELECT')` da verdadero en todas las tablas de la aplicación, e `INSERT`, `UPDATE` y `DELETE` dan falso.
- `crm_app` no cambia (ADR 0011).

## Fuentes

- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md).

## Notas

- Creada por T1-123 (2026-11-30). La integra una persona porque cambia los permisos de la base.
- El rol en `infra/` y en CI lo crea una persona (archivos de control).
