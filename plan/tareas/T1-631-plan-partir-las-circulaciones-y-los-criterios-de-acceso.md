---
id: T1-631
titulo: Plan: partir las circulaciones de tráfico y los criterios de acceso
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

T2-05 y T2-07 frenaron antes de escribir código: no entraban en una PR revisable, y T2-05 no cerraba tocando solo tráfico. Se cargan las partes que decidió la sesión de revisión el 2026-12-30 y la tarea de eventos que pidió en la PR #621.

## Criterio de aceptación

- Cada parte tiene su tarea, con un solo módulo y sus dependencias.
- Ningún requisito queda sin una tarea que lo cierre: REQ-ACC-018 no la tenía.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tráfico, en serie:** T2-87 (toma de posesión), T2-05 (circulaciones) y T2-88 (hora oficial). Después, T2-89 (API) y T2-90 (datos de prueba). T2-91 avisa si una fecha no coincide con la del acta.
- **Acceso:** T2-07 (criterios), T2-92 (vinculados), T2-93 (publicaciones), T2-96 (informe) y T2-97 (cierre de REQ-ACC-018). En auditoría, T2-94 (ADR) y T2-95 (lectura).
- **Qué se puede empezar ya:** T2-87, T2-07 y T2-94.
- **T1-623** está en la PR #617 y ya depende solo de T2-07.
- Al entrar la PR #617, T2-93 suma T1-622 a `depende`.
- Las decisiones van a `plan/decisiones.md` en el plan siguiente: ese archivo lo cambian las PR #620 y #622, que todavía no entraron.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** se suman doce tareas, T2-87 a T2-97 y T1-632. Cambian trece de la etapa 2 que ya existían. T2-05 queda con las circulaciones y T2-07 con los criterios de asignación, y pasa a ser sensible. T2-12, T2-14, T2-20, T2-54, T2-56 y T2-81 cambian de dependencias. T2-10, T2-13, T2-15 y T2-18 suman una nota, y T2-28 nombra las partes nuevas. No cambia código.
- **Por qué es sensible:** T2-92 a T2-96 deciden que un operador vinculado no lea información privilegiada antes de su publicación (contrato 7.2.10.2), y T2-87 separa la responsabilidad propia de la de BCyL (contrato 5.5.2).
- **Qué mirar:** ¿están hechas T2-87 y T2-91 antes de la primera toma de posesión? ¿Validó el asesor quién es vinculado y qué respalda la hora de la toma?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
