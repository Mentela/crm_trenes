---
id: T1-250
titulo: DB: rol crm_worker en las bases de prueba, miembro de crm_app con herencia y sin SET, sin CREATE en la base
etapa: 1
modulo: plataforma/db
estado: hecha
depende: []
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Primera consecuencia del [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Aceptada, B + ii, por delegación de Lorenzo, revisar al cierre; `plan/decisiones.md`, «Aceptadas por delegación», 2026-12-09): el worker atiende con un rol propio, `crm_worker`, que no comparte con la API. Es miembro de `crm_app` con `inherit true, set false` para que los handlers de los módulos escriban con el DML que cada migración da a `crm_app` en la transacción de la recepción (`plataforma/eventos/src/despachador.ts`, `procesarInterno`), sin poder asumir `crm_app` ni tener DDL. Los grants del despachador y de pg-boss se los da después T1-248 (`plataforma/eventos`); la credencial la lee T1-249 (`apps/worker`). Las dos dependen de esta.

Como T1-124 hizo con `crm_exportacion` (ADR 0015), el rol lo crea `plataforma/db` en las bases de prueba (`rolesDePrueba.ts`, la única fuente de código que crea roles); en desarrollo, CI y producción lo provee quien administra la base (archivo de control, lo hace Lorenzo).

## Criterio de aceptación

- `plataforma/db/src/rolesDePrueba.ts`, por el mismo camino que `crm_exportacion` (T1-124):
  - `RolesDeBase` suma `worker?: string` (opcional, como `exportacion`: los juegos de roles propios de `roles.test.ts` no lo traen) y `ROLES.worker = "crm_worker"`;
  - `clavesDePrueba` suma `worker` desde `CRM_CLAVE_WORKER`, por omisión `crm_worker` (solo desarrollo y CI, nunca la clave de un despliegue);
  - `asegurarRolesDePrueba` asegura `crm_worker` con `asegurarRol` (`LOGIN`, `nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit`) y, si falta, la membresía `grant "crm_app" to "crm_worker" with inherit true, set false` (sin `admin`; PostgreSQL 16 o más: `docker-compose.yml` y CI usan `postgis/postgis:17-3.5`). Si la membresía ya existe con otras opciones (`set` o `admin` verdaderos, o `inherit` falso), la alinea; si `crm_worker` es miembro de cualquier otro rol, falla con un error que cita el ADR 0018 (como el chequeo de `crm_app` y `crm_exportacion`). Idempotente y tolerante a procesos en paralelo (`sinCarreras`), como los otros roles;
  - `sqlDePermisosDeBase` le da solo `connect` en la base, como a `crm_exportacion`: nada de CREATE ni TEMPORARY (ADR 0011).
- `plataforma/db/src/pruebas.ts`: `base.urlWorker` (cadena como `crm_worker`, como `urlExportacion`) para que T1-248 y T1-249 se conecten con él. Un pool propio solo si un test de esta tarea lo pide.
- Tests en `plataforma/db/src/roles.test.ts` (REQ-PLA-003 en el título), sobre una base de prueba:
  - `crm_worker` existe, entra con la clave de prueba y no es superusuario ni tiene `CREATEDB`, `CREATEROLE`, `REPLICATION` ni `BYPASSRLS`;
  - es miembro de `crm_app` y de ningún otro rol (`pg_auth_members`): `inherit_option` verdadero, `set_option` y `admin_option` falsos;
  - hereda: una tabla de prueba con `grant select, insert` a `crm_app` (y nada a `crm_worker`) se lee y se escribe conectado como `crm_worker`;
  - no puede asumir `crm_app`: `set role crm_app` falla con 42501;
  - no tiene CREATE en la base (`has_database_privilege('crm_worker', current_database(), 'CREATE')` falso, y `create schema` como `crm_worker` falla con 42501), ni TEMPORARY, ni CREATE en `public`;
  - un rol que ya existía con otros atributos, otra contraseña o la membresía con `set true` queda como lo pide el ADR 0018 (como el caso de `crm_app` de T0-40);
  - si `crm_worker` es miembro de otro rol (por ejemplo `crm_migrador`), `asegurarRolesDePrueba` se niega a seguir.
- `crm_app` no cambia (ADR 0011): sigue sin ser miembro de ningún rol (que `crm_worker` sea miembro de `crm_app` no lo hace miembro de nada). Los tests existentes de `plataforma/db` siguen pasando sin aflojarse; la expectativa de `clavesDePrueba` en `roles.test.ts` («las contraseñas de prueba salen de…») se amplía con `worker`, como la amplió T1-124 con `exportacion` (el criterio la suma a `clavesDePrueba`), sin quitar nada.
- `pnpm verificar` pasa.

