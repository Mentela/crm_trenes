---
id: T1-392
titulo: Sucesos: la recurrencia del tablero pide los pasos a nivel en lote
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-391]
requisitos: []
requiere_humano: false
---

## Objetivo

Cumplir el criterio que T1-153 dejó pendiente (PR #415): la recurrencia de una página del tablero hace una cantidad fija de consultas, y no una por cada paso a nivel distinto.

## Criterio de aceptación

- `recurrenciasDe` (`src/aplicacion/indicadores.ts`) usa el método en lote de [T1-391](T1-391-red-ferroviaria-pasos-a-nivel-cercanos-de-varias-ubicaciones-en-una-consulta.md).
- Un test cuenta las consultas con una página de pocos sucesos y con una llena: es la misma cantidad.
- El resultado no cambia: los tests de recurrencia que ya existen pasan sin tocarlos.
- Si la red falla, el tablero sigue respondiendo sin el dato de recurrencia, como hoy.
- `pnpm verificar` en verde.

## Fuentes

- [T1-153](T1-153-sucesos-tablero-sin-datos-de-otro-alcance-y-recurrencia-en-lote.md); SO-PE-001 V.2.1 y V.2.6.
