---
id: T1-476
titulo: Bienes: prioridad alta: otra persona confirma el congelamiento del inventario inicial
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-432]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

`congelarInventarioInicial` (`src/aplicacion/inventarioInicial.ts`) lo hace una sola persona, sin confirmación, y no tiene vuelta atrás. Con la fecha o la referencia del acta mal escritas, la red solo podría confirmar la suya repitiendo el error, y la fecha corre la línea de base de 2 años. En la red ya se decidió que no alcanza una sola persona. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Una persona del concesionario con alcance sobre la línea entera pide congelar, con la fecha y la referencia del acta. Otra, con el mismo alcance, lo confirma o lo rechaza con motivo. Quien pidió puede retirarlo. Sin confirmar no congela nada.
- Antes de confirmar se ve qué se va a congelar, con su huella. Si el contenido cambió desde el pedido, responde 409 y hay que pedirlo de nuevo.
- Si la red tiene confirmada otra acta, responde 409 al pedir y al confirmar, con la regla y el orden de candados de [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md).
- La base también impide que confirme quien pidió. Las dos personas quedan en la auditoría y en el inventario congelado. Con dos confirmaciones a la vez se congela una sola vez.
- La ruta de un solo paso sigue abierta y anda igual hasta [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md), para no romper la carga de datos de prueba. La nota de la PR lo dice.
- Tests vistos en rojo por cada regla. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1; contrato 5.4.2 y 9.6.7; ADR 0017; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** el congelado no tiene vuelta atrás.
- Pedida por la sesión de revisión en la PR #482, 2026-12-25.
