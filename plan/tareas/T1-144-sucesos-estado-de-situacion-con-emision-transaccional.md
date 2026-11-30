---
id: T1-144
titulo: Sucesos: el estado de situación se emite, audita y publica en una sola transacción
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-143, T1-141]
requisitos: []
requiere_humano: false
---

## Objetivo

Pasar `emitirEstadoDeSituacion` (`src/aplicacion/tablero.ts`, T1-34) a la emisión transaccional de `@crm/informes` (T1-143), para que no quede un estado de situación emitido sin auditar ni publicar (hallazgo de la revisión de la PR #158).

## Criterio de aceptación

- `emitirEstadoDeSituacion` usa la transacción o el callback de `emitir` para auditar la emisión y publicar su evento junto con el registro del informe. Una emisión repetida (mismo corte, mismos datos) no audita ni publica otra vez.
- Test: si la auditoría o la publicación fallan, no queda informe registrado; emitir dos veces el mismo corte deja una sola auditoría.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #158 (T1-34), 2026-11-30.
- REQ-SUC-034.

## Notas

- Creada por T1-139 (2026-11-30). Depende de T1-141 porque las dos tocan `src/aplicacion/tablero.ts`.
