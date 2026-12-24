---
id: T1-396
titulo: API: prioridad alta: pasa la toma de posesión a los avisos de STC
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-387]
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

La lectura de avisos de STC ([T1-387](T1-387-stc-prioridad-alta-avisa-lo-vencido-y-la-linea-sin-sistema-antes-de-la-tdp.md)) ya distingue los avisos emitidos para otra fecha de toma de posesión (TdP), pero `apps/api` no le dice cuál es la vigente. Si la TdP se posterga, los avisos de la fecha anterior siguen figurando sin resolver.

## Criterio de aceptación

- `apps/api/src/registro.ts` le pasa a `crearPluginDeStc` la `tomaDePosesion` de la configuración de la concesión, como fecha civil argentina (`fechaCivilDeLaTomaDePosesion`), la misma que usa el modo degradado.
- Un test con la API compuesta: un aviso de una TdP anterior figura resuelto y uno de la vigente, sin resolver. Falla si se deja de pasar la fecha.
- En desarrollo, sin TdP configurada, la API sigue arrancando como hoy.
- `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 7; anexo IV 5.5; REQ-STC-002 ([plan/requisitos/STC.md](../requisitos/STC.md)).

## Notas

- **Sensible, prioridad alta:** STC. Va antes de [T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md), que muestra esos avisos.
- **Plan:** test con la API compuesta que falla; `registro.ts` pasa la fecha; revisión y verificación.
- **Hecho:** `registro.ts` le pasa a `crearPluginDeStc` la fecha civil que `composicion.ts` ya calcula con `fechaCivilDeLaTomaDePosesion` para la red (`concesionDeLaRed.tomaDePosesion`). El modo degradado usa la misma función sobre la misma configuración. No cambia ninguna ruta ni la lista del modo degradado (el ADR 0023 sigue en Propuesta y no se aplica).
- **Tests:** `apps/api/src/avisosDeStc.test.ts`, nuevo, con avisos emitidos por la tarea real de STC. Los dos tests fallan si se deja de pasar la fecha; se comprobó quitándola. La TdP del primero es a las 22 h en Argentina, así que también falla si se tomara la fecha UTC. No cambió ningún assert existente.
- **Sin TdP configurada:** en desarrollo sigue rigiendo la de desarrollo (1 de marzo de 2027) y la API arranca; un aviso emitido para otra fecha figura resuelto. En producción la variable ya era obligatoria.
- **Solo cambia la lectura:** el aviso guardado no se toca. Los de licencia por vencer o vencida no dependen de la TdP y siguen igual.
- **Para T1-389:** la API y el worker leen `CONCESION_TOMA_DE_POSESION` cada uno de su entorno. Si se posterga la TdP y se cambia en uno solo, los avisos de falta de sistema que emita el worker figuran resueltos en la API. Hay que cambiarla en los dos y reiniciarlos.
- **Sin cumplir:** el worker todavía no emite los avisos de línea sin sistema (T1-389) y ninguna pantalla los muestra (T1-390). REQ-STC-002 sigue `en-curso` hasta T1-390.
- **Revisión:** la sesión que implementó no tenía subagentes, así que la hizo ella misma con el rol del revisor de código. **No hubo revisión independiente en contexto limpio.**
- **Actualización (2026-12-24):** la revisión independiente se hizo después, sobre `eedbc22`. El commit `83d8a38`, posterior, corrige solo un tipo en el test; lo miró la sesión de revisión.
- **Verificación:** lint, tipos, límites y trazabilidad en verde. En la corrida completa de tests, con la máquina compartida con otros agentes, pasaron 6397 y fallaron 7, en dos archivos que esta tarea no toca: seis por el tope de 60 s en `apps/datos-de-prueba/src/cargarConRed.test.ts` y uno en `modulos/sucesos/src/web/TableroDeSucesos.test.tsx`. Los dos archivos pasan enteros al correrlos solos. No hubo una corrida completa sin fallas en esta sesión, y los umbrales de cobertura no se comprobaron: falta verlo en CI.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** la API le pasa a la lectura de avisos de STC la toma de posesión configurada. Si la fecha se posterga, los avisos de línea sin sistema emitidos para la fecha anterior figuran resueltos y quedan sin resolver los de la vigente.
- **Por qué es sensible:** esos avisos previenen llegar a la toma de posesión sin el sistema de una línea definido (contrato 5.2.1 inc. 7; anexo IV 5.5: 1.000 UP por día de atraso). Uno que figura resuelto por error se deja de mirar.
- **Qué mirar:** cuando se posterga la toma de posesión, ¿está previsto quién cambia la fecha en la configuración de la API y en la del worker a la vez?
- **Si está mal:** un aviso que sigue pendiente figura resuelto, o uno viejo sigue pendiente. Se corrige la fecha en la configuración y se reinicia; los avisos guardados no se modifican.
