---
id: T1-688
titulo: Worker: los avisos del día salen aunque el worker estuviera apagado a esa hora
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-667]
requisitos: []
requiere_humano: true
---

## Objetivo

Los avisos diarios se encolan a una hora fija, a la madrugada. Si el worker está apagado en ese momento, por ejemplo por una actualización, pg-boss no encola lo que se perdió. Los de ese día no salen y no queda nada en el log.

## Criterio de aceptación

- Si el worker arranca después de la hora de una tarea de una vez por día y la de hoy no corrió, corre al arrancar (test con pg-boss real).
- El aviso sale con la fecha del día en que tenía que salir. Si estuvo apagado varios días, la nota dice qué pasa con los anteriores, tarea por tarea.
- Dos workers que arrancan a la vez la corren una sola vez, y no se repite un aviso que ya salió (tests).
- El log dice que se recuperó una corrida perdida.
- **Un trabajo que quedó a medias y corre otro día** avisa hoy solo con la fecha vieja. Además de lo que corresponde al día perdido, sale lo de hoy, y no se avisa algo que hoy ya está resuelto. Un test por caso: el trabajo del domingo que corre el lunes avisa también la licencia que venció el lunes; una licencia ya renovada no se avisa como vencida; el aviso de un umbral, que se guarda una sola vez, dice los días que faltan de verdad.
- El reintento que solo cruza la medianoche sigue como lo dejó la PR #676.
- Un test falla si se saca el `Math.max(0, …)` de `atrasoMs`, que cubre el reloj de la base adelantado.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004
- `apps/worker/src/tareas.ts`; la opción `missed` de pg-boss 12.38.1

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Con `missed`, la fecha del trabajo sería la de la recuperación y no la del día perdido: no alcanza con cambiar la opción.
- Encontrado por una lectura independiente de la PR #676, 2026-12-31. Sale de leer el código: primero se reproduce.
- Ajustada el 2026-12-31 por [T2-116](T2-116-plan-seguimientos-de-las-pr-662-671-y-676.md): suma el trabajo que corre otro día y el test de `atrasoMs` (revisión de la PR #676).
