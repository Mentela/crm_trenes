---
id: T1-493
titulo: Plan: seguimientos de las PR 503 a 509
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar la tarea que pidió la sesión de revisión en la PR #506, las filas de la revisión final de las PR #503, #504 y #506 a #509, las decisiones tomadas en ellas y lo que ya se cumplió del handoff.

## Criterio de aceptación

- `plan/revision-final.md` tiene una fila por cada una de esas seis PR, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen las tres decisiones. En el handoff, lo cumplido figura como cumplido.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tarea nueva:** [T1-492](T1-492-red-ferroviaria-prioridad-alta-un-paso-a-nivel-corregido-no-queda-repetido-ningun-dia.md).
- **Tareas que cambian, las dos ya hechas:** en [T1-485](T1-485-sucesos-prioridad-alta-corregir-el-conductor-o-el-jefe-de-tren-conserva-lo-que-decia.md) se suma un límite aceptado. En [T1-490](T1-490-worker-prioridad-alta-el-test-de-los-pdf-del-acta-siembra-un-inventario-confirmado-por-dos-personas.md) se corrige una frase y quién la revisó. Sus secciones para la revisión final no se tocan.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** se suma T1-492, para que un paso a nivel corregido o completado no quede igual a otro en ningún día. Se asientan tres decisiones: qué se responde ante el legajo del conductor cuando hay un arrollamiento, quién corrige el estado general de una obra de arte y qué pasa con un evento que declara mal lo reservado. En el handoff se dan por cumplidas tres condiciones para cargar datos reales; la de sucesos, salvo el fundamento del descarte de un hecho relevante, que espera una decisión de Lorenzo. Se suma revisar los rechazados por duplicado. En T1-485 y T1-490 se corrigen las notas. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no falta antes de la primera toma de posesión y de cargar datos reales. Si algo figura cumplido y no lo está, nadie lo va a mirar.
- **Qué mirar:** ¿está bien que una sola persona corrija el estado general de una obra de arte, con motivo, antes de que otra confirme el acta?
- **Si está mal:** se pide una tarea que lo cambie. Lo que ya se haya congelado con un acta no se puede deshacer; hoy no hay datos reales.
