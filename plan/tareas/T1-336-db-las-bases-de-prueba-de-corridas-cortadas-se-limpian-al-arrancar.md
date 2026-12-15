---
id: T1-336
titulo: DB: las bases de prueba y las plantillas propias que deja una corrida cortada se limpian al arrancar la siguiente
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-002]
requiere_humano: false
---

## Objetivo

`crearBaseDePrueba` (`plataforma/db/src/pruebas.ts:97`) crea `crm_prueba_<hex>` (`:109`) y la borra con `cerrar()`; `plantilla.test.ts` crea plantillas propias `crm_plantilla_test_<hex>` (`:29`) y las borra en `afterAll` (`:34-41`). Si la corrida se corta, nada las borra: en el PostgreSQL de desarrollo compartido llegaron a quedar 827 bases huérfanas, que ocupan disco, alargan `pg_database` y hacen más lentas la creación desde la plantilla y los tests por tiempo (REQ-PLA-002, `plantilla.test.ts:126`). T0-16 ya lo anotaba como pendiente («El servidor de desarrollo tiene muchas `crm_prueba_*` huérfanas de corridas anteriores»).

## Criterio de aceptación

- **Marca con hora y dueño.** Cada base de prueba y cada plantilla propia de `plantilla.test.ts` queda marcada con su hora de creación y el proceso que la creó, sin cambiar el prefijo de su nombre (por ejemplo con `comment on database … is '{"inicio": …, "pid": …, "host": …}'`, o con la hora en el nombre después del prefijo). La tarea elige y lo dice en el comentario de `pruebas.ts`.
- **Limpieza al arrancar.** Una vez por proceso, antes de crear la primera base (por ejemplo dentro del `unaVez` de `crearBaseDePrueba`, `:111-114`), borra las bases `crm_prueba_%` y `crm_plantilla_test_%` que cumplan las dos condiciones: más viejas que una antigüedad con su motivo (por ejemplo 2 h) **y** sin conexiones en `pg_stat_activity`. Las que no tienen marca (de antes de esta tarea) cuentan como viejas. Una plantilla propia se desmarca antes de borrarla (`alter database … is_template false`). Nunca toca `crm_plantilla_pruebas`, las bases `crm_<id>` de los agentes ni otra que no tenga esos prefijos; no usa `drop database … with (force)` (T0-02: mataba conexiones de un pool que todavía cerraba). Un error al limpiar una base se loguea y no corta la corrida (otra corrida puede estar borrándola).
- Sin `vitest.config.*` nuevos ni cambios en el de la raíz (archivo de control).
- **Tests `REQ-PLA-002`** en `plataforma/db`: una base marcada como vieja y sin conexiones se borra; una reciente, o vieja con una conexión abierta, no; una sin marca y sin conexiones, sí; `crm_plantilla_pruebas` y una base con otro prefijo, nunca; una plantilla propia vieja se desmarca y se borra; la limpieza corre una sola vez por proceso.
- `SPEC.md` de `plataforma/db` (o el comentario de `pruebas.ts`) dice cómo se limpian.
- `pnpm verificar` en verde.

## Fuentes

- Observación del PostgreSQL de desarrollo compartido, 2026-12-15 (827 bases `crm_prueba_*` y `crm_plantilla_test_*` huérfanas); Notas de [T0-16](T0-16-db-plantilla-pruebas.md) y [T0-02](T0-02-db.md).
- Código leído en `origin/desarrollo` (`60d08e7`): `plataforma/db/src/pruebas.ts`, `src/plantilla.ts` (`PLANTILLA_DE_PRUEBAS`, `:13`) y `src/plantilla.test.ts`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md).
- **Automática:** `plataforma/db` no es zona marcada; el cambio es del entorno de pruebas y suma tests sin cambiar los existentes. Cambiar cómo `plantilla.test.ts` nombra sus plantillas propias no toca asserts.
- Los MinIO de prueba van aparte, en [T1-335](T1-335-archivos-los-minio-de-prueba-de-corridas-cortadas-se-limpian-al-arrancar.md) (`plataforma/archivos`, humana).
