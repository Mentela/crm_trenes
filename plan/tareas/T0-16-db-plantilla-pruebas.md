---
id: T0-16
titulo: Bases de prueba desde una plantilla con PostGIS
etapa: 0
modulo: plataforma/db
estado: hecha
depende: [T0-02]
requisitos: [REQ-PLA-002]
requiere_humano: false
---

## Objetivo

`crearBaseDePrueba()` tarda unos 2 s por base (`CREATE DATABASE` más `CREATE EXTENSION postgis`) y con varios agentes en paralelo las creaciones se encolan hasta pasar los timeouts. Crear cada base desde una plantilla que ya tenga PostGIS, preparada una sola vez por servidor, sin carreras entre procesos.

## Criterio de aceptación

- La plantilla (`crm_plantilla_pruebas`) se crea una sola vez aunque varios procesos llamen a la vez (lock consultivo o equivalente) y ya trae PostGIS.
- `crearBaseDePrueba()` crea la base desde la plantilla, sin `CREATE EXTENSION` por base; si la plantilla está ocupada por otra sesión, reintenta en lugar de fallar.
- Test de concurrencia: 8 bases creadas en paralelo terminan sin errores, cada una con `postgis_version()`.
- Medición en el test: crear y borrar una base tarda menos de 1 s sin carga en la máquina local.
- Los tests existentes de `pruebas.test.ts` y `monorepo.test.ts` siguen en verde sin cambios en sus asserts.

## Fuentes

- `plataforma/db/src/pruebas.ts` (helper actual) y ADR 0002.
- PostgreSQL: `CREATE DATABASE … TEMPLATE`, restricción de sesiones sobre la base plantilla.

## Notas

- Creada por la sesión principal el 2026-11-26: con 6 agentes en paralelo los tests de integración pasaban los 30 s y se subieron los timeouts globales a 60 s (`vitest.config.ts`). Con esta tarea se pueden bajar.
- Plan (sesión autónoma, 2026-11-26): 1) tests de cada criterio en `plantilla.test.ts`; 2) `plantilla.ts` con `prepararPlantilla()` y `crearBaseDesdePlantilla()`; 3) `crearBaseDePrueba()` clona la plantilla y recuerda por proceso que ya está lista; 4) `pnpm verificar`.
- Hecho: `plataforma/db/src/plantilla.ts`. La plantilla `crm_plantilla_pruebas` se arma bajo `pg_advisory_lock(hashtext(nombre))` con un nombre provisorio (`<nombre>_<hex>`), se le instala PostGIS y recién completa se renombra y se marca `is_template`. El lock consultivo es por base: turna a los procesos de un mismo agente (misma `DATABASE_URL`), pero no a agentes con bases distintas; entre ellos decide el `rename` (el que pierde recibe 42P04, o 23505 si los dos renombran a la vez, y borra su provisoria). Así nunca queda una plantilla sin PostGIS aunque un proceso muera a mitad. `crearBaseDePrueba()` hace `CREATE DATABASE … TEMPLATE crm_plantilla_pruebas` sin `CREATE EXTENSION` y reintenta (hasta 6 veces, con espera creciente) si PostgreSQL rechaza con 55006 porque otra sesión está conectada a la plantilla. Opción nueva `plantilla` para usar otra (la usan los tests que ocupan o recrean una plantilla, así no frenan a los demás procesos).
- Tests (`plantilla.test.ts`, REQ-PLA-002): creación única con 6 sesiones a la vez; una sola plantilla entre sesiones de bases distintas (este test encontró el 23505 del rename simultáneo); reintento con la plantilla ocupada 6 s; 8 bases en paralelo con `postgis_version()`; crear y borrar una base, la mejor de tres, por debajo de 1 s (medido: unos 240 ms por base). `pruebas.test.ts` y `monorepo.test.ts` sin cambios y en verde.
- REQ-PLA-002 ya estaba en `Estado: hecho`; no se tocó.
- Para otra tarea (fuera del alcance de `plataforma/db`): bajar `testTimeout`/`hookTimeout` de `vitest.config.ts` (60 s / 120 s), que se subieron por la lentitud que esta tarea resuelve.
- Pendientes conocidos: si un proceso muere mientras arma la plantilla queda una base `crm_plantilla_pruebas_<hex>` huérfana (no estorba; se borra a mano). Si se actualiza la imagen de PostGIS, la plantilla conserva la versión con la que se creó hasta que se la borre (`alter database crm_plantilla_pruebas is_template false; drop database crm_plantilla_pruebas`). El servidor de desarrollo tiene muchas `crm_prueba_*` huérfanas de corridas anteriores, ajenas a esta tarea.
- Revisión: hecha en el mismo contexto (no había subagentes disponibles para revisores independientes); se corrigió la validación de identificadores en `crearBaseDesdePlantilla()`.
