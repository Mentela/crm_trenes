---
id: T1-94
titulo: Auditoría: la aplicación solo asegura las particiones siguientes, sin elegir desde cuándo ni cuántas
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T0-42]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar lo que quedó de la revisión de la PR #64 (T0-42): `crear_particiones(desde, meses)` es `SECURITY DEFINER` y `crm_app` la puede llamar con cualquier fecha. Llamadas repetidas con fechas lejanas acumulan particiones vacías que la aplicación no puede borrar y que encarecen la planificación de las consultas a `auditoria.registro`.

## Criterio de aceptación

- Nueva `auditoria.asegurar_particiones_siguientes()` sin parámetros, `SECURITY DEFINER` con `search_path` fijo: crea las particiones del mes actual de la base y los 12 siguientes; `crm_app` la ejecuta (test como `crm_app`).
- `crm_app` pierde EXECUTE sobre `crear_particiones(date, integer)`; la sigue usando el dueño (migraciones y tests) (test con `has_function_privilege`).
- `asegurarParticiones()` de `@crm/auditoria` llama a la función nueva; los tests que crean particiones en fechas fijas lo hacen como dueño, sin cambiar sus asserts.
- Ninguna función del esquema queda ejecutable por PUBLIC (el test de `aclexplode` de T0-42 sigue en verde).
- Migración nueva; la aplicada no se edita.

## Fuentes

- [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md)
- [plan/requisitos/PLA.md](../requisitos/PLA.md) (REQ-PLA-003, ya `hecho`)

## Notas

- Creada por la sesión de revisión el 2026-11-28 con lo que quedó pendiente al integrar la PR #64 (comentarios de revisión en la PR).
- `requiere_humano: true`: `plataforma/auditoria` la aprueba una persona.
