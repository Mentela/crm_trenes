---
id: T2-126
titulo: Plan: los datos vacíos no se guardan como cero y seguimientos de las PR #661, #681, #686, #688, #689 y #690
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las tres tareas que evitan que un número vacío se guarde como 0, y poner al día los registros.

## Criterio de aceptación

- Quedan cargadas T1-696, T1-697 y T1-698, en ese orden.
- `plan/revision-final.md`, `plan/decisiones.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Cambian cinco tareas que ya existían, sin sacar ningún criterio ni ninguna dependencia:** T2-71, T2-83, T2-84, T2-89 y T2-117. Las cuatro últimas esperan a una tarea más.
- La fila de T1-679 en `plan/revision-final.md` no va acá: su consulta se está corrigiendo en otra PR, y la fila entra después, con las dos.
- El texto de `plan/requisitos` no se toca.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** hay tres tareas nuevas, T1-696, T1-697 y T1-698, para que un número vacío se rechace y no se guarde como 0. T2-71 suma que el acceso a un boletín siga al ramal corregido del suceso y que la validación interna no demore la vista de la CNRT; T2-83 y T2-84 la esperan. T2-89 suma el descarte de un horario y espera a T1-698. T2-117 suma la marca de los trenes que pasaron de pasajeros a carga. No cambia código.
- **Por qué es sensible:** hoy un accidente cargado con el km vacío queda en el km 0, y desde ahí corren sus plazos y sus avisos (contrato 24.3.1).
- **Qué mirar:** ¿están T1-696, T1-697 y T1-698 antes de cargar cualquier dato real? ¿Alcanza con una persona para pasar un tren de pasajeros a carga?
- **Si está mal:** se cambia con otra PR de plan. Ningún dato cambia.
