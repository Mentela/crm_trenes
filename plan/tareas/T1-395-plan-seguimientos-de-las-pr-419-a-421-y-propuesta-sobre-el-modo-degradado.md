---
id: T1-395
titulo: Plan: seguimientos de las PR 419 a 421 y propuesta sobre el modo degradado
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que dejó la revisión de las PR #419, #420 y #421: tres tareas nuevas, una propuesta que decide Lorenzo y las filas de la revisión final de las PR #412, #414, #416, #417 y #418.

## Criterio de aceptación

- Existen las tareas T1-396, T1-397 y T1-398, y T1-390 depende de las dos primeras.
- El [ADR 0023](../../docs/adr/0023-lo-que-regulariza-una-linea-no-se-corta-en-modo-degradado.md) está en `Propuesta`, y la tarea que lo aplica, `bloqueada`.
- `plan/revision-final.md` tiene una fila por cada una de las PR #412, #414, #416, #417 y #418. Las de #419, #420 y #421 las carga la PR de plan que sigue.
- `plan/decisiones.md` y la sección a del handoff tienen la decisión sobre las fotos perdidas, con su cita.
- El handoff tiene lo que falta antes de producción (sección d) y la deuda técnica (sección e).
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-396](T1-396-api-prioridad-alta-pasa-la-toma-de-posesion-a-los-avisos-de-stc.md), **prioridad alta:** la API le pasa la toma de posesión a los avisos de STC.
  - [T1-397](T1-397-api-la-decision-y-los-avisos-de-trafico-siguen-disponibles-en-modo-degradado.md), bloqueada: la decisión y los avisos de tráfico siguen disponibles en modo degradado, si se acepta el ADR 0023.
  - [T1-398](T1-398-bienes-prioridad-alta-cierre-manual-de-las-fotos-perdidas-con-registro.md), **prioridad alta**, antes del primer despliegue: las fotos perdidas se pueden cerrar a mano, con la confirmación de otro usuario y registro.
- **Tarea cambiada:** [T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md) espera a T1-396 y T1-397.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** se propone, sin aplicarlo, que una línea sin STC habilitado pueda igual registrar su decisión del sistema de tráfico, comunicarla y ver sus avisos. Se cargan tres tareas; una permite cerrar a mano fotos perdidas, con la confirmación de otra persona y registro. No cambia código.
- **Por qué es sensible:** la propuesta afloja un control del STC (contrato 7.7.2; anexo IV 5.5), y el cierre de fotos toca la prueba del estado de los bienes (contrato 6.3.5).
- **Qué mirar:** ¿se acepta el ADR 0023? ¿Está bien que una foto perdida la cierren dos personas del concesionario, una que pide y otra que confirma, sin que intervenga la CNRT?
- **Si está mal:** se rechaza el ADR y T1-397 no se hace, o se cambia el texto de T1-398 antes de construirla.
