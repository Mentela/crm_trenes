---
id: T2-107
titulo: Plan: seguimientos de las PR #642 a #649
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión al leer las PR #642 a #649 y poner al día los registros.

## Criterio de aceptación

- Quedan cargadas T1-650 a T1-655.
- `plan/decisiones.md`, `plan/revision-final.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **T1-650 va primero:** T1-427 (PR #649) la espera. Es una PR aparte porque cada tarea toca un solo módulo.
- **Cinco tareas que ya existían cambian:** T1-427 (espera a T1-650), T1-635 (pasa a sensible y a prioridad media, espera a T1-654 y suma la salida común del log), T2-09, T2-26 y T2-29 (suman un criterio).
- Ninguna deja de estar marcada para una persona ni cambia de módulo.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** se cargan seis tareas. La principal, T1-651, es la ruta para corregir el km mal cargado de una estación: la función ya está, pero nadie la usa. Las otras: T1-650 (prepara un test de la API para T1-427), T1-652 (una baja que contesta mal en un caso raro), T1-653 (comprobar una exportación con archivos muy grandes), T1-654 y T1-655 (el log de la API y del worker cuando algo falla). T1-427 espera a T1-650. T1-635 pasa a ser sensible y hace lo mismo con el log del worker. T2-09 dice qué hacer donde falta la velocidad de la vía, T2-26 no le manda a un operador los eventos de la toma de posesión y T2-29 suma la pantalla de esa hora. No cambia código.
- **Por qué es sensible:** después del acta de toma de posesión, el km de una estación ya no se puede corregir desde el principio, y el inventario firmado es la defensa del concesionario (contrato 9.6.7).
- **Qué mirar:** ¿están hechas T1-651 antes de la primera toma de posesión, T1-653 antes de la primera exportación completa real, y T1-635, T1-654 y T1-655 antes de producción?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
