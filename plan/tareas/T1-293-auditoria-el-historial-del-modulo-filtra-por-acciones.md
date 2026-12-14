---
id: T1-293
titulo: Auditoría: el historial del módulo filtra por acciones, para que quien llama no lea los registros que no necesita
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: []
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #300 (T1-216, bienes), hallazgo **medio** tratado como seguridad y disponibilidad (no va a deuda). La parte de `modulos/bienes` es [T1-294](T1-294-bienes-la-verificacion-del-inventario-inicial-no-crece-sin-cota-ni-frena-la-carga-del-acta.md).

`historialDelModulo` (`plataforma/auditoria/src/historial.ts`, líneas 174 a 193 en `origin/desarrollo` `56a085b`; la rama `tarea/T1-216`, `c7ac32f`, no cambia `plataforma/auditoria`) devuelve **todos** los registros de los recursos pedidos (`where recurso = any(...) and secuencia > ...`, líneas 183 a 188), de a `LIMITES_DEL_HISTORIAL.registros` (1000, línea 28) por página. `PedidoDeHistorial` (líneas 39 a 55) no tiene forma de pedir solo ciertas acciones. En la #300, `registrosEncadenados` (`modulos/bienes/src/aplicacion/actaDelInventario.ts`, líneas 514 a 536 en `c7ac32f`) recorre todas las páginas del inventario y descarta en memoria lo que no es `cargar-acta` ni `comunicar-huella` (línea 530). Cada verificación del inventario deja un registro `verificar` del mismo recurso (`inventarioInicial.ts`, líneas 462 a 467), así que cada verificación lee todos los «verificar» anteriores: el costo crece sin cota con cada llamada, y se paga con el candado del acta tomado (T1-294).

## Criterio de aceptación

- `PedidoDeHistorial` suma `acciones?: readonly string[]`: con la lista, `historialDelModulo` devuelve solo los registros de los recursos pedidos cuya `accion` está en ella; sin ella, todo, como hoy (los usos actuales no cambian). El filtro va **en el SQL** (`and accion = any(${acciones}::text[])`), no en memoria: la página, el `limite` y el `siguiente` cuentan solo los registros que pasan el filtro.
- Validación en `recursosVisibles` (o junto a ella), sin leer la base, con el mismo error `invalido` de los demás campos: `acciones` tiene que ser una lista de 1 a N textos con valor (N con nombre, por ejemplo `LIMITES_DEL_HISTORIAL.acciones`, con su porqué en el comentario); una lista vacía es un error y no «todas» (pedir nada y recibir todo sería el error más caro). Una acción con otro formato que el de las que se auditan da 422, no una consulta vacía silenciosa.
- **Que no se lea de más en la base:** el índice actual es `registro_recurso (recurso, secuencia)` (`plataforma/auditoria/db/migraciones/0001-registro.sql`, línea 31); con el filtro, Postgres sigue recorriendo en el índice las filas del recurso que no pasan y las descarta. La tarea mide con `EXPLAIN (ANALYZE, BUFFERS)` un recurso con 10 000 registros de otra acción y 2 de la pedida y, si las filas leídas crecen con los de otra acción, suma una migración con un índice `(recurso, accion, secuencia)` (en la tabla particionada, con el procedimiento que ya usan las migraciones de `auditoria`). La PR deja el plan antes y después.
- La depuración para otras autoridades no cambia (Ley 25.326, art. 4 y 5): un registro que sigue a uno depurado sale sin huellas aunque el depurado no pase el filtro (el caso de `historial.test.ts`, línea 226, repetido con `acciones`).
- Tests contra PostgreSQL real, con `REQ-PLA-003` en el título, en `plataforma/auditoria/src/historial.test.ts`:
  - con `acciones: ["cargar-acta", "comunicar-huella"]` sobre un recurso con registros intercalados de otras acciones, sale solo lo pedido, en el orden de la cadena;
  - con `limite: 2` y más de 2 registros de otra acción entre los pedidos, cada página trae 2 registros que pasan el filtro y `siguiente` apunta al último devuelto (la página no queda corta ni vacía por los filtrados);
  - el filtro no saca registros de otra empresa ni de otro ramal que el alcance ya excluía (contrato 7.2.10.2), ni deja pasar el tipo de otro módulo;
  - `acciones: []`, una acción vacía o una lista más larga que el tope dan el error de validación sin consultar la base;
  - sin `acciones`, el resultado de cada test existente es el mismo (ningún test existente cambia ni se afloja).
- `historial-usos.test.ts` sigue pasando (el filtro no abre otra forma de leer el historial de otro módulo).
- El JSDoc de `PedidoDeHistorial` y `plataforma/auditoria/SPEC.md` dicen para qué es el filtro (quien solo necesita sus registros encadenados no lee los demás) y que no reemplaza el alcance.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #300 (T1-216), sesión del 2026-12-14, hallazgo medio (seguridad y disponibilidad).
- REQ-PLA-003; técnico 9.1.4 y 9.2.5; contrato 7.2.9.1 y 7.2.10.2; ADR 0011.
- `origin/desarrollo` (`56a085b`): `plataforma/auditoria/src/historial.ts` (`LIMITES_DEL_HISTORIAL`, línea 28; `PedidoDeHistorial`, 39 a 55; validación en `recursosVisibles`, 94 a 125; `historialDelModulo`, 174 a 193, la consulta en 183 a 188), `src/historial.test.ts` (líneas 113 a 300) y `db/migraciones/0001-registro.sql` (índice `registro_recurso`, línea 31).
- `origin/tarea/T1-216` (`c7ac32f`, la #300 sin integrar): `modulos/bienes/src/aplicacion/actaDelInventario.ts` (`historialDeBienes`, línea 502; `registrosEncadenados`, 514 a 536, el filtro en memoria en 518 y 530) y `src/aplicacion/inventarioInicial.ts` (el registro `verificar`, líneas 462 a 467).

## Notas

- Creada el 2026-12-14 por [T1-282](T1-282-plan-seguimientos-de-la-revision-de-294-295-y-297.md).
- **Humana:** toda tarea de `plataforma/auditoria` es `requiere_humano` (instrucción 8 de T0-30; `docs/automatizacion.md`, «Decisiones humanas»). No depende de nada humano pendiente (`historialDelModulo` es de T1-187, hecha) y se puede tomar ya. La única tarea que depende de esta es T1-294, también humana (instrucción 9).
- **Un módulo por tarea:** esta tarea no toca `modulos/bienes`; usar el filtro en `registrosEncadenados` es de T1-294.
- Si el índice nuevo hace falta, la migración es de `crm_auditoria` (dueño del esquema, ADR 0011) y la PR lo dice.
