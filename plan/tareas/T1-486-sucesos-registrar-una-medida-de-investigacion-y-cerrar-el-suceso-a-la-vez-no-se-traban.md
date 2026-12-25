---
id: T1-486
titulo: Sucesos: registrar una medida de investigación y cerrar el suceso a la vez no se traban
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-473]
requisitos: [REQ-SUC-013]
requiere_humano: true
---

## Objetivo

`registrarMedida` (`src/aplicacion/medidas.ts`), con origen «investigación», bloquea el informe y después toma el suceso por la clave foránea de la medida. El cierre los toma al revés. Los dos a la vez se pueden trabar, y uno responde 500.

## Criterio de aceptación

- `registrarMedida` toma primero el suceso, pasando «compartir» a `sucesoAutorizado`, igual que `informeParaEscribir`.
- Un test fuerza el orden y falla con `deadlock detected` sin el arreglo.
- `pnpm verificar` en verde.

## Fuentes

- REQ-SUC-013; ADR 0009.

## Notas

- Prioridad media. No corrompe datos: quien recibe el 500 puede reintentar.
- Pedida por la sesión de revisión en la PR #490, 2026-12-25. Vista leyendo el código, sin reproducir.
