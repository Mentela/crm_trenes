---
id: T0-40
titulo: Base: roles separados de migrador, aplicación y auditoría en las bases de prueba y el migrador
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-003]
requiere_humano: false
---

## Objetivo

Primera parte del [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md): que `@crm/db` sepa trabajar con tres roles (`crm_migrador`, `crm_app`, `crm_auditoria`) en lugar de uno.

## Criterio de aceptación

- `migrarMonorepo` (y `db:migrar`) usan la credencial del migrador (`DATABASE_URL_MIGRACION`); sin ella, en desarrollo y tests cae a `DATABASE_URL` con un aviso, y en producción se niega a migrar.
- `@crm/db/pruebas` es la **única fuente de código** que crea los roles (en el servidor de pruebas, con el rol administrador de la URL de pruebas, que tiene `CREATEROLE`); `crm_app` y `crm_migrador` con `LOGIN` y contraseña de prueba, `crm_auditoria` `NOLOGIN`. Asegura los tres roles en el servidor de pruebas (son de todo el servidor) con el mismo cuidado de carreras que la plantilla de T0-16, migra como `crm_migrador` y entrega un pool conectado como `crm_app` además del actual.
- `crm_app` no tiene DDL ni membresías; `crm_migrador` es miembro de `crm_auditoria` sin que `crm_app` pueda heredarlo (test con `pg_has_role`).
- `migracionesPendientes(pool, raiz)`: devuelve las migraciones del monorepo que faltan aplicar, sin aplicarlas (la usan el worker y la API al arrancar). Test con una base al día y otra con una pendiente.
- Un helper documentado para que cada módulo otorgue a `crm_app` lo que necesita en sus migraciones (grants explícitos; el esquema `auditoria` nunca usa privilegios por defecto).
- Los tests existentes de todos los paquetes siguen en verde.

## Fuentes

- [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md); T0-16 (plantilla de bases de prueba).

## Notas

- Creada por la sesión principal el 2026-11-26 al aceptar el ADR 0011.
- La creación de los roles en `infra/`, `docker-compose.yml` y CI es de una persona (archivos de control) y replica lo de `pruebas.ts`: dejá en Notas el SQL exacto (con `LOGIN` y contraseña por variable de entorno para `crm_app` y `crm_migrador`) y la sesión principal lo prepara para Lorenzo. T0-42 no se integra hasta que eso esté aplicado.
- El script de raíz `db:migrar` (`package.json` de la raíz, archivo de control) queda como propuesta en Notas; mientras tanto el comando es `pnpm --filter @crm/db db:migrar`.