## Fuentes

- [ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md) (Aceptada, B + ii), «Decisión» y «Consecuencias»; [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md) (roles separados, sin DDL para quien atiende); [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md) y T1-124 (precedente: `crm_exportacion` en las bases de prueba).
- Verificado contra `origin/tarea/T1-243` (`df651f6`): `plataforma/db/src/rolesDePrueba.ts` (`ROLES`, `clavesDePrueba`, `asegurarRol`, `asegurarRolesDePrueba`, que hoy rechaza membresías de `crm_app` y `crm_exportacion`, y `sqlDePermisosDeBase`); `plataforma/db/src/pruebas.ts` (`urlExportacion`); `plataforma/db/src/roles.test.ts`; `docker-compose.yml` y `.github/workflows/ci.yml` (`postgis/postgis:17-3.5`).

## Notas

- Creada por T1-243 (2026-12-09), al aceptarse el ADR 0018 por delegación de Lorenzo. **Humana**: cambia los roles de la base (ADR 0011), como T1-124 y T0-40.
- No es una migración: los roles son de todo el servidor y las migraciones los suponen (`rolesDePrueba.ts`, encabezado).
- Pendiente de Lorenzo (archivos de control, no se tocan aquí): crear `crm_worker` en `infra/postgres/01-roles.sh` (con `CRM_CLAVE_WORKER`, `connect` en la base y la membresía en `crm_app` con `inherit true, set false`), en `docker-compose.yml`, en CI y en la base gestionada, y la variable `DATABASE_URL_WORKER` en `.env.example`, `docker-compose.yml` y CI (lista en las Notas de T1-243).
- Plan (2026-12-10, agente): 1) tests en `roles.test.ts` (REQ-PLA-003) para cada criterio, en rojo; 2) `ROLES.worker`, `clavesDePrueba.worker`, `asegurarRol` + membresía y `sqlDePermisosDeBase` en `rolesDePrueba.ts`; 3) `base.urlWorker` en `pruebas.ts`; 4) `pnpm verificar`.
- Hecho (2026-12-10): `rolesDePrueba.ts` suma `worker` a `RolesDeBase` (opcional), `ROLES.worker = "crm_worker"` y `CRM_CLAVE_WORKER` (por omisión `crm_worker`); `asegurarRolesDePrueba` asegura el rol con `asegurarRol` y, en `asegurarMembresiaDelWorker`, crea o alinea la membresía con `grant … with inherit true, set false, admin false` (en PostgreSQL 16+ un GRANT sobre una membresía existente cambia sus opciones; verificado en 17.5). Si después del GRANT queda una membresía desalineada (por ejemplo, otorgada por otro grantor) o si `crm_worker` es miembro de otro rol, falla citando el ADR 0018. `sqlDePermisosDeBase` le da solo `connect`. `pruebas.ts` expone `base.urlWorker`; no se agregó pool propio (ningún test lo pidió).
- Tests nuevos (describe «rol crm_worker en las bases de prueba (ADR 0018)»): atributos y login, membresía única con opciones (`pg_auth_members`) y `crm_app` sin membresías, herencia del DML de `crm_app` sobre una tabla con grants solo a `crm_app`, `set role crm_app` 42501, sin CREATE/TEMPORARY en la base ni CREATE en `public` (`create schema`, tabla temporal y tabla en `public` fallan con 42501), concurrencia (6 procesos), rol preexistente con `createdb noinherit`, otra clave y membresía `inherit false, set true, admin true` que queda alineado, y rechazo si es miembro de otro rol. La expectativa de `clavesDePrueba` se amplió con `worker` sin quitar nada.
- Revisión: el plugin no está registrado en la sesión y no hubo herramienta de subagentes; se hizo la revisión con el criterio de `revisor-codigo` sobre el diff. Hallazgo corregido: el conteo de grants propios de `crm_worker` miraba la base de `DATABASE_URL` en lugar de la de prueba (ahora usa `base.pool` y comprueba además los 2 grants de `crm_app`).
- Sigue pendiente de Lorenzo (archivos de control, sin cambios aquí): `crm_worker` en `infra/postgres/01-roles.sh`, `docker-compose.yml`, CI y la base gestionada, y `CRM_CLAVE_WORKER`/`DATABASE_URL_WORKER` donde corresponda. Mientras CI no lo cree, `asegurarRolesDePrueba` lo crea en las bases de prueba (el rol administrador de CI tiene `CREATEROLE`).
