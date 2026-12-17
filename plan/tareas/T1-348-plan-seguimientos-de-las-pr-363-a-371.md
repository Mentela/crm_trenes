---
id: T1-348
titulo: Plan: seguimientos de las PR #363 a #371 (cursor del parte diario, respaldo en la reemisión, aviso nuevo sin líneas, cursor de la conciliación y deuda técnica)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones de las PR #363 (T1-341), #364 (T1-142), #365 (T1-143), #369 (T1-347), #370 (T1-346) y #371 (T1-336) del 2026-12-17. No toca código ni archivos de control.

## Criterio de aceptación

- Tareas nuevas, una por módulo, con criterios verificables y tests con el requisito en el título:
  - [T1-349](T1-349-sucesos-el-cursor-del-parte-diario-respeta-el-alcance-y-no-depende-de-la-fila-actual.md) (`modulos/sucesos`, humana, depende de T1-142): el cursor del parte diario lleva su cota `(hora, número, id)` en el token, no filtra por fuera del alcance y responde 400 a un id desconocido. De la #364; de seguridad.
  - [T1-350](T1-350-sucesos-el-respaldo-de-la-emision-corre-tambien-en-la-reemision.md) (`modulos/sucesos`, humana, depende de T1-143): el respaldo que audita y publica corre también cuando la emisión devuelve un informe ya registrado. De la #365; toca la auditoría.
  - [T1-351](T1-351-sucesos-un-refetch-con-ramales-vacios-no-desmonta-el-resultado-del-aviso-nuevo.md) (`modulos/sucesos`, automática, depende de T1-332): un refetch exitoso sin líneas no desmonta el resultado del aviso nuevo. De la #363.
  - [T1-352](T1-352-sucesos-mover-el-cursor-de-la-conciliacion-una-vez-por-corrida-y-sin-cortarla.md) (`modulos/sucesos`, automática): el cursor de la conciliación se mueve una vez por corrida, en un `finally` que no lanza, con tests del cursor tras `conError`, del corte por señal y de la vuelta al principio. De la #370.
- [`plan/handoff-cierre.md`](../handoff-cierre.md), sección e: filas nuevas al final, de las #363, #364, #365, #369, #370 y #371.
- `node herramientas/tareas.mjs` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones profundas de las PR #363, #369 y #370 (2026-12-17); revisiones de la sesión de revisión de las PR #364, #365 y #371 (2026-12-17).
- Código leído en `origin/desarrollo` (`ad341d3`) y en las ramas `tarea/T1-142` (`2b7c94a`), `tarea/T1-143` (`64f5fe1`) y `tarea/T1-336` (`0320f88`).

## Notas

- **Ids:** el siguiente libre era T1-348.
- **Humanas:** T1-349 y T1-350 dependen de tareas humanas todavía sin integrar (T1-142 y T1-143); una automática no puede depender de una humana.
- **El tope de 500 de la recurrencia** (hallazgo medio de la #364) va a la sección e y no a una tarea: la sesión de revisión lo dio como deuda (el tope ya devuelve `truncado` y no oculta datos al usuario, solo puede dejar afuera antecedentes que sí cuentan). Si se lo quiere antes del cierre, es una tarea humana que depende de T1-142.
