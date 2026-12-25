---
id: T1-489
titulo: Plan: seguimientos de las PR 486 a 501
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las filas de la revisión final de las PR #486 a #501, las decisiones que tomó la sesión de revisión en ellas y lo que ya se cumplió del handoff.

## Criterio de aceptación

- `plan/revision-final.md` tiene una fila por cada una de las PR #486, #487 y #491 a #501, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen las nueve decisiones. En el handoff, lo cumplido figura como cumplido.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **No hay tareas nuevas.** Los puntos bajos quedan en la sección e del handoff.
- **Tareas que cambian:** [T1-469](T1-469-worker-prioridad-alta-la-exportacion-final-sin-reservados-no-lleva-datos-del-personal.md) suma corregir la cabecera de `columnasDeLaExportacion.ts`. En [T1-477](T1-477-datos-de-prueba-prioridad-alta-congelar-el-inventario-inicial-con-dos-personas.md), que ya está hecha, se corrige una frase falsa de las notas; su sección para la revisión final no se toca.
- La fila de la PR #495 suma una frase que su tarea no tiene: volver a dejar que decida quien registró el envío rechazado pide una migración.
- Falta que Lorenzo apruebe el cambio de texto de REQ-SUC-006.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** se asientan nueve decisiones de la sesión de revisión y se dan por cumplidas cinco condiciones del handoff. Cuatro son sobre congelar el inventario inicial entre dos personas y con la misma acta que la red; las otras, sobre partir segmentos de vía, las subas de velocidad o de carga, la segunda validación de un envío a la CNRT, qué se tapa en lo que se le manda y qué textos del plan de respuesta se exportan. T1-469 suma corregir un comentario, y se corrige una nota de T1-477. Se agrega que la base de producción tiene que ser PostgreSQL 17 o posterior. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no falta antes de la primera toma de posesión, del primer envío real a la CNRT y de cargar datos reales. Si algo figura cumplido y no lo está, nadie lo va a mirar.
- **Qué mirar:** ¿está de acuerdo con las nueve decisiones del 2026-12-25 que se suman en `plan/handoff-cierre.md`, sección a?
- **Si está mal:** se pide una tarea que cambie lo decidido. Lo que ya se haya congelado con un acta o enviado a la CNRT no se puede deshacer; hoy no hay datos reales.
