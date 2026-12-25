---
id: T1-522
titulo: Plan: seguimientos de las PR 534 y 535
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las tareas que salieron de la revisión de las PR #534 y #535, las filas de las PR #532, #534 y #535 en la revisión final, la decisión sobre confirmar el acta con elementos en km sin tramo y lo que cambió del handoff.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #532, #534 y #535, sin tocar las que ya estaban. La #533 no es sensible y no lleva fila.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen la decisión, la condición nueva y la instrucción de operación.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-523](T1-523-api-un-cuerpo-que-no-es-utf-8-valido-responde-400.md) y [T1-524](T1-524-nucleo-el-control-de-textos-no-recorre-una-lista-que-ya-pasa-su-tope.md).
- **Tareas que cambian:** se les suma un criterio chico, para no abrir una tarea por cada uno: [T1-514](T1-514-red-ferroviaria-prioridad-alta-dar-de-baja-un-elemento-mal-cargado-antes-del-acta.md) (dos lecturas de la red que responden 500), [T1-423](T1-423-bienes-prioridad-alta-salida-para-un-archivo-pendiente-cuyo-control-tambien-se-perdio.md) (el recorte de una descripción en bienes) y [T1-487](T1-487-sucesos-la-pantalla-avisa-que-lleva-el-expediente-y-donde-queda-el-motivo.md) (un error que el formulario de sucesos no ubica en su campo).
- **Condiciones de la primera toma de posesión que faltan:** T1-420, T1-422, T1-423, T1-499, T1-500, T1-514 y T1-517. T1-508 ya está.
- Se integra después de la PR #534, porque da por hecha la T1-508.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** se suman dos tareas. T1-523 rechaza un cuerpo que no es UTF-8 válido, que hoy se guarda cambiado, y es condición para cargar datos reales de cualquier módulo. T1-524 evita que una lista desmedida bloquee el proceso. T1-514, T1-423 y T1-487 suman cada una un criterio chico. El handoff da por cumplidas T1-508, T1-519 y T1-520, y suma la instrucción de mirar, antes de confirmar el acta, qué quedó en km sin tramo. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no falta antes de la primera toma de posesión y antes de cargar datos reales. Si algo figura cumplido y no lo está, nadie lo va a mirar.
- **Qué mirar:** ¿está bien que el acta se pueda confirmar con elementos en km sin tramo, si quien confirma deja dicho por qué quedan?
- **Si está mal:** se agrega un control que frene la confirmación; la lista ya está calculada. Mientras tanto, la instrucción de operación pide mirarla.
