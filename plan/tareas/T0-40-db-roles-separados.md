---
id: T0-40
titulo: Base: roles separados de migrador, aplicación y auditoría en las bases de prueba y el migrador
etapa: 1
modulo: plataforma/db
estado: hecha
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

### Plan e implementación (agente T0-40, 2026-11-26)

Plan (TDD, todo en `plataforma/db`): 1) tests de cada criterio; 2) `urlDeMigracion` y `migrarMonorepo(raiz)`; 3) roles en `@crm/db/pruebas`; 4) `migracionesPendientes`; 5) helpers de grants; 6) `pnpm verificar` y revisión.

Hecho:

- `src/credenciales.ts`: `urlDeMigracion(entorno, avisar)` usa `DATABASE_URL_MIGRACION`; sin ella cae a `DATABASE_URL` con aviso fuera de producción y en producción lanza `ErrorDeMigracion`. `migrarMonorepo(raiz, opciones?)` abre y cierra su pool con esa credencial (lo usa `bin/migrar.ts`); `migrarMonorepo(pool, raiz)` sigue igual para no romper al worker (T0-41 lo cambia).
- `src/rolesDePrueba.ts` (exportado solo por `@crm/db/pruebas`): `asegurarRolesDePrueba(urlBase, roles?, claves?)` crea o corrige `crm_app` y `crm_migrador` (LOGIN, contraseña de `CRM_CLAVE_APP` / `CRM_CLAVE_MIGRADOR`, por defecto `crm_app` / `crm_migrador`) y `crm_auditoria` (NOLOGIN), sin superusuario, CREATEDB, CREATEROLE, REPLICATION ni BYPASSRLS; da `crm_auditoria` a `crm_migrador` y falla si `crm_app` es miembro de algo. Mira antes de actuar y tolera que otro proceso le gane (42710, 23505, reintento ante XX000). Si un rol ya existía con otra contraseña, la alinea solo si no puede entrar con la de prueba (en el PostgreSQL compartido ya existían los tres roles, creados por fuera de este código, con contraseñas desconocidas; los tests les pusieron las de prueba).
- `crearBaseDePrueba()` asegura los roles una vez por proceso, quita TEMPORARY a PUBLIC en la base nueva, da CONNECT a `crm_app`, CONNECT y CREATE a `crm_migrador` y CREATE a `crm_auditoria` (ALTER SCHEMA … OWNER lo exige, para T0-42), y entrega además `urlMigrador`, `urlApp`, `poolApp`, `dbApp` y `migrar(fuentes | raiz)` (como `crm_migrador`). `base.pool` sigue siendo el administrador: los tests existentes no cambian. CONNECT queda en PUBLIC porque `auditoria.test.ts` crea un rol propio que se conecta.
- `migracionesPendientes(pool, raiz)` (y `migracionesFaltantes(pool, fuentes)`): solo lee `plataforma.migraciones` (si no existe, todo está pendiente), no crea nada y falla como el migrador si una aplicada cambió. El migrador da a `crm_app`, si el rol existe, USAGE en `plataforma` y SELECT en `plataforma.migraciones`.
- `src/otorgamientos.ts`: el migrador crea una vez en `plataforma` `otorgar_a_app(objeto regclass, privilegios text[])`, `otorgar_ejecucion_a_app(funcion regprocedure)` (además quita EXECUTE a PUBLIC) y `otorgar_por_defecto_a_app(privilegios text[])`. Solo DML; nunca TRUNCATE, TRIGGER ni REFERENCES; en `auditoria` solo SELECT e INSERT y nunca privilegios por defecto. No son SECURITY DEFINER y PUBLIC no las ejecuta. Uso documentado en el encabezado del archivo y en `docs/arquitectura.md`.
- Tests: `roles.test.ts`, `credenciales.test.ts`, `pendientes.test.ts`, `otorgamientos.test.ts` (REQ-PLA-003 y REQ-PLA-002). `pnpm verificar` en verde con `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_40`.
- Revisión: en esta corrida no había subagentes para revisores en contexto limpio; el mismo agente revisó el diff contra esta spec y el ADR 0011. De ahí salió el refuerzo de `otorgar_a_app` en `auditoria` (sin UPDATE ni DELETE). Conviene una revisión humana o independiente.

Para la persona (archivos de control, no tocados):

- SQL para `infra/` (PostgreSQL de desarrollo), `docker-compose.yml` y CI, con el rol administrador; contraseñas por variable de entorno (psql `-v clave_app="$CRM_CLAVE_APP" -v clave_migrador="$CRM_CLAVE_MIGRADOR"`), las mismas que leen los tests:

  ```sql
  create role crm_auditoria nologin nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit;
  create role crm_app login password :'clave_app' nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit;
  create role crm_migrador login password :'clave_migrador' nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit;
  grant crm_auditoria to crm_migrador with inherit true, set true;
  -- por cada base de la aplicación (crm en desarrollo; la de producción):
  revoke temporary on database crm from public;
  grant connect on database crm to crm_app;
  grant connect, create on database crm to crm_migrador;
  grant create on database crm to crm_auditoria;
  ```

- Base `crm` de desarrollo ya migrada por `crm` (superusuario): para que `crm_migrador` la siga migrando hay que pasarle la propiedad de los esquemas y objetos (`alter schema … owner to crm_migrador`, `alter table … owner to crm_migrador`, incluidas `plataforma.migraciones` y las funciones `plataforma.otorgar_*`, que PUBLIC no ejecuta) o recrear la base.
- CI: exportar `DATABASE_URL_MIGRACION` en el paso que migra, y `CRM_CLAVE_APP` / `CRM_CLAVE_MIGRADOR` si no se usan los valores por defecto.
- Propuesta de script de raíz (archivo de control): `"db:migrar": "pnpm --filter @crm/db db:migrar"`.
- El migrador crea las funciones `plataforma.otorgar_*` solo si faltan: si alguna vez cambian, hará falta versionarlas.
