---
id: T1-163
titulo: Ambiente: filtro de pedidos vencidos resuelto en SQL con el calendario inyectado y paginación correcta
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-134]
requisitos: []
requiere_humano: false
---

## Objetivo

T1-134 hizo que el filtro `vencido` de `listarPedidos` use el mismo cálculo del calendario inyectado que el estado y `venceEn`, pero para lograrlo recorre los pedidos sin respuesta de a lotes de `LOTE_DEL_FILTRO_DE_VENCIDOS` (200) en memoria hasta juntar la página (`src/aplicacion/pedidos.ts`): con muchos pedidos y pocos vencidos, una sola página puede leer la tabla entera (revisión de la PR #178).

## Criterio de aceptación

- El filtro `vencido` (`true` y `false`) vuelve a resolverse en SQL, con el mismo cálculo del calendario inyectado: por ejemplo, para cada plazo distinto (`plazo_cantidad`, `plazo_unidad`) de los pedidos del alcance, se calcula con `calendarioDe(deps)` y `ahoraDe(deps)` el instante de recepción a partir del cual el pedido todavía no venció, y la consulta filtra `recibido_en` contra ese límite (sin usar `vence_en` guardado, que puede haber salido de otro calendario). El resultado tiene que coincidir con `relojDe` para cada pedido. Se elige y se escribe en Notas.
  - Si no se puede resolver en SQL, se acota: un tope de filas recorridas por pedido de página y `siguiente` apunta a la última fila **recorrida** (no a la última elegida), así la página siguiente sigue desde ahí sin repetir ni saltear, aunque la página vuelva con menos elementos que el límite.
- Tests de integración con más filas que una página (y más que un lote, si se mantiene el recorrido): con `vencido=true` y `vencido=false`, recorrer todas las páginas con `siguiente` da exactamente los pedidos que `relojDe` marca vencidos o no, sin repetidos ni faltantes, con un calendario inyectado con feriados que cambie el resultado respecto del `vence_en` guardado. Un pedido respondido nunca sale como vencido.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #178 (T1-134), 2026-12-01.
- Estándar de paginación de `delta4c-dev:api`.

## Notas

- Creada por T1-158 (2026-12-01).
