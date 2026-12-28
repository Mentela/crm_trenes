---
id: T1-548
titulo: Plan: seguimientos de las PR 551 a 563
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Anotar en la revisión final las PR #551, #559 y #563, dar por cumplido lo que cierra la #551 y cargar las tareas que salieron de la #564 y del arranque de T1-540.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de esas tres PR, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` dicen qué se cumplió, qué falta y qué se decidió.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-549](T1-549-eventos-el-filtro-de-las-fallas-se-puede-usar-desde-el-worker.md), que destraba T1-540; [T1-550](T1-550-eventos-un-evento-interno-no-sale-a-un-sistema-externo.md) y [T1-551](T1-551-sucesos-los-eventos-que-no-tiene-que-recibir-un-externo-son-internos.md), condición antes de la primera suscripción externa.
- **Tarea que cambia:** [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md) pasa a depender de T1-549 y nombra los otros lugares del worker que guardan un error.
- Las PR #543, #554 y #564 no estaban integradas al escribirla: van en la próxima PR de plan.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** el handoff da por cumplido lo propio de sucesos antes de cargar datos reales, porque el fundamento de un descarte ya no se copia en la auditoría (T1-532). Suma una condición nueva: antes de conectar el primer sistema externo tienen que estar T1-547, T1-550 y T1-551. T1-540 depende de T1-549 y suma criterios. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no antes de cargar datos de personas (Ley 25.326) y antes de avisarle algo a la CNRT por un sistema (contrato 7.6.5.1).
- **Qué mirar:** ¿está bien que un sistema externo se entere de un parte recién cuando se registra su envío?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
