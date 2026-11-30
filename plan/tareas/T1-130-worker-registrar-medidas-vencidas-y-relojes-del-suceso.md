---
id: T1-130
titulo: Worker: registrar las tareas de medidas vencidas y de relojes del suceso
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-27, T1-30]
requisitos: []
requiere_humano: false
---

## Objetivo

`@crm/sucesos/worker` exporta `crearTareaDeMedidasVencidas` (T1-30) y `crearTareaDeRelojesDelSuceso` (T1-27), pero el worker no registra ninguna de las dos. Hasta que las registre, la alerta de medidas vencidas (REQ-SUC-013) y los avisos de los relojes de 24 h del suceso (REQ-SUC-004 a REQ-SUC-006) no corren.

## Criterio de aceptación

- `apps/worker/src/registro.ts` suma `crearTareaDeMedidasVencidas` y `crearTareaDeRelojesDelSuceso` a las tareas de `sucesos`, con la misma configuración de la concesión que `crearTareasDeSucesos`.
- `apps/worker/src/composicion.test.ts` suma `sucesos.medidas-vencidas` y `sucesos.relojes-del-suceso` a `TAREAS_DE_LA_ETAPA_1`.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #149 (T1-30), 2026-11-30; notas de T1-27.
- REQ-SUC-004 a REQ-SUC-006, REQ-SUC-013.

## Notas

- Creada por T1-128 (2026-11-30).
