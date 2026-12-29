---
id: T1-588
titulo: Sucesos: el test de las alertas de relojes espera a que se pueda limpiar la tabla
etapa: 1
modulo: modulos/sucesos
estado: hecha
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

### Qué se hizo (2026-12-29)

- `esperarQueSePuedaLimpiar`, en el mismo archivo de test, corre después de la marca y antes del `vacuum`. Toma el número de la transacción actual y mira `pg_stat_activity` cada 50 ms, hasta 20 s, mientras otra conexión de esa base tenga un `backend_xmin` anterior. Después sigue el mismo `vacuum analyze`, una sola vez, y una sola medición.
- Ningún assert cambió. No se tocó código de producción ni el tiempo de espera del test.
- **Qué se cuenta de más:** PostgreSQL elige leer el índice por mapa de bits, y ese nodo cuenta también las entradas de versiones viejas que el `vacuum` no pudo sacar.

**Prueba 1, la foto que se suelta.** Una transacción `repeatable read` abierta antes de la marca y soltada a los 6 s:

- El test de antes falla 3 de 3, con 303 entradas leídas.
- El de ahora pasa 3 de 3, con 0. Con el archivo final se repitió una vez y pasa.
- Si la foto dura más que el tope, falla con «A los 20000 ms sigue abierta una foto que no deja limpiar la tabla: client backend (foto)».

**Prueba 2, lo roto a propósito.** Falla en la primera medición, porque PostgreSQL deja de usar `relojes_de_24_horas_por_avisar`:

- con el índice de 0024 sin la marca en su condición;
- con la consulta sin `alertado_vencido_en is null`.

**Repeticiones del archivo completo:**

| Mantenimiento automático | Antes | Ahora |
| --- | --- | --- |
| Normal (el de `pnpm infra`), dos corridas a la vez | 1 falla de 3 (con 3 entradas leídas), de a una | 0 fallas de 30 |
| Cada 1 s y unas 50 veces más lento, dos a la vez | 26 fallas de 30 | 1 de 30, por el tope |
| Cada 1 s y unas 500 veces más lento, de a una | 18 fallas de 25 | 0 de 25 |

La última fila se midió con la misma espera y un test de más, que después se sacó.

**Para la sesión de revisión, dos límites de `backend_xmin`:**

- **No ve todo lo que retiene.** Una transacción que ya escribió y quedó abierta sin foto (`read committed`, a la espera) tiene `backend_xmin` vacío y `backend_xid` cargado, y también impide limpiar. Se probó a propósito: con una así, abierta antes de la marca, la espera no la ve y el test falla 3 de 3 con 303 entradas. Este archivo no abre ninguna y no apareció en las repeticiones. Se cubre mirando también `backend_xid`; no se hizo porque el criterio pide `backend_xmin` y mostrar el caso.
- **A veces espera de más.** Un `vacuum` automático de otra tabla muestra su `backend_xmin`, pero PostgreSQL no lo tiene en cuenta para limpiar. Con el mantenimiento unas 500 veces más lento y dos corridas a la vez, los que duraban más de 20 s hicieron llegar al tope. Con la configuración normal no pasó.
