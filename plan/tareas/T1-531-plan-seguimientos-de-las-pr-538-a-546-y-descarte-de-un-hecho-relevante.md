---
id: T1-531
titulo: Plan: seguimientos de las PR 538 a 546 y descarte de un hecho relevante
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Anotar en la revisión final lo que se integró el 2026-12-28, cargar la tarea del fundamento con que se descarta un hecho relevante, que aprobó Lorenzo, y precisar T1-530.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #541, #542, #440, #505, #441, #521, #522, #538 y #544, sin tocar las que ya estaban. La #539 no es sensible y no lleva fila.
- `plan/handoff-cierre.md` y `plan/decisiones.md` dicen qué condiciones se cumplieron y cuáles faltan.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-532](T1-532-sucesos-prioridad-alta-el-fundamento-del-descarte-va-a-una-tabla-reservada.md), [T1-533](T1-533-bienes-bajar-el-tope-de-tamano-no-marca-como-distinto-un-pdf-del-acta.md) y [T1-534](T1-534-bienes-prioridad-alta-cierre-manual-de-los-pdf-del-acta-perdidos-con-registro.md).
- **Tarea que cambia:** [T1-530](T1-530-red-ferroviaria-cargar-la-estacion-bien-y-pedir-un-acto-que-no-este-en-blanco.md) dice cómo se distingue repetir una carga de reponer una estación, y suma el límite de la posición del anexo 2. El test de la baja de un segmento no hace falta si ya lo trae T1-517.
- **La fila de la PR #542 no copia la nota de su tarea en «Si está mal»:** la nota dice que el inventario del acta contaría dos estaciones, y no es así. El inventario congelado lleva tramos, segmentos de capa, pasos y obras, no estaciones (`modulos/red-ferroviaria/src/aplicacion/inventarioDeInicio.ts`). Lo marcó la sesión de revisión.
- **Condiciones de la primera toma de posesión que faltan:** T1-420, T1-422, T1-423, T1-500, T1-517, T1-526 y T1-534.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** se suma T1-532, que saca de la auditoría el fundamento con que se descarta un hecho relevante y cambia el texto de REQ-SUC-006; lo aprobó Lorenzo. Se suma T1-533: bajar el tamaño máximo de archivo no tiene que marcar como distinto un PDF legítimo del acta; hasta que esté, el handoff pide no bajarlo. T1-534 es la segunda parte de T1-423, los PDF del acta, y también es condición de la primera toma de posesión. T1-530 pide que, para reponer una estación sacada por error, se nombre la baja que se corrige. El handoff da por cumplidas T1-400, T1-499, T1-501, T1-523 y T1-528, y dice cómo se vuelve a cargar un dato de la vía que se sacó por error. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no falta antes de cargar datos reales y antes de la primera toma de posesión. Si algo figura cumplido y no lo está, nadie lo va a mirar.
- **Qué mirar:** ¿se está de acuerdo con que la auditoría diga que hubo un fundamento y dónde está, sin mostrarlo?
- **Si está mal:** se cambia en otra PR de plan. Mientras T1-532 no esté, no se cargan datos reales de sucesos.
