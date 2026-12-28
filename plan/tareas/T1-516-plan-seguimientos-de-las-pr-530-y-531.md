---
id: T1-516
titulo: Plan: seguimientos de las PR 530 y 531
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las tareas que salieron de la revisión de las PR #530 y #531, las filas de las PR #529 y #530 en la revisión final, la decisión sobre correr un tramo con el acta confirmada y lo que cambió del handoff.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #529 y #530, sin tocar las que ya estaban. La #531 no es sensible y no lleva fila.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen la decisión, la condición nueva y las instrucciones de operación.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-517](T1-517-red-ferroviaria-prioridad-alta-despues-de-correr-un-tramo-los-km-se-comparan-en-una-misma-numeracion.md), [T1-518](T1-518-red-ferroviaria-partir-un-segmento-con-el-acta-confirmada.md), [T1-519](T1-519-nucleo-la-funcion-que-dice-que-textos-no-admite-la-base.md), [T1-520](T1-520-api-un-texto-que-la-base-no-admite-responde-422-en-todos-los-modulos.md) y [T1-521](T1-521-acceso-usa-el-control-de-textos-comun.md).
- **Tarea que cambia:** [T1-514](T1-514-red-ferroviaria-prioridad-alta-dar-de-baja-un-elemento-mal-cargado-antes-del-acta.md), donde la baja de un segmento mal cargado vale para las seis capas de la vía.
- **Condiciones de la primera toma de posesión, como las dejó la sesión de revisión:** T1-420, T1-422, T1-423, T1-499, T1-500, T1-508, T1-514 y T1-517. T1-507 ya está.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** se suman cinco tareas. T1-517 corrige lo que pasa con las capas de la vía cuando se las parte, se las corrige o se las carga después de correr un tramo, y es condición de la primera toma de posesión. T1-518 permite correr un tramo que comparte un segmento con el de al lado cuando el acta ya está confirmada. T1-519, T1-520 y T1-521 llevan a todos los módulos el control de los textos que la base no admite, y van antes de cargar datos reales de sucesos. En T1-514 se aclara que la baja de un segmento mal cargado vale para las seis capas. El handoff cambia la instrucción sobre corregir progresivas, suma otra sobre separar las capas por tramo antes del acta y da por cumplida T1-507. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no falta antes de la primera toma de posesión y antes de cargar datos reales de sucesos. Si algo figura cumplido y no lo está, nadie lo va a mirar.
- **Qué mirar:** ¿está bien dejar para después de la primera toma de posesión que un tramo que comparte un segmento con el de al lado se pueda correr?
- **Si está mal:** se cambia el orden de la tarea en otra PR de plan. Mientras tanto el sistema rechaza ese corrimiento y no pierde ningún dato.
