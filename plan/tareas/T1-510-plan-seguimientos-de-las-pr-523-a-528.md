---
id: T1-510
titulo: Plan: seguimientos de las PR 523 a 528
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las tareas que salieron de la revisión de las PR #523 a #528, sus filas de la revisión final, la regla sobre referencias y constancias en la auditoría, y lo que cambió del handoff.

## Criterio de aceptación

- `plan/revision-final.md` tiene una fila por cada una de las PR #523 a #528, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen la regla nueva.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-511](T1-511-sucesos-quitar-el-respaldo-de-la-emision-con-registro.md), [T1-512](T1-512-worker-el-motivo-de-una-exportacion-fallida-no-lleva-el-mensaje-del-error.md), [T1-513](T1-513-acceso-un-texto-con-un-caracter-nulo-responde-422.md), [T1-514](T1-514-red-ferroviaria-prioridad-alta-dar-de-baja-un-elemento-mal-cargado-antes-del-acta.md) y [T1-515](T1-515-red-ferroviaria-al-repetir-la-importacion-las-filas-con-tramo-ocupan-primero-sus-km.md).
- **Tareas que cambian:** [T1-422](T1-422-red-ferroviaria-rutas-de-la-situacion-los-responsables-el-eje-y-las-acciones-legales.md) suma anular un responsable cargado por error. [T1-508](T1-508-red-ferroviaria-lo-que-se-carga-o-se-asigna-fuera-de-los-tramos.md) cuenta también lo que queda sin tramo al sacar uno o al dar de baja un límite, y pasa a ser condición de la primera toma de posesión. [T1-509](T1-509-exportacion-el-inventario-inicial-y-el-informe-conjunto-salen-sin-los-reservados.md) tiene que declarar qué permite probar la huella del original y qué se hace si hay un solo texto tapado.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** se suman cinco tareas. T1-511 quita un camino de respaldo que ya no hace falta al emitir los informes de sucesos. T1-512 hace que el mensaje de un error de exportación no quede en la auditoría. T1-513 hace que acceso conteste qué campo está mal cuando un texto trae un carácter que la base no admite. T1-514 permite dar de baja, antes del acta, una estación, un paso, una obra o una capa cargados por error. T1-515 corrige una cuenta del informe de importación. En T1-422 se suma anular un responsable cargado por error. En T1-508, avisar antes del acta lo que quedó en km sin tramo. En T1-509 se pide declarar un límite de la huella de los contenidos tapados. Se anota la regla sobre qué referencias pueden quedar a la vista en la auditoría. En el handoff, acceso, tráfico y exportación dejan de figurar como pendientes antes de cargar datos reales, y se da por cumplido que un tramo mal incorporado se puede sacar (T1-497). No cambia código.
- **Por qué es sensible:** dice qué falta y qué no falta antes de cargar datos reales. Si algo figura cumplido y no lo está, nadie lo va a mirar.
- **Qué mirar:** ¿está bien que el número de una nota o de un expediente quede a la vista en la auditoría, y que una constancia o la descripción de un acto quede reservada?
- **Si está mal:** pasar una referencia a reservada es una migración y un cambio en su módulo, y vale para lo que se cargue después: lo ya escrito en la auditoría no se puede sacar. Hoy no hay datos reales.
