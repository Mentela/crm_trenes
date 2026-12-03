---
id: T1-145
titulo: Worker: registrar las tareas del parte diario sin enviar y de la remisión del registro semestral
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-36]
requisitos: []
requiere_humano: false
---

## Objetivo

`@crm/sucesos/worker` (`modulos/sucesos/src/worker.ts`) exporta `crearTareaDePartesSinEnviar` y `crearTareaDeRemisionDelRegistro` (T1-36), pero el worker no registra ninguna de las dos. Hasta que las registre, la alerta del día sin parte (REQ-SUC-018) y el reloj de remisión del registro semestral (REQ-SUC-014) no corren (revisión de la PR #160).

## Criterio de aceptación

- `apps/worker/src/registro.ts` suma `crearTareaDePartesSinEnviar` y `crearTareaDeRemisionDelRegistro` a las tareas de `sucesos`, con la misma configuración de la concesión que `crearTareasDeSucesos`.
- `apps/worker/src/composicion.test.ts` suma `sucesos.partes-diarios-sin-enviar` y `sucesos.remision-del-registro-semestral` a `TAREAS_DE_LA_ETAPA_1`.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #160 (T1-36), 2026-11-30; notas de T1-36.
- REQ-SUC-014, REQ-SUC-018; técnico 8.4.1; contrato 7.6.5.1.

## Notas

- Creada por T1-139 (2026-11-30).
- Se puede combinar con T1-130 (PR #153, aún sin integrar), que registra en los mismos archivos las tareas de medidas vencidas y de relojes del suceso. No depende de ella porque todavía no está en `desarrollo`.
- T1-130 ya está en `desarrollo` (registra `sucesos.relojes-del-suceso` y `sucesos.medidas-vencidas`): esta tarea suma las dos fábricas después de esas.
- Plan y hecho (2026-12-01): TDD. Primero `apps/worker/src/composicion.test.ts` suma `sucesos.partes-diarios-sin-enviar` y `sucesos.remision-del-registro-semestral` a `TAREAS_DE_LA_ETAPA_1` (falló en rojo: la composición y `pgboss.schedule` no las tenían); después `apps/worker/src/registro.ts` suma `crearTareaDePartesSinEnviar` y `crearTareaDeRemisionDelRegistro` con la misma `configuracionDeTareasDeSucesos(concesion)` que las demás, cada una con su artículo citado. El test de arranque comprueba que pg-boss las programa y que se pueden encolar a mano.
- Verificación: `pnpm verificar` en verde (378 archivos, 3620 tests; límites y trazabilidad ok) contra la base propia `crm_t1_145`.
- Revisión: diff de 10 líneas sin riesgo; revisada contra esta spec sin hallazgos (en esta sesión no había herramienta de subagentes para el revisor en contexto limpio).
- No se cambia el `Estado:` de REQ-SUC-014 ni REQ-SUC-018: la tarea no tiene requisitos propios y los dos tienen otros criterios todavía en curso.
- Pendiente para otra tarea (fuera del alcance): la configuración del worker (`configuracionDeLosModulos.ts`) no expone `registroSemestral` (días para remitir y aviso), así que el reloj corre con los valores por omisión de `parteYRegistro.ts`; el contrato deja la fecha de remisión configurable («validar con el asesor»).
