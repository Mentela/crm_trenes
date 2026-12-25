---
id: T1-431
titulo: Plan: seguimientos de las PR 442 y 449 a 451
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión en las PR #442, #449, #450 y #451: cuatro tareas nuevas, una decisión, una instrucción de operación y las filas de la revisión final.

## Criterio de aceptación

- Existen las tareas T1-432 a T1-435.
- `plan/decisiones.md` y la sección a del handoff tienen la decisión sobre los avisos con la marca dudosa.
- La sección c del handoff suma la instrucción antes de correr un tramo, y la sección d, T1-432, T1-433 y T1-434 como condición de la primera toma de posesión.
- `plan/revision-final.md` tiene las filas de la #442, la #449 y la #451.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:**
  - [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md): Bienes: prioridad alta: el inventario inicial no se congela con otra acta que la de la red.
  - [T1-433](T1-433-red-ferroviaria-prioridad-alta-dar-de-baja-un-limite-de-la-concesion-mal-cargado.md): Red ferroviaria: prioridad alta: dar de baja un límite de la concesión mal cargado.
  - [T1-434](T1-434-red-ferroviaria-prioridad-alta-correr-un-tramo-no-deja-colgado-lo-que-tiene-encima.md): Red ferroviaria: prioridad alta: correr un tramo no deja colgado lo que tiene encima.
  - [T1-435](T1-435-red-ferroviaria-dos-correcciones-a-la-vez-responden-bien-y-no-se-traban.md): Red ferroviaria: dos correcciones a la vez responden bien y no se traban.
- **T1-420 suma un criterio:** corregir la posición de una estación, para los nombres cruzados.
- En T1-379 y T1-421 cambian solo las Notas.
- La #440, la #441 y la #450 llevan su fila en la revisión final cuando se integren.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** tres tareas nuevas son condición de la primera toma de posesión: que bienes y la red se congelen con la misma acta (T1-432), sacar un límite mal cargado (T1-433) y no dejar colgado lo que hay sobre un tramo que se corre (T1-434). T1-435 arregla las correcciones simultáneas. Queda escrito que, si no se sabe si la base es de pruebas, los avisos a sistemas externos se retienen y no se descartan. T1-420 suma un criterio. En T1-379 y T1-421 cambian solo las Notas. No cambia código.
- **Por qué es sensible:** el acta congela la línea de base de los dos primeros años (contrato 5.4.2 y 9.6.7), y los avisos retenidos deciden qué sale del sistema. Las decisiones las tomó la sesión de revisión, por delegación.
- **Qué mirar:** ¿alcanza, hasta que esté T1-434, con que quien corrige un tramo revise a mano qué tiene encima?
- **Si está mal:** la regla de los avisos se cambia en `plan/decisiones.md` y en `plataforma/eventos`; las condiciones, en la sección d del handoff.
