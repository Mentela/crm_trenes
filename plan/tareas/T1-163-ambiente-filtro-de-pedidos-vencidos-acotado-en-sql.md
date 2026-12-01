---
id: T1-163
titulo: Ambiente: filtro de pedidos vencidos resuelto en SQL con el calendario inyectado y paginación correcta
etapa: 1
modulo: modulos/ambiente
estado: hecha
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
- Plan y resolución (2026-12-01, agente autónomo): se eligió resolverlo en SQL, sin el recorrido de a lotes.
  - Dominio: `recibidoSinVencerDesde(plazo, ahora, calendario)` en `src/dominio/pedidos.ts` da la medianoche argentina
    del primer día de recepción cuyo vencimiento (con el calendario inyectado) todavía no pasó. Vale porque el
    vencimiento depende solo de la fecha civil argentina de la recepción y no retrocede si la recepción es posterior; se
    busca hacia atrás desde hoy con saltos que se duplican y después binaria (pocas evaluaciones por plazo).
  - Aplicación (`listarPedidos`): con `vencido` definido, una consulta `distinct` trae los plazos
    (`plazo_cantidad`, `plazo_unidad`) de los pedidos sin respuesta del alcance; para cada uno se calcula el límite y la
    consulta de la página filtra `recibido_en < límite` (vía `unnest` de tres arreglos) y sin respuesta para
    `vencido=true`, y la negación para `vencido=false`. No usa `vence_en` guardado. La página es `limite + 1` filas por
    id y `siguiente` es el id de la última devuelta, como sin filtro. Se borró `LOTE_DEL_FILTRO_DE_VENCIDOS`.
  - Tests: unitario en `src/dominio/pedidos.test.ts` (el límite coincide con `estadoDelPedido` para seis plazos, dos
    calendarios, tres horas y recepciones en los bordes de la medianoche durante 110 días) e integración en
    `src/http/comunicaciones.test.ts` (16 pedidos, 4 plazos, 2 respondidos, páginas de 3, tres calendarios que cambian
    el resultado respecto del `vence_en` guardado; recorrer con `siguiente` da exactamente lo que marca `relojDe`).
  - Límite conocido: si entre la consulta de plazos y la de la página se da de alta un pedido con un plazo que no estaba,
    esa página lo trata como no vencido (sale en `vencido=false`); la siguiente consulta ya lo ve bien.
  - Revisión: no había herramienta de subagentes en la sesión; se hizo la revisión de código y seguridad sobre el diff
    sin subagentes (SQL parametrizado, alcance aplicado también a la consulta de plazos, paginación estable por id).
