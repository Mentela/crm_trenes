---
id: T1-588
titulo: Sucesos: el test de las alertas de relojes espera a que se pueda limpiar la tabla
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

`src/aplicacion/alertasDeRelojes.test.ts` («leidas» en 0, línea 326) falla solo de vez en cuando y corta el CI de PR que no lo tocan: pasó en la #596, y antes una vez al probar la #590. Es un defecto del test, no de las alertas. Si el mantenimiento automático de PostgreSQL tiene una foto de la base abierta cuando corre el `vacuum` del test, las filas viejas no se pueden sacar del índice y se cuentan como leídas.

## Criterio de aceptación

- Se espera la condición, no el resultado: después de la marca se toma el número de la transacción actual y se espera, con un tope, a que ninguna otra conexión de esa base tenga en `pg_stat_activity` un `backend_xmin` anterior. Recién ahí, un solo `vacuum` y una sola medición, con los mismos asserts.
- Al llegar al tope falla y dice quién retiene la foto (`backend_type` y `application_name`), sin su consulta.
- Dos pruebas, contadas en la nota: con una transacción `repeatable read` abierta desde antes y soltada un poco después, pasa; con el índice o el filtro roto a propósito, sigue fallando en la primera medición.
- Si `backend_xmin` no alcanza (un slot, una transacción preparada), se frena y se muestra el caso a la sesión de revisión.
- Ningún assert se afloja, ni se repite la medición hasta que dé bien. `pnpm verificar` en verde.

## Fuentes

- PostgreSQL 17, «Routine Vacuuming» y `pg_stat_activity`.

## Notas

- Prioridad media: hasta que esté, cualquier PR puede perder una corrida del CI. No es sensible.
- Causa reproducida el 2026-12-29: 8 de 25 y 12 de 25 corridas fallan con el mantenimiento automático lento; 0 de 50 con él apagado. Que en el CI haya sido lo mismo es probable, no está confirmado.
- Decidida por la sesión de revisión en la PR #596, 2026-12-29.
