---
id: T1-336
titulo: DB: las bases de prueba y las plantillas propias que deja una corrida cortada se limpian al arrancar la siguiente
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-002]
requiere_humano: true
---

## Objetivo

`crearBaseDePrueba` (`plataforma/db/src/pruebas.ts:97`) crea `crm_prueba_<hex>` (`:109`) y la borra con `cerrar()`; `plantilla.test.ts` crea plantillas propias `crm_plantilla_test_<hex>` (`:29`) y las borra en `afterAll` (`:34-41`). Si la corrida se corta, nada las borra: en el PostgreSQL de desarrollo compartido llegaron a quedar 827 bases huérfanas, que ocupan disco, alargan `pg_database` y hacen más lentas la creación desde la plantilla y los tests por tiempo (REQ-PLA-002, `plantilla.test.ts:126`). T0-16 ya lo anotaba como pendiente («El servidor de desarrollo tiene muchas `crm_prueba_*` huérfanas de corridas anteriores»).

## Criterio de aceptación

- **Marca con hora en el nombre.** Cada base de prueba y cada plantilla propia de `plantilla.test.ts` lleva su hora de creación en el nombre, después del prefijo (por ejemplo `crm_prueba_<segundos-unix>_<hex>`), así la marca nace con la base y no hay ventana entre `create database` y la marca. Un `comment on database` con el proceso dueño puede sumarse como dato, pero la antigüedad se lee del nombre. El comentario de `pruebas.ts` dice el formato.
- **Limpieza al arrancar.** Una vez por proceso, antes de crear la primera base (por ejemplo dentro del `unaVez` de `crearBaseDePrueba`, `:111-114`), borra las bases `crm_prueba_%` y `crm_plantilla_test_%` que cumplan las dos condiciones: más viejas que una antigüedad con su motivo (por ejemplo 2 h) **y** sin conexiones en `pg_stat_activity`. Una base sin hora en el nombre (de ramas de antes de esta tarea, que pueden estar corriendo en el mismo PostgreSQL compartido) **no se borra**: no hay forma de saber si es de una corrida viva, y una plantilla propia o un pool ocioso no tienen conexiones entre usos. Esas quedan para la limpieza manual documentada. Una plantilla propia se desmarca antes de borrarla (`alter database … is_template false`). Nunca toca `crm_plantilla_pruebas`, las bases `crm_<id>` de los agentes ni otra que no tenga esos prefijos; no usa `drop database … with (force)` (T0-02: mataba conexiones de un pool que todavía cerraba). Un error al limpiar una base se loguea y no corta la corrida (otra corrida puede estar borrándola).
- **Test existente que cambia:** `plataforma/db/src/pruebas.test.ts:38` (`expect(a.nombre).toMatch(/^crm_prueba_[0-9a-f]{16}$/)`) pasa a exigir el formato nuevo con la misma exactitud (por ejemplo `/^crm_prueba_\d{10}_[0-9a-f]{16}$/`), sin aflojarlo ni cambiar el título; la PR lista el assert de antes y el de después.
- Sin `vitest.config.*` nuevos ni cambios en el de la raíz (archivo de control).
- **Tests `REQ-PLA-002`** en `plataforma/db`: una base marcada como vieja y sin conexiones se borra; una reciente, o vieja con una conexión abierta, no; una sin hora en el nombre y sin conexiones, no (aunque sea vieja); una recién creada con hora actual y sin conexiones, no; `crm_plantilla_pruebas` y una base con otro prefijo, nunca; una plantilla propia vieja se desmarca y se borra; la limpieza corre una sola vez por proceso.
- `SPEC.md` de `plataforma/db` (o el comentario de `pruebas.ts`) dice cómo se limpian, y cómo borrar a mano (con la misma condición de `pg_stat_activity`) las que quedaron sin hora en el nombre.
- `pnpm verificar` en verde.

## Fuentes

- Observación del PostgreSQL de desarrollo compartido, 2026-12-15 (827 bases `crm_prueba_*` y `crm_plantilla_test_*` huérfanas); Notas de [T0-16](T0-16-db-plantilla-pruebas.md) y [T0-02](T0-02-db.md).
- Código leído en `origin/desarrollo` (`60d08e7`): `plataforma/db/src/pruebas.ts`, `src/plantilla.ts` (`PLANTILLA_DE_PRUEBAS`, `:13`) y `src/plantilla.test.ts`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md).
- **Humana:** la hora en el nombre cambia el assert exacto de `pruebas.test.ts:38` (ajuste de la revisión de la PR #345); cambiar un assert existente lo aprueba una persona. Ninguna automática depende de ella. Cambiar cómo `plantilla.test.ts` nombra sus plantillas propias no toca asserts.
- Ajuste de la revisión de la PR #345: la marca va en el nombre y las bases sin marca no se borran, porque en el PostgreSQL compartido corren a la vez ramas de antes de esta tarea (una plantilla o un pool ocioso no tienen conexiones y se borrarían en medio de una corrida viva).
- Los MinIO de prueba van aparte, en [T1-335](T1-335-archivos-los-minio-de-prueba-de-corridas-cortadas-se-limpian-al-arrancar.md) (`plataforma/archivos`, humana).
