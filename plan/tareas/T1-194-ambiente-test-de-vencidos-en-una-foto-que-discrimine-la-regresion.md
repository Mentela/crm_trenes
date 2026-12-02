---
id: T1-194
titulo: Ambiente: el test de vencido=true en una sola foto falla si vuelve la lectura en dos fotos
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-179]
requisitos: [REQ-AMB-017]
requiere_humano: false
---

## Objetivo

Seguimiento bajo de la tanda whst5yb5d (#203, T1-179). En `modulos/ambiente/src/http/pedidosEnUnaFoto.test.ts` (en `desarrollo` desde `3481998`, la PR #203 integrada), el test «REQ-AMB-017: con vencido=true, el alta concurrente tampoco cambia la página: la lectura sale de la foto de los plazos» da de alta, entre la consulta de plazos y la de la página, un pedido con un plazo que no cambia el resultado de `vencido=true`: con el código anterior a T1-179 (dos consultas sin foto común) también pasa, así que no protege contra esa regresión.

## Criterio de aceptación

- El test de `vencido=true` usa un alta concurrente que, leída fuera de la foto de los plazos, sí cambiaría la página (por ejemplo, un pedido vencido con un plazo que ya está entre los límites de la primera consulta), y falla si `listarPedidos` vuelve a leer plazos y página en dos fotos. Se comprueba revirtiendo a mano la foto común de T1-179 y viendo el test en rojo (se anota en las Notas).
- Si no hay forma de que `vencido=true` cambie por el alta concurrente, el test se reescribe para probar lo que de verdad garantiza, y su título lo dice; no se debilita ningún assert (CLAUDE.md: los tests no se aflojan).
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la tanda whst5yb5d (#203, T1-179), seguimientos del 2026-12-01.
- REQ-AMB-017; criterio de T1-179 (la lectura de plazos y página en una misma foto).
- Código en `origin/desarrollo` (`3082861`; T1-179 integrada en `3481998`): `modulos/ambiente/src/aplicacion/pedidos.ts` y `src/http/pedidosEnUnaFoto.test.ts`.

## Notas

- Creada por T1-186 (2026-12-01). Automática: depende de T1-179 (automática; la PR #203 ya está integrada, así que se puede tomar).
- Plan (2026-12-02): cambio chico, solo el test. Con `vencido=true` la página filtra por los plazos que trajo la primera consulta (`unnest` de los límites): un alta con un plazo que no estaba entre ellos nunca sale en la página, con o sin foto común. Por eso el alta concurrente pasa a usar el mismo plazo que el pedido vencido de la empresa (7 hábiles, ya entre los límites) y una recepción vencida (lunes 3/5, vence el 12/5): leída fuera de la foto de los plazos, la página la traería.
- Hecho: en `modulos/ambiente/src/http/pedidosEnUnaFoto.test.ts` el test de `vencido=true` usa ese alta, comprueba que el gancho corrió y que la página trae solo el vencido previo, y después que una lectura nueva trae los dos (con `leerPedido` en estado vencido). El título dice lo que prueba. Ningún assert se aflojó; el primer test no se tocó.
- Comprobación en rojo: reemplazando a mano la transacción REPEATABLE READ de `listarPedidos` por `listarEnFoto(deps.db, …)` (plazos y página en dos fotos), el test nuevo falla (la página trae también el alta concurrente); el test anterior de `vencido=true` (el de `origin/desarrollo`) pasaba igual con esa reversión. Con el código de T1-179 restaurado, los dos pasan.
