---
id: T1-583
titulo: Worker: prioridad alta: los tests de los PDF del acta siembran el pedido con su valor al azar
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-564]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

`apps/worker/src/conciliarPdfsDelActa.test.ts` carga por SQL un pedido de congelamiento y su inventario sin el valor al azar de [T1-564](T1-564-bienes-prioridad-alta-la-huella-del-inventario-inicial-no-deja-probar-nombres.md). Mientras siga así, la base no lo puede exigir ([T1-584](T1-584-bienes-prioridad-alta-la-base-exige-el-valor-al-azar-del-inventario-inicial.md)). **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- El test siembra el pedido y el inventario con el mismo valor, con la forma que controla la migración 0025 de bienes.
- Los asserts no cambian. La nota dice si hay otro test de `apps/` que siembre pedidos o inventarios por SQL, y cuál.
- Probado a mano, sin dejarlo en la PR: con la base exigiendo el valor, estos tests siguen en verde.
- `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; REQ-BIE-005.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #586, 2026-12-29, por delegación.
