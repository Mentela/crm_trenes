---
id: T2-115
titulo: Plan: seguimientos de las PR #668, #675 y #676
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión al leer la PR #668 y lo que apareció al hacer las PR #675 y #676, y poner al día los registros.

## Criterio de aceptación

- Quedan cargadas T1-683, con prioridad alta, y T1-684 a T1-688.
- `plan/revision-final.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Cambian dos tareas que ya existían:** T1-670 usa la misma clave ante cualquier error del servidor o corte, pasa a «antes de cargar datos reales» y espera a T1-683; T1-676 suma cuatro criterios.
- Ninguna deja de estar marcada para una persona ni cambia de módulo.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** se carga T1-683: un número fuera de rango en un pasivo ambiental se rechaza con su motivo, en lugar de trabar todo lo que el teléfono tiene por enviar. T1-670 suma que volver a guardar lo mismo después de una falla no cree otro registro. T1-676 suma cuatro criterios sobre los envíos repetidos. T1-684, T1-685 y T1-686 hacen que una línea que falla no deje sin avisos a las demás. T1-687 deja en el log quién consultó cuando la auditoría está ocupada. T1-688 recupera los avisos de un día en que el worker estaba apagado. No cambia código.
- **Por qué es sensible:** lo cargado sin conexión es parte de la línea de base ambiental. Hoy se puede perder al cerrar la sesión, o quedar dos veces, y un punto no se puede borrar. Los avisos diarios anticipan plazos ante la CNRT y el Concedente.
- **Qué mirar:** ¿está hecha T1-683 antes de usar la carga sin conexión en el campo? ¿Están hechas T1-670, T1-676 y T1-687 antes de cargar datos reales, y T1-684, T1-685, T1-686 y T1-688 antes de producción?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
