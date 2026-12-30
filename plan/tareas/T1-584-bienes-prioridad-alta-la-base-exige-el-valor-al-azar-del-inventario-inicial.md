---
id: T1-584
titulo: Bienes: prioridad alta: la base exige el valor al azar del inventario inicial
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-564, T1-565, T1-583]
requisitos: [REQ-BIE-005, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Desde [T1-564](T1-564-bienes-prioridad-alta-la-huella-del-inventario-inicial-no-deja-probar-nombres.md) la huella del inventario inicial lleva un valor al azar, para que no se puedan probar nombres con ella. Hoy lo exige la aplicación, pero la base acepta un pedido nuevo o un inventario sin él. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- La base rechaza un pedido de congelamiento nuevo sin el valor, y un inventario que se inserta sin él, también si los escribe la dueña de las tablas.
- Las filas de antes no se tocan: un pedido anterior a la 0025 se puede rechazar o retirar, y un inventario ya congelado se lee y se verifica igual. Test que migra sobre una base con esas filas.
- Un test falla si `sinCitarLaFila` (`src/aplicacion/comun.ts`) deja de sacar `where`.
- Tests por ruta y directo en la base, en rojo antes. Los asserts existentes no se aflojan. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; Ley 25.326, art. 4; REQ-BIE-005 y REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #586, 2026-12-29, por delegación.
- Cambia la base: migración nueva, la siguiente libre del módulo.
