---
id: T1-587
titulo: Plan: tests que fallan solos y seguimientos de las PR 589 a 595
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las dos tareas que arreglan los tests que fallan solos y cortan el CI, y anotar en la revisión final lo integrado después de la #591.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #592, #593 y #595, sin tocar las que ya estaban.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tests que fallan solos:** [T1-588](T1-588-sucesos-el-test-de-las-alertas-de-relojes-espera-a-que-se-pueda-limpiar-la-tabla.md) (sucesos) y [T1-589](T1-589-datos-de-prueba-los-tests-de-la-carga-no-dependen-de-la-medianoche-argentina.md) (datos de prueba). Ninguna es sensible.
- **Sin fecha:** [T1-590](T1-590-bienes-lo-que-el-almacen-contesta-mal-al-leer-un-archivo-queda-pendiente-o-da-error.md) (bienes).
- **[T1-536](T1-536-bienes-salida-para-una-foto-que-esta-en-el-almacen-y-no-se-puede-asentar.md):** su nota «Qué queda sin cubrir» dice lo que hoy se cierra y lo que no. Lo pidió la revisión en la PR #589; no cambia su sección «Para la revisión final».
- `plan/handoff-cierre.md` y `plan/decisiones.md` siguen esperando a la PR #587, como dice [T1-578](T1-578-plan-seguimientos-de-las-pr-584-a-591.md).
- Las PR #579, #582, #585, #589, #594, #596 y #597 no estaban integradas al escribir esta: sus filas van en el plan que siga.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** se suma la tarea T1-590: qué hacer cuando el almacén contesta algo raro al leer un archivo que no coincide. La nota de T1-536 dice con más precisión qué fotos no se pueden cerrar todavía. Se suman además dos arreglos de tests, T1-588 y T1-589, que no son sensibles. No cambia código.
- **Por qué es sensible:** esas fotos y actas son la prueba del estado en que se recibieron los bienes (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** ¿alcanza con que las fotos que siguen trabadas queden pendientes y a la vista, como dice T1-536?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
