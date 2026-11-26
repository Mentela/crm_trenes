---
id: T0-16
titulo: Bases de prueba desde una plantilla con PostGIS
etapa: 0
modulo: plataforma/db
estado: lista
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
