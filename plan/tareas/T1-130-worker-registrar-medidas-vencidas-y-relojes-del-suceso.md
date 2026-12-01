---
id: T1-130
titulo: Worker: registrar las tareas de medidas vencidas y de relojes del suceso
etapa: 1
modulo: apps/worker
estado: hecha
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
- Plan (2026-12-01): (1) test primero: sumar `sucesos.relojes-del-suceso` y `sucesos.medidas-vencidas` a `TAREAS_DE_LA_ETAPA_1` y contar las tareas del log de arranque con el largo de esa lista; (2) registrarlas en `registro.ts` con la misma configuración de la concesión que `crearTareasDeSucesos`; (3) `pnpm verificar`.
- Hecho: `apps/worker/src/registro.ts` arma una sola vez la configuración de las tareas de sucesos (`configuracionDeTareasDeSucesos`: TdP, fin de concesión y obligadas al PRE) y se la pasa a `crearTareasDeSucesos`, `crearTareaDeRelojesDelSuceso` y `crearTareaDeMedidasVencidas`. El test de arranque comprueba que pg-boss programa las 8 tareas y que cada una se puede encolar.
- Requisitos: REQ-SUC-004, 005 y 013 ya estaban `hecho` (sus tests están en el módulo); REQ-SUC-006 sigue `en-curso` por lo que le falta en sucesos, no se cambió.
- Fuera de alcance: `crearTareaDePartesSinEnviar` y `crearTareaDeRemisionDelRegistro` los registra T1-145.
- Revisión: sin subagentes disponibles en la sesión; se aplicó el rol `revisor-codigo` sobre el diff. Veredicto: listo para merge, sin problemas.
- Verificación: `pnpm verificar` en verde (368 archivos, 3510 tests).
