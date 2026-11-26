# 0002. PostgreSQL con PostGIS, un esquema por módulo, Kysely y migraciones SQL

Estado: Propuesta (PostgreSQL + PostGIS aceptado el 2026-11-26; Kysely y el resto se aceptan al integrar la PR del plan raíz) · Fecha: 2026-11-26 · Decide: Lorenzo

## Contexto

La demo usa SQLite, que no soporta alta disponibilidad. La red se ubica por ramal y km con geometría (POSGAR 07, técnico 25.2.14.2), las posiciones de trenes y la auditoría crecen sin parar, y los registros se conservan unos 60 años.

## Opciones consideradas

| Opción                                                                           | A favor                                                                             | En contra                                                                      | Costo de operar          |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------ |
| A. PostgreSQL 17 + PostGIS, Kysely (SQL tipado) y migraciones `.sql` por esquema | SQL explícito y portable desde la demo; PostGIS y particiones sin pelear con un ORM | Más SQL a mano                                                                 | Base gestionada estándar |
| B. PostgreSQL + Drizzle ORM                                                      | Esquema en TypeScript                                                               | PostGIS, particiones y triggers de inalterabilidad terminan igual en SQL crudo | Igual                    |
| C. PostgreSQL + Prisma                                                           | Popular                                                                             | Un esquema global choca con un esquema por módulo; motor aparte                | Igual                    |

## Decisión

Opción A. Cada módulo tiene su esquema (`sucesos`, `peaje`, …) y su carpeta `db/migraciones/NNNN-descripcion.sql`. Las posiciones de trenes y la auditoría van en tablas particionadas por mes. Los archivos y evidencias van a un almacenamiento compatible con S3 con bloqueo de objetos (MinIO en desarrollo), nunca al disco.

## Consecuencias

- Las migraciones aplicadas son inmutables: el migrador guarda la huella de cada una y no arranca si una cambió. Un cambio es una migración nueva, en estilo expand/contract.
- Los tests de integración corren contra PostgreSQL real con PostGIS (Docker local, servicio en CI), nunca contra un mock.
- Cuándo revisar: si las series de posiciones superan lo que una tabla particionada sostiene con la meta de 300 ms.
