---
id: T2-106
titulo: Plan: seguimientos de las PR #625, #637, #639 y #640
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión al revisar la velocidad y las precauciones de la vía (PR #625), los desfases de hora (PR #637), la exportación de los contenidos de bienes (PR #639) y los plazos de dos tests (PR #640), y poner al día los registros. Suma lo que encontró la revisión independiente del tope de espera de la auditoría (PR #641, sin integrar).

## Criterio de aceptación

- Quedan cargadas T1-644 a T1-649 y T2-104. T2-98 espera a T2-104, y T1-640 a T1-645 y T1-646.
- `plan/decisiones.md` y `plan/revision-final.md` suman filas sin cambiar las que tenían.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs` no dan errores.

## Notas

- **Cuatro tareas que ya existían cambian:** T2-98 (espera a T2-104), T1-620 (suma en su nota un límite que encontró la revisión), T1-640 (espera a T1-645 y T1-646) y T1-642 (suma una prueba). A ninguna se le quita una dependencia ni se le cambia el estado.
- **Por qué T1-640 espera:** con su tope, la baja automática de un cruce cerrado y el registro de un cambio del modo degradado se perderían. Se reprodujo en la revisión de la PR #641.
- **El reloj de los servidores no lleva tarea:** es de `infra/`, que cambia una persona. Queda como condición en la sección d de `plan/handoff-cierre.md`.
- **Los cuatro detalles de la PR #637** y el límite del reloj en `SPEC.md` los suma T2-102 en su propia PR.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** media
- **Qué cambió:** se cargan siete tareas. T2-104 corrige casos en que una precaución de la vía puede quedar en otro lugar o perderse, y uno en que un subcontratista podría cambiar la velocidad de vía que no mantiene. T1-644 evita que la exportación completa falle por tamaño. T2-98, que conecta las precauciones, espera a T2-104. T1-620 suma un límite en su nota. Las otras cinco (T1-645 a T1-649) preparan el sistema para el tope de espera de la auditoría: T1-640, que lo pone, espera a las dos primeras, y T1-642 suma una prueba. El handoff suma como condición para producción que el reloj de los servidores siga la hora oficial. No cambia código.
- **Por qué es sensible:** de las precauciones depende a qué velocidad se circula, y del reloj, de quién es cada tren (contrato 5.5.2). Sin T1-645 y T1-646, el tope haría perder la baja de un cruce o un registro de la auditoría.
- **Qué mirar:** ¿está hecha T2-104, y sincronizado el reloj de los servidores, antes de la primera toma de posesión real, y T1-644 antes de producción? ¿Entró T1-648 antes de cargar los anexos reales? ¿Sigue sin haber una ruta que cambie el largo de un tramo mientras falte T2-104?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
