---
id: T2-103
titulo: Plan: seguimientos de las PR #631 y #633
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión al dar el «apta» a los criterios de acceso (PR #631) y a las circulaciones (PR #633), y poner al día los registros.

## Criterio de aceptación

- Queda cargada T2-102. T2-89 y T2-101 la esperan. T2-100 suma cuatro correcciones menores.
- `plan/decisiones.md` y `plan/revision-final.md` suman filas sin cambiar las que tenían.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs` no dan errores.

## Notas

- **Tres tareas que ya existían cambian:** T2-89 (espera a T2-102), T2-100 (cuatro correcciones menores) y T2-101 (espera a T2-102). A ninguna se le quita una dependencia ni se le cambia el estado.
- **Los tres pedidos para T2-88** (el mismo tren programado dos veces, el cursor con un tren ajeno y un test de la base) los suma su propia PR, que está en curso.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** media
- **Qué cambió:** se carga una tarea, T2-102, para que quien fije la hora de la toma de posesión vea cuántos trenes cambian de responsable y pueda corregir una hora mal confirmada. T2-89, que conecta esas rutas, y T2-101, que corrige la hora de un paso, la esperan. T2-100 suma cuatro correcciones menores en acceso. No cambia código.
- **Por qué es sensible:** de esa hora sale qué trenes responden al concesionario y cuáles a BCyL (contrato 5.5.2).
- **Qué mirar:** ¿están hechas T2-101 y T2-102 antes de la primera toma de posesión real? ¿Está bien que un tren alistado antes de la toma, pero que salió después, quede de BCyL?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
