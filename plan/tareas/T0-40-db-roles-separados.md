---
id: T0-40
titulo: Base: roles separados de migrador, aplicación y auditoría en las bases de prueba y el migrador
etapa: 1
modulo: plataforma/db
estado: lista
depende: [T0-36]
requisitos: [REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Primera parte del [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md): que `@crm/db` sepa trabajar con tres roles (`crm_migrador`, `crm_app`, `crm_auditoria`) en lugar de uno.

## Criterio de aceptación

- `migrarMonorepo` (y `db:migrar`) usan la credencial del migrador (`DATABASE_URL_MIGRACION`); sin ella, en desarrollo y tests cae a `DATABASE_URL` con un aviso, y en producción se niega a migrar.
- `@crm/db/pruebas` asegura los tres roles en el servidor de pruebas (son de todo el servidor) con el mismo cuidado de carreras que la plantilla de T0-16, migra como `crm_migrador` y entrega un pool conectado como `crm_app` además del actual.
- `crm_app` no tiene DDL ni membresías; `crm_migrador` es miembro de `crm_auditoria` sin que `crm_app` pueda heredarlo (test con `pg_has_role`).
- Un helper documentado para que cada módulo otorgue a `crm_app` lo que necesita en sus migraciones (grants explícitos; el esquema `auditoria` nunca usa privilegios por defecto).
- Los tests existentes de todos los paquetes siguen en verde.

## Fuentes

- [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md); T0-16 (plantilla de bases de prueba).

## Notas

- Creada por la sesión principal el 2026-11-26 al aceptar el ADR 0011.
- La creación de los roles en `infra/`, `docker-compose.yml` y CI es de una persona (archivos de control): dejá en Notas el SQL exacto que hace falta y la sesión principal lo prepara para Lorenzo.
