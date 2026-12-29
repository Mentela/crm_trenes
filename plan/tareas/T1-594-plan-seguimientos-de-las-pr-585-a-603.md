---
id: T1-594
titulo: Plan: seguimientos de las PR 585 a 603
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las dos tareas que pidió la revisión de la #585 y anotar en la revisión final lo integrado después de la #600.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #585, #602 y #603, sin tocar las que ya estaban.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Antes de la primera toma de posesión:** [T1-595](T1-595-red-ferroviaria-una-correccion-dice-que-otras-versiones-se-tocan-en-ese-punto-y-no-cambiaron.md) (red). Con [T1-556](T1-556-red-ferroviaria-prioridad-alta-ninguna-correccion-cambia-o-deja-atras-otra-version-sin-avisar.md) integrada quedan además T1-420, T1-422, T1-560, T1-583 y T1-584.
- **Sin fecha:** [T1-596](T1-596-red-ferroviaria-el-sentido-de-dos-versiones-que-pasan-a-cubrir-la-misma-via.md) (red).
- `plan/handoff-cierre.md` y `plan/decisiones.md` siguen esperando a la PR #587, como dice [T1-578](T1-578-plan-seguimientos-de-las-pr-584-a-591.md).
- Las PR #579, #582, #589, #596, #597, #601, #604 y #605 no estaban integradas al escribir esta: sus filas van en el plan que siga.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** se suman dos tareas de la red ferroviaria. T1-595 hace que, al corregir los km de un período, el sistema avise qué otros períodos tocan ese mismo punto y no cambiaron. T1-596 cierra tres detalles menores de la misma regla. No cambia código.
- **Por qué es sensible:** el Acta de Toma de Posesión congela los km de cada período (contrato 5.4.2 y 9.6.7). Hasta T1-595, quien corrige uno puede no enterarse de que otro quedó como estaba.
- **Qué mirar:** ¿alcanza con avisar, o en ese caso habría que pedir una confirmación antes de guardar?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
