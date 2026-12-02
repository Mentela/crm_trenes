---
id: T1-94
titulo: Auditoría: la aplicación solo asegura las particiones siguientes, sin elegir desde cuándo ni cuántas
etapa: 1
modulo: plataforma/auditoria
estado: hecha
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

### Plan (sesión autónoma, 2026-11-30)

1. Tests primero en `src/auditoria.test.ts` (rojos): `asegurar_particiones_siguientes` en la lista de `SECURITY DEFINER` con `search_path` fijo y entre las funciones de `crm_auditoria`; `has_function_privilege` de `crm_app`: `crear_particiones` falso y `asegurar_particiones_siguientes` verdadero; `aclexplode` sin PUBLIC y `crm_app` ejecuta solo `tomar_cabeza` y `asegurar_particiones_siguientes`; `asegurarParticiones()` como `crm_app` repone el mes actual y el duodécimo siguiente (borrados antes por el superusuario), con dueño `crm_auditoria`, sin crear el decimocuarto, y `crear_particiones` como `crm_app` se niega.
2. Migración nueva `db/migraciones/0005-particiones-siguientes.sql` (la 0003 aplicada no se edita).
3. `asegurarParticiones(db)` sin `desde` ni `meses`.
4. `pnpm verificar`, revisión, SPEC.md y una línea nueva en `docs/arquitectura.md`.

### Hecho

- `db/migraciones/0005-particiones-siguientes.sql`: `auditoria.asegurar_particiones_siguientes()` (SQL, `SECURITY DEFINER`, `set search_path = pg_catalog, auditoria, pg_temp`, dueño `crm_auditoria`) llama `crear_particiones((now() at time zone 'UTC')::date, 13)`: el mes actual de la base y los 12 siguientes, lo mismo que deja `0001`. `otorgar_ejecucion_a_app` se la da a `crm_app` (y se la quita a PUBLIC); `revoke execute on function auditoria.crear_particiones(date, integer) from crm_app`.
- `src/auditar.ts`: `asegurarParticiones(db)` llama a la función nueva y sigue devolviendo los meses que no se pudieron crear. No tenía llamadores fuera del paquete (el trabajo mensual del worker sigue pendiente de T0-03).
- `src/auditoria.test.ts`: helpers `comoDueno()` (`set role crm_auditoria` desde el superusuario de la base de prueba) y `crearParticionesComoDueno()`. Los tests con fechas fijas (2020, 2031-2033, 2040) llaman `crear_particiones` como dueño sin cambiar sus asserts. Cambian, porque el criterio de aceptación cambia el contrato, los asserts que enumeraban los privilegios y las funciones `SECURITY DEFINER` (ahora con `asegurar_particiones_siguientes` y con `crear_particiones` negada a `crm_app`) y el test de `asegurarParticiones` como `crm_app`, que pasa a usar la función sin parámetros (antes pedía 2034).
- `SPEC.md` y una línea nueva en `docs/arquitectura.md` (la de T0-42 queda como estaba; la nueva aclara que `crear_particiones` ya no es de `crm_app`).
- Sin requisitos nuevos (`requisitos: []`); REQ-PLA-003 ya estaba `hecho`.
- Verificación: `pnpm verificar` en verde (318 archivos, 2971 tests). Revisión de código y seguridad hecha en la misma sesión leyendo los roles de `agents/` (esta sesión no tiene herramienta de subagentes): sin hallazgos críticos ni altos.
- Riesgo menor anotado: el test de `crm_app` calcula los meses con `now()` de la base; si el mes cambia entre la migración y la consulta (segundos antes de la medianoche UTC del último día) puede fallar una vez.

